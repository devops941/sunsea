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
    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const scopeSuffix = scope === "FULL" ? "All" : scope;
    const fileName = `sunsea_${dateStamp}_${backupCode}_${scopeSuffix}.DAT`;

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

    let rows: Record<string, any>[] = [];
    const mod = options.module.toUpperCase();

    switch (mod) {
      case "LEDGERS":
        rows = await livePrisma.accountLedger.findMany({
          orderBy: { name: "asc" },
        });
        break;
      case "CUSTOMERS":
        rows = await livePrisma.customer.findMany({
          orderBy: { firmName: "asc" },
        });
        break;
      case "SUPPLIERS":
        rows = await livePrisma.supplier.findMany({
          orderBy: { legalName: "asc" },
        });
        break;
      case "SALES_ORDERS":
        rows = await livePrisma.salesOrder.findMany({
          where: fyFilter
            ? { orderDate: { gte: fyFilter.start, lte: fyFilter.end } }
            : undefined,
          orderBy: { orderDate: "desc" },
        });
        break;
      case "SALES_INVOICES":
        rows = await livePrisma.salesInvoice.findMany({
          where: fyFilter
            ? { invoiceDate: { gte: fyFilter.start, lte: fyFilter.end } }
            : undefined,
          orderBy: { invoiceDate: "desc" },
        });
        break;
      case "PURCHASE_ORDERS":
        rows = await livePrisma.purchaseOrder.findMany({
          where: fyFilter
            ? { poDate: { gte: fyFilter.start, lte: fyFilter.end } }
            : undefined,
          orderBy: { poDate: "desc" },
        });
        break;
      case "VOUCHERS":
        rows = await livePrisma.voucher.findMany({
          where: fyFilter
            ? { date: { gte: fyFilter.start, lte: fyFilter.end } }
            : undefined,
          orderBy: { date: "desc" },
        });
        break;
      case "STOCK":
        rows = await livePrisma.finishedGoodsStock.findMany({
          include: {
            product: { select: { productName: true, productCode: true } },
            store: { select: { storeName: true } },
          },
        });
        break;
      case "EMPLOYEES":
        rows = await livePrisma.employee.findMany({
          orderBy: { empCode: "asc" },
        });
        break;
      default:
        throw new ApiError(400, `Unsupported export module: ${options.module}`);
    }

    const plainRows = rows.map((r) => {
      const obj: Record<string, any> = {};
      for (const [k, v] of Object.entries(r)) {
        if (v instanceof Date) obj[k] = v.toISOString();
        else if (typeof v === "bigint") obj[k] = v.toString();
        else if (v && typeof v === "object" && typeof (v as any).toFixed === "function")
          obj[k] = v.toString();
        else if (v && typeof v === "object") obj[k] = JSON.stringify(v);
        else obj[k] = v ?? "";
      }
      return obj;
    });

    const dateTag = new Date().toISOString().slice(0, 10);
    const fyTag = options.financialYear ? `-${options.financialYear}` : "";

    if (format === "json") {
      return {
        fileName: `sunsea-${mod.toLowerCase()}${fyTag}-${dateTag}.json`,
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
      const headerXml = headers
        .map((h) => `<Cell><Data ss:Type="String">${esc(h)}</Data></Cell>`)
        .join("");
      const bodyXml = plainRows
        .map(
          (row) =>
            `<Row>${headers
              .map((h) => `<Cell><Data ss:Type="String">${esc(row[h])}</Data></Cell>`)
              .join("")}</Row>`
        )
        .join("");
      const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="${esc(mod)}">
    <Table>
      <Row>${headerXml}</Row>
      ${bodyXml}
    </Table>
  </Worksheet>
</Workbook>`;
      return {
        fileName: `sunsea-${mod.toLowerCase()}${fyTag}-${dateTag}.xls`,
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
      fileName: `sunsea-${mod.toLowerCase()}${fyTag}-${dateTag}.csv`,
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
    const uploadId = `upl-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    await fs.promises.mkdir(getChunkDir(), { recursive: true });
    await fs.promises.writeFile(
      path.join(getChunkDir(), `${uploadId}.meta.json`),
      JSON.stringify({
        uploadId,
        fileName: cleanName,
        totalSize: input.totalSize,
        totalChunks: input.totalChunks,
        receivedChunks: [],
        createdAt: new Date().toISOString(),
      })
    );
    await fs.promises.writeFile(path.join(getChunkDir(), `${uploadId}.part`), Buffer.alloc(0));
    return { uploadId, fileName: cleanName };
  }

  async appendChunk(uploadId: string, chunkIndex: number, buffer: Buffer) {
    if (!/^[a-zA-Z0-9_-]+$/.test(uploadId)) {
      throw new ApiError(400, "Invalid uploadId.");
    }
    const metaPath = path.join(getChunkDir(), `${uploadId}.meta.json`);
    const partPath = path.join(getChunkDir(), `${uploadId}.part`);
    if (!fs.existsSync(metaPath) || !fs.existsSync(partPath)) {
      throw new ApiError(404, "Upload session not found or expired.");
    }

    await fs.promises.appendFile(partPath, buffer);
    const meta = JSON.parse(await fs.promises.readFile(metaPath, "utf8"));
    meta.receivedChunks.push(chunkIndex);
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
    const partPath = path.join(getChunkDir(), `${uploadId}.part`);
    if (!fs.existsSync(metaPath) || !fs.existsSync(partPath)) {
      throw new ApiError(404, "Upload session not found.");
    }

    const meta = JSON.parse(await fs.promises.readFile(metaPath, "utf8"));
    await fs.promises.mkdir(getUploadStagingDir(), { recursive: true });
    const finalPath = path.join(
      getUploadStagingDir(),
      `${Date.now()}-${meta.fileName}`
    );
    await fs.promises.rename(partPath, finalPath);
    await fs.promises.unlink(metaPath).catch(() => {});

    const header = await inspectSunseaArchive(finalPath);
    const stat = await fs.promises.stat(finalPath);

    return {
      uploadedPath: finalPath,
      fileName: meta.fileName,
      sizeBytes: stat.size,
      header,
    };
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
      throw new ApiError(401, "Super Admin password verification failed.");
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
      safetyBackupCode: safetyBackup.backupCode,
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
    userId: string;
    userName?: string;
  }) {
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
      financialYear: input.closingPeriodName,
      password: input.password,
      storageTarget: "LOCAL",
      notes: `Locked Year-End Archive prior to opening ${input.nextPeriodName}`,
      userId: input.userId,
      userName: input.userName,
    });

    const company = await livePrisma.company.findFirst({ select: { id: true } });
    if (!company) {
      throw new ApiError(400, "Company profile is required to manage Accounting Periods.");
    }

    await livePrisma.$transaction(async (tx) => {
      if (input.closingPeriodId) {
        await tx.accountingPeriod.update({
          where: { id: input.closingPeriodId },
          data: {
            isClosed: true,
            closedAt: new Date(),
            closedBy: input.userId,
          },
        });
      }

      await tx.accountingPeriod.create({
        data: {
          periodName: input.nextPeriodName.trim(),
          startDate: new Date(input.nextStartDate),
          endDate: new Date(input.nextEndDate),
          isClosed: false,
          companyId: company.id,
        },
      });
    });

    await logAudit(
      "FY_ROLLOVER",
      fyBackup.id,
      AuditAction.UPDATE,
      input.userId,
      `Opened ${input.nextPeriodName} (Archive: ${fyBackup.backupCode})`
    ).catch(() => {});

    return {
      fyBackup: {
        ...fyBackup,
        sizeBytes: fyBackup.sizeBytes.toString(),
      },
      verifyReport,
    };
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
