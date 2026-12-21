import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { CreateGrnInvoiceInput, UpdateGrnInvoiceInput } from "./grn-invoice.validation";
import { saveFile } from "../../services/storage";
import { logAudit } from "../../utils/auditLog.util";
import { periodService } from "../accounts/period.service";
import fs from "fs";
import path from "path";
import crypto from "crypto";

function getUomMultiplier(uom: string = "", baseUom: string = ""): number {
    const u = (uom || "").trim().toLowerCase();
    const b = (baseUom || "").trim().toLowerCase();
    if (!u || u === b) return 1;
    if (u === "g" || u === "gram" || u === "grams") {
        if (b.includes("kg") || b === "kilogram" || b === "kilograms" || !b) return 0.001;
    }
    if (u === "kg" || u === "kilogram" || u === "kilograms") {
        if (b === "g" || b === "gram" || b === "grams") return 1000;
    }
    if (u === "mg") {
        if (b.includes("kg")) return 0.000001;
        if (b.includes("g")) return 0.001;
    }
    if (u === "ton" || u === "tonne" || u === "tonnes" || u === "tons") {
        if (b.includes("kg") || !b) return 1000;
    }
    if (u === "ml" && (b.includes("l") || !b)) return 0.001;
    if (u === "mm" && (b.includes("m") || !b)) return 0.001;
    if (u === "cm" && (b.includes("m") || !b)) return 0.01;
    return 1;
}

class GrnInvoiceService {

    // ── Generate next GRN number ───────────────────────────────────────────────
    async getNextGrnNumber() {
        const currentYear = new Date().getFullYear();
        const prefix = `GRN-${currentYear}-`;
        const lastGRN = await prisma.grnInvoice.findFirst({
            where: {
                grnNumber: {
                    startsWith: prefix,
                },
            },
            orderBy: { createdAt: "desc" },
        });

        if (!lastGRN) return `${prefix}001`;

        const lastCode = lastGRN.grnNumber;
        const match = lastCode.match(/(\d+)$/);
        if (!match) return lastCode + "-001";

        const numberStr = match[0];
        const nextNumber = parseInt(numberStr, 10) + 1;
        const paddedNumber = String(nextNumber).padStart(numberStr.length, "0");
        return `${prefix}${paddedNumber}`;
    }

    // ── Calculate totals ────────────────────────────────────────────────────────
    private async calculateTotals(
        items: CreateGrnInvoiceInput["items"],
        isInterState: boolean,
        discountType: "PERCENT" | "FLAT" = "PERCENT",
        discountValue: number = 0,
        roundingAdjust: number = 0
    ) {
        const productIds = items.map((i) => String(i.productId)).filter(Boolean);
        const rawMaterials = productIds.length > 0
            ? await prisma.rawMaterial.findMany({ where: { rawMaterialId: { in: productIds } } })
            : [];
        const rmMap = new Map(rawMaterials.map((rm) => [String(rm.rawMaterialId), rm]));

        let subtotal = 0;
        let totalTax = 0;
        let totalCgst = 0;
        let totalSgst = 0;
        let totalIgst = 0;

        const itemsWithTotals = items.map((item) => {
            const qty = Number(item.quantity) || 0;
            const unitPrice = Number(item.unitPrice) || 0;
            const rm = rmMap.get(String(item.productId));
            const mult = getUomMultiplier(item.uom, rm?.baseUom);
            const itemDiscountAmount = Number((item as any).discountAmount || 0);
            const lineSubtotal = (qty * mult * unitPrice) - itemDiscountAmount;

            const taxableAmount = lineSubtotal;
            const totalGstRate = Number(item.tax) || 0;
            const totalGstAmount = (taxableAmount * totalGstRate) / 100;

            let cgstRate = 0;
            let cgstAmount = 0;
            let sgstRate = 0;
            let sgstAmount = 0;
            let igstRate = 0;
            let igstAmount = 0;

            if (isInterState) {
                igstRate = totalGstRate;
                igstAmount = totalGstAmount;
            } else {
                cgstRate = totalGstRate / 2;
                sgstRate = totalGstRate / 2;
                cgstAmount = totalGstAmount / 2;
                sgstAmount = totalGstAmount / 2;
            }

            const lineTotal = taxableAmount + totalGstAmount;

            subtotal += lineSubtotal;
            totalTax += totalGstAmount;
            totalCgst += cgstAmount;
            totalSgst += sgstAmount;
            totalIgst += igstAmount;

            return {
                ...item,
                quantity: qty,
                unitPrice: unitPrice,
                discountAmount: itemDiscountAmount,
                tax: totalGstRate,
                taxableAmount,
                cgstRate,
                cgstAmount,
                sgstRate,
                sgstAmount,
                igstRate,
                igstAmount,
                lineTotal,
            };
        });

        let totalDiscount = 0;
        if (discountType === "PERCENT") {
            totalDiscount = (subtotal * discountValue) / 100;
        } else {
            totalDiscount = discountValue;
        }
        if (totalDiscount > subtotal) {
            totalDiscount = subtotal;
        }

        const netAmount = subtotal - totalDiscount + totalTax + Number(roundingAdjust);

        return {
            itemsWithTotals,
            subtotal,
            totalDiscount,
            totalTax,
            totalCgst,
            totalSgst,
            totalIgst,
            netAmount,
        };
    }

