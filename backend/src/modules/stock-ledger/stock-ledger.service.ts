import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";

function isOutwardTxn(txnType: string, rawQty: number): boolean {
  if (rawQty < 0) return true;
  const t = String(txnType || "").toUpperCase();
  if (
    t === "SALES_RETURN" ||
    t.includes("SALES_RETURN") ||
    t.includes("REVERSAL_IN") ||
    t === "SJ_IN" ||
    t === "RECEIPT" ||
    t === "WASTAGE_RECEIPT" ||
    t.endsWith("_RECEIPT") ||
    t === "RETURN" ||
    t.includes("PRODUCTION_IN") ||
    t.includes("PURCHASE_IN") ||
    t.includes("ADJUSTMENT_IN")
  ) {
    return false;
  }
  if (t.includes("REVERSAL_OUT") || t === "SJ_OUT" || t.includes("PURCHASE_RETURN")) return true;
  return (
    t.includes("OUT") ||
    t.includes("ISSUE") ||
    t.includes("DISPATCH") ||
    t.includes("CONSUME") ||
    t.includes("DECREASE") ||
    t.includes("REDUCE") ||
    t.includes("SALE") ||
    t.includes("SCRAP") ||
    t.includes("WASTAGE")
  );
}

function primaryUom(uom?: string | null, fallback = "KG"): string {
  const first = String(uom || "").split(",")[0].trim();
  return first || fallback;
}

function extractRefDocFromRemarks(remarks?: string | null): string {
  if (!remarks) return "";
  const match = remarks.match(/\b((?:GRN|PRT|SRT|ADJ|SJ|INV|PO|DC)-\d{2,6}(?:-\d{2,6})?)\b/i);
  return match ? match[1].toUpperCase() : "";
}

