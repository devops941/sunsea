import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { periodService } from "../accounts/period.service";

function normalizeUom(u?: string | null): string {
  const s = String(u || "").trim().toLowerCase();
  if (["kg", "kgs", "kilogram", "kilograms"].includes(s)) return "kg";
  if (["g", "gm", "gms", "gram", "grams"].includes(s)) return "g";
  if (["t", "ton", "tons", "tonne", "tonnes", "mt"].includes(s)) return "t";
  if (["l", "lt", "ltr", "liter", "litre", "liters", "litres"].includes(s)) return "l";
  if (["ml", "milliliter", "millilitre"].includes(s)) return "ml";
  if (["m", "mtr", "meter", "metre"].includes(s)) return "m";
  if (["cm", "centimeter", "centimetre"].includes(s)) return "cm";
  if (["mm", "millimeter", "millimetre"].includes(s)) return "mm";
  if (["dz", "doz", "dozen"].includes(s)) return "dz";
  if (["ea", "each", "pc", "pcs", "piece", "pieces", "nos", "no", "unit", "units"].includes(s)) return "pcs";
  return s;
}

function convertToBaseUom(qty: number, selectedUom?: string | null, baseUomStr?: string | null): number {
  if (!baseUomStr || !selectedUom) return qty;
  const primary = normalizeUom(baseUomStr.split(",")[0]);
  const selected = normalizeUom(selectedUom);
  if (!primary || !selected || primary === selected) return qty;

  if (primary === "kg" && selected === "g") return qty / 1000;
  if (primary === "kg" && selected === "t") return qty * 1000;
  if (primary === "g" && selected === "kg") return qty * 1000;
  if (primary === "g" && selected === "t") return qty * 1_000_000;
  if (primary === "t" && selected === "kg") return qty / 1000;
  if (primary === "t" && selected === "g") return qty / 1_000_000;

  if (primary === "l" && selected === "ml") return qty / 1000;
  if (primary === "ml" && selected === "l") return qty * 1000;

  if (primary === "m" && selected === "cm") return qty / 100;
  if (primary === "m" && selected === "mm") return qty / 1000;
  if (primary === "cm" && selected === "m") return qty * 100;
  if (primary === "mm" && selected === "m") return qty * 1000;

  if (primary === "pcs" && selected === "dz") return qty * 12;
  if (primary === "dz" && selected === "pcs") return qty / 12;

  return qty;
}

interface AuditContext {
  userId?: string | null;
  adminId?: bigint | null;
}

function resolveActorId(ctx?: AuditContext): string | null {
  if (ctx?.userId) return ctx.userId;
  if (ctx?.adminId) return `admin_${ctx.adminId}`;
  return null;
}