    // ── Create ──────────────────────────────────────────────────────────────────
    async createGrnInvoice(
        data: CreateGrnInvoiceInput,
        currentUser: { userId: string; companyId: string },
        file?: Express.Multer.File
    ) {
        // Validate supplier
        const supplier = await prisma.supplier.findUnique({
            where: { id: Number(data.supplierId) },
        });
        if (!supplier) {
            throw new ApiError(404, "Supplier not found");
        }

        // Validate store
        const store = await prisma.store.findUnique({
            where: { storeId: data.storeId },
        });
        if (!store) {
            throw new ApiError(404, "Store not found");
        }

        // Validate company
        const company = await prisma.company.findUnique({
            where: { id: currentUser.companyId },
        });
        await periodService.assertDateIsOpen(
            (data as any).grnDate ? new Date((data as any).grnDate) : new Date(),
            currentUser.companyId
        );
        const isInterState = company?.state?.toLowerCase().trim() !== supplier.billingState?.toLowerCase().trim();

        const grnNumber = await this.getNextGrnNumber();
        const discountType = data.discountType || "PERCENT";
        const discountValue = Number(data.discountValue) || 0;
        const roundingAdjust = Number(data.roundingAdjust) || 0;

        const items = typeof data.items === "string" ? JSON.parse(data.items) : data.items;
        const sameAsBilling = (data.sameAsBilling as any) === "true" || data.sameAsBilling === true;

        const { itemsWithTotals, subtotal, totalDiscount, totalTax, totalCgst, totalSgst, totalIgst, netAmount } =
            await this.calculateTotals(items, isInterState, discountType, discountValue, roundingAdjust);

        // Upload invoice image if provided
        let invoiceImageUrl: string | null = null;
        if (file) {
            const uniqueName = `invoice_${Date.now()}${path.extname(file.originalname)}`;
            try {
                invoiceImageUrl = (await saveFile({ buffer: file.buffer, originalName: uniqueName, mimetype: file.mimetype, folder: "invoices" })).url;
            } catch (err) {
                console.error("Failed to upload invoice copy:", err);
                throw err;
            }
        }

        const updateStockEnabled = data.updateStock === true || (data.updateStock as any) === "true";

        const rawPayments = typeof (data as any).payments === "string" ? JSON.parse((data as any).payments) : ((data as any).payments || []);
        const processedPayments = rawPayments.map((p: any) => ({
            id: p.id || crypto.randomUUID(),
            amount: Math.round(Number(p.amount) * 100) / 100,
            paymentMethod: p.paymentMethod,
            referenceNumber: p.referenceNumber || "",
            paymentDate: p.paymentDate,
            recordedBy: currentUser.userId,
            createdAt: new Date().toISOString()
        }));
        const totalPaid = Math.round(processedPayments.reduce((sum: number, p: any) => sum + Number(p.amount || 0), 0) * 100) / 100;
        const computedStatus = totalPaid === 0 ? "Unpaid" : (totalPaid >= Number(netAmount) ? "Closed" : "Partial");

        const lastPayment = processedPayments[processedPayments.length - 1];
        const paymentMethod = lastPayment ? lastPayment.paymentMethod : null;
        const referenceNumber = lastPayment ? lastPayment.referenceNumber : null;
        const paymentDate = lastPayment ? new Date(lastPayment.paymentDate) : null;

        // Calculate supplier opening balance (current balance before this invoice)
        let openingBalance = 0;
        try {
            const { payableService } = require("../accounts/payable.service");
            const result = await payableService.getPayableSummaries({ supplierId: Number(data.supplierId) });
            const summaries = result?.data || result || [];
            if (Array.isArray(summaries) && summaries.length > 0) {
                openingBalance = Number(summaries[0].netBalance ?? summaries[0].balanceAsOnDate ?? 0);
            } else {
                const opBal = Number(supplier.openingBalance || 0);
                const opType = ((supplier as any).openingBalanceType || "CREDIT").toUpperCase();
                openingBalance = opType === "DEBIT" ? -Math.abs(opBal) : Math.abs(opBal);
            }
        } catch {
            const opBal = Number(supplier.openingBalance || 0);
            const opType = ((supplier as any).openingBalanceType || "CREDIT").toUpperCase();
            openingBalance = opType === "DEBIT" ? -Math.abs(opBal) : Math.abs(opBal);
        }
        // Parse sundry from remarks to get full invoice total (items + tax + sundry)
        let sundryTotal = 0;
        if (data.remarks) {
            try {
                const parsed = JSON.parse(data.remarks);
                if (Array.isArray(parsed?.__billSundry__)) {
                    sundryTotal = parsed.__billSundry__.reduce((sum: number, r: any) => {
                        const amt = Number(r.amount) || 0;
                        const t = (r.type || "").toUpperCase();
                        const isNeg = t.includes("DISCOUNT") || t.includes("MINUS");
                        return sum + (isNeg ? -amt : amt);
                    }, 0);
                }
            } catch { /* plain text */ }
        }
        const fullInvoiceTotal = Number(netAmount) + sundryTotal;
        const closingBalance = openingBalance + fullInvoiceTotal;

        const effectiveInvoiceNo = data.invoiceNo ?? "";
        const effectiveGrnDate = data.grnDate ? new Date(data.grnDate) : new Date();
        const now = new Date();
        const effectiveTxnTime =
            !data.grnDate || effectiveGrnDate.toISOString().split("T")[0] === now.toISOString().split("T")[0]
                ? now
                : effectiveGrnDate;

        const grnInvoice = await prisma.$transaction(async (tx) => {
            // Create GRN Invoice
            const grnInvoice = await tx.grnInvoice.create({
                data: {
                    grnNumber,
                    invoiceNo: effectiveInvoiceNo,
                    grnDate: effectiveGrnDate,
                    supplierId: Number(data.supplierId),
                    storeId: data.storeId,
                    billingAddressLine1: data.billingAddressLine1,
                    billingCity: data.billingCity,
                    billingState: data.billingState,
                    billingPincode: data.billingPincode,
                    billingCountry: data.billingCountry || "India",
                    shippingAddressLine1: data.shippingAddressLine1,
                    shippingCity: data.shippingCity,
                    shippingState: data.shippingState,
                    shippingPincode: data.shippingPincode,
                    shippingCountry: data.shippingCountry || "India",
                    sameAsBilling,

                    receiveDate: data.receiveDate ? new Date(data.receiveDate) : null,
                    billDueDate: data.billDueDate ? new Date(data.billDueDate) : null,
                    challanNo: data.challanNo || null,
                    transport: data.transport || null,
                    eWayBill: data.eWayBill || null,
                    invoiceImage: invoiceImageUrl || null,
                    remarks: data.remarks || null,

                    discountType,
                    discountValue,
                    roundingAdjust,

                    paymentStatus: computedStatus,
                    paymentMethod,
                    referenceNumber,
                    paymentDate,
                    payments: processedPayments as any,

                    subtotal,
                    totalDiscount,
                    totalTax,
                    totalCgst,
                    totalSgst,
                    totalIgst,
                    netAmount,
                    openingBalance,
                    closingBalance,

                    companyId: currentUser.companyId,
                    createdBy: currentUser.userId,
                    poId: data.poId || null,
                    updateStock: updateStockEnabled,

                    items: {
                        create: itemsWithTotals.map((item) => ({
                            productId: item.productId,
                            description: item.description,
                            uom: item.uom,
                            quantity: item.quantity,
                            unitPrice: item.unitPrice,
                            discountAmount: item.discountAmount || 0,
                            tax: item.tax || 0,
                            taxableAmount: item.taxableAmount || 0,
                            cgstRate: item.cgstRate || 0,
                            cgstAmount: item.cgstAmount || 0,
                            sgstRate: item.sgstRate || 0,
                            sgstAmount: item.sgstAmount || 0,
                            igstRate: item.igstRate || 0,
                            igstAmount: item.igstAmount || 0,
                            lineTotal: item.lineTotal,
                        })),
                    },
                },
                include: {
                    items: true,
                },
            });

            if (updateStockEnabled) {
                const adjustmentNumber = `ADJ-GRN-${grnNumber}`;
                const adjustmentItems = [];

                for (const item of itemsWithTotals) {
                    const rawMaterial = await tx.rawMaterial.findUnique({
                        where: { rawMaterialId: item.productId },
                    });
                    if (!rawMaterial) {
                        throw new ApiError(404, `Raw Material ${item.productId} not found`);
                    }

                    let itemTypeStr = rawMaterial.itemType;
                    if (!itemTypeStr) {
                        itemTypeStr = "Raw Material";
                        await tx.rawMaterial.update({
                            where: { rawMaterialId: item.productId },
                            data: {
                                itemType: "Raw Material",
                                flaggedForReview: true
                            }
                        });
                    }

                    let enumType: any = "RAW_MATERIAL";
                    const normalized = itemTypeStr.toUpperCase().replace(/\s+/g, "_");
                    if (normalized === "RAW_MATERIAL" || normalized === "RAW_MATERIALS") {
                        enumType = "RAW_MATERIAL";
                    } else if (normalized === "FINISHED_GOOD" || normalized === "FINISHED_GOODS") {
                        enumType = "FINISHED_GOODS";
                    } else if (normalized === "SEMI_FINISHED") {
                        enumType = "SEMI_FINISHED";
                    } else if (normalized === "CONSUMABLE" || normalized === "CONSUMABLES") {
                        enumType = "CONSUMABLE";
                    }

                    const mult = getUomMultiplier(item.uom, rawMaterial.baseUom);
                    const currentQtyNum = Number(rawMaterial.onHandQty) || 0;
                    const receivedQtyNum = Number(item.quantity) * mult;
                    const adjustedQtyNum = currentQtyNum + receivedQtyNum;

                    adjustmentItems.push({
                        itemType: enumType,
                        rawMaterialId: item.productId,
                        storeId: data.storeId,
                        currentQty: currentQtyNum,
                        adjustedQty: adjustedQtyNum,
                        difference: receivedQtyNum,
                        unitCost: Number(item.unitPrice),
                        batchNo: rawMaterial.batchNo || null,
                        remarks: `Auto-received from GRN ${grnNumber}`
                    });

                    await tx.rawMaterial.update({
                        where: { rawMaterialId: item.productId },
                        data: {
                            onHandQty: {
                                increment: receivedQtyNum,
                            },
                            lastMovementAt: new Date(),
                        },
                    });

                    await tx.rawMaterialTransaction.create({
                        data: {
                            storeId: data.storeId,
                            rawMaterialId: item.productId,
                            txnType: "RECEIPT",
                            qty: receivedQtyNum,
                            txnDateTime: effectiveTxnTime,
                            remarks: `GRN Created (Auto Adjustment): ${grnNumber}`,
                        },
                    });
                }

                await tx.stockAdjustment.create({
                    data: {
                        adjustmentNumber,
                        adjustmentDate: effectiveGrnDate,
                        reason: `Auto-generated on Bill Creation for Invoice: ${effectiveInvoiceNo || grnNumber}`,
                        status: "APPROVED",
                        approvedBy: currentUser.userId,
                        approvedAt: new Date(),
                        createdBy: currentUser.userId,
                        updatedBy: currentUser.userId,
                        autoGenerated: true,
                        sourceDocument: "GrnInvoice",
                        sourceDocId: grnInvoice.id,
                        type: "Receipt",
                        items: {
                            create: adjustmentItems
                        }
                    }
                });
            }

            // Update Purchase Order items receivedQty and recalculate PO status
            if (data.poId) {
                const po = await tx.purchaseOrder.findUnique({
                    where: { id: data.poId },
                    include: { items: true },
                });
                if (!po) {
                    throw new ApiError(404, "Purchase Order not found");
                }

                let allFullyReceived = true;
                let hasPartialReceived = false;

                for (const poItem of po.items) {
                    const item = itemsWithTotals.find((i) => i.productId === poItem.productId);
                    const poRawMaterial = await tx.rawMaterial.findUnique({ where: { rawMaterialId: poItem.productId } });
                    const currentRec = Number(poItem.receivedQty) || 0;
                    const mult = item ? getUomMultiplier(item.uom, poRawMaterial?.baseUom) : 1;
                    const poMult = getUomMultiplier(poItem.uom, poRawMaterial?.baseUom);
                    const addedRec = item ? (Number(item.quantity) * mult) / (poMult || 1) : 0;
                    const newRec = currentRec + addedRec;

                    if (addedRec > 0) {
                        await tx.purchaseOrderItem.update({
                            where: { id: poItem.id },
                            data: { receivedQty: newRec },
                        });
                    }

                    if (newRec < Number(poItem.quantity)) {
                        allFullyReceived = false;
                    }
                    if (newRec > 0) {
                        hasPartialReceived = true;
                    }
                }

                const newStatus = allFullyReceived
                    ? "CLOSED"
                    : hasPartialReceived
                        ? "PARTIALLY_RECEIVED"
                        : "OPEN";

                await tx.purchaseOrder.update({
                    where: { id: data.poId },
                    data: { status: newStatus },
                });
            }

            return grnInvoice;
        }, { timeout: 30000, maxWait: 10000 });

        // Auto-post double-entry PURCHASE Voucher & PAYMENT Vouchers after GRN transaction has committed
        try {
            const { voucherPostingService } = require("../accounts/voucherPosting.service");
            await voucherPostingService.postPurchaseVoucher(grnInvoice.id);
            await voucherPostingService.postPaymentVouchersForGRN(grnInvoice.id);
        } catch (vErr) {
            console.error("[Auto-Post Voucher Error] Failed to post Purchase/Payment Voucher for GRN:", vErr);
        }

        const supplierName = supplier.legalName || supplier.displayName || supplier.supplierCode || grnInvoice.invoiceNo;
        await logAudit("PurchaseInvoice", grnInvoice.grnNumber || grnInvoice.id, "CREATE", currentUser.userId, supplierName);

        return grnInvoice;
    }