class StockLedgerService {
  async getLedger(params: {
    itemType: "ALL" | "RAW_MATERIAL" | "FINISHED_GOOD";
    itemId?: string;
    storeId?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const { itemType, itemId, storeId, startDate, endDate } = params;
    const isAllItems = !itemId || itemId === "all";

    const start = startDate ? new Date(`${startDate}T00:00:00.000Z`) : null;
    const end = endDate ? new Date(`${endDate}T23:59:59.999Z`) : null;

    // Single-item mode
    if (!isAllItems && itemType !== "ALL") {
      return this.getSingleItemLedger({ itemType, itemId: itemId!, storeId, start, end });
    }

    // All-items (or specific itemType with all items) mode
    const includeRm = itemType === "ALL" || itemType === "RAW_MATERIAL";
    const includeFg = itemType === "ALL" || itemType === "FINISHED_GOOD";

    const [rms, rmTxns, fgStocks, fgTxns] = await Promise.all([
      includeRm
        ? prisma.rawMaterial.findMany({
            select: { rawMaterialId: true, materialName: true, baseUom: true, onHandQty: true },
          })
        : Promise.resolve([]),
      includeRm
        ? prisma.rawMaterialTransaction.findMany({
            where: {
              ...(storeId && storeId !== "all" ? { storeId } : {}),
              ...(start ? { txnDateTime: { gte: start } } : {}),
            },
            include: {
              store: { select: { storeId: true, storeName: true } },
              rawMaterial: { select: { rawMaterialId: true, materialName: true, baseUom: true } },
            },
            orderBy: [{ txnDateTime: "asc" }, { rmTxnId: "asc" }],
          })
        : Promise.resolve([]),
      includeFg
        ? prisma.finishedGoodsStock.findMany({
            where: storeId && storeId !== "all" ? { storeId } : {},
          })
        : Promise.resolve([]),
      includeFg
        ? prisma.finishedGoodsTransaction.findMany({
            where: {
              ...(storeId && storeId !== "all" ? { storeId } : {}),
              ...(start ? { txnDateTime: { gte: start } } : {}),
            },
            include: {
              store: { select: { storeId: true, storeName: true } },
              product: {
                select: {
                  id: true,
                  productCode: true,
                  productName: true,
                  uom: { select: { uomCode: true } },
                },
              },
            },
            orderBy: [{ txnDateTime: "asc" }, { fgTxnId: "asc" }],
          })
        : Promise.resolve([]),
    ]);

    const currentStockByKey = new Map<string, number>();
    for (const r of rms) {
      currentStockByKey.set(`RM:${r.rawMaterialId}`, Number(r.onHandQty || 0));
    }
    for (const f of fgStocks) {
      const k = `FG:${String(f.productItemId)}`;
      currentStockByKey.set(k, (currentStockByKey.get(k) || 0) + Number(f.onHandQty || 0));
    }

    const combinedTxns = [
      ...rmTxns.map((t) => ({
        id: `RM-${t.rmTxnId}`,
        itemKey: `RM:${t.rawMaterialId}`,
        itemType: "RAW_MATERIAL" as const,
        itemCode: t.rawMaterialId,
        itemName: t.rawMaterial?.materialName || t.rawMaterialId,
        uom: primaryUom(t.rawMaterial?.baseUom, "KG"),
        txnDateTime: t.txnDateTime,
        createdAt: t.createdAt,
        storeId: t.storeId,
        storeName: t.store?.storeName || t.storeId,
        txnType: t.txnType,
        qty: Number(t.qty || 0),
        refDoc: t.productionOrderId || extractRefDocFromRemarks(t.remarks),
        remarks: t.remarks || "",
      })),
      ...fgTxns.map((t) => ({
        id: `FG-${t.fgTxnId}`,
        itemKey: `FG:${String(t.productItemId)}`,
        itemType: "FINISHED_GOOD" as const,
        itemCode: t.product?.productCode || String(t.productItemId),
        itemName: t.product?.productName || String(t.productItemId),
        uom: primaryUom(t.product?.uom?.uomCode, "PCS"),
        txnDateTime: t.txnDateTime,
        createdAt: t.createdAt,
        storeId: t.storeId,
        storeName: t.store?.storeName || t.storeId,
        txnType: t.txnType,
        qty: Number(t.qty || 0),
        refDoc: t.relatedDocNo || t.productionOrderId || t.invoiceId || t.deliveryChallanId || "",
        remarks: t.remarks || "",
      })),
    ].sort((a, b) => {
      const timeDiff = new Date(a.txnDateTime).getTime() - new Date(b.txnDateTime).getTime();
      if (timeDiff !== 0) return timeDiff;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    const netFromStartByKey = new Map<string, number>();
    for (const t of combinedTxns) {
      const absQty = Math.abs(t.qty);
      const out = isOutwardTxn(t.txnType, t.qty);
      netFromStartByKey.set(
        t.itemKey,
        (netFromStartByKey.get(t.itemKey) || 0) + (out ? -absQty : absQty)
      );
    }

    const runningByKey = new Map<string, number>();
    let totalOpening = 0;
    for (const [k, curr] of currentStockByKey.entries()) {
      const op = Math.round((curr - (netFromStartByKey.get(k) || 0)) * 1000) / 1000;
      runningByKey.set(k, op);
      totalOpening = Math.round((totalOpening + op) * 1000) / 1000;
    }

    const filtered = end ? combinedTxns.filter((t) => t.txnDateTime <= end) : combinedTxns;
    let totalInward = 0;
    let totalOutward = 0;

    const entries = filtered.map((t) => {
      const absQty = Math.abs(t.qty);
      const out = isOutwardTxn(t.txnType, t.qty);
      const inward = out ? 0 : absQty;
      const outward = out ? absQty : 0;

      totalInward = Math.round((totalInward + inward) * 1000) / 1000;
      totalOutward = Math.round((totalOutward + outward) * 1000) / 1000;

      const prevBal = runningByKey.get(t.itemKey) || 0;
      const nextBal = Math.round((prevBal + inward - outward) * 1000) / 1000;
      runningByKey.set(t.itemKey, nextBal);

      return {
        id: t.id,
        itemCode: t.itemCode,
        itemName: t.itemName,
        uom: t.uom,
        txnDateTime: t.txnDateTime,
        storeId: t.storeId,
        storeName: t.storeName,
        txnType: t.txnType,
        refDoc: t.refDoc,
        remarks: t.remarks,
        inward,
        outward,
        balance: nextBal,
      };
    });

    const closingStock = Math.round((totalOpening + totalInward - totalOutward) * 1000) / 1000;

    entries.reverse();

    return {
      item: {
        id: "all",
        code: "ALL",
        name:
          itemType === "RAW_MATERIAL"
            ? "All Raw Materials"
            : itemType === "FINISHED_GOOD"
              ? "All Finished Goods"
              : "All Items",
        uom: "",
        currentStock: closingStock,
      },
      openingStock: totalOpening,
      totalInward,
      totalOutward,
      closingStock,
      entries,
    };
  }

  private async getSingleItemLedger(params: {
    itemType: "RAW_MATERIAL" | "FINISHED_GOOD";
    itemId: string;
    storeId?: string;
    start: Date | null;
    end: Date | null;
  }) {
    const { itemType, itemId, storeId, start, end } = params;

    let itemMeta: { id: string; code: string; name: string; uom: string; currentStock: number };
    let rawTxns: Array<{
      id: string;
      txnDateTime: Date;
      storeId: string;
      storeName: string;
      txnType: string;
      qty: number;
      refDoc: string;
      remarks: string;
    }> = [];

    if (itemType === "RAW_MATERIAL") {
      const rm = await prisma.rawMaterial.findUnique({
        where: { rawMaterialId: itemId },
        select: { rawMaterialId: true, materialName: true, baseUom: true, onHandQty: true },
      });
      if (!rm) throw new ApiError(404, "Raw material not found");

      itemMeta = {
        id: rm.rawMaterialId,
        code: rm.rawMaterialId,
        name: rm.materialName,
        uom: primaryUom(rm.baseUom, "KG"),
        currentStock: Number(rm.onHandQty || 0),
      };

      const where: any = { rawMaterialId: itemId };
      if (storeId && storeId !== "all") where.storeId = storeId;
      if (start) where.txnDateTime = { gte: start };

      const txns = await prisma.rawMaterialTransaction.findMany({
        where,
        include: { store: { select: { storeId: true, storeName: true } } },
        orderBy: [{ txnDateTime: "asc" }, { rmTxnId: "asc" }],
      });

      rawTxns = txns.map((t) => ({
        id: String(t.rmTxnId),
        txnDateTime: t.txnDateTime,
        storeId: t.storeId,
        storeName: t.store?.storeName || t.storeId,
        txnType: t.txnType,
        qty: Number(t.qty || 0),
        refDoc: t.productionOrderId || extractRefDocFromRemarks(t.remarks),
        remarks: t.remarks || "",
      }));
    } else {
      const prodId = BigInt(itemId);
      const prod = await prisma.product.findUnique({
        where: { id: prodId },
        include: { uom: { select: { uomCode: true } } },
      });
      if (!prod) throw new ApiError(404, "Finished Good product not found");

      const fgWhere: any = { productItemId: prodId };
      if (storeId && storeId !== "all") fgWhere.storeId = storeId;

      const stocks = await prisma.finishedGoodsStock.findMany({ where: fgWhere });
      const currentStock = stocks.reduce((s, r) => s + Number(r.onHandQty || 0), 0);

      itemMeta = {
        id: String(prod.id),
        code: prod.productCode,
        name: prod.productName,
        uom: prod.uom?.uomCode || "PCS",
        currentStock,
      };

      const where: any = { productItemId: prodId };
      if (storeId && storeId !== "all") where.storeId = storeId;
      if (start) where.txnDateTime = { gte: start };

      const txns = await prisma.finishedGoodsTransaction.findMany({
        where,
        include: { store: { select: { storeId: true, storeName: true } } },
        orderBy: [{ txnDateTime: "asc" }, { fgTxnId: "asc" }],
      });

      rawTxns = txns.map((t) => ({
        id: String(t.fgTxnId),
        txnDateTime: t.txnDateTime,
        storeId: t.storeId,
        storeName: t.store?.storeName || t.storeId,
        txnType: t.txnType,
        qty: Number(t.qty || 0),
        refDoc: t.relatedDocNo || t.productionOrderId || t.invoiceId || t.deliveryChallanId || "",
        remarks: t.remarks || "",
      }));
    }

    let netFromStartToNow = 0;
    for (const t of rawTxns) {
      const absQty = Math.abs(t.qty);
      const out = isOutwardTxn(t.txnType, t.qty);
      netFromStartToNow += out ? -absQty : absQty;
    }
    const openingStock = Math.round((itemMeta.currentStock - netFromStartToNow) * 1000) / 1000;

    const filtered = end ? rawTxns.filter((t) => t.txnDateTime <= end) : rawTxns;

    let runningBalance = openingStock;
    let totalInward = 0;
    let totalOutward = 0;

    const entries = filtered.map((t) => {
      const absQty = Math.abs(t.qty);
      const out = isOutwardTxn(t.txnType, t.qty);
      const inward = out ? 0 : absQty;
      const outward = out ? absQty : 0;

      totalInward = Math.round((totalInward + inward) * 1000) / 1000;
      totalOutward = Math.round((totalOutward + outward) * 1000) / 1000;
      runningBalance = Math.round((runningBalance + inward - outward) * 1000) / 1000;

      return {
        id: t.id,
        itemCode: itemMeta.code,
        itemName: itemMeta.name,
        uom: itemMeta.uom,
        txnDateTime: t.txnDateTime,
        storeId: t.storeId,
        storeName: t.storeName,
        txnType: t.txnType,
        refDoc: t.refDoc,
        remarks: t.remarks,
        inward,
        outward,
        balance: runningBalance,
      };
    });

    entries.reverse();

    return {
      item: itemMeta,
      openingStock,
      totalInward,
      totalOutward,
      closingStock: runningBalance,
      entries,
    };
  }
}

export default new StockLedgerService();