async function resolveUserNamesMap(actorIds: (string | null | undefined)[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const uniqueIds = Array.from(new Set(actorIds.filter((x): x is string => Boolean(x))));
  if (uniqueIds.length === 0) return map;

  const adminIds = uniqueIds
    .filter((id) => id.startsWith("admin_"))
    .map((id) => {
      try {
        return BigInt(id.replace("admin_", ""));
      } catch {
        return null;
      }
    })
    .filter((x): x is bigint => x !== null);

  const userIds = uniqueIds.filter((id) => !id.startsWith("admin_"));

  const [admins, users] = await Promise.all([
    adminIds.length > 0
      ? prisma.admin.findMany({ where: { id: { in: adminIds } }, select: { id: true, fullName: true, username: true } })
      : Promise.resolve([]),
    userIds.length > 0
      ? prisma.user.findMany({ where: { userId: { in: userIds } }, select: { userId: true, username: true } })
      : Promise.resolve([]),
  ]);

  admins.forEach((a) => map.set(`admin_${a.id}`, a.fullName || a.username || "Admin"));
  users.forEach((u) => map.set(u.userId, u.username || "User"));
  return map;
}

function serializeJournal(j: any) {
  if (!j) return null;
  return {
    ...j,
    items: (j.items || []).map((it: any) => ({
      ...it,
      productItemId: it.productItemId ? String(it.productItemId) : null,
      salesProductId: it.salesProductId ? String(it.salesProductId) : null,
      quantity: Number(it.quantity || 0),
      rate: Number(it.rate || 0),
      amount: Number(it.amount || 0),
      product: it.product
        ? { ...it.product, id: String(it.product.id) }
        : null,
      salesProduct: it.salesProduct
        ? { ...it.salesProduct, id: String(it.salesProduct.id) }
        : null,
    })),
  };
}

class StockJournalService {
  async getNextNumber(companyId: string): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `SJ-${year}-`;
    const latest = await prisma.stockJournal.findFirst({
      where: { companyId, journalNo: { startsWith: prefix } },
      orderBy: { journalNo: "desc" },
      select: { journalNo: true },
    });
    if (!latest?.journalNo) return `${prefix}0001`;
    const match = latest.journalNo.match(/(\d+)$/);
    const nextNum = match ? parseInt(match[1], 10) + 1 : 1;
    return `${prefix}${String(nextNum).padStart(4, "0")}`;
  }

  private async applyStockEffects(
    tx: any,
    items: any[],
    journalNo: string,
    journalDate: Date,
    actorId: string | null,
    reverse = false
  ) {
    const now = new Date();
    const effectiveTxnDate =
      journalDate.toISOString().split("T")[0] === now.toISOString().split("T")[0]
        ? now
        : journalDate;
    for (const item of items) {
      const rawQty = Number(item.quantity || 0);
      if (rawQty <= 0) continue;

      // SOURCE removes stock (-), DESTINATION adds stock (+); reverse flips the sign
      const isOut = reverse ? item.side === "DESTINATION" : item.side === "SOURCE";
      const txnType = reverse
        ? isOut
          ? "SJ_REVERSAL_OUT"
          : "SJ_REVERSAL_IN"
        : isOut
          ? "SJ_OUT"
          : "SJ_IN";

      if (item.itemType === "RAW_MATERIAL" && item.rawMaterialId) {
        const rm = await tx.rawMaterial.findUnique({
          where: { rawMaterialId: item.rawMaterialId },
          select: { rawMaterialId: true, materialName: true, baseUom: true, onHandQty: true },
        });
        if (!rm) throw new ApiError(404, `Raw material ${item.rawMaterialId} not found`);

        const qty = Math.round(convertToBaseUom(rawQty, item.uom, rm.baseUom) * 1000000) / 1000000;
        const delta = isOut ? -qty : qty;
        const nextQty = Math.round((Number(rm.onHandQty || 0) + delta) * 1000000) / 1000000;
        if (nextQty < 0 && !reverse) {
          const primaryUom = String(rm.baseUom || "").split(",")[0].trim();
          throw new ApiError(
            400,
            `Insufficient stock for ${rm.materialName} (Available: ${Number(rm.onHandQty || 0)} ${primaryUom}, Required: ${qty} ${primaryUom})`
          );
        }

        await tx.rawMaterial.update({
          where: { rawMaterialId: item.rawMaterialId },
          data: { onHandQty: nextQty, lastMovementAt: new Date() },
        });

        await tx.rawMaterialTransaction.create({
          data: {
            storeId: item.storeId,
            rawMaterialId: item.rawMaterialId,
            txnType,
            qty,
            txnDateTime: effectiveTxnDate,
            remarks: `Stock Journal ${journalNo}${item.remarks ? ` - ${item.remarks}` : ""}`,
          },
        });
      } else if (item.itemType === "FINISHED_GOOD" && item.productItemId) {
        const prodId = BigInt(item.productItemId);
        const [existing, product] = await Promise.all([
          tx.finishedGoodsStock.findUnique({
            where: { storeId_productItemId: { storeId: item.storeId, productItemId: prodId } },
          }),
          tx.product.findUnique({
            where: { id: prodId },
            select: { uom: { select: { uomCode: true } } },
          }),
        ]);
        const qty = Math.round(convertToBaseUom(rawQty, item.uom, product?.uom?.uomCode || "PCS") * 1000000) / 1000000;
        const delta = isOut ? -qty : qty;
        const currQty = Number(existing?.onHandQty || 0);
        const nextQty = Math.round((currQty + delta) * 1000000) / 1000000;

        if (nextQty < 0 && !reverse) {
          throw new ApiError(
            400,
            `Insufficient Finished Goods stock in store ${item.storeId} (Available: ${currQty}, Required: ${qty})`
          );
        }

        await tx.finishedGoodsStock.upsert({
          where: { storeId_productItemId: { storeId: item.storeId, productItemId: prodId } },
          update: { onHandQty: nextQty },
          create: { storeId: item.storeId, productItemId: prodId, onHandQty: Math.max(0, nextQty) },
        });

        await tx.finishedGoodsTransaction.create({
          data: {
            storeId: item.storeId,
            productItemId: prodId,
            txnType,
            qty,
            txnDateTime: effectiveTxnDate,
            relatedDocNo: journalNo,
            remarks: `Stock Journal ${journalNo}${item.remarks ? ` - ${item.remarks}` : ""}`,
            createdBy: actorId,
          },
        });
      } else if (item.itemType === "SALES_PRODUCT" && item.salesProductId) {
        const spId = BigInt(item.salesProductId);
        const qty = rawQty;
        const delta = isOut ? -qty : qty;
        const existing = await tx.salesProductStock.findUnique({
          where: { storeId_salesProductId: { storeId: item.storeId, salesProductId: spId } },
        });
        const currQty = Number(existing?.onHandQty || 0);
        const nextQty = currQty + delta;

        if (nextQty < 0 && !reverse) {
          throw new ApiError(
            400,
            `Insufficient Sales Product stock in store ${item.storeId} (Available: ${currQty}, Required: ${qty})`
          );
        }

        await tx.salesProductStock.upsert({
          where: { storeId_salesProductId: { storeId: item.storeId, salesProductId: spId } },
          update: { onHandQty: nextQty },
          create: { storeId: item.storeId, salesProductId: spId, onHandQty: Math.max(0, nextQty) },
        });
      }
    }
  }

  async getAll(
    companyId: string,
    query: {
      page?: number;
      pageSize?: number;
      search?: string;
      journalType?: string;
      status?: string;
      startDate?: string;
      endDate?: string;
    }
  ) {
    const page = Math.max(1, query.page || 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize || 20));
    const where: any = { companyId };

    if (query.journalType && query.journalType !== "all") {
      where.journalType = query.journalType;
    }
    if (query.status && query.status !== "all") {
      where.status = query.status;
    }
    if (query.startDate || query.endDate) {
      where.journalDate = {};
      if (query.startDate) where.journalDate.gte = new Date(`${query.startDate}T00:00:00.000Z`);
      if (query.endDate) where.journalDate.lte = new Date(`${query.endDate}T23:59:59.999Z`);
    }
    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { journalNo: { contains: term, mode: "insensitive" } },
        { narration: { contains: term, mode: "insensitive" } },
      ];
    }

    const [total, rows] = await Promise.all([
      prisma.stockJournal.count({ where }),
      prisma.stockJournal.findMany({
        where,
        include: {
          items: {
            include: {
              store: { select: { storeId: true, storeName: true } },
              rawMaterial: { select: { rawMaterialId: true, materialName: true, baseUom: true } },
              product: { select: { id: true, productCode: true, productName: true, uom: { select: { uomCode: true } } } },
              salesProduct: { select: { id: true, salesProductCode: true, salesProductName: true } },
            },
          },
        },
        orderBy: [{ journalDate: "desc" }, { createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      data: rows.map(serializeJournal),
      pagination: {
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  }

  async getById(id: string, companyId: string) {
    const row = await prisma.stockJournal.findFirst({
      where: { id, companyId },
      include: {
        items: {
          include: {
            store: { select: { storeId: true, storeName: true } },
            rawMaterial: { select: { rawMaterialId: true, materialName: true, baseUom: true } },
            product: { select: { id: true, productCode: true, productName: true } },
            salesProduct: { select: { id: true, salesProductCode: true, salesProductName: true } },
          },
        },
      },
    });
    if (!row) throw new ApiError(404, "Stock Journal not found");

    const history = Array.isArray(row.editHistory) ? (row.editHistory as any[]) : [];
    const actorIds = [row.createdBy, row.updatedBy, ...history.map((h) => h.updatedBy)];
    const nameMap = await resolveUserNamesMap(actorIds);

    return {
      ...serializeJournal(row),
      createdByName: row.createdBy ? nameMap.get(row.createdBy) || "Unknown User" : undefined,
      editHistory: history.map((h) => ({
        ...h,
        updatedByName: h.updatedByName || (h.updatedBy ? nameMap.get(h.updatedBy) : undefined) || "Unknown User",
      })),
    };
  }

  async create(companyId: string, data: any, ctx?: AuditContext) {
    const actorId = resolveActorId(ctx);
    const nameMap = await resolveUserNamesMap([actorId]);
    const actorName = actorId ? nameMap.get(actorId) || "User" : "System";
    const now = new Date();
    const journalNo = data.journalNo?.trim() || (await this.getNextNumber(companyId));
    const journalDate = new Date(`${data.journalDate}T00:00:00.000Z`);
    await periodService.assertDateIsOpen(journalDate, companyId);

    return prisma.$transaction(async (tx) => {
      const preparedItems = (data.items || []).map((it: any) => {
        const qty = Number(it.quantity || 0);
        const rate = Number(it.rate || 0);
        return {
          side: it.side,
          itemType: it.itemType,
          rawMaterialId: it.itemType === "RAW_MATERIAL" ? it.rawMaterialId : null,
          productItemId: it.itemType === "FINISHED_GOOD" && it.productItemId ? BigInt(it.productItemId) : null,
          salesProductId: it.itemType === "SALES_PRODUCT" && it.salesProductId ? BigInt(it.salesProductId) : null,
          storeId: it.storeId,
          quantity: qty,
          rate,
          amount: Math.round(qty * rate * 100) / 100,
          uom: it.uom || null,
          batchNo: it.batchNo || null,
          remarks: it.remarks || null,
        };
      });

      const created = await tx.stockJournal.create({
        data: {
          companyId,
          journalNo,
          journalDate,
          journalType: data.journalType || "TRANSFER",
          status: data.status || "POSTED",
          narration: data.narration || null,
          createdBy: actorId,
          updatedBy: actorId,
          editHistory: [{ updatedBy: actorId, updatedByName: actorName, updatedAt: now }],
          items: { create: preparedItems },
        },
        include: { items: true },
      });

      if (created.status === "POSTED") {
        await this.applyStockEffects(tx, preparedItems, journalNo, journalDate, actorId, false);
      }

      return serializeJournal(created);
    });
  }

  async update(id: string, companyId: string, data: any, ctx?: AuditContext) {
    const existing = await prisma.stockJournal.findFirst({
      where: { id, companyId },
      include: { items: true },
    });
    if (!existing) throw new ApiError(404, "Stock Journal not found");
    await periodService.assertDateIsOpen(existing.journalDate, companyId);
    if (data.journalDate) {
      await periodService.assertDateIsOpen(new Date(`${data.journalDate}T00:00:00.000Z`), companyId);
    }
    if (existing.status !== "DRAFT") {
      throw new ApiError(400, "Only DRAFT stock journals can be edited");
    }

    const actorId = resolveActorId(ctx);
    const nameMap = await resolveUserNamesMap([actorId]);
    const actorName = actorId ? nameMap.get(actorId) || "User" : "System";
    const prevHistory = Array.isArray(existing.editHistory) ? (existing.editHistory as any[]) : [];
    const nextHistory = [
      ...prevHistory,
      { updatedBy: actorId, updatedByName: actorName, updatedAt: new Date() },
    ];

    return prisma.$transaction(async (tx) => {
      if (data.items) {
        await tx.stockJournalItem.deleteMany({ where: { stockJournalId: id } });
      }

      const preparedItems = (data.items || []).map((it: any) => {
        const qty = Number(it.quantity || 0);
        const rate = Number(it.rate || 0);
        return {
          side: it.side,
          itemType: it.itemType,
          rawMaterialId: it.itemType === "RAW_MATERIAL" ? it.rawMaterialId : null,
          productItemId: it.itemType === "FINISHED_GOOD" && it.productItemId ? BigInt(it.productItemId) : null,
          salesProductId: it.itemType === "SALES_PRODUCT" && it.salesProductId ? BigInt(it.salesProductId) : null,
          storeId: it.storeId,
          quantity: qty,
          rate,
          amount: Math.round(qty * rate * 100) / 100,
          uom: it.uom || null,
          batchNo: it.batchNo || null,
          remarks: it.remarks || null,
        };
      });

      const updated = await tx.stockJournal.update({
        where: { id },
        data: {
          journalDate: data.journalDate ? new Date(`${data.journalDate}T00:00:00.000Z`) : undefined,
          journalType: data.journalType,
          narration: data.narration !== undefined ? data.narration : undefined,
          updatedBy: actorId,
          editHistory: nextHistory,
          ...(data.items ? { items: { create: preparedItems } } : {}),
        },
        include: { items: true },
      });

      return serializeJournal(updated);
    });
  }

  async post(id: string, companyId: string, ctx?: AuditContext) {
    const existing = await prisma.stockJournal.findFirst({
      where: { id, companyId },
      include: { items: true },
    });
    if (!existing) throw new ApiError(404, "Stock Journal not found");
    await periodService.assertDateIsOpen(existing.journalDate, companyId);
    if (existing.status !== "DRAFT") {
      throw new ApiError(400, "Only DRAFT stock journals can be posted");
    }

    const actorId = resolveActorId(ctx);
    const nameMap = await resolveUserNamesMap([actorId]);
    const actorName = actorId ? nameMap.get(actorId) || "User" : "System";
    const prevHistory = Array.isArray(existing.editHistory) ? (existing.editHistory as any[]) : [];

    return prisma.$transaction(async (tx) => {
      await this.applyStockEffects(tx, existing.items, existing.journalNo, existing.journalDate, actorId, false);
      const updated = await tx.stockJournal.update({
        where: { id },
        data: {
          status: "POSTED",
          updatedBy: actorId,
          editHistory: [
            ...prevHistory,
            { updatedBy: actorId, updatedByName: actorName, updatedAt: new Date() },
          ],
        },
        include: { items: true },
      });
      return serializeJournal(updated);
    });
  }

  async cancel(id: string, companyId: string, ctx?: AuditContext) {
    const existing = await prisma.stockJournal.findFirst({
      where: { id, companyId },
      include: { items: true },
    });
    if (!existing) throw new ApiError(404, "Stock Journal not found");
    await periodService.assertDateIsOpen(existing.journalDate, companyId);
    if (existing.status === "CANCELLED") {
      throw new ApiError(400, "Stock Journal is already cancelled");
    }

    const actorId = resolveActorId(ctx);
    const nameMap = await resolveUserNamesMap([actorId]);
    const actorName = actorId ? nameMap.get(actorId) || "User" : "System";
    const prevHistory = Array.isArray(existing.editHistory) ? (existing.editHistory as any[]) : [];

    return prisma.$transaction(async (tx) => {
      if (existing.status === "POSTED") {
        await this.applyStockEffects(tx, existing.items, existing.journalNo, existing.journalDate, actorId, true);
      }
      const updated = await tx.stockJournal.update({
        where: { id },
        data: {
          status: "CANCELLED",
          updatedBy: actorId,
          editHistory: [
            ...prevHistory,
            { updatedBy: actorId, updatedByName: actorName, updatedAt: new Date() },
          ],
        },
        include: { items: true },
      });
      return serializeJournal(updated);
    });
  }

  async delete(id: string, companyId: string) {
    const existing = await prisma.stockJournal.findFirst({
      where: { id, companyId },
      include: { items: true },
    });
    if (!existing) throw new ApiError(404, "Stock Journal not found");
    await periodService.assertDateIsOpen(existing.journalDate, companyId);

    return prisma.$transaction(async (tx) => {
      if (existing.status === "POSTED") {
        await this.applyStockEffects(tx, existing.items, existing.journalNo, existing.journalDate, null, true);
      }
      await tx.stockJournal.delete({ where: { id } });
      return { id };
    });
  }
}

export default new StockJournalService();