    // ── Get All ─────────────────────────────────────────────────────────────────
    async getAllGrnInvoices(params: {
        page?: number;
        pageSize?: number;
        search?: string;
        supplierId?: number;
        storeId?: string;
        sortBy?: string;
        sortOrder?: "asc" | "desc";
    }) {
        const page = params.page || 1;
        const pageSize = params.pageSize || 10;
        const skip = (page - 1) * pageSize;

        const where: any = {};

        if (params.search) {
            where.OR = [
                { grnNumber: { contains: params.search, mode: "insensitive" } },
                { invoiceNo: { contains: params.search, mode: "insensitive" } },
            ];
        }

        if (params.supplierId) {
            where.supplierId = params.supplierId;
        }

        if (params.storeId) {
            where.storeId = params.storeId;
        }

        const validSortOrder: "asc" | "desc" = params.sortOrder === "asc" ? "asc" : "desc";
        let orderBy: any = { createdAt: "desc" };

        if (params.sortBy === "supplier" || params.sortBy === "supplierName") {
            orderBy = { supplier: { legalName: validSortOrder } };
        } else if (params.sortBy === "invoiceNo") {
            orderBy = { invoiceNo: validSortOrder };
        } else if (params.sortBy === "grnNumber") {
            orderBy = { grnNumber: validSortOrder };
        } else if (params.sortBy === "invoiceDate") {
            orderBy = { invoiceDate: validSortOrder };
        } else if (params.sortBy === "grnDate") {
            orderBy = { grnDate: validSortOrder };
        } else if (params.sortBy === "netAmount") {
            orderBy = { netAmount: validSortOrder };
        } else if (params.sortBy === "createdAt") {
            orderBy = { createdAt: validSortOrder };
        } else if (params.sortBy) {
            orderBy = { [params.sortBy]: validSortOrder };
        }

        const [data, total] = await Promise.all([
            prisma.grnInvoice.findMany({
                where,
                skip,
                take: pageSize,
                include: {
                    supplier: {
                        select: {
                            id: true,
                            supplierCode: true,
                            displayName: true,
                            legalName: true,
                        },
                    },
                    store: {
                        select: {
                            storeId: true,
                            storeName: true,
                        },
                    },
                },
                orderBy,
            }),
            prisma.grnInvoice.count({ where }),
        ]);

        return {
            data,
            total,
            page,
            pageSize,
            totalPages: Math.ceil(total / pageSize),
        };
    }

