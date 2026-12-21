import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { getIO } from "../../socket/socket";
import Decimal from "decimal.js";
import { logAudit } from "../../utils/auditLog.util";
import { periodService } from "../accounts/period.service";

export class StockAdjustmentService {
  static async getNextAdjustmentNumber(): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `ADJ-${year}-`;

    const last = await prisma.stockAdjustment.findFirst({
      where: { adjustmentNumber: { startsWith: prefix } },
      orderBy: { adjustmentNumber: "desc" },
      select: { adjustmentNumber: true },
    });

    let seq = 1;
    if (last?.adjustmentNumber) {
      const parts = last.adjustmentNumber.split("-");
      seq = (parseInt(parts[parts.length - 1]) || 0) + 1;
    }
    return `${prefix}${String(seq).padStart(4, "0")}`;
  }
  static async createStockAdjustment(data: any, userId: string) {
    const { items, adjustmentDate, adjustmentType, productionOrderId, ...adjustmentData } = data;
    await periodService.assertDateIsOpen(
      adjustmentDate ? new Date(adjustmentDate) : new Date()
    );

    // Prevent duplicate PMI for same PO
    if (adjustmentType === "PRODUCTION_MATERIAL_ISSUE" && productionOrderId) {
      const existing = await prisma.stockAdjustment.findFirst({
        where: {
          adjustmentType: "PRODUCTION_MATERIAL_ISSUE",
          productionOrderId,
          status: { not: "REJECTED" },
        },
      });
      if (existing) {
        throw new ApiError(
          400,
          `A Material Issue already exists for Production Order ${productionOrderId} (${existing.adjustmentNumber}). Duplicate issue is not allowed.`
        );
      }
    }

    const targetStatus = adjustmentData.status || "DRAFT";
    const created = await prisma.stockAdjustment.create({
      data: {
        ...adjustmentData,
        status: "DRAFT",
        adjustmentDate: adjustmentDate ? new Date(adjustmentDate) : new Date(),
        adjustmentType: adjustmentType || "STOCK_INCREASE",
        productionOrderId: productionOrderId || null,
        createdBy: userId,
        updatedBy: userId,
        items: {
          create: items.map((item: any) => ({
            itemType: item.itemType,
            rawMaterialId: item.rawMaterialId,
            productItemId: item.productItemId ? BigInt(item.productItemId) : null,
            storeId: item.storeId,
            currentQty: item.currentQty,
            adjustedQty: item.adjustedQty,
            difference: item.difference,
            remarks: item.remarks,
          })),
        },
      },
      include: {
        items: true,
      },
    });

    if (targetStatus === "APPROVED") {
      await this.approveStockAdjustment(created.id, "APPROVED", "Auto-approved on creation", userId);
    }

    await logAudit("Stock Adjustment", created.adjustmentNumber, "CREATE", userId, created.reason || "Stock Adjustment");
    return await this.getStockAdjustmentById(created.id);
  }

  static async getStockAdjustments(filters: any) {
    const { status, search, page = 1, limit = 10, adjustmentType, productionOrderId, dateFrom, dateTo, source } = filters;
    const skip = (Number(page) - 1) * Number(limit);

    const andConditions: any[] = [];
    if (status) andConditions.push({ status });
    if (adjustmentType) andConditions.push({ adjustmentType });
    if (productionOrderId) andConditions.push({ productionOrderId: { contains: productionOrderId, mode: "insensitive" } });
    if (dateFrom || dateTo) {
      const dateCond: any = {};
      if (dateFrom) dateCond.gte = new Date(dateFrom.includes("T") ? dateFrom : `${dateFrom}T00:00:00.000Z`);
      if (dateTo) dateCond.lte = new Date(dateTo.includes("T") ? dateTo : `${dateTo}T23:59:59.999Z`);
      andConditions.push({ adjustmentDate: dateCond });
    }
    if (search) {
      andConditions.push({
        OR: [
          { adjustmentNumber: { contains: search, mode: "insensitive" } },
          { reason: { contains: search, mode: "insensitive" } },
          { productionOrderId: { contains: search, mode: "insensitive" } },
          { sourceDocument: { contains: search, mode: "insensitive" } },
          { sourceDocId: { contains: search, mode: "insensitive" } },
        ],
      });
    }
    if (source) {
      const s = String(source).toUpperCase();
      if (s === "PRODUCTION") {
        andConditions.push({
          OR: [
            { productionOrderId: { not: null } },
            { sourceDocument: { contains: "prod", mode: "insensitive" } },
            { sourceDocument: { contains: "pmi", mode: "insensitive" } },
            { adjustmentType: { in: ["PRODUCTION_MATERIAL_ISSUE", "PRODUCTION_MATERIAL_RETURN"] } },
          ],
        });
      } else if (s === "PURCHASE") {
        andConditions.push({
          OR: [
            { sourceDocument: { contains: "purchase", mode: "insensitive" } },
            { sourceDocument: { contains: "grn", mode: "insensitive" } },
            { sourceDocument: { contains: "po", mode: "insensitive" } },
            { sourceDocument: { contains: "bill", mode: "insensitive" } },
            { sourceDocument: { contains: "invoice", mode: "insensitive" } },
          ],
        });
      } else if (s === "SALES") {
        andConditions.push({
          OR: [
            { sourceDocument: { contains: "sales", mode: "insensitive" } },
            { sourceDocument: { contains: "so", mode: "insensitive" } },
            { sourceDocument: { contains: "dispatch", mode: "insensitive" } },
            { sourceDocument: { contains: "return", mode: "insensitive" } },
          ],
        });
      } else if (s === "MANUAL") {
        andConditions.push({
          AND: [
            { productionOrderId: null },
            {
              OR: [
                { sourceDocument: null },
                { sourceDocument: "" },
                { sourceDocument: { contains: "manual", mode: "insensitive" } },
              ],
            },
          ],
        });
      } else {
        andConditions.push({
          sourceDocument: { contains: source, mode: "insensitive" },
        });
      }
    }

    const where: any = andConditions.length > 0 ? { AND: andConditions } : {};

    const [data, total] = await Promise.all([
      prisma.stockAdjustment.findMany({
        where,
        skip,
        take: Number(limit),
        orderBy: { createdAt: "desc" },
        include: {
          productionOrder: {
            select: {
              productionOrderId: true,
              productItem: { select: { productName: true, productCode: true } },
            },
          },
          items: {
            select: {
              id: true,
              itemType: true,
              rawMaterialId: true,
              productItemId: true,
              currentQty: true,
              adjustedQty: true,
              difference: true,
              storeId: true,
              remarks: true,
              rawMaterial: { select: { rawMaterialId: true, materialName: true, baseUom: true } },
              store: { select: { storeId: true, storeName: true } },
              product: {
                select: {
                  id: true,
                  productName: true,
                  productCode: true,
                  uom: { select: { uomCode: true, uomName: true } },
                  category: { select: { name: true } },
                },
              },
            },
          },
        },
      }),
      prisma.stockAdjustment.count({ where }),
    ]);

    // Attach createdBy user names
    const userIds = [...new Set(data.map((d) => d.createdBy).filter(Boolean) as string[])];
    const users = userIds.length > 0
      ? await prisma.user.findMany({
          where: { OR: [{ userId: { in: userIds } }, { username: { in: userIds } }] },
          select: { userId: true, username: true, fullName: true },
        })
      : [];

    const admins = userIds.length > 0
      ? await prisma.admin.findMany({
          where: { username: { in: userIds } },
          select: { username: true, fullName: true },
        })
      : [];

    const empIds = userIds
      .map((id) => {
        try {
          return BigInt(id);
        } catch (e) {
          return null;
        }
      })
      .filter((id): id is bigint => id !== null);

    const employees = userIds.length > 0
      ? await prisma.employee.findMany({
          where: { OR: [{ id: { in: empIds } }, { empCode: { in: userIds } }] },
          select: { id: true, empCode: true, fullName: true },
        })
      : [];

    const nameMap = new Map<string, string>();
    users.forEach((u) => {
      if (u.userId) nameMap.set(u.userId, u.fullName);
      if (u.username) nameMap.set(u.username, u.fullName);
    });
    admins.forEach((a) => {
      if (a.username) nameMap.set(a.username, a.fullName);
    });
    employees.forEach((e) => {
      nameMap.set(String(e.id), e.fullName || "");
      if (e.empCode) nameMap.set(e.empCode, e.fullName || "");
    });

    const enriched = data.map((d) => ({
      ...d,
      createdByUser: d.createdBy && nameMap.has(d.createdBy) ? { fullName: nameMap.get(d.createdBy) } : null,
    }));

    return {
      data: enriched,
      meta: {
        total,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(total / Number(limit)),
      },
    };
  }

  static async getStockAdjustmentById(id: bigint | number | string) {
    const adjustment = await prisma.stockAdjustment.findUnique({
      where: { id: BigInt(id) },
      include: {
        productionOrder: {
          select: {
            productionOrderId: true,
            orderDate: true,
            dueDate: true,
            targetQty: true,
            uom: true,
            status: true,
            machineMachineId: true,
            draftRawMaterials: true,
            productItem: { select: { productName: true, productCode: true } },
            Machine: { select: { machineId: true, machineName: true } },
          },
        },
        items: {
          include: {
            rawMaterial: true,
            product: {
              include: {
                uom: true,
              },
            },
            store: true,
          },
        },
      },
    });

    if (!adjustment) {
      throw new ApiError(404, "Stock Adjustment not found");
    }

    // Attach createdBy user name
    if (adjustment.createdBy) {
      const user = await prisma.user.findFirst({
        where: { OR: [{ userId: adjustment.createdBy }, { username: adjustment.createdBy }] },
        select: { fullName: true },
      });
      if (user?.fullName) {
        (adjustment as any).createdByUser = { fullName: user.fullName };
      } else {
        const admin = await prisma.admin.findFirst({
          where: { username: adjustment.createdBy },
          select: { fullName: true },
        });
        if (admin?.fullName) {
          (adjustment as any).createdByUser = { fullName: admin.fullName };
        } else {
          let emp = null;
          try {
            const empId = BigInt(adjustment.createdBy);
            emp = await prisma.employee.findFirst({
              where: { OR: [{ id: empId }, { empCode: adjustment.createdBy }] },
              select: { fullName: true },
            });
          } catch (e) {
            emp = await prisma.employee.findFirst({
              where: { empCode: adjustment.createdBy },
              select: { fullName: true },
            });
          }
          (adjustment as any).createdByUser = emp?.fullName ? { fullName: emp.fullName } : null;
        }
      }
    } else {
      (adjustment as any).createdByUser = null;
    }

    return adjustment;
  }

  static async updateStockAdjustment(id: bigint | number | string, data: any, userId: string) {
    const { items, adjustmentDate, ...adjustmentData } = data;
    const existing = await this.getStockAdjustmentById(id);

    await periodService.assertDateIsOpen(existing.adjustmentDate);
    if (adjustmentDate) {
      await periodService.assertDateIsOpen(new Date(adjustmentDate));
    }

    if (existing.status !== "DRAFT") {
      throw new ApiError(400, "Only DRAFT stock adjustments can be updated");
    }

    // Prevent editing PMI after production started
    if (existing.adjustmentType === "PRODUCTION_MATERIAL_ISSUE" && existing.productionOrderId) {
      const po = await prisma.productionOrder.findUnique({
        where: { productionOrderId: existing.productionOrderId },
        select: { status: true },
      });
      if (po && ["IN_PROGRESS", "COMPLETED"].includes(po.status)) {
        throw new ApiError(400, "Production Material Issue cannot be edited after Production has started.");
      }
    }

    return prisma.$transaction(async (tx) => {
      await tx.stockAdjustment.update({
        where: { id: BigInt(id) },
        data: {
          ...adjustmentData,
          ...(adjustmentDate && { adjustmentDate: new Date(adjustmentDate) }),
          updatedBy: userId,
        },
      });

      if (items && items.length > 0) {
        await tx.stockAdjustmentItem.deleteMany({
          where: { stockAdjustmentId: BigInt(id) },
        });

        await tx.stockAdjustmentItem.createMany({
          data: items.map((item: any) => ({
            stockAdjustmentId: BigInt(id),
            itemType: item.itemType,
            rawMaterialId: item.rawMaterialId,
            productItemId: item.productItemId ? BigInt(item.productItemId) : null,
            storeId: item.storeId,
            currentQty: item.currentQty,
            adjustedQty: item.adjustedQty,
            difference: item.difference,
            remarks: item.remarks,
          })),
        });
      }
    });

    const updated = await this.getStockAdjustmentById(id);
    await logAudit("Stock Adjustment", updated.adjustmentNumber, "UPDATE", userId, updated.reason || "Stock Adjustment");
    return updated;
  }

  static async approveStockAdjustment(id: bigint | number | string, status: string, reason: string | undefined, userId: string) {
    const existing = await this.getStockAdjustmentById(id);

    if (existing.status === "APPROVED") {
      throw new ApiError(400, "Stock Adjustment is already approved");
    }

    if (status !== "APPROVED" && status !== "REJECTED") {
      return prisma.stockAdjustment.update({
        where: { id: BigInt(id) },
        data: { status: status as any, reason: reason || existing.reason, updatedBy: userId },
      });
    }

    if (status === "REJECTED") {
      return prisma.stockAdjustment.update({
        where: { id: BigInt(id) },
        data: { status: "REJECTED", reason: reason || existing.reason, updatedBy: userId },
      });
    }

    // Process Approval
    return prisma.$transaction(async (tx) => {
      for (const item of existing.items) {
        if (item.difference.toNumber() === 0) continue;

        if (item.itemType === "RAW_MATERIAL" && item.rawMaterialId) {
          // Update RM Stock
          const rm = await tx.rawMaterial.findUnique({ where: { rawMaterialId: item.rawMaterialId } });
          if (!rm) throw new ApiError(404, `Raw Material ${item.rawMaterialId} not found`);

          const updatedReservedQty = existing.adjustmentType === "PRODUCTION_MATERIAL_ISSUE"
            ? Math.max(0, Number(rm.reservedQty) - Math.abs(item.difference.toNumber()))
            : Number(rm.reservedQty);

          await tx.rawMaterial.update({
            where: { rawMaterialId: item.rawMaterialId },
            data: {
              onHandQty: { increment: item.difference },
              reservedQty: updatedReservedQty,
              updatedBy: userId,
            },
          });

          // Create Transaction
          await tx.rawMaterialTransaction.create({
            data: {
              storeId: item.storeId,
              rawMaterialId: item.rawMaterialId,
              txnType: item.difference.toNumber() > 0 ? "STOCK_ADJUSTMENT_IN" : "STOCK_ADJUSTMENT_OUT",
              qty: new Decimal(Math.abs(item.difference.toNumber())),
              remarks: `Adjustment ${existing.adjustmentNumber}: ${item.remarks || ""}`,
            },
          });

        } else if (item.itemType === "FINISHED_GOODS" && item.productItemId) {
          // Find or create FG stock
          const fgStock = await tx.finishedGoodsStock.findUnique({
            where: {
              storeId_productItemId: {
                storeId: item.storeId,
                productItemId: item.productItemId,
              },
            },
          });

          if (fgStock) {
            await tx.finishedGoodsStock.update({
              where: {
                storeId_productItemId: {
                  storeId: item.storeId,
                  productItemId: item.productItemId,
                },
              },
              data: { onHandQty: { increment: item.difference } },
            });
          } else {
            await tx.finishedGoodsStock.create({
              data: {
                storeId: item.storeId,
                productItemId: item.productItemId,
                onHandQty: item.difference,
              },
            });
          }

          // Create Transaction
          await tx.finishedGoodsTransaction.create({
            data: {
              txnDateTime: new Date(),
              storeId: item.storeId,
              productItemId: item.productItemId,
              txnType: item.difference.toNumber() > 0 ? "STOCK_ADJUSTMENT_IN" : "STOCK_ADJUSTMENT_OUT",
              qty: new Decimal(Math.abs(item.difference.toNumber())),
              relatedDocNo: existing.adjustmentNumber,
              remarks: `Adjustment ${existing.adjustmentNumber}: ${item.remarks || ""}`,
              createdBy: userId,
            },
          });
        }
      }

      // If this is a PMI approval, update the production order status
      if (existing.adjustmentType === "PRODUCTION_MATERIAL_ISSUE" && existing.productionOrderId) {
        await tx.productionOrder.update({
          where: { productionOrderId: existing.productionOrderId },
          data: { status: "MATERIAL_ISSUED", updatedBy: userId },
        });
      }

      await tx.stockAdjustment.update({
        where: { id: BigInt(id) },
        data: {
          status: "APPROVED",
          approvedBy: userId,
          approvedAt: new Date(),
          updatedBy: userId,
        },
      });
    });

    try { getIO().emit("inventory:stockUpdated", { type: "stock_adjustment" }); } catch (_) {}
    return await this.getStockAdjustmentById(id);
  }

  static async deleteStockAdjustment(id: bigint | number | string, userId?: string) {
    const existing = await this.getStockAdjustmentById(id);
    await periodService.assertDateIsOpen(existing.adjustmentDate);
    if (existing.status === "APPROVED") {
      throw new ApiError(400, "Cannot delete an approved stock adjustment");
    }
    const deleted = await prisma.stockAdjustment.delete({ where: { id: BigInt(id) } });
    await logAudit("Stock Adjustment", deleted.adjustmentNumber, "DELETE", userId, deleted.reason || "Stock Adjustment");
    return deleted;
  }

  /**
   * Returns Production Orders eligible for Material Issue:
   * - status in RM_AVAILABLE | MATERIAL_RESERVED | APPROVED | SCHEDULED (not yet started)
   * - no existing non-rejected PRODUCTION_MATERIAL_ISSUE for that PO
   */
  static async getProductionOrdersForIssue() {
    const eligibleStatuses = ["RM_AVAILABLE", "MATERIAL_RESERVED", "APPROVED", "SCHEDULED", "PLANNED"];

    // Get POs that already have a non-rejected PMI
    const alreadyIssuedPos = await prisma.stockAdjustment.findMany({
      where: {
        adjustmentType: "PRODUCTION_MATERIAL_ISSUE",
        status: { not: "REJECTED" },
        productionOrderId: { not: null },
      },
      select: { productionOrderId: true },
    });
    const issuedPoIds = alreadyIssuedPos.map((a) => a.productionOrderId).filter(Boolean) as string[];

    const orders = await prisma.productionOrder.findMany({
      where: {
        status: { in: eligibleStatuses },
        ...(issuedPoIds.length > 0 ? { productionOrderId: { notIn: issuedPoIds } } : {}),
      },
      select: {
        productionOrderId: true,
        orderDate: true,
        dueDate: true,
        targetQty: true,
        uom: true,
        status: true,
        machineMachineId: true,
        draftRawMaterials: true,
        productItem: { select: { productName: true, productCode: true } },
        Machine: { select: { machineId: true, machineName: true } },
        rawMaterialTransactions: {
          where: { txnType: "MATERIAL_ISSUE" },
          select: { rawMaterialId: true, qty: true },
        },
      },
      orderBy: { orderDate: "desc" },
    });

    // Enrich with current raw material stock
    const result = await Promise.all(
      orders.map(async (order) => {
        const draftRMs = (order.draftRawMaterials as any[]) || [];

        // Get current stock for each RM
        const enrichedRMs = await Promise.all(
          draftRMs.map(async (rm: any) => {
            const stock = await prisma.rawMaterial.findUnique({
              where: { rawMaterialId: rm.rawMaterialId },
              select: { materialName: true, onHandQty: true, reservedQty: true },
            });

            // Already issued qty for this RM in this PO
            const alreadyIssued = order.rawMaterialTransactions
              .filter((t) => t.rawMaterialId === rm.rawMaterialId)
              .reduce((sum, t) => sum + Number(t.qty), 0);

            const reservedQty = Number(rm.requiredQty || 0);
            const remaining = Math.max(0, reservedQty - alreadyIssued);

            return {
              rawMaterialId: rm.rawMaterialId,
              materialName: stock?.materialName || rm.rawMaterialId,
              requiredQty: reservedQty,
              reservedQty,
              alreadyIssuedQty: alreadyIssued,
              remainingQty: remaining,
              availableStock: stock ? Number(stock.onHandQty) : 0,
              uom: rm.uom || "KG",
              issueQty: remaining, // default to remaining
            };
          })
        );

        return {
          ...order,
          productItemId: undefined,
          rawMaterialTransactions: undefined,
          draftRawMaterials: enrichedRMs,
          targetQty: Number(order.targetQty),
        };
      })
    );

    return result;
  }
}
