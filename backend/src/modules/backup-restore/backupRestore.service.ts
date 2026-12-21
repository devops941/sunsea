import fs from "fs";
import path from "path";
import crypto from "crypto";
import cron, { ScheduledTask } from "node-cron";
import { AuditAction } from "@prisma/client";
import { livePrisma } from "../../config/prisma";
import { env } from "../../config/env";
import { ApiError } from "../../utils/ApiError";
import { comparePassword } from "../../utils/hashPassword";
import { logAudit } from "../../utils/auditLog.util";
import { invalidateRestoreSessionCache } from "../../middleware/restoreContext.middleware";
import {
  inspectSunseaArchive,
  readAndVerifySunseaArchive,
  writeSunseaArchive,
} from "./backupArchive.util";
import { periodService } from "../accounts/period.service";
import {
  purgeBeforeCutoffDate,
  verifySuperAdminCredentials,
} from "./liveDataPurge.service";
import {
  applyFullRestoreToPublic,
  dropIsolatedViewSchema,
  exportDatabaseSnapshot,
  getCurrentSchemaVersion,
  getFinancialYearBounds,
  populateIsolatedViewSchema,
  restoreLocalUploads,
  runDataVerificationCheck,
  SELECTIVE_MODULE_TABLES,
} from "./backupDb.service";

const APP_VERSION = "2.0.0";

function getArchiveDir(): string {
  return path.join(env.BACKUP_DIR, "archives");
}

function getSafetyDir(): string {
  return path.join(env.BACKUP_DIR, "safety");
}

export function getUploadStagingDir(): string {
  return path.join(env.BACKUP_DIR, "uploads");
}

function getChunkDir(): string {
  return path.join(env.BACKUP_DIR, "chunks");
}

function generateBackupCode(prefix = "BKP"): string {
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
    String(now.getHours()).padStart(2, "0"),
    String(now.getMinutes()).padStart(2, "0"),
    String(now.getSeconds()).padStart(2, "0"),
  ].join("");
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `${prefix}-${stamp}-${rand}`;
}

function generateRestoreId(): string {
  const now = new Date();
  const datePart = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("");
  const rand = crypto.randomBytes(3).toString("hex");
  return `rst-${datePart}-${rand}`;
}

function resolveSafeBackupPath(candidatePath: string): string {
  const root = path.resolve(env.BACKUP_DIR);
  const resolved = path.resolve(candidatePath);
  if (!resolved.startsWith(root + path.sep) && resolved !== root) {
    throw new ApiError(400, "Invalid backup file path outside backup directory.");
  }
  return resolved;
}

const activeCronTasks = new Map<string, ScheduledTask>();