    // ── Get By ID ───────────────────────────────────────────────────────────────
    async getGrnInvoiceById(id: string) {
        const grnInvoice = await prisma.grnInvoice.findUnique({
            where: { id },
            include: {
                supplier: true,
                store: true,
                items: {
                    include: {
                        rawMaterial: true,
                    },
                },
                purchaseOrder: true,
            },
        });

        if (!grnInvoice) {
            throw new ApiError(404, "GRN Invoice not found");
        }

        return grnInvoice;
    }

    async updateGrnInvoice(id: string, data: UpdateGrnInvoiceInput, file?: Express.Multer.File, userId?: string) {
        const existing = await prisma.grnInvoice.findUnique({
            where: { id },
            include: { items: true },
        });

        if (!existing) {
            throw new ApiError(404, "GRN Invoice not found");
        }

        await periodService.assertDateIsOpen(existing.grnDate, existing.companyId);
        if ((data as any).grnDate) {
            await periodService.assertDateIsOpen(new Date((data as any).grnDate), existing.companyId);
        }

        const items = data.items ? (typeof data.items === "string" ? JSON.parse(data.items) : data.items) : undefined;
        const sameAsBilling = data.sameAsBilling !== undefined ? ((data.sameAsBilling as any) === "true" || data.sameAsBilling === true) : undefined;

        const supplierId = data.supplierId ? Number(data.supplierId) : existing.supplierId;
        const storeId = data.storeId || existing.storeId;

        const supplier = await prisma.supplier.findUnique({
            where: { id: supplierId },
        });
        if (!supplier) {
            throw new ApiError(404, "Supplier not found");
        }

        const company = await prisma.company.findFirst();
        const isInterState = company?.state?.toLowerCase().trim() !== supplier.billingState?.toLowerCase().trim();

        const discountType = data.discountType || existing.discountType;
        const discountValue = data.discountValue !== undefined ? Number(data.discountValue) : Number(existing.discountValue);
        const roundingAdjust = data.roundingAdjust !== undefined ? Number(data.roundingAdjust) : Number(existing.roundingAdjust);

        // Upload invoice image if provided
        let invoiceImageUrl = existing.invoiceImage;
        if (file) {
            const uniqueName = `invoice_${Date.now()}${path.extname(file.originalname)}`;
            try {
                invoiceImageUrl = (await saveFile({ buffer: file.buffer, originalName: uniqueName, mimetype: file.mimetype, folder: "invoices" })).url;
            } catch (err) {
                console.error("Failed to upload invoice copy:", err);
                throw err;
            }
        }

        const updateStockEnabled = data.updateStock !== undefined
            ? (data.updateStock === true || (data.updateStock as any) === "true")
            : existing.updateStock;

        const rawPayments = data.payments ? (typeof data.payments === "string" ? JSON.parse(data.payments) : data.payments) : undefined;

        const updated = await prisma.$transaction(async (tx) => {
            let subtotal = Number(existing.subtotal);
            let totalDiscount = Number(existing.totalDiscount);
            let totalTax = Number(existing.totalTax);
            let totalCgst = Number(existing.totalCgst);
            let totalSgst = Number(existing.totalSgst);
            let totalIgst = Number(existing.totalIgst);
            let netAmount = Number(existing.netAmount);

            let itemsToCreate = existing.items;

            if (items) {
                const totals = await this.calculateTotals(items, isInterState, discountType, discountValue, roundingAdjust);
                subtotal = totals.subtotal;
                totalDiscount = totals.totalDiscount;
                totalTax = totals.totalTax;
                totalCgst = totals.totalCgst;
                totalSgst = totals.totalSgst;
                totalIgst = totals.totalIgst;
                netAmount = totals.netAmount;
                itemsToCreate = totals.itemsWithTotals as any;

                // Delete old items
                await tx.grnInvoiceItem.deleteMany({
                    where: { grnInvoiceId: id },
                });
            }

            let processedPayments = existing.payments ? (typeof existing.payments === "string" ? JSON.parse(existing.payments) : existing.payments) as any[] : [];
            let computedStatus = existing.paymentStatus;

            if (rawPayments) {
                processedPayments = rawPayments.map((p: any) => ({
                    id: p.id || crypto.randomUUID(),
                    amount: Math.round(Number(p.amount) * 100) / 100,
                    paymentMethod: p.paymentMethod,
                    referenceNumber: p.referenceNumber || "",
                    paymentDate: p.paymentDate,
                    recordedBy: "System",
                    createdAt: p.createdAt || new Date().toISOString()
                }));
                const totalPaid = Math.round(processedPayments.reduce((sum: number, p: any) => sum + Number(p.amount || 0), 0) * 100) / 100;
                computedStatus = totalPaid === 0 ? "Unpaid" : (totalPaid >= Number(netAmount) ? "Closed" : "Partial");
            }

            // Recalculate supplier balance with full invoice total (items + sundry)
            // Parse old sundry
            let oldSundry = 0;
            if (existing.remarks) {
                try {
                    const p = JSON.parse(existing.remarks);
                    if (Array.isArray(p?.__billSundry__)) {
                        oldSundry = p.__billSundry__.reduce((s: number, r: any) => {
                            const a = Number(r.amount) || 0; const t = (r.type || "").toUpperCase();
                            return s + (t.includes("DISCOUNT") || t.includes("MINUS") ? -a : a);
                        }, 0);
                    }
                } catch { /* plain text */ }
            }
            // Parse new sundry
            const updRemarks = data.remarks !== undefined ? data.remarks : existing.remarks;
            let newSundry = 0;
            if (updRemarks) {
                try {
                    const p = JSON.parse(updRemarks);
                    if (Array.isArray(p?.__billSundry__)) {
                        newSundry = p.__billSundry__.reduce((s: number, r: any) => {
                            const a = Number(r.amount) || 0; const t = (r.type || "").toUpperCase();
                            return s + (t.includes("DISCOUNT") || t.includes("MINUS") ? -a : a);
                        }, 0);
                    }
                } catch { /* plain text */ }
            }
            const oldFullTotal = Number(existing.netAmount) + oldSundry;
            const newFullTotal = netAmount + newSundry;

            let updOpeningBalance = Number((existing as any).openingBalance ?? 0);
            try {
                const { payableService } = require("../accounts/payable.service");
                const result = await payableService.getPayableSummaries({ supplierId });
                const summaries = result?.data || result || [];
                if (Array.isArray(summaries) && summaries.length > 0) {
                    const currentBal = Number(summaries[0].netBalance ?? summaries[0].balanceAsOnDate ?? 0);
                    updOpeningBalance = currentBal - oldFullTotal;
                }
            } catch { /* keep existing */ }
            const updClosingBal = updOpeningBalance + newFullTotal;

            // Update GRN record
            const updated = await tx.grnInvoice.update({
                where: { id },
                data: {
                    invoiceNo: data.invoiceNo !== undefined ? (data.invoiceNo ?? "") : existing.invoiceNo,
                    grnDate: data.grnDate ? new Date(data.grnDate) : existing.grnDate,
                    supplierId,
                    storeId,
                    billingAddressLine1: data.billingAddressLine1 || existing.billingAddressLine1,
                    billingCity: data.billingCity || existing.billingCity,
                    billingState: data.billingState || existing.billingState,
                    billingPincode: data.billingPincode || existing.billingPincode,
                    billingCountry: data.billingCountry || existing.billingCountry || "India",
                    shippingAddressLine1: data.shippingAddressLine1 || existing.shippingAddressLine1,
                    shippingCity: data.shippingCity || existing.shippingCity,
                    shippingState: data.shippingState || existing.shippingState,
                    shippingPincode: data.shippingPincode || existing.shippingPincode,
                    shippingCountry: data.shippingCountry || existing.shippingCountry || "India",
                    sameAsBilling: sameAsBilling ?? existing.sameAsBilling,
                    updateStock: updateStockEnabled,

                    receiveDate: data.receiveDate ? new Date(data.receiveDate) : existing.receiveDate,
                    billDueDate: data.billDueDate ? new Date(data.billDueDate) : existing.billDueDate,
                    challanNo: data.challanNo !== undefined ? data.challanNo : existing.challanNo,
                    transport: data.transport !== undefined ? data.transport : existing.transport,
                    eWayBill: data.eWayBill !== undefined ? data.eWayBill : existing.eWayBill,
                    invoiceImage: file ? invoiceImageUrl : (data.invoiceImage !== undefined ? data.invoiceImage : existing.invoiceImage),
                    remarks: data.remarks !== undefined ? data.remarks : existing.remarks,

                    discountType,
                    discountValue,
                    roundingAdjust,

                    paymentStatus: computedStatus,
                    payments: processedPayments as any,
                    paymentMethod: rawPayments && processedPayments.length > 0 ? processedPayments[processedPayments.length - 1].paymentMethod : (data.paymentMethod !== undefined ? data.paymentMethod : existing.paymentMethod),
                    referenceNumber: rawPayments && processedPayments.length > 0 ? processedPayments[processedPayments.length - 1].referenceNumber : (data.referenceNumber !== undefined ? data.referenceNumber : existing.referenceNumber),
                    paymentDate: rawPayments && processedPayments.length > 0 ? new Date(processedPayments[processedPayments.length - 1].paymentDate) : (data.paymentDate ? new Date(data.paymentDate) : existing.paymentDate),

                    subtotal,
                    totalDiscount,
                    totalTax,
                    totalCgst,
                    totalSgst,
                    totalIgst,
                    netAmount,
                    openingBalance: updOpeningBalance,
                    closingBalance: updClosingBal,
                    poId: data.poId !== undefined ? data.poId : existing.poId,

                    ...(data.items && {
                        items: {
                            create: itemsToCreate.map((item: any) => ({
                                productId: item.productId,
                                description: item.description,
                                uom: item.uom,
                                quantity: item.quantity,
                                unitPrice: item.unitPrice,
                                discountAmount: item.discountAmount || 0,
                                tax: item.tax || 0,
                                taxableAmount: item.taxableAmount || 0,
                                cgstRate: item.cgstRate || 0,
                                cgstAmount: item.cgstAmount || 0,
                                sgstRate: item.sgstRate || 0,
                                sgstAmount: item.sgstAmount || 0,
                                igstRate: item.igstRate || 0,
                                igstAmount: item.igstAmount || 0,
                                lineTotal: item.lineTotal,
                            })),
                        },
                    }),
                },
                include: {
                    items: true,
                },
            });

            // Handle transitions
            if (existing.updateStock && !updateStockEnabled) {
                // Toggle reversed: Revert old stock levels using a Reversal stock adjustment
                const revAdjustmentNumber = `ADJ-REV-${existing.grnNumber}-${Date.now().toString().slice(-4)}`;
                const revAdjustmentItems = [];

                for (const item of existing.items) {
                    const rawMaterial = await tx.rawMaterial.findUnique({
                        where: { rawMaterialId: item.productId },
                    });
                    if (!rawMaterial) continue;

                    let itemTypeStr = rawMaterial.itemType || "Raw Material";
                    let enumType: any = "RAW_MATERIAL";
                    const normalized = itemTypeStr.toUpperCase().replace(/\s+/g, "_");
                    if (normalized === "RAW_MATERIAL" || normalized === "RAW_MATERIALS") {
                        enumType = "RAW_MATERIAL";
                    } else if (normalized === "FINISHED_GOOD" || normalized === "FINISHED_GOODS") {
                        enumType = "FINISHED_GOODS";
                    } else if (normalized === "SEMI_FINISHED") {
                        enumType = "SEMI_FINISHED";
                    } else if (normalized === "CONSUMABLE" || normalized === "CONSUMABLES") {
                        enumType = "CONSUMABLE";
                    }

                    const mult = getUomMultiplier(item.uom, rawMaterial.baseUom);
                    const currentQtyNum = Number(rawMaterial.onHandQty) || 0;
                    const revertQtyNum = Number(item.quantity) * mult;
                    const adjustedQtyNum = currentQtyNum - revertQtyNum;

                    revAdjustmentItems.push({
                        itemType: enumType,
                        rawMaterialId: item.productId,
                        storeId: existing.storeId,
                        currentQty: currentQtyNum,
                        adjustedQty: adjustedQtyNum,
                        difference: -revertQtyNum,
                        unitCost: Number(item.unitPrice),
                        batchNo: rawMaterial.batchNo || null,
                        remarks: `Reversal of GRN ${existing.grnNumber} due to update stock disabled`
                    });

                    await tx.rawMaterial.update({
                        where: { rawMaterialId: item.productId },
                        data: {
                            onHandQty: {
                                decrement: revertQtyNum,
                            },
                        },
                    });

                    await tx.rawMaterialTransaction.create({
                        data: {
                            storeId: existing.storeId,
                            rawMaterialId: item.productId,
                            txnType: "STOCK_ADJUSTMENT_OUT",
                            qty: revertQtyNum,
                            txnDateTime: new Date(),
                            remarks: `GRN Reversal: ${existing.grnNumber}`,
                        },
                    });
                }

                if (revAdjustmentItems.length > 0) {
                    await tx.stockAdjustment.create({
                        data: {
                            adjustmentNumber: revAdjustmentNumber,
                            adjustmentDate: new Date(),
                            reason: `Auto-generated Reversal due to Update Stock disabled on Bill: ${existing.invoiceNo}`,
                            status: "APPROVED",
                            approvedBy: existing.createdBy,
                            approvedAt: new Date(),
                            createdBy: existing.createdBy,
                            updatedBy: existing.createdBy,
                            autoGenerated: true,
                            sourceDocument: "GrnInvoice",
                            sourceDocId: existing.id,
                            type: "Reversal",
                            items: {
                                create: revAdjustmentItems
                            }
                        }
                    });
                }
            } else if (!existing.updateStock && updateStockEnabled) {
                // Toggle enabled: Apply stock levels using a Receipt stock adjustment
                const newAdjustmentNumber = `ADJ-GRN-${existing.grnNumber}-${Date.now().toString().slice(-4)}`;
                const newAdjustmentItems = [];

                for (const item of itemsToCreate) {
                    const rawMaterial = await tx.rawMaterial.findUnique({
                        where: { rawMaterialId: item.productId },
                    });
                    if (!rawMaterial) {
                        throw new ApiError(404, `Raw Material ${item.productId} not found`);
                    }

                    let itemTypeStr = rawMaterial.itemType;
                    if (!itemTypeStr) {
                        itemTypeStr = "Raw Material";
                        await tx.rawMaterial.update({
                            where: { rawMaterialId: item.productId },
                            data: {
                                itemType: "Raw Material",
                                flaggedForReview: true
                            }
                        });
                    }

                    let enumType: any = "RAW_MATERIAL";
                    const normalized = itemTypeStr.toUpperCase().replace(/\s+/g, "_");
                    if (normalized === "RAW_MATERIAL" || normalized === "RAW_MATERIALS") {
                        enumType = "RAW_MATERIAL";
                    } else if (normalized === "FINISHED_GOOD" || normalized === "FINISHED_GOODS") {
                        enumType = "FINISHED_GOODS";
                    } else if (normalized === "SEMI_FINISHED") {
                        enumType = "SEMI_FINISHED";
                    } else if (normalized === "CONSUMABLE" || normalized === "CONSUMABLES") {
                        enumType = "CONSUMABLE";
                    }

                    const mult = getUomMultiplier(item.uom, rawMaterial.baseUom);
                    const currentQtyNum = Number(rawMaterial.onHandQty) || 0;
                    const newQtyNum = Number(item.quantity) * mult;
                    const adjustedQtyNum = currentQtyNum + newQtyNum;

                    newAdjustmentItems.push({
                        itemType: enumType,
                        rawMaterialId: item.productId,
                        storeId: storeId,
                        currentQty: currentQtyNum,
                        adjustedQty: adjustedQtyNum,
                        difference: newQtyNum,
                        unitCost: Number(item.unitPrice),
                        batchNo: rawMaterial.batchNo || null,
                        remarks: `Receipt from GRN ${existing.grnNumber} after update stock enabled`
                    });

                    await tx.rawMaterial.update({
                        where: { rawMaterialId: item.productId },
                        data: {
                            onHandQty: {
                                increment: newQtyNum,
                            },
                            lastMovementAt: new Date(),
                        },
                    });

                    await tx.rawMaterialTransaction.create({
                        data: {
                            storeId: storeId,
                            rawMaterialId: item.productId,
                            txnType: "RECEIPT",
                            qty: newQtyNum,
                            txnDateTime: new Date(),
                            remarks: `GRN Created (Auto Adjustment): ${existing.grnNumber}`,
                        },
                    });
                }

                if (newAdjustmentItems.length > 0) {
                    await tx.stockAdjustment.create({
                        data: {
                            adjustmentNumber: newAdjustmentNumber,
                            adjustmentDate: new Date(data.grnDate || existing.grnDate),
                            reason: `Auto-generated on Update Stock enabled for Bill: ${data.invoiceNo || existing.invoiceNo}`,
                            status: "APPROVED",
                            approvedBy: existing.createdBy,
                            approvedAt: new Date(),
                            createdBy: existing.createdBy,
                            updatedBy: existing.createdBy,
                            autoGenerated: true,
                            sourceDocument: "GrnInvoice",
                            sourceDocId: existing.id,
                            type: "Receipt",
                            items: {
                                create: newAdjustmentItems
                            }
                        }
                    });
                }
            } else if (existing.updateStock && updateStockEnabled) {
                // Both true: only update if there are changes
                let itemsChanged = false;
                if (items) {
                    if (existing.items.length !== itemsToCreate.length) {
                        itemsChanged = true;
                    } else {
                        for (const oldItem of existing.items) {
                            const newItem = itemsToCreate.find(i => i.productId === oldItem.productId);
                            if (!newItem || Number(newItem.quantity) !== Number(oldItem.quantity) || Number(newItem.unitPrice) !== Number(oldItem.unitPrice)) {
                                itemsChanged = true;
                                break;
                            }
                        }
                    }
                }
                const storeChanged = data.storeId !== undefined && data.storeId !== existing.storeId;
                const dateChanged = data.grnDate !== undefined && new Date(data.grnDate).getTime() !== new Date(existing.grnDate).getTime();

                if (itemsChanged || storeChanged || dateChanged) {
                    // Revert old stock levels
                    const revAdjustmentNumber = `ADJ-REV-${existing.grnNumber}-${Date.now().toString().slice(-4)}`;
                    const revAdjustmentItems = [];

                    for (const item of existing.items) {
                        const rawMaterial = await tx.rawMaterial.findUnique({
                            where: { rawMaterialId: item.productId },
                        });
                        if (!rawMaterial) continue;

                        let itemTypeStr = rawMaterial.itemType || "Raw Material";
                        let enumType: any = "RAW_MATERIAL";
                        const normalized = itemTypeStr.toUpperCase().replace(/\s+/g, "_");
                        if (normalized === "RAW_MATERIAL" || normalized === "RAW_MATERIALS") {
                            enumType = "RAW_MATERIAL";
                        } else if (normalized === "FINISHED_GOOD" || normalized === "FINISHED_GOODS") {
                            enumType = "FINISHED_GOODS";
                        } else if (normalized === "SEMI_FINISHED") {
                            enumType = "SEMI_FINISHED";
                        } else if (normalized === "CONSUMABLE" || normalized === "CONSUMABLES") {
                            enumType = "CONSUMABLE";
                        }

                        const mult = getUomMultiplier(item.uom, rawMaterial.baseUom);
                        const currentQtyNum = Number(rawMaterial.onHandQty) || 0;
                        const revertQtyNum = Number(item.quantity) * mult;
                        const adjustedQtyNum = currentQtyNum - revertQtyNum;

                        revAdjustmentItems.push({
                            itemType: enumType,
                            rawMaterialId: item.productId,
                            storeId: existing.storeId,
                            currentQty: currentQtyNum,
                            adjustedQty: adjustedQtyNum,
                            difference: -revertQtyNum,
                            unitCost: Number(item.unitPrice),
                            batchNo: rawMaterial.batchNo || null,
                            remarks: `Reversal of GRN ${existing.grnNumber} due to update`
                        });

                        await tx.rawMaterial.update({
                            where: { rawMaterialId: item.productId },
                            data: {
                                onHandQty: {
                                    decrement: revertQtyNum,
                                },
                            },
                        });

                        await tx.rawMaterialTransaction.create({
                            data: {
                                storeId: existing.storeId,
                                rawMaterialId: item.productId,
                                txnType: "STOCK_ADJUSTMENT_OUT",
                                qty: revertQtyNum,
                                txnDateTime: new Date(),
                                remarks: `GRN Reversal: ${existing.grnNumber}`,
                            },
                        });
                    }

                    if (revAdjustmentItems.length > 0) {
                        await tx.stockAdjustment.create({
                            data: {
                                adjustmentNumber: revAdjustmentNumber,
                                adjustmentDate: new Date(),
                                reason: `Auto-generated Reversal due to update of Bill: ${existing.invoiceNo}`,
                                status: "APPROVED",
                                approvedBy: existing.createdBy,
                                approvedAt: new Date(),
                                createdBy: existing.createdBy,
                                updatedBy: existing.createdBy,
                                autoGenerated: true,
                                sourceDocument: "GrnInvoice",
                                sourceDocId: existing.id,
                                type: "Reversal",
                                items: {
                                    create: revAdjustmentItems
                                }
                            }
                        });
                    }

                    // Apply new stock levels
                    const newAdjustmentNumber = `ADJ-GRN-${existing.grnNumber}-${Date.now().toString().slice(-4)}`;
                    const newAdjustmentItems = [];

                    for (const item of itemsToCreate) {
                        const rawMaterial = await tx.rawMaterial.findUnique({
                            where: { rawMaterialId: item.productId },
                        });
                        if (!rawMaterial) {
                            throw new ApiError(404, `Raw Material ${item.productId} not found`);
                        }

                        let itemTypeStr = rawMaterial.itemType;
                        if (!itemTypeStr) {
                            itemTypeStr = "Raw Material";
                            await tx.rawMaterial.update({
                                where: { rawMaterialId: item.productId },
                                data: {
                                    itemType: "Raw Material",
                                    flaggedForReview: true
                                }
                            });
                        }

                        let enumType: any = "RAW_MATERIAL";
                        const normalized = itemTypeStr.toUpperCase().replace(/\s+/g, "_");
                        if (normalized === "RAW_MATERIAL" || normalized === "RAW_MATERIALS") {
                            enumType = "RAW_MATERIAL";
                        } else if (normalized === "FINISHED_GOOD" || normalized === "FINISHED_GOODS") {
                            enumType = "FINISHED_GOODS";
                        } else if (normalized === "SEMI_FINISHED") {
                            enumType = "SEMI_FINISHED";
                        } else if (normalized === "CONSUMABLE" || normalized === "CONSUMABLES") {
                            enumType = "CONSUMABLE";
                        }

                        const mult = getUomMultiplier(item.uom, rawMaterial.baseUom);
                        const currentQtyNum = Number(rawMaterial.onHandQty) || 0;
                        const newQtyNum = Number(item.quantity) * mult;
                        const adjustedQtyNum = currentQtyNum + newQtyNum;

                        newAdjustmentItems.push({
                            itemType: enumType,
                            rawMaterialId: item.productId,
                            storeId: storeId,
                            currentQty: currentQtyNum,
                            adjustedQty: adjustedQtyNum,
                            difference: newQtyNum,
                            unitCost: Number(item.unitPrice),
                            batchNo: rawMaterial.batchNo || null,
                            remarks: `Updated receipt from GRN ${existing.grnNumber}`
                        });

                        await tx.rawMaterial.update({
                            where: { rawMaterialId: item.productId },
                            data: {
                                onHandQty: {
                                    increment: newQtyNum,
                                },
                                lastMovementAt: new Date(),
                            },
                        });

                        await tx.rawMaterialTransaction.create({
                            data: {
                                storeId: storeId,
                                rawMaterialId: item.productId,
                                txnType: "RECEIPT",
                                qty: newQtyNum,
                                txnDateTime: new Date(),
                                remarks: `GRN Updated (Auto Adjustment): ${existing.grnNumber}`,
                            },
                        });
                    }

                    if (newAdjustmentItems.length > 0) {
                        await tx.stockAdjustment.create({
                            data: {
                                adjustmentNumber: newAdjustmentNumber,
                                adjustmentDate: new Date(data.grnDate || existing.grnDate),
                                reason: `Auto-generated on update of Bill: ${data.invoiceNo || existing.invoiceNo}`,
                                status: "APPROVED",
                                approvedBy: existing.createdBy,
                                approvedAt: new Date(),
                                createdBy: existing.createdBy,
                                updatedBy: existing.createdBy,
                                autoGenerated: true,
                                sourceDocument: "GrnInvoice",
                                sourceDocId: existing.id,
                                type: "Receipt",
                                items: {
                                    create: newAdjustmentItems
                                }
                            }
                        });
                    }
                }
            }

            return updated;
        });

        try {
            const { voucherPostingService } = require("../accounts/voucherPosting.service");
            await voucherPostingService.postPurchaseVoucher(updated.id);
            await voucherPostingService.postPaymentVouchersForGRN(updated.id);
        } catch (vErr) {
            console.error("[Auto-Post Voucher Error] Failed to post Vouchers for updated GRN:", vErr);
        }

        const supplierName = supplier.legalName || supplier.displayName || supplier.supplierCode || updated.invoiceNo;
        await logAudit("PurchaseInvoice", updated.grnNumber || updated.id, "UPDATE", userId, supplierName);

        return updated;
    }

