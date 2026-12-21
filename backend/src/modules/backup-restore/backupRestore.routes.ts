import fs from "fs";
import path from "path";
import { Router } from "express";
import multer from "multer";
import { authMiddleware } from "../../middleware/auth.middleware";
import {
  requirePermission,
  requireSuperAdmin,
} from "../../middleware/permission.middleware";
import { ApiError } from "../../utils/ApiError";
import backupRestoreController from "./backupRestore.controller";
import { getUploadStagingDir } from "./backupRestore.service";

const router = Router();

const diskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = getUploadStagingDir();
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const safeName = path
      .basename(file.originalname || "backup.DAT")
      .replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, `${Date.now()}-${safeName}`);
  },
});

const uploadArchiveMiddleware = multer({
  storage: diskStorage,
  limits: { fileSize: 1024 * 1024 * 1024 }, // 1 GB max archive
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.toLowerCase();
    if (!lower.endsWith(".dat") && !lower.endsWith(".zip") && !lower.endsWith(".sunsea")) {
      return cb(new ApiError(400, "Only .DAT (or .zip / .sunsea) backup archives are allowed."));
    }
    cb(null, true);
  },
});

const uploadChunkMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB per chunk
});

router.use(authMiddleware);

// Metadata & Data Verification
router.get(
  "/meta",
  requirePermission("backup-restore.view"),
  backupRestoreController.getMetaOptions
);
router.post(
  "/verify-data",
  requirePermission("backup-restore.view"),
  backupRestoreController.verifyData
);

// Backup Creation, History, Download, Readable Export, Delete
router.get(
  "/backups",
  requirePermission("backup-restore.view"),
  backupRestoreController.listBackups
);
router.post(
  "/backups",
  requirePermission("backup-restore.create"),
  backupRestoreController.createBackup
);
router.get(
  "/backups/:id/download",
  requirePermission("backup-restore.export"),
  backupRestoreController.downloadBackup
);
router.delete(
  "/backups/:id",
  requirePermission("backup-restore.delete"),
  backupRestoreController.deleteBackup
);
router.get(
  "/export",
  requirePermission("backup-restore.export"),
  backupRestoreController.exportReadable
);

// Backup File Upload & Verification (Direct + Chunked 200MB+)
router.post(
  "/upload",
  requirePermission("backup-restore.restore"),
  uploadArchiveMiddleware.single("file"),
  backupRestoreController.uploadSingle
);
router.post(
  "/upload/init",
  requirePermission("backup-restore.restore"),
  backupRestoreController.initChunkUpload
);
router.post(
  "/upload/:uploadId/chunk",
  requirePermission("backup-restore.restore"),
  uploadChunkMiddleware.single("chunk"),
  backupRestoreController.appendChunk
);
router.post(
  "/upload/:uploadId/finalize",
  requirePermission("backup-restore.restore"),
  backupRestoreController.finalizeChunkUpload
);
router.post(
  "/verify-file",
  requirePermission("backup-restore.restore"),
  backupRestoreController.verifyBackup
);
router.get(
  "/server-files",
  requirePermission("backup-restore.restore"),
  backupRestoreController.listServerFiles
);

// Restore Execution & Sessions History
router.get(
  "/restores",
  requirePermission("backup-restore.view"),
  backupRestoreController.listRestoreSessions
);
router.get(
  "/restores/:restoreId",
  requirePermission("backup-restore.view"),
  backupRestoreController.getRestoreSessionInfo
);
router.post(
  "/restores/view",
  requirePermission("backup-restore.restore"),
  backupRestoreController.startViewRestore
);
router.post(
  "/restores/full",
  requireSuperAdmin(),
  backupRestoreController.executeFullRestore
);
router.delete(
  "/restores/:restoreId",
  requirePermission("backup-restore.delete"),
  backupRestoreController.cleanupRestoreSession
);

// Financial Year Archive & Rollover (Super Admin only)
router.post(
  "/fy-rollover",
  requireSuperAdmin(),
  backupRestoreController.rolloverFinancialYear
);
router.post(
  "/periods/:id/close",
  requireSuperAdmin(),
  backupRestoreController.closeAccountingPeriod
);
router.post(
  "/periods/:id/reopen",
  requireSuperAdmin(),
  backupRestoreController.reopenAccountingPeriod
);

// Clear / Purge Live Data After Backup (Super Admin only)
router.post(
  "/purge-live/preview",
  requireSuperAdmin(),
  backupRestoreController.previewLivePurge
);
router.post(
  "/purge-live",
  requireSuperAdmin(),
  backupRestoreController.executeLivePurge
);

// Automated Schedules
router.get(
  "/schedules",
  requirePermission("backup-restore.view"),
  backupRestoreController.listSchedules
);
router.post(
  "/schedules",
  requirePermission("backup-restore.create"),
  backupRestoreController.createSchedule
);
router.patch(
  "/schedules/:id/toggle",
  requirePermission("backup-restore.create"),
  backupRestoreController.toggleSchedule
);
router.post(
  "/schedules/:id/run",
  requirePermission("backup-restore.create"),
  backupRestoreController.runScheduleNow
);
router.delete(
  "/schedules/:id",
  requirePermission("backup-restore.delete"),
  backupRestoreController.deleteSchedule
);

export default router;
