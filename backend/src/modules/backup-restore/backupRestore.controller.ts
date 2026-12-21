import fs from "fs";
import path from "path";
import { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { ApiResponse } from "../../utils/ApiResponse";
import { ApiError } from "../../utils/ApiError";
import { inspectSunseaArchive } from "./backupArchive.util";
import { backupRestoreService, getUploadStagingDir } from "./backupRestore.service";
import { executeLiveDataPurge, previewLiveDataPurge } from "./liveDataPurge.service";

class BackupRestoreController {
  createBackup = asyncHandler(async (req: Request, res: Response) => {
    const user = req.user;
    const {
      scope,
      financialYear,
      modules,
      password,
      storageTarget,
      retentionDays,
      notes,
    } = req.body || {};

    const created = await backupRestoreService.createBackup({
      scope,
      financialYear,
      modules,
      password,
      storageTarget,
      retentionDays: retentionDays ? Number(retentionDays) : undefined,
      notes,
      userId: user?.userId,
      userName: user?.email || user?.userId || "Admin",
    });

    return res.status(201).json(
      new ApiResponse("Backup created successfully", {
        ...created,
        sizeBytes: created.sizeBytes.toString(),
      })
    );
  });

  listBackups = asyncHandler(async (req: Request, res: Response) => {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 25;
    const scope = (req.query.scope as string) || undefined;
    const mode = (req.query.mode as string) || undefined;
    const status = (req.query.status as string) || undefined;

    const result = await backupRestoreService.listBackups({
      page,
      limit,
      scope,
      mode,
      status,
    });
    return res
      .status(200)
      .json(new ApiResponse("Backup history fetched", result));
  });

  downloadBackup = asyncHandler(async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const { fileName, filePath } =
      await backupRestoreService.getBackupFileForDownload(id);
    return res.download(filePath, fileName);
  });

  deleteBackup = asyncHandler(async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const result = await backupRestoreService.deleteBackupRecord(
      id,
      req.user?.userId
    );
    return res
      .status(200)
      .json(new ApiResponse("Backup record deleted", result));
  });

  exportReadable = asyncHandler(async (req: Request, res: Response) => {
    const module = (req.query.module as string) || "LEDGERS";
    const format = ((req.query.format as string) || "csv") as "csv" | "xls" | "json";
    const financialYear = (req.query.financialYear as string) || undefined;

    const file = await backupRestoreService.exportReadableData({
      module,
      format,
      financialYear,
    });

    res.setHeader("Content-Type", file.mimeType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${file.fileName}"`
    );
    return res.status(200).send(file.content);
  });

  // ── Direct upload (multipart single file) ──────────────────────────────────
  uploadSingle = asyncHandler(async (req: Request, res: Response) => {
    const file = req.file;
    if (!file) {
      throw new ApiError(400, "No .DAT backup file uploaded.");
    }

    await fs.promises.mkdir(getUploadStagingDir(), { recursive: true });
    const header = await inspectSunseaArchive(file.path);

    return res.status(200).json(
      new ApiResponse("Backup archive uploaded", {
        uploadedPath: file.path,
        fileName: path.basename(file.originalname),
        sizeBytes: file.size,
        header,
      })
    );
  });

  // ── Chunked upload (for 200MB+ archives) ──────────────────────────────────
  initChunkUpload = asyncHandler(async (req: Request, res: Response) => {
    const { fileName, totalSize, totalChunks } = req.body || {};
    const result = await backupRestoreService.initChunkUpload({
      fileName,
      totalSize: Number(totalSize) || 0,
      totalChunks: Number(totalChunks) || 1,
    });
    return res.status(200).json(new ApiResponse("Chunk upload initialized", result));
  });

  appendChunk = asyncHandler(async (req: Request, res: Response) => {
    const uploadId = req.params.uploadId as string;
    const chunkIndex = Number(req.body?.chunkIndex ?? req.query.chunkIndex ?? 0);
    if (!req.file?.buffer) {
      throw new ApiError(400, "Chunk binary data is required.");
    }
    const result = await backupRestoreService.appendChunk(
      uploadId,
      chunkIndex,
      req.file.buffer
    );
    return res.status(200).json(new ApiResponse("Chunk uploaded", result));
  });

  finalizeChunkUpload = asyncHandler(async (req: Request, res: Response) => {
    const uploadId = req.params.uploadId as string;
    const result = await backupRestoreService.finalizeChunkUpload(uploadId);
    return res
      .status(200)
      .json(new ApiResponse("Upload assembled and inspected", result));
  });

  verifyBackup = asyncHandler(async (req: Request, res: Response) => {
    const { backupRecordId, uploadedPath, password } = req.body || {};
    const result = await backupRestoreService.inspectUploadedOrStoredBackup({
      backupRecordId,
      uploadedPath,
      password,
    });
    return res
      .status(200)
      .json(new ApiResponse("Backup verification complete", result));
  });

  // ── Restore Modes ──────────────────────────────────────────────────────────
  startViewRestore = asyncHandler(async (req: Request, res: Response) => {
    const { backupRecordId, uploadedPath, sourceFileName, password, notes } =
      req.body || {};
    const session = await backupRestoreService.startViewRestore({
      backupRecordId,
      uploadedPath,
      sourceFileName,
      password,
      notes,
      userId: req.user?.userId,
      userName: req.user?.email || req.user?.userId || "Admin",
    });
    return res.status(201).json(
      new ApiResponse(
        "Isolated View Restore ready. Opening in Read-Only mode.",
        session
      )
    );
  });

  executeFullRestore = asyncHandler(async (req: Request, res: Response) => {
    const {
      backupRecordId,
      uploadedPath,
      sourceFileName,
      password,
      confirmText,
      adminPassword,
      notes,
    } = req.body || {};

    const result = await backupRestoreService.executeFullRestore({
      backupRecordId,
      uploadedPath,
      sourceFileName,
      password,
      confirmText,
      adminPassword,
      notes,
      userId: req.user?.userId || "",
      userName: req.user?.email || req.user?.userId || "Super Admin",
    });

    return res.status(200).json(
      new ApiResponse(
        "Full Restore applied cleanly. Safety backup preserved.",
        result
      )
    );
  });

  // ── Restore History, Active Banner Info & Cleanup ─────────────────────────
  listRestoreSessions = asyncHandler(async (_req: Request, res: Response) => {
    const sessions = await backupRestoreService.listRestoreSessions();
    return res
      .status(200)
      .json(new ApiResponse("Restore sessions fetched", sessions));
  });

  getRestoreSessionInfo = asyncHandler(async (req: Request, res: Response) => {
    const restoreId = req.params.restoreId as string;
    const info = await backupRestoreService.getActiveViewRestoreInfo(restoreId);
    return res
      .status(200)
      .json(new ApiResponse("Restore session info fetched", info));
  });

  cleanupRestoreSession = asyncHandler(async (req: Request, res: Response) => {
    const restoreId = req.params.restoreId as string;
    const deleteData = Boolean(req.body?.deleteData);
    const updated = await backupRestoreService.cleanupRestoreSession(restoreId, {
      deleteData,
      userId: req.user?.userId,
    });
    return res
      .status(200)
      .json(
        new ApiResponse(
          deleteData
            ? "Restored data copy and uploaded archive removed."
            : "Uploaded archive file removed; restored data remains viewable.",
          updated
        )
      );
  });

  // ── Verification & Financial Year Rollover ─────────────────────────────────
  verifyData = asyncHandler(async (_req: Request, res: Response) => {
    const report = await backupRestoreService.verifyLiveDataIntegrity();
    return res
      .status(200)
      .json(new ApiResponse("Data integrity verification complete", report));
  });

  getMetaOptions = asyncHandler(async (_req: Request, res: Response) => {
    const meta = await backupRestoreService.getAccountingPeriodsAndOptions();
    return res
      .status(200)
      .json(new ApiResponse("Backup options fetched", meta));
  });

  rolloverFinancialYear = asyncHandler(async (req: Request, res: Response) => {
    const {
      closingPeriodId,
      closingPeriodName,
      nextPeriodName,
      nextStartDate,
      nextEndDate,
      password,
      forceOnWarnings,
    } = req.body || {};

    const result = await backupRestoreService.rolloverFinancialYear({
      closingPeriodId: closingPeriodId ? Number(closingPeriodId) : undefined,
      closingPeriodName,
      nextPeriodName,
      nextStartDate,
      nextEndDate,
      password,
      forceOnWarnings: Boolean(forceOnWarnings),
      userId: req.user?.userId || "",
      userName: req.user?.email || req.user?.userId || "Super Admin",
    });

    return res
      .status(200)
      .json(new ApiResponse("Financial Year archived and rolled over", result));
  });

  // ── Schedules ──────────────────────────────────────────────────────────────
  listSchedules = asyncHandler(async (_req: Request, res: Response) => {
    const schedules = await backupRestoreService.listSchedules();
    return res
      .status(200)
      .json(new ApiResponse("Backup schedules fetched", schedules));
  });

  createSchedule = asyncHandler(async (req: Request, res: Response) => {
    const schedule = await backupRestoreService.createSchedule({
      ...req.body,
      userId: req.user?.userId,
    });
    return res
      .status(201)
      .json(new ApiResponse("Backup schedule created", schedule));
  });

  toggleSchedule = asyncHandler(async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const isActive = Boolean(req.body?.isActive);
    const updated = await backupRestoreService.toggleSchedule(id, isActive);
    return res
      .status(200)
      .json(new ApiResponse("Backup schedule updated", updated));
  });

  deleteSchedule = asyncHandler(async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const result = await backupRestoreService.deleteSchedule(id);
    return res
      .status(200)
      .json(new ApiResponse("Backup schedule deleted", result));
  });

  runScheduleNow = asyncHandler(async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const rec = await backupRestoreService.executeSchedule(
      id,
      req.user?.email || req.user?.userId || "Manual Trigger"
    );
    return res.status(200).json(
      new ApiResponse("Scheduled backup executed", {
        ...rec,
        sizeBytes: rec.sizeBytes.toString(),
      })
    );
  });

  // ── Clear / Purge Live Data (After Mandatory Safety Backup) ────────────────
  previewLivePurge = asyncHandler(async (req: Request, res: Response) => {
    const { option, cutoffDate } = req.body || {};
    const preview = await previewLiveDataPurge({
      option: option === "CUTOFF_DATE" ? "CUTOFF_DATE" : "CLEAR_ALL",
      cutoffDate,
    });
    return res
      .status(200)
      .json(new ApiResponse("Live data purge preview computed", preview));
  });

  executeLivePurge = asyncHandler(async (req: Request, res: Response) => {
    const {
      option,
      cutoffDate,
      resetStockBalances,
      backupPassword,
      confirmText,
      adminPassword,
    } = req.body || {};

    const result = await executeLiveDataPurge({
      option: option === "CUTOFF_DATE" ? "CUTOFF_DATE" : "CLEAR_ALL",
      cutoffDate,
      resetStockBalances: Boolean(resetStockBalances),
      backupPassword,
      confirmText,
      adminPassword,
      userId: req.user?.userId || "",
      userName: req.user?.email || req.user?.userId || "Super Admin",
    });

    return res
      .status(200)
      .json(new ApiResponse("Live data purged after mandatory backup", result));
  });
}

export default new BackupRestoreController();