    // ── Delete ──────────────────────────────────────────────────────────────────
    async deleteGrnInvoice(id: string, userId?: string) {
        const existing = await prisma.grnInvoice.findUnique({
            where: { id },
            include: { items: true, supplier: true },
        });

        if (!existing) {
            throw new ApiError(404, "GRN Invoice not found");
        }

        await periodService.assertDateIsOpen(existing.grnDate, existing.companyId);

        const supplierName = existing.supplier?.legalName || existing.supplier?.displayName || existing.supplier?.supplierCode || existing.invoiceNo;
        const recordId = existing.grnNumber || existing.id;

        await prisma.$transaction(async (tx) => {
            if (existing.updateStock) {
                const revAdjustmentNumber = `ADJ-REV-${existing.grnNumber}`;
                const revAdjustmentItems = [];

                for (const item of existing.items) {
                    const rawMaterial = await tx.rawMaterial.findUnique({
                        where: { rawMaterialId: item.productId },
                    });
                    if (!rawMaterial) continue;

                    let itemTypeStr = rawMaterial.itemType || "Raw Material";
                    let enumType: any = "RAW_MATERIAL";
                    const normalized = itemTypeStr.toUpperCase().replace(/\s+/g, "_");
                    if (normalized === "RAW_MATERIAL" || normalized === "RAW_MATERIALS") {
                        enumType = "RAW_MATERIAL";
                    } else if (normalized === "FINISHED_GOOD" || normalized === "FINISHED_GOODS") {
                        enumType = "FINISHED_GOODS";
                    } else if (normalized === "SEMI_FINISHED") {
                        enumType = "SEMI_FINISHED";
                    } else if (normalized === "CONSUMABLE" || normalized === "CONSUMABLES") {
                        enumType = "CONSUMABLE";
                    }

                    const mult = getUomMultiplier(item.uom, rawMaterial.baseUom);
                    const currentQtyNum = Number(rawMaterial.onHandQty) || 0;
                    const revertQtyNum = Number(item.quantity) * mult;
                    const adjustedQtyNum = currentQtyNum - revertQtyNum;

                    revAdjustmentItems.push({
                        itemType: enumType,
                        rawMaterialId: item.productId,
                        storeId: existing.storeId,
                        currentQty: currentQtyNum,
                        adjustedQty: adjustedQtyNum,
                        difference: -revertQtyNum,
                        unitCost: Number(item.unitPrice),
                        batchNo: rawMaterial.batchNo || null,
                        remarks: `Reversal of GRN: ${existing.grnNumber} (Invoice Deleted)`
                    });

                    await tx.rawMaterial.update({
                        where: { rawMaterialId: item.productId },
                        data: {
                            onHandQty: {
                                decrement: revertQtyNum,
                            },
                            lastMovementAt: new Date(),
                        },
                    });

                    await tx.rawMaterialTransaction.create({
                        data: {
                            storeId: existing.storeId,
                            rawMaterialId: item.productId,
                            txnType: "ISSUE",
                            qty: revertQtyNum,
                            txnDateTime: new Date(),
                            remarks: `Reversal from GRN Delete: ${existing.grnNumber}`,
                        },
                    });
                }

                if (revAdjustmentItems.length > 0) {
                    await tx.stockAdjustment.create({
                        data: {
                            adjustmentNumber: revAdjustmentNumber,
                            adjustmentDate: new Date(),
                            reason: `Reversal of GRN: ${existing.grnNumber} on Invoice deletion`,
                            status: "APPROVED",
                            approvedBy: existing.createdBy,
                            approvedAt: new Date(),
                            createdBy: existing.createdBy,
                            updatedBy: existing.createdBy,
                            autoGenerated: true,
                            sourceDocument: "GrnInvoice_Delete",
                            sourceDocId: existing.id,
                            type: "Issue",
                            items: {
                                create: revAdjustmentItems
                            }
                        }
                    });
                }
            }

            // If linked to a PO, recalculate PO status
            if (existing.poId) {
                const otherGrns = await tx.grnInvoice.findMany({
                    where: {
                        poId: existing.poId,
                        id: { not: id },
                    },
                    include: { items: true },
                });

                const po = await tx.purchaseOrder.findUnique({
                    where: { id: existing.poId },
                    include: { items: true },
                });

                if (po) {
                    const receivedMap: Record<string, number> = {};
                    for (const grn of otherGrns) {
                        for (const gItem of grn.items) {
                            receivedMap[gItem.productId] =
                                (receivedMap[gItem.productId] || 0) + Number(gItem.quantity);
                        }
                    }

                    let allFullyReceived = true;
                    let hasPartialReceived = false;

                    for (const poItem of po.items) {
                        const newRec = receivedMap[poItem.productId] || 0;
                        await tx.purchaseOrderItem.update({
                            where: { id: poItem.id },
                            data: { receivedQty: newRec },
                        });

                        if (newRec < Number(poItem.quantity)) {
                            allFullyReceived = false;
                        }
                        if (newRec > 0) {
                            hasPartialReceived = true;
                        }
                    }

                    const newStatus = allFullyReceived
                        ? "CLOSED"
                        : hasPartialReceived
                            ? "PARTIALLY_RECEIVED"
                            : "OPEN";

                    await tx.purchaseOrder.update({
                        where: { id: existing.poId },
                        data: { status: newStatus },
                    });
                }
            }

            // Delete the invoice (items will Cascade delete)
            await tx.grnInvoice.delete({
                where: { id },
            });
        }, { timeout: 30000, maxWait: 10000 });

        await logAudit("PurchaseInvoice", recordId, "DELETE", userId, supplierName);
    }
}

export default new GrnInvoiceService();