class BackupRestoreService {
  // ── 1. Create Backup (.sunsea) ─────────────────────────────────────────────
  async createBackup(input: {
    scope?: "FULL" | "FINANCIAL_YEAR" | "SELECTIVE";
    financialYear?: string;
    modules?: string[];
    password?: string;
    mode?: "MANUAL" | "SCHEDULED" | "PRE_RESTORE_SAFETY" | "FY_ROLLOVER";
    storageTarget?: "LOCAL";
    retentionDays?: number;
    notes?: string;
    userId?: string;
    userName?: string;
  }) {
    const startMs = Date.now();
    const scope = input.scope || "FULL";
    const mode = input.mode || "MANUAL";
    const storageTarget = input.storageTarget || "LOCAL";
    const prefix = mode === "PRE_RESTORE_SAFETY" ? "SAFE" : mode === "FY_ROLLOVER" ? "FY" : "BKP";
    const backupCode = generateBackupCode(prefix);
    const formatIstDmy = (d: Date) =>
      d
        .toLocaleDateString("en-IN", {
          timeZone: "Asia/Kolkata",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        })
        .replace(/\//g, "-");
    const todayDmy = formatIstDmy(new Date());
    let scopeTag = scope === "FULL" ? "Full-Backup" : "Selective";
    if (scope === "FINANCIAL_YEAR" && input.financialYear) {
      const bounds = getFinancialYearBounds(input.financialYear);
      scopeTag = `FY_From-${formatIstDmy(bounds.start)}_To-${formatIstDmy(bounds.end)}`;
    }
    const fileName = `sunsea_${scopeTag}_${todayDmy}_${backupCode}.DAT`;

    const targetFolder = mode === "PRE_RESTORE_SAFETY" ? getSafetyDir() : getArchiveDir();
    const outputPath = path.join(targetFolder, fileName);

    const record = await livePrisma.backupRecord.create({
      data: {
        backupCode,
        fileName,
        filePath: outputPath,
        scope,
        scopeDetails: {
          ...(input.financialYear ? { financialYear: input.financialYear } : {}),
          ...(input.modules?.length ? { modules: input.modules } : {}),
        },
        mode,
        status: "IN_PROGRESS",
        encrypted: Boolean(input.password && input.password.trim().length > 0),
        storageTarget,
        notes: input.notes || null,
        createdBy: input.userId || null,
        createdByName: input.userName || "System",
        expiresAt:
          input.retentionDays && input.retentionDays > 0
            ? new Date(Date.now() + input.retentionDays * 86_400_000)
            : null,
      },
    });

    try {
      const snapshot = await exportDatabaseSnapshot({
        scope,
        financialYear: input.financialYear,
        modules: input.modules,
      });

      const createdAtIso = new Date().toISOString();
      const { sizeBytes, header } = await writeSunseaArchive(
        outputPath,
        {
          manifest: {
            backupCode,
            createdAt: createdAtIso,
            createdBy: input.userId,
            createdByName: input.userName,
            appVersion: APP_VERSION,
            schemaVersion: snapshot.schemaVersion,
            scope,
            scopeDetails: {
              ...(input.financialYear ? { financialYear: input.financialYear } : {}),
              ...(input.modules?.length ? { modules: input.modules } : {}),
            },
            mode,
            encrypted: Boolean(input.password && input.password.trim().length > 0),
            tableCount: snapshot.tables.length,
            rowCountTotal: snapshot.rowCountTotal,
            tableRowCounts: snapshot.tableRowCounts,
            uploadFileCount: snapshot.uploads.length,
          },
          tables: snapshot.tables,
          sequences: snapshot.sequences,
          uploads: snapshot.uploads,
        },
        input.password
      );

      const durationMs = Date.now() - startMs;

      const updated = await livePrisma.backupRecord.update({
        where: { id: record.id },
        data: {
          status: "COMPLETED",
          sizeBytes: BigInt(sizeBytes),
          checksumSha256: header.manifestSummary.checksumSha256,
          appVersion: APP_VERSION,
          schemaVersion: snapshot.schemaVersion,
          rowCountTotal: snapshot.rowCountTotal,
          durationMs,
        },
      });

      await logAudit(
        "BACKUP",
        updated.id,
        AuditAction.CREATE,
        input.userId,
        `${backupCode} (${scope}, ${updated.encrypted ? "AES-256" : "Standard"})`
      ).catch(() => {});

      return updated;
    } catch (err: any) {
      await livePrisma.backupRecord
        .update({
          where: { id: record.id },
          data: {
            status: "FAILED",
            durationMs: Date.now() - startMs,
            errorMessage: err?.message || "Backup creation failed",
          },
        })
        .catch(() => {});
      throw err;
    }
  }

  async listBackups(params?: {
    page?: number;
    limit?: number;
    scope?: string;
    mode?: string;
    status?: string;
  }) {
    const page = Math.max(1, params?.page || 1);
    const limit = Math.min(100, Math.max(1, params?.limit || 25));
    const where: any = {};
    if (params?.scope) where.scope = params.scope;
    if (params?.mode) where.mode = params.mode;
    if (params?.status) where.status = params.status;

    const [total, items] = await Promise.all([
      livePrisma.backupRecord.count({ where }),
      livePrisma.backupRecord.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      total,
      page,
      limit,
      items: items.map((item) => ({
        ...item,
        sizeBytes: item.sizeBytes.toString(),
        fileExists: item.filePath ? fs.existsSync(item.filePath) : false,
      })),
    };
  }

  async getBackupFileForDownload(id: string) {
    const record = await livePrisma.backupRecord.findUnique({ where: { id } });
    if (!record || !record.filePath) {
      throw new ApiError(404, "Backup file record not found.");
    }
    const safePath = resolveSafeBackupPath(record.filePath);
    if (!fs.existsSync(safePath)) {
      throw new ApiError(404, "Backup archive file no longer exists on server disk.");
    }
    return {
      fileName: record.fileName,
      filePath: safePath,
    };
  }

  async deleteBackupRecord(id: string, userId?: string) {
    const record = await livePrisma.backupRecord.findUnique({ where: { id } });
    if (!record) throw new ApiError(404, "Backup record not found.");

    if (record.filePath) {
      const safePath = resolveSafeBackupPath(record.filePath);
      if (fs.existsSync(safePath)) {
        await fs.promises.unlink(safePath).catch(() => {});
      }
    }

    await livePrisma.backupRecord.delete({ where: { id } });
    await logAudit("BACKUP", id, AuditAction.DELETE, userId, record.backupCode).catch(() => {});
    return { deleted: true, backupCode: record.backupCode };
  }

  async listServerArchiveFiles(folderFilter?: "archives" | "safety") {
    const folders: Array<{ key: "archives" | "safety"; dir: string }> = [];
    if (!folderFilter || folderFilter === "archives") {
      folders.push({ key: "archives", dir: getArchiveDir() });
    }
    if (!folderFilter || folderFilter === "safety") {
      folders.push({ key: "safety", dir: getSafetyDir() });
    }

    const rawEntries: Array<{
      folder: "archives" | "safety";
      fileName: string;
      serverPath: string;
      sizeBytes: number;
      modifiedAt: string;
      mtimeMs: number;
    }> = [];

    for (const f of folders) {
      if (!fs.existsSync(f.dir)) continue;
      const names = await fs.promises.readdir(f.dir).catch(() => []);
      for (const name of names) {
        const lower = name.toLowerCase();
        if (!lower.endsWith(".dat") && !lower.endsWith(".zip") && !lower.endsWith(".sunsea")) {
          continue;
        }
        const fullPath = resolveSafeBackupPath(path.join(f.dir, name));
        const stat = await fs.promises.stat(fullPath).catch(() => null);
        if (!stat || !stat.isFile()) continue;
        rawEntries.push({
          folder: f.key,
          fileName: name,
          serverPath: fullPath,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          mtimeMs: stat.mtimeMs,
        });
      }
    }

    const fileNames = rawEntries.map((r) => r.fileName);
    const records =
      fileNames.length > 0
        ? await livePrisma.backupRecord.findMany({
            where: { fileName: { in: fileNames } },
            select: {
              id: true,
              fileName: true,
              backupCode: true,
              scope: true,
              mode: true,
              encrypted: true,
            },
          })
        : [];
    const byName = new Map(records.map((r) => [r.fileName, r]));

    return rawEntries
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .map(({ mtimeMs: _mtime, ...item }) => {
        const rec = byName.get(item.fileName);
        return {
          ...item,
          backupRecordId: rec?.id,
          backupCode: rec?.backupCode,
          scope: rec?.scope,
          mode: rec?.mode,
          encrypted: rec?.encrypted,
        };
      });
  }

  // ── 2. Readable Export (CSV / Excel SpreadsheetML / JSON) ──────────────────
  async exportReadableData(options: {
    module: string;
    format?: "csv" | "xls" | "json";
    financialYear?: string;
  }): Promise<{ fileName: string; mimeType: string; content: Buffer }> {
    const format = options.format || "csv";
    const fyFilter = options.financialYear
      ? getFinancialYearBounds(options.financialYear)
      : null;

    const formatDate = (val: Date | string | null | undefined): string => {
      if (!val) return "";
      const d = val instanceof Date ? val : new Date(val);
      if (Number.isNaN(d.getTime())) return "";
      return d.toLocaleDateString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).replace(/\//g, "-");
    };

    const toNum = (val: any): number | "" => {
      if (val === null || val === undefined || val === "") return "";
      const n = Number(val);
      return Number.isFinite(n) ? n : "";
    };

    const formatContacts = (val: any): string => {
      if (!val) return "";
      if (typeof val === "string") return val;
      if (Array.isArray(val)) {
        return val
          .map((item) => {
            if (typeof item === "string") return item;
            if (!item || typeof item !== "object") return "";
            const num = item.number || item.mobile || item.phone || item.value || "";
            const label = item.label ? `${item.label}: ` : "";
            return num ? `${label}${num}` : "";
          })
          .filter(Boolean)
          .join(", ");
      }
      if (typeof val === "object") {
        return val.number || val.mobile || val.phone || "";
      }
      return "";
    };

    const formatTransports = (val: any): string => {
      if (!val) return "";
      if (typeof val === "string") return val;
      if (Array.isArray(val)) {
        return val
          .map((item) => {
            if (typeof item === "string") return item;
            if (!item || typeof item !== "object") return "";
            return item.name || item.transportName || item.label || "";
          })
          .filter(Boolean)
          .join(", ");
      }
      return "";
    };

    const formatAddressJson = (addrObj: any): string => {
      if (!addrObj) return "";
      const a = typeof addrObj.address === "object" && addrObj.address !== null ? addrObj.address : addrObj;
      return [
        a.addressLine1 || a.line1 || a.street,
        a.addressLine2 || a.line2,
        a.city,
        a.state,
        a.pincode,
        a.country,
      ]
        .filter(Boolean)
        .join(", ");
    };

    const formatPayments = (val: any): string => {
      if (!Array.isArray(val) || val.length === 0) return "";
      return val
        .map((p: any) => {
          const mode = p?.mode || p?.paymentMode || "Payment";
          const amt = p?.amount ?? 0;
          return `${mode}: ${amt}`;
        })
        .join("; ");
    };

    const parseBillSundry = (val: any): { summary: string; discount: number; net: number } => {
      if (!Array.isArray(val) || val.length === 0) {
        return { summary: "", discount: 0, net: 0 };
      }
      let discount = 0;
      let net = 0;
      const parts: string[] = [];
      for (const row of val) {
        if (!row || typeof row !== "object") continue;
        const amt = Number(row.amount) || 0;
        const typeStr = String(row.type || "").toUpperCase();
        const label = String(row.label || row.name || row.type || "Charge");
        const isMinus = typeStr.includes("MINUS");
        if (isMinus) {
          net -= amt;
          if (typeStr.includes("DISCOUNT") || label.toUpperCase().includes("DISCOUNT")) {
            discount += amt;
          }
        } else {
          net += amt;
        }
        if (amt !== 0) {
          parts.push(`${label}: ${isMinus ? "-" : "+"}${amt}`);
        }
      }
      return {
        summary: parts.join("; "),
        discount: Math.round(discount * 100) / 100,
        net: Math.round(net * 100) / 100,
      };
    };

    const formatTransport = (val: any): string => {
      if (!val || typeof val !== "object") return "";
      const t = val as Record<string, any>;
      return [t.transportName || t.name, t.vehicleNo, t.lrNo || t.grRrNo]
        .filter(Boolean)
        .join(" | ");
    };

    let plainRows: Record<string, string | number>[] = [];
    const mod = options.module.toUpperCase();

    switch (mod) {
      case "LEDGERS": {
        const rows = await livePrisma.accountLedger.findMany({
          include: {
            customer: { select: { customerCode: true, firmName: true } },
            supplier: { select: { supplierCode: true, legalName: true } },
          },
          orderBy: { name: "asc" },
        });
        plainRows = rows.map((r) => ({
          "Ledger Code": r.code,
          "Ledger Name": r.name,
          "Ledger Type": r.type,
          "Account Group": r.group,
          "Linked Party": r.customer
            ? `${r.customer.firmName} (${r.customer.customerCode})`
            : r.supplier
            ? `${r.supplier.legalName} (${r.supplier.supplierCode})`
            : "",
          Status: r.isActive ? "Active" : "Inactive",
        }));
        break;
      }
      case "CUSTOMERS": {
        const rows = await livePrisma.customer.findMany({
          where: { deletedAt: null },
          include: {
            customerType: { select: { name: true } },
            customerGrade: { select: { name: true } },
            addresses: { orderBy: { is_default: "desc" }, take: 1 },
          },
          orderBy: { firmName: "asc" },
        });
        plainRows = rows.map((r) => ({
          "Customer Code": r.customerCode,
          "Firm Name": r.firmName,
          "Display Name": r.displayName || "",
          "Customer Type": r.customerType?.name || "",
          "Customer Grade": r.customerGrade?.name || "",
          Mobile: formatContacts(r.mobile),
          Email: r.email || "",
          GSTIN: r.gstin || "",
          "Opening Balance": toNum(r.openingBalance),
          "Balance Type": r.openingBalanceType,
          "Outstanding Amount": toNum(r.outstandingAmount),
          "Credit Limit": toNum(r.creditLimit),
          "Credit Days": r.creditDays ?? "",
          Transports: formatTransports(r.transports),
          "Default Address": formatAddressJson(r.addresses?.[0]),
          Status: r.status,
          "Created Date": formatDate(r.createdAt),
        }));
        break;
      }
      case "SUPPLIERS": {
        const rows = await livePrisma.supplier.findMany({
          where: { deletedAt: null },
          orderBy: { legalName: "asc" },
        });
        plainRows = rows.map((r) => ({
          "Supplier Code": r.supplierCode,
          "Legal Name": r.legalName,
          "Display Name": r.displayName || "",
          "Contact Person": r.contactPerson || "",
          Mobile: formatContacts(r.mobile),
          "Alt Phone": r.altPhone || "",
          WhatsApp: r.whatsapp || "",
          Email: r.email || "",
          GSTIN: r.gstin || "",
          "GST Reg Type": r.gstRegType || "",
          PAN: r.pan || "",
          "Billing Address": [
            r.billingAddressLine1,
            r.billingCity,
            r.billingState,
            r.billingPincode,
            r.billingCountry,
          ]
            .filter(Boolean)
            .join(", "),
          "State Code": r.stateCode,
          "Opening Balance": toNum(r.openingBalance),
          "Balance Type": r.openingBalanceType,
          "Min Order Qty": toNum(r.minOrderQty),
          Status: r.status,
          "Created Date": formatDate(r.createdAt),
        }));
        break;
      }
      case "SALES_ORDERS": {
        const rows = await livePrisma.salesOrder.findMany({
          where: fyFilter
            ? { orderDate: { gte: fyFilter.start, lte: fyFilter.end } }
            : undefined,
          include: {
            customer: { select: { customerCode: true, firmName: true } },
            items: { include: { product: { select: { productCode: true, productName: true } } } },
          },
          orderBy: { orderDate: "desc" },
        });
        plainRows = rows.flatMap((r) => {
          const sundry = parseBillSundry(r.billSundry);
          const effectiveDiscount =
            Math.round(((Number(r.totalDiscount) || 0) + sundry.discount) * 100) / 100;
          const itemsList = r.items.length > 0 ? r.items : [null];
          return itemsList.map((it) => ({
            "Order No": r.orderNo,
            "Order Date": formatDate(r.orderDate),
            "Customer Code": r.customer?.customerCode || "",
            "Customer Name": r.customer?.firmName || "",
            Mobile: r.mobile || "",
            "Order Type": r.orderType || "",
            "Order Source": r.orderSource || "",
            "Sales Person": r.salesPersonName || "",
            "Item Code": it?.product?.productCode || "",
            "Item Name": it?.product?.productName || "",
            Quantity: it ? toNum(it.quantity) : "",
            "Invoiced Qty": it ? toNum(it.invoicedQty) : "",
            "Unit Price": it ? toNum(it.unitPrice) : "",
            "Item Taxable Amt": it ? toNum(it.taxableAmount) : "",
            "Item CGST %": it ? toNum(it.cgstRate) : "",
            "Item CGST Amt": it ? toNum(it.cgstAmount) : "",
            "Item SGST %": it ? toNum(it.sgstRate) : "",
            "Item SGST Amt": it ? toNum(it.sgstAmount) : "",
            "Item IGST %": it ? toNum(it.igstRate) : "",
            "Item IGST Amt": it ? toNum(it.igstAmount) : "",
            "Item Total": it ? toNum(it.lineTotal) : "",
            "Order Subtotal": toNum(r.subtotal),
            "Order Discount Type": r.orderDiscountType || "",
            "Order Discount Value": toNum(r.orderDiscountValue),
            "Order Total Discount": effectiveDiscount,
            "Bill Sundry (Lorry/Freight/Charges)": sundry.summary,
            "Bill Sundry Net": sundry.net,
            "Order Total Tax": toNum(r.totalTax),
            "Order Net Amount": toNum(r.netAmount),
            "Inter-State": r.isInterState ? "Yes" : "No",
            Status: r.status,
            Narration: r.narration || "",
          }));
        });
        break;
      }
      case "SALES_INVOICES": {
        const rows = await livePrisma.salesInvoice.findMany({
          where: fyFilter
            ? { invoiceDate: { gte: fyFilter.start, lte: fyFilter.end } }
            : undefined,
          include: {
            customer: { select: { customerCode: true, firmName: true } },
            salesOrder: { select: { orderNo: true } },
            store: { select: { storeName: true } },
            items: { include: { product: { select: { productCode: true, productName: true } } } },
          },
          orderBy: { invoiceDate: "desc" },
        });
        plainRows = rows.flatMap((r) => {
          const sundry = parseBillSundry(r.billSundry);
          const effectiveDiscount =
            Math.round(((Number(r.totalDiscount) || 0) + sundry.discount) * 100) / 100;
          const itemsList = r.items.length > 0 ? r.items : [null];
          return itemsList.map((it) => ({
            "Invoice No": r.invoiceNo,
            "Invoice Date": formatDate(r.invoiceDate),
            "Due Date": formatDate(r.dueDate),
            "Sales Order No": r.salesOrder?.orderNo || "",
            "DC No": r.dcNo || "",
            "Customer Code": r.customer?.customerCode || "",
            "Customer Name": r.customer?.firmName || "",
            Store: r.store?.storeName || r.storeId || "",
            "Item Code": it?.product?.productCode || "",
            "Item Name": it?.product?.productName || it?.description || "",
            UOM: it?.uom || "",
            Quantity: it ? toNum(it.quantity) : "",
            "Unit Price": it ? toNum(it.unitPrice) : "",
            "Item Discount": it ? toNum(it.discountAmount) : "",
            "Item Taxable Amt": it ? toNum(it.taxableAmount) : "",
            "Item GST %": it ? toNum(it.tax) : "",
            "Item CGST %": it ? toNum(it.cgstRate) : "",
            "Item CGST Amt": it ? toNum(it.cgstAmount) : "",
            "Item SGST %": it ? toNum(it.sgstRate) : "",
            "Item SGST Amt": it ? toNum(it.sgstAmount) : "",
            "Item IGST %": it ? toNum(it.igstRate) : "",
            "Item IGST Amt": it ? toNum(it.igstAmount) : "",
            "Item Total": it ? toNum(it.lineTotal) : "",
            "Invoice Sub Total": toNum(r.subTotal),
            "Invoice Discount Type": r.discountType || "",
            "Invoice Discount Value": toNum(r.discountValue),
            "Invoice Total Discount": effectiveDiscount,
            "Bill Sundry (Lorry/Freight/Charges)": sundry.summary,
            "Bill Sundry Net": sundry.net,
            "Invoice Tax Total": toNum(r.taxTotal),
            "Invoice Grand Total": toNum(r.grandTotal),
            "Opening Balance": toNum(r.openingBalance),
            "Closing Balance": toNum(r.closingBalance),
            "No. of Bundles": r.numberOfBundle ?? "",
            "Lorry / Transport": formatTransport(r.transport),
            Payments: formatPayments(r.payments),
            Status: r.status,
            Notes: r.notes || r.narration || "",
          }));
        });
        break;
      }
      case "PURCHASE_ORDERS": {
        const rows = await livePrisma.purchaseOrder.findMany({
          where: fyFilter
            ? { poDate: { gte: fyFilter.start, lte: fyFilter.end } }
            : undefined,
          include: {
            supplier: { select: { supplierCode: true, legalName: true } },
            items: true,
          },
          orderBy: { poDate: "desc" },
        });
        const allProductIds = Array.from(
          new Set(rows.flatMap((r) => r.items.map((it) => String(it.productId)).filter(Boolean)))
        );
        const numericProductIds = allProductIds
          .filter((id) => /^\d+$/.test(id))
          .map((id) => BigInt(id));
        const [rawMaterials, products] = await Promise.all([
          allProductIds.length > 0
            ? livePrisma.rawMaterial.findMany({
                where: { rawMaterialId: { in: allProductIds } },
                select: { rawMaterialId: true, materialName: true },
              })
            : [],
          numericProductIds.length > 0
            ? livePrisma.product.findMany({
                where: { id: { in: numericProductIds } },
                select: { id: true, productCode: true, productName: true },
              })
            : [],
        ]);
        const rmMap = new Map(rawMaterials.map((rm) => [String(rm.rawMaterialId), rm]));
        const pMap = new Map(products.map((p) => [String(p.id), p]));

        plainRows = rows.flatMap((r) => {
          const itemDiscounts = r.items.reduce((acc, it) => acc + Number(it.discountAmount || 0), 0);
          const effectiveDiscount =
            Number(r.totalDiscount || 0) > 0
              ? Number(r.totalDiscount)
              : Math.round(itemDiscounts * 100) / 100;
          const itemsList = r.items.length > 0 ? r.items : [null];
          return itemsList.map((it) => {
            const rm = it ? rmMap.get(String(it.productId)) : undefined;
            const p = it ? pMap.get(String(it.productId)) : undefined;
            return {
              "PO Number": r.poNumber,
              "PO Date": formatDate(r.poDate),
              "Expected Delivery": formatDate(r.expectedDeliveryDate),
              "Supplier Code": r.supplier?.supplierCode || "",
              "Supplier Name": r.supplier?.legalName || "",
              "Item Code": rm?.rawMaterialId || p?.productCode || it?.productId || "",
              "Item Name": rm?.materialName || p?.productName || it?.productId || "",
              UOM: it?.uom || "",
              Quantity: it ? toNum(it.quantity) : "",
              "Received Qty": it ? toNum(it.receivedQty) : "",
              "Unit Price": it ? toNum(it.unitPrice) : "",
              "Item Discount %": it ? toNum(it.discount) : "",
              "Item Discount Amt": it ? toNum(it.discountAmount) : "",
              "Item Taxable Amt": it ? toNum(it.taxableAmount) : "",
              "Item GST %": it ? toNum(it.tax) : "",
              "Item CGST %": it ? toNum(it.cgstRate) : "",
              "Item CGST Amt": it ? toNum(it.cgstAmount) : "",
              "Item SGST %": it ? toNum(it.sgstRate) : "",
              "Item SGST Amt": it ? toNum(it.sgstAmount) : "",
              "Item IGST %": it ? toNum(it.igstRate) : "",
              "Item IGST Amt": it ? toNum(it.igstAmount) : "",
              "Item Total": it ? toNum(it.lineTotal) : "",
              "PO Subtotal": toNum(r.subtotal),
              "PO Discount Type": r.discountType || "",
              "PO Discount Value": toNum(r.discountValue),
              "PO Total Discount": effectiveDiscount,
              "PO Total Tax": toNum(r.totalTax),
              "Rounding Adjust": toNum(r.roundingAdjust),
              "PO Net Amount": toNum(r.netAmount),
              "Billing Address": [r.billingAddressLine1, r.billingCity, r.billingState, r.billingPincode]
                .filter(Boolean)
                .join(", "),
              "Shipping Address": [r.shippingAddressLine1, r.shippingCity, r.shippingState, r.shippingPincode]
                .filter(Boolean)
                .join(", "),
              Status: r.status,
              Remarks: r.remarks || "",
            };
          });
        });
        break;
      }
      case "VOUCHERS": {
        const rows = await livePrisma.voucher.findMany({
          where: fyFilter
            ? { date: { gte: fyFilter.start, lte: fyFilter.end } }
            : undefined,
          include: {
            items: {
              include: {
                debitLedger: { select: { code: true, name: true } },
                creditLedger: { select: { code: true, name: true } },
              },
            },
          },
          orderBy: { date: "desc" },
        });
        plainRows = rows.map((r) => {
          const debitNames = Array.from(
            new Set(r.items.map((it) => it.debitLedger?.name).filter(Boolean))
          ).join(", ");
          const creditNames = Array.from(
            new Set(r.items.map((it) => it.creditLedger?.name).filter(Boolean))
          ).join(", ");
          const totalDebit = r.items.reduce((s, it) => s + Number(it.debitAmount || 0), 0);
          const totalCredit = r.items.reduce((s, it) => s + Number(it.creditAmount || 0), 0);
          return {
            "Voucher No": r.voucherNo,
            "Voucher Type": r.type,
            "Voucher Date": formatDate(r.date),
            "Debit Ledger(s)": debitNames,
            "Credit Ledger(s)": creditNames,
            "Total Debit": totalDebit,
            "Total Credit": totalCredit,
            "Ref Doc Type": r.refDocType || "",
            Narration: r.narration || "",
          };
        });
        break;
      }
      case "STOCK": {
        const rows = await livePrisma.finishedGoodsStock.findMany({
          include: {
            product: { select: { productName: true, productCode: true, minimumQty: true, rate: true } },
            store: { select: { storeName: true } },
          },
        });
        plainRows = rows.map((r) => {
          const qty = Number(r.onHandQty || 0);
          const rate = r.product?.rate != null ? Number(r.product.rate) : 0;
          return {
            Store: r.store?.storeName || r.storeId,
            "Product Code": r.product?.productCode || "",
            "Product Name": r.product?.productName || "",
            "On-Hand Qty": toNum(r.onHandQty),
            "Minimum Qty": toNum(r.product?.minimumQty),
            Rate: toNum(r.product?.rate),
            "Stock Value": Math.round(qty * rate * 100) / 100,
            "Last Updated": formatDate(r.updatedAt),
          };
        });
        break;
      }
      case "EMPLOYEES": {
        const rows = await livePrisma.employee.findMany({
          include: {
            department: { select: { name: true } },
            role: { select: { name: true } },
            shift: { select: { shiftName: true } },
          },
          orderBy: { empCode: "asc" },
        });
        plainRows = rows.map((r) => ({
          "Employee Code": r.empCode,
          "Full Name": r.fullName || "",
          Department: r.department?.name || "",
          Designation: r.designation || "",
          Role: r.role?.name || "",
          Shift: r.shift?.shiftName || "",
          "Employee Type": r.employeeType || "",
          Category: r.employeeCategory || "",
          Mobile: r.mobile || "",
          "Personal Mobile": r.personalMobile || "",
          Email: r.email || "",
          Gender: r.gender || "",
          "Date of Birth": formatDate(r.dateOfBirth),
          "Date of Joining": formatDate(r.dateOfJoining),
          "Salary Type": r.salaryType || "",
          "Basic Salary": toNum(r.basicSalary),
          "Gross Salary": toNum(r.grossSalary),
          "Payment Mode": r.paymentMode || "",
          "Bank Name": r.bankName || "",
          "Account Number": r.accountNumber || "",
          "IFSC Code": r.ifscCode || "",
          Status: r.status,
        }));
        break;
      }
      case "SALES_REPS": {
        const rows = await livePrisma.salesRepDailyEntry.findMany({
          where: fyFilter
            ? { entryDate: { gte: fyFilter.start, lte: fyFilter.end } }
            : undefined,
          include: {
            salesRep: {
              include: { employee: { select: { fullName: true, empCode: true } } },
            },
            customer: { select: { customerCode: true, firmName: true } },
          },
          orderBy: { entryDate: "desc" },
        });
        plainRows = rows.map((r) => ({
          "Entry Date": formatDate(r.entryDate),
          "Rep Code": r.salesRep?.repCode || "",
          "Sales Rep Name": r.salesRep?.employee?.fullName || "",
          Region: r.salesRep?.region || "",
          "Customer Code": r.customer?.customerCode || "",
          "Customer Name": r.customer?.firmName || "",
          "Collected Amount": toNum(r.collectedAmount),
          "Payment Mode": r.paymentMode || "",
          "Reference / Cheque No": r.referenceNo || "",
          "Promised Date": formatDate(r.promisedDate),
          Status: r.status || "",
          Remarks: r.remarks || "",
        }));
        break;
      }
      case "TELECALLERS": {
        const [callLogs, followUps] = await Promise.all([
          livePrisma.telecallerCallLog.findMany({
            where: fyFilter
              ? { calledAt: { gte: fyFilter.start, lte: fyFilter.end } }
              : undefined,
            include: {
              telecaller: {
                include: { employee: { select: { fullName: true } } },
              },
              customer: { select: { customerCode: true, firmName: true } },
            },
            orderBy: { calledAt: "desc" },
          }),
          livePrisma.telecallerFollowUp.findMany({
            where: fyFilter
              ? { scheduledAt: { gte: fyFilter.start, lte: fyFilter.end } }
              : undefined,
            include: {
              telecaller: {
                include: { employee: { select: { fullName: true } } },
              },
              customer: { select: { customerCode: true, firmName: true } },
            },
            orderBy: { scheduledAt: "desc" },
          }),
        ]);
        plainRows = [
          ...callLogs.map((r) => ({
            "Record Type": "Call Log",
            "Date": formatDate(r.calledAt),
            "Telecaller Code": r.telecaller?.telecallerCode || "",
            "Telecaller Name": r.telecaller?.employee?.fullName || "",
            "Customer Code": r.customer?.customerCode || "",
            "Customer Name": r.customer?.firmName || "",
            Status: r.callStatus,
            "Purpose / Task": r.callPurpose || "",
            Outcome: r.callOutcome || "",
            "Duration (Sec)": r.durationSeconds ?? "",
            Notes: r.callNotes || "",
          })),
          ...followUps.map((f) => ({
            "Record Type": "Follow-Up",
            "Date": formatDate(f.scheduledAt),
            "Telecaller Code": f.telecaller?.telecallerCode || "",
            "Telecaller Name": f.telecaller?.employee?.fullName || "",
            "Customer Code": f.customer?.customerCode || "",
            "Customer Name": f.customer?.firmName || "",
            Status: f.status,
            "Purpose / Task": "Scheduled Follow-Up",
            Outcome: f.completedAt ? `Completed on ${formatDate(f.completedAt)}` : "",
            "Duration (Sec)": "",
            Notes: f.notes || "",
          })),
        ];
        break;
      }
      default:
        throw new ApiError(400, `Unsupported export module: ${options.module}`);
    }

    const todayDmy = formatDate(new Date());
    const rangeTag = fyFilter
      ? `From-${formatDate(fyFilter.start)}_To-${formatDate(fyFilter.end)}`
      : "All-Dates";
    const baseExportName = `sunsea_${mod.toLowerCase()}_${rangeTag}_Exported-${todayDmy}`;

    if (format === "json") {
      return {
        fileName: `${baseExportName}.json`,
        mimeType: "application/json",
        content: Buffer.from(JSON.stringify(plainRows, null, 2), "utf8"),
      };
    }

    const headers = plainRows.length > 0 ? Object.keys(plainRows[0]) : [];

    if (format === "xls") {
      const esc = (val: any) =>
        String(val ?? "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");

      const colWidths = headers.map((h) => {
        let maxLen = h.length;
        for (const row of plainRows) {
          const len = String(row[h] ?? "").length;
          if (len > maxLen) maxLen = len;
        }
        const pt = Math.min(280, Math.max(80, (maxLen + 3) * 6.5));
        return `<Column ss:AutoFitWidth="1" ss:Width="${pt.toFixed(1)}"/>`;
      });

      const headerXml = headers
        .map((h) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${esc(h)}</Data></Cell>`)
        .join("");

      const bodyXml = plainRows
        .map(
          (row) =>
            `<Row>${headers
              .map((h) => {
                const v = row[h];
                if (typeof v === "number" && Number.isFinite(v)) {
                  return `<Cell><Data ss:Type="Number">${v}</Data></Cell>`;
                }
                return `<Cell><Data ss:Type="String">${esc(v)}</Data></Cell>`;
              })
              .join("")}</Row>`
        )
        .join("");

      const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Header">
      <Font ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#0F172A" ss:Pattern="Solid"/>
    </Style>
  </Styles>
  <Worksheet ss:Name="${esc(mod)}">
    <Table>
      ${colWidths.join("")}
      <Row>${headerXml}</Row>
      ${bodyXml}
    </Table>
  </Worksheet>
</Workbook>`;
      return {
        fileName: `${baseExportName}.xls`,
        mimeType: "application/vnd.ms-excel",
        content: Buffer.from(xml, "utf8"),
      };
    }

    // CSV
    const csvEscape = (val: any) => {
      const s = String(val ?? "");
      if (s.includes(",") || s.includes('"') || s.includes("\n")) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };
    const lines = [
      headers.map(csvEscape).join(","),
      ...plainRows.map((row) => headers.map((h) => csvEscape(row[h])).join(",")),
    ];
    return {
      fileName: `${baseExportName}.csv`,
      mimeType: "text/csv;charset=utf-8",
      content: Buffer.from("\uFEFF" + lines.join("\r\n"), "utf8"),
    };
  }

  // ── 3. Chunked & Direct Upload + Verification ──────────────────────────────
  async initChunkUpload(input: { fileName: string; totalSize: number; totalChunks: number }) {
    const cleanName = path.basename(input.fileName || "backup.DAT").replace(/[^a-zA-Z0-9._-]/g, "_");
    const lowerName = cleanName.toLowerCase();
    if (!lowerName.endsWith(".dat") && !lowerName.endsWith(".zip") && !lowerName.endsWith(".sunsea")) {
      throw new ApiError(400, "Only .DAT (or .zip / .sunsea) backup files are supported.");
    }
    const totalChunks = Math.max(1, Number(input.totalChunks) || 1);
    const uploadId = `upl-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    await fs.promises.mkdir(getChunkDir(), { recursive: true });
    await fs.promises.writeFile(
      path.join(getChunkDir(), `${uploadId}.meta.json`),
      JSON.stringify({
        uploadId,
        fileName: cleanName,
        totalSize: input.totalSize,
        totalChunks,
        receivedChunks: [],
        createdAt: new Date().toISOString(),
      })
    );
    return { uploadId, fileName: cleanName };
  }

  async appendChunk(uploadId: string, chunkIndex: number, buffer: Buffer) {
    if (!/^[a-zA-Z0-9_-]+$/.test(uploadId)) {
      throw new ApiError(400, "Invalid uploadId.");
    }
    const metaPath = path.join(getChunkDir(), `${uploadId}.meta.json`);
    if (!fs.existsSync(metaPath)) {
      throw new ApiError(404, "Upload session not found or expired.");
    }
    const meta = JSON.parse(await fs.promises.readFile(metaPath, "utf8"));
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= Number(meta.totalChunks)) {
      throw new ApiError(400, `Invalid chunk index ${chunkIndex}.`);
    }

    const chunkFile = path.join(getChunkDir(), `${uploadId}.chunk.${chunkIndex}`);
    await fs.promises.writeFile(chunkFile, buffer);

    const receivedSet = new Set<number>(Array.isArray(meta.receivedChunks) ? meta.receivedChunks : []);
    receivedSet.add(chunkIndex);
    meta.receivedChunks = Array.from(receivedSet).sort((a, b) => a - b);
    await fs.promises.writeFile(metaPath, JSON.stringify(meta));
    return {
      uploadId,
      chunkIndex,
      receivedCount: meta.receivedChunks.length,
      totalChunks: meta.totalChunks,
    };
  }

  async finalizeChunkUpload(uploadId: string) {
    if (!/^[a-zA-Z0-9_-]+$/.test(uploadId)) {
      throw new ApiError(400, "Invalid uploadId.");
    }
    const metaPath = path.join(getChunkDir(), `${uploadId}.meta.json`);
    if (!fs.existsSync(metaPath)) {
      throw new ApiError(404, "Upload session not found.");
    }

    const meta = JSON.parse(await fs.promises.readFile(metaPath, "utf8"));
    const totalChunks = Number(meta.totalChunks) || 0;
    const chunkFiles: string[] = [];
    for (let i = 0; i < totalChunks; i++) {
      const cf = path.join(getChunkDir(), `${uploadId}.chunk.${i}`);
      if (!fs.existsSync(cf)) {
        throw new ApiError(400, `Upload incomplete: missing chunk ${i + 1} of ${totalChunks}. Please retry upload.`);
      }
      chunkFiles.push(cf);
    }

    await fs.promises.mkdir(getUploadStagingDir(), { recursive: true });
    const finalPath = path.join(
      getUploadStagingDir(),
      `${Date.now()}-${meta.fileName}`
    );

    try {
      const writeStream = fs.createWriteStream(finalPath);
      await new Promise<void>((resolve, reject) => {
        writeStream.on("error", reject);
        (async () => {
          for (const cf of chunkFiles) {
            const buf = await fs.promises.readFile(cf);
            if (!writeStream.write(buf)) {
              await new Promise<void>((r) => writeStream.once("drain", r));
            }
          }
          writeStream.end(() => resolve());
        })().catch(reject);
      });

      const header = await inspectSunseaArchive(finalPath);
      const stat = await fs.promises.stat(finalPath);
      return {
        uploadedPath: finalPath,
        fileName: meta.fileName,
        sizeBytes: stat.size,
        header,
      };
    } catch (err) {
      await fs.promises.unlink(finalPath).catch(() => {});
      throw err;
    } finally {
      await fs.promises.unlink(metaPath).catch(() => {});
      for (const cf of chunkFiles) {
        await fs.promises.unlink(cf).catch(() => {});
      }
    }
  }

  async inspectUploadedOrStoredBackup(input: {
    backupRecordId?: string;
    uploadedPath?: string;
    password?: string;
  }) {
    const { filePath, fileName } = await this.resolveArchiveSource(input);
    const header = await inspectSunseaArchive(filePath);
    const currentSchemaVersion = await getCurrentSchemaVersion();
    const stat = await fs.promises.stat(filePath);

    if (header.encrypted && !input.password) {
      return {
        fileName,
        uploadedPath: filePath,
        sizeBytes: stat.size,
        encrypted: true,
        requiresPassword: true,
        verified: false,
        schemaCompatible:
          header.manifestSummary.schemaVersion === currentSchemaVersion,
        currentSchemaVersion,
        manifest: header.manifestSummary,
      };
    }

    const { payload } = await readAndVerifySunseaArchive(
      filePath,
      input.password
    );
    return {
      fileName,
      uploadedPath: filePath,
      sizeBytes: stat.size,
      encrypted: header.encrypted,
      requiresPassword: false,
      verified: true,
      hmacValid: true,
      checksumValid: true,
      schemaCompatible:
        payload.manifest.schemaVersion === currentSchemaVersion,
      currentSchemaVersion,
      manifest: payload.manifest,
    };
  }

  private async resolveArchiveSource(input: {
    backupRecordId?: string;
    uploadedPath?: string;
    sourceFileName?: string;
  }): Promise<{ filePath: string; fileName: string; backupRecordId?: string }> {
    if (input.backupRecordId) {
      const rec = await livePrisma.backupRecord.findUnique({
        where: { id: input.backupRecordId },
      });
      if (!rec || !rec.filePath) {
        throw new ApiError(404, "Selected backup record has no archive file on server.");
      }
      const safePath = resolveSafeBackupPath(rec.filePath);
      if (!fs.existsSync(safePath)) {
        throw new ApiError(404, "Selected backup archive file was not found on disk.");
      }
      return { filePath: safePath, fileName: rec.fileName, backupRecordId: rec.id };
    }

    if (input.uploadedPath) {
      const safePath = resolveSafeBackupPath(input.uploadedPath);
      if (!fs.existsSync(safePath)) {
        throw new ApiError(404, "Uploaded backup archive file not found on disk.");
      }
      return {
        filePath: safePath,
        fileName: input.sourceFileName || path.basename(safePath),
      };
    }

    throw new ApiError(400, "Either backupRecordId or uploadedPath must be provided.");
  }

  // ── 4. View Restore (Default · Safe · Isolated PostgreSQL Schema) ──────────
  async startViewRestore(input: {
    backupRecordId?: string;
    uploadedPath?: string;
    sourceFileName?: string;
    password?: string;
    notes?: string;
    userId?: string;
    userName?: string;
  }) {
    const source = await this.resolveArchiveSource(input);
    const { payload } = await readAndVerifySunseaArchive(
      source.filePath,
      input.password
    );

    const restoreId = generateRestoreId();
    const schemaName = `sunsea_restore_${restoreId.replace(/-/g, "_")}`;

    await populateIsolatedViewSchema(schemaName, payload.tables);

    // Track whether the file is in staged uploads (cleanable separately) vs main archive
    const isStagedUpload = path
      .resolve(source.filePath)
      .startsWith(path.resolve(getUploadStagingDir()) + path.sep);

    const session = await livePrisma.restoreSession.create({
      data: {
        restoreId,
        schemaName,
        backupRecordId: source.backupRecordId || null,
        sourceFileName: source.fileName,
        uploadedFilePath: isStagedUpload ? source.filePath : null,
        mode: "VIEW_RESTORE",
        status: "ACTIVE",
        scope: payload.manifest.scope,
        backupCreatedAt: new Date(payload.manifest.createdAt),
        appVersion: payload.manifest.appVersion,
        schemaVersion: payload.manifest.schemaVersion,
        checksumSha256: payload.manifest.checksumSha256,
        rowCountTotal: payload.manifest.rowCountTotal,
        notes: input.notes || null,
        restoredBy: input.userId || null,
        restoredByName: input.userName || "Admin",
      },
    });

    invalidateRestoreSessionCache(restoreId);

    await logAudit(
      "RESTORE_VIEW",
      session.id,
      AuditAction.CREATE,
      input.userId,
      `${restoreId} (${source.fileName})`
    ).catch(() => {});

    return {
      ...session,
      viewUrl: `/${restoreId}/dashboard`,
    };
  }

  // ── 5. Full Restore (Disaster Only · Super Admin · Backup-First) ───────────
  async executeFullRestore(input: {
    backupRecordId?: string;
    uploadedPath?: string;
    sourceFileName?: string;
    password?: string;
    confirmText: string;
    adminPassword: string;
    notes?: string;
    userId: string;
    userName?: string;
  }) {
    if (input.confirmText?.trim() !== "RESTORE LIVE DATABASE") {
      throw new ApiError(
        400,
        'Confirmation phrase mismatch. Type exact text: "RESTORE LIVE DATABASE".'
      );
    }

    if (!input.adminPassword) {
      throw new ApiError(400, "Super Admin password is required for Full Restore.");
    }

    // Verify Super Admin password against live database
    const isAdminTable = input.userId.startsWith("admin_");
    let passwordOk = false;
    if (isAdminTable) {
      const admin = await livePrisma.admin.findUnique({
        where: { id: BigInt(input.userId.replace("admin_", "")) },
        select: { passwordHash: true },
      });
      if (admin) {
        passwordOk = await comparePassword(input.adminPassword, admin.passwordHash);
      }
    } else {
      const user = await livePrisma.user.findUnique({
        where: { userId: input.userId },
        select: { passwordHash: true },
      });
      if (user) {
        passwordOk = await comparePassword(input.adminPassword, user.passwordHash);
      }
    }

    if (!passwordOk) {
      throw new ApiError(400, "Super Admin password verification failed.");
    }

    const source = await this.resolveArchiveSource(input);
    const { payload } = await readAndVerifySunseaArchive(
      source.filePath,
      input.password
    );

    if (payload.manifest.scope !== "FULL") {
      throw new ApiError(
        400,
        `Full Restore requires a FULL backup archive (received ${payload.manifest.scope}). Use View Restore to inspect partial/FY backups safely.`
      );
    }

    // Mandatory safety backup BEFORE modifying live tables
    const safetyBackup = await this.createBackup({
      scope: "FULL",
      mode: "PRE_RESTORE_SAFETY",
      storageTarget: "LOCAL",
      notes: `Auto safety snapshot before Full Restore from ${source.fileName}`,
      userId: input.userId,
      userName: input.userName,
    });

    if (!safetyBackup?.id || !safetyBackup.filePath || !fs.existsSync(safetyBackup.filePath)) {
      throw new ApiError(
        500,
        "Pre-Restore Safety Backup could not be verified on disk. Full Restore aborted to protect live data."
      );
    }

    await applyFullRestoreToPublic(payload.tables, payload.sequences);

    const restoredUploadCount =
      env.STORAGE_DRIVER === "local" || payload.uploads.length > 0
        ? await restoreLocalUploads(payload.uploads)
        : 0;

    const restoreId = generateRestoreId();
    const session = await livePrisma.restoreSession.create({
      data: {
        restoreId,
        schemaName: "public",
        backupRecordId: source.backupRecordId || null,
        sourceFileName: source.fileName,
        uploadedFilePath: source.filePath,
        mode: "FULL_RESTORE",
        status: "APPLIED_FULL",
        scope: payload.manifest.scope,
        backupCreatedAt: new Date(payload.manifest.createdAt),
        appVersion: payload.manifest.appVersion,
        schemaVersion: payload.manifest.schemaVersion,
        checksumSha256: payload.manifest.checksumSha256,
        rowCountTotal: payload.manifest.rowCountTotal,
        notes: input.notes || `Safety backup: ${safetyBackup.backupCode}`,
        restoredBy: input.userId,
        restoredByName: input.userName || "Super Admin",
      },
    });

    await logAudit(
      "FULL_RESTORE",
      session.id,
      AuditAction.UPDATE,
      input.userId,
      `${source.fileName} (Safety: ${safetyBackup.backupCode})`
    ).catch(() => {});

    return {
      session,
      safetyBackupId: safetyBackup.id,
      safetyBackupCode: safetyBackup.backupCode,
      safetyBackupFileName: safetyBackup.fileName,
      restoredUploadCount,
    };
  }

  // ── 6. Restore Session History & Part C Cleanup ────────────────────────────
  async listRestoreSessions() {
    return livePrisma.restoreSession.findMany({
      orderBy: { createdAt: "desc" },
    });
  }

  async getActiveViewRestoreInfo(restoreId: string) {
    const session = await livePrisma.restoreSession.findUnique({
      where: { restoreId },
    });
    if (!session) {
      throw new ApiError(404, `Restore session "${restoreId}" not found.`);
    }
    return session;
  }

  async cleanupRestoreSession(
    restoreId: string,
    options: { deleteData: boolean; userId?: string }
  ) {
    const session = await livePrisma.restoreSession.findUnique({
      where: { restoreId },
    });
    if (!session) {
      throw new ApiError(404, "Restore session not found.");
    }
    if (session.mode !== "VIEW_RESTORE") {
      throw new ApiError(
        400,
        "Only View Restore sessions can be cleaned up from Restore History."
      );
    }

    // Delete uploaded staging archive file if present
    if (session.uploadedFilePath) {
      const safePath = resolveSafeBackupPath(session.uploadedFilePath);
      if (fs.existsSync(safePath)) {
        await fs.promises.unlink(safePath).catch(() => {});
      }
    }

    if (options.deleteData) {
      if (session.schemaName) {
        await dropIsolatedViewSchema(session.schemaName);
      }
      invalidateRestoreSessionCache(restoreId);

      const updated = await livePrisma.restoreSession.update({
        where: { restoreId },
        data: {
          status: "DATA_REMOVED",
          uploadedFilePath: null,
          cleanedAt: new Date(),
          cleanedBy: options.userId || null,
        },
      });
      await logAudit(
        "RESTORE_CLEANUP",
        updated.id,
        AuditAction.DELETE,
        options.userId,
        `${restoreId} (data & file removed)`
      ).catch(() => {});
      return updated;
    }

    // Unchecked ("Delete file only") — keep isolated read-only schema viewable
    const updated = await livePrisma.restoreSession.update({
      where: { restoreId },
      data: {
        status: "FILE_ONLY_REMOVED",
        uploadedFilePath: null,
        cleanedAt: new Date(),
        cleanedBy: options.userId || null,
      },
    });
    await logAudit(
      "RESTORE_CLEANUP",
      updated.id,
      AuditAction.DELETE,
      options.userId,
      `${restoreId} (archive file deleted; view kept)`
    ).catch(() => {});
    return updated;
  }

  // ── 7. Data Verification & Financial Year Rollover ─────────────────────────
  async verifyLiveDataIntegrity() {
    return runDataVerificationCheck();
  }

  async getAccountingPeriodsAndOptions() {
    const periods = await livePrisma.accountingPeriod.findMany({
      orderBy: { startDate: "desc" },
    });
    return {
      periods,
      selectiveModules: Object.keys(SELECTIVE_MODULE_TABLES),
    };
  }

  async rolloverFinancialYear(input: {
    closingPeriodId?: number;
    closingPeriodName?: string;
    nextPeriodName: string;
    nextStartDate: string;
    nextEndDate: string;
    password?: string;
    forceOnWarnings?: boolean;
    clearClosedFyTransactions?: boolean;
    adminPassword?: string;
    userId: string;
    userName?: string;
  }) {
    if (!input.nextPeriodName?.trim()) {
      throw new ApiError(400, "New Financial Year period name is required.");
    }

    let closingPeriod: {
      id: number;
      periodName: string;
      endDate: Date;
      isClosed: boolean;
    } | null = null;

    if (input.closingPeriodId) {
      closingPeriod = await livePrisma.accountingPeriod.findUnique({
        where: { id: input.closingPeriodId },
        select: { id: true, periodName: true, endDate: true, isClosed: true },
      });
      if (!closingPeriod) {
        throw new ApiError(404, "Selected accounting period to close was not found.");
      }
      if (closingPeriod.isClosed) {
        throw new ApiError(400, `Period "${closingPeriod.periodName}" is already closed.`);
      }
    } else if (input.clearClosedFyTransactions) {
      throw new ApiError(
        400,
        "Please select a Financial Year period to close before clearing closed FY transactions."
      );
    }

    if (input.clearClosedFyTransactions) {
      await verifySuperAdminCredentials(input.userId, input.adminPassword || "");
    }

    const verifyReport = await runDataVerificationCheck();
    if (verifyReport.summary.unbalancedVouchers > 0) {
      throw new ApiError(
        400,
        `Cannot rollover Financial Year: ${verifyReport.summary.unbalancedVouchers} unbalanced voucher(s) detected. Fix vouchers first.`
      );
    }
    if (verifyReport.overallStatus === "WARNINGS" && !input.forceOnWarnings) {
      throw new ApiError(
        400,
        "Data verification reported warnings. Review and confirm rollover with warnings acknowledged."
      );
    }

    // Mandatory locked FY archive backup before closing/rolling over
    const fyBackup = await this.createBackup({
      scope: "FULL",
      mode: "FY_ROLLOVER",
      financialYear: closingPeriod?.periodName || input.closingPeriodName,
      password: input.password,
      storageTarget: "LOCAL",
      notes: `Locked Year-End Archive prior to opening ${input.nextPeriodName}`,
      userId: input.userId,
      userName: input.userName,
    });

    if (!fyBackup?.id || !fyBackup.filePath || !fs.existsSync(fyBackup.filePath)) {
      throw new ApiError(
        500,
        "Mandatory Year-End .DAT backup could not be verified on disk. FY Rollover aborted."
      );
    }

    const company = await livePrisma.company.findFirst({ select: { id: true } });
    if (!company) {
      throw new ApiError(400, "Company profile is required to manage Accounting Periods.");
    }

    const createdNextPeriod = await livePrisma.$transaction(async (tx) => {
      if (closingPeriod) {
        await tx.accountingPeriod.update({
          where: { id: closingPeriod.id },
          data: {
            isClosed: true,
            closedAt: new Date(),
            closedBy: input.userId,
          },
        });
      }

      return tx.accountingPeriod.create({
        data: {
          periodName: input.nextPeriodName.trim(),
          startDate: new Date(input.nextStartDate),
          endDate: new Date(input.nextEndDate),
          isClosed: false,
          companyId: company.id,
        },
      });
    });

    let purgeSummary: Awaited<ReturnType<typeof purgeBeforeCutoffDate>> | null = null;
    if (input.clearClosedFyTransactions && closingPeriod) {
      const endYmd = closingPeriod.endDate.toISOString().slice(0, 10);
      const cutoffEnd = new Date(`${endYmd}T23:59:59.999Z`);
      try {
        purgeSummary = await purgeBeforeCutoffDate(cutoffEnd);
      } catch (purgeErr) {
        // Compensate: revert period close/create so FY state stays consistent on purge failure
        await livePrisma.$transaction(async (tx) => {
          await tx.accountingPeriod.delete({ where: { id: createdNextPeriod.id } }).catch(() => {});
          await tx.accountingPeriod.update({
            where: { id: closingPeriod.id },
            data: { isClosed: false, closedAt: null, closedBy: null },
          }).catch(() => {});
        }).catch(() => {});
        throw purgeErr;
      }
    }

    await logAudit(
      "FY_ROLLOVER",
      fyBackup.id,
      AuditAction.UPDATE,
      input.userId,
      `Opened ${input.nextPeriodName} (Archive: ${fyBackup.backupCode}${
        purgeSummary
          ? `, Purged closed FY <= ${closingPeriod?.endDate.toISOString().slice(0, 10)}, Carried forward ${purgeSummary.carriedForwardLedgersCount} ledgers`
          : ""
      })`
    ).catch(() => {});

    return {
      fyBackup: {
        id: fyBackup.id,
        backupCode: fyBackup.backupCode,
        fileName: fyBackup.fileName,
        sizeBytes: fyBackup.sizeBytes.toString(),
      },
      verifyReport,
      purgeSummary,
    };
  }

  async closeAccountingPeriod(id: number, userId: string) {
    const updated = await periodService.closePeriod(id, userId);
    await logAudit(
      "PERIOD_CLOSE",
      String(id),
      AuditAction.UPDATE,
      userId,
      `Closed accounting period "${updated.periodName}"`
    ).catch(() => {});
    return updated;
  }

  async reopenAccountingPeriod(id: number, userId: string, reason?: string) {
    const updated = await periodService.reopenPeriod(id);
    await logAudit(
      "PERIOD_REOPEN",
      String(id),
      AuditAction.UPDATE,
      userId,
      `Reopened accounting period "${updated.periodName}"${reason ? ` — Reason: ${reason}` : ""}`
    ).catch(() => {});
    return updated;
  }

  // ── 8. Scheduled Auto-Backup & Retention ───────────────────────────────────
  buildCronFromFrequency(input: {
    frequency: string;
    timeOfDay?: string;
    dayOfWeek?: number;
    dayOfMonth?: number;
  }): string {
    const [hhRaw, mmRaw] = (input.timeOfDay || "02:00").split(":");
    const hh = Math.min(23, Math.max(0, parseInt(hhRaw || "2", 10) || 0));
    const mm = Math.min(59, Math.max(0, parseInt(mmRaw || "0", 10) || 0));

    switch (input.frequency.toUpperCase()) {
      case "WEEKLY": {
        const dow = Math.min(6, Math.max(0, input.dayOfWeek ?? 0));
        return `${mm} ${hh} * * ${dow}`;
      }
      case "MONTHLY": {
        const dom = Math.min(28, Math.max(1, input.dayOfMonth ?? 1));
        return `${mm} ${hh} ${dom} * *`;
      }
      default:
        return `${mm} ${hh} * * *`;
    }
  }

  async listSchedules() {
    return livePrisma.backupSchedule.findMany({
      orderBy: { createdAt: "desc" },
    });
  }

  async createSchedule(input: {
    name: string;
    frequency: "DAILY" | "WEEKLY" | "MONTHLY";
    timeOfDay: string;
    dayOfWeek?: number;
    dayOfMonth?: number;
    scope?: "FULL" | "FINANCIAL_YEAR";
    financialYear?: string;
    retentionDays?: number;
    storageTarget?: "LOCAL";
    isActive?: boolean;
    userId?: string;
  }) {
    const cronExpression = this.buildCronFromFrequency(input);
    const created = await livePrisma.backupSchedule.create({
      data: {
        name: input.name.trim(),
        frequency: input.frequency,
        cronExpression,
        timeOfDay: input.timeOfDay || "02:00",
        dayOfWeek: input.dayOfWeek ?? null,
        dayOfMonth: input.dayOfMonth ?? null,
        scope: input.scope || "FULL",
        financialYear: input.financialYear || null,
        retentionDays: input.retentionDays ?? 30,
        storageTarget: input.storageTarget || "LOCAL",
        isActive: input.isActive !== undefined ? input.isActive : true,
        createdBy: input.userId || null,
      },
    });
    this.registerScheduleTask(created);
    return created;
  }

  async toggleSchedule(id: string, isActive: boolean) {
    const updated = await livePrisma.backupSchedule.update({
      where: { id },
      data: { isActive },
    });
    if (isActive) {
      this.registerScheduleTask(updated);
    } else {
      const existing = activeCronTasks.get(id);
      if (existing) {
        existing.stop();
        activeCronTasks.delete(id);
      }
    }
    return updated;
  }

  async deleteSchedule(id: string) {
    const existing = activeCronTasks.get(id);
    if (existing) {
      existing.stop();
      activeCronTasks.delete(id);
    }
    await livePrisma.backupSchedule.delete({ where: { id } });
    return { deleted: true };
  }

  async executeSchedule(scheduleId: string, triggeredBy = "Scheduler") {
    const schedule = await livePrisma.backupSchedule.findUnique({
      where: { id: scheduleId },
    });
    if (!schedule) throw new ApiError(404, "Backup schedule not found.");

    try {
      const rec = await this.createBackup({
        scope: (schedule.scope as any) || "FULL",
        financialYear: schedule.financialYear || undefined,
        mode: "SCHEDULED",
        storageTarget: (schedule.storageTarget as any) || "LOCAL",
        retentionDays: schedule.retentionDays,
        notes: `Scheduled backup (${schedule.name})`,
        userName: triggeredBy,
      });

      await livePrisma.backupSchedule.update({
        where: { id: scheduleId },
        data: {
          lastRunAt: new Date(),
          lastStatus: "COMPLETED",
          lastError: null,
        },
      });

      await this.enforceRetentionCleanup();
      return rec;
    } catch (err: any) {
      await livePrisma.backupSchedule
        .update({
          where: { id: scheduleId },
          data: {
            lastRunAt: new Date(),
            lastStatus: "FAILED",
            lastError: err?.message || "Scheduled backup failed",
          },
        })
        .catch(() => {});
      throw err;
    }
  }

  async enforceRetentionCleanup(): Promise<number> {
    const expired = await livePrisma.backupRecord.findMany({
      where: {
        expiresAt: { lt: new Date() },
        status: "COMPLETED",
        mode: "SCHEDULED",
      },
    });
    let removed = 0;
    for (const rec of expired) {
      if (rec.filePath && fs.existsSync(rec.filePath)) {
        await fs.promises.unlink(rec.filePath).catch(() => {});
      }
      await livePrisma.backupRecord
        .update({
          where: { id: rec.id },
          data: { status: "FILE_DELETED", filePath: null },
        })
        .catch(() => {});
      removed++;
    }
    return removed;
  }

  private registerScheduleTask(schedule: {
    id: string;
    name: string;
    cronExpression: string;
    isActive: boolean;
  }) {
    const prev = activeCronTasks.get(schedule.id);
    if (prev) {
      prev.stop();
      activeCronTasks.delete(schedule.id);
    }
    if (!schedule.isActive || !cron.validate(schedule.cronExpression)) return;

    const task = cron.schedule(
      schedule.cronExpression,
      () => {
        this.executeSchedule(schedule.id, "Auto-Scheduler").catch((err) => {
          console.error(`[BackupScheduler] Schedule "${schedule.name}" failed:`, err);
        });
      },
      { timezone: "Asia/Kolkata" }
    );
    activeCronTasks.set(schedule.id, task);
  }

  async initBackupScheduler() {
    try {
      const schedules = await livePrisma.backupSchedule.findMany({
        where: { isActive: true },
      });
      for (const s of schedules) {
        this.registerScheduleTask(s);
      }
      console.log(`✅ Backup scheduler initialized (${schedules.length} active schedule(s))`);
    } catch (err) {
      // Do not crash server if tables haven't been pushed yet on first run
      console.warn("⚠️ Backup scheduler initialization skipped:", (err as any)?.message);
    }
  }
}

export const backupRestoreService = new BackupRestoreService();
