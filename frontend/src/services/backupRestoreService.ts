import apiClient from "../api/apiClient";

export interface BackupRecordItem {
  id: string;
  backupCode: string;
  fileName: string;
  filePath?: string | null;
  scope: "FULL" | "FINANCIAL_YEAR" | "SELECTIVE" | string;
  scopeDetails?: {
    financialYear?: string;
    modules?: string[];
  } | null;
  mode: "MANUAL" | "SCHEDULED" | "PRE_RESTORE_SAFETY" | "FY_ROLLOVER" | string;
  status: string;
  encrypted: boolean;
  sizeBytes: string;
  checksumSha256?: string | null;
  appVersion?: string | null;
  schemaVersion?: string | null;
  rowCountTotal: number;
  storageTarget: string;
  durationMs?: number | null;
  errorMessage?: string | null;
  notes?: string | null;
  createdBy?: string | null;
  createdByName?: string | null;
  createdAt: string;
  expiresAt?: string | null;
  fileExists?: boolean;
}

export interface BackupScheduleItem {
  id: string;
  name: string;
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  cronExpression: string;
  timeOfDay: string;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  scope: "FULL" | "FINANCIAL_YEAR";
  financialYear?: string | null;
  retentionDays: number;
  storageTarget: string;
  isActive: boolean;
  lastRunAt?: string | null;
  lastStatus?: string | null;
  lastError?: string | null;
  createdAt: string;
}

export interface ServerArchiveFile {
  folder: "archives" | "safety";
  fileName: string;
  serverPath: string;
  sizeBytes: number;
  modifiedAt: string;
  backupRecordId?: string;
  backupCode?: string;
  scope?: string;
  mode?: string;
  encrypted?: boolean;
}

export interface RestoreSessionInfo {
  id: string;
  restoreId: string;
  schemaName?: string | null;
  backupRecordId?: string | null;
  sourceFileName: string;
  uploadedFilePath?: string | null;
  mode: "VIEW_RESTORE" | "FULL_RESTORE" | string;
  status: "ACTIVE" | "DATA_REMOVED" | "FILE_ONLY_REMOVED" | "APPLIED_FULL" | "FAILED" | string;
  scope: string;
  backupCreatedAt?: string | null;
  appVersion?: string | null;
  schemaVersion?: string | null;
  checksumSha256?: string | null;
  rowCountTotal: number;
  notes?: string | null;
  restoredBy?: string | null;
  restoredByName?: string | null;
  createdAt: string;
  cleanedAt?: string | null;
  viewUrl?: string;
}

export interface DataVerificationReport {
  checkedAt: string;
  overallStatus: "HEALTHY" | "WARNINGS" | "ISSUES_FOUND";
  schemaVersion: string;
  checks: {
    key: string;
    label: string;
    status: "PASS" | "WARN" | "FAIL";
    count: number;
    details: string;
    sampleIds?: string[];
  }[];
  summary: {
    totalTables: number;
    activeRestoreSchemas: number;
    unbalancedVouchers: number;
    negativeStockItems: number;
    openAccountingPeriods: number;
  };
}

export interface VerifyFileResult {
  fileName: string;
  uploadedPath: string;
  sizeBytes: number;
  encrypted: boolean;
  requiresPassword: boolean;
  verified: boolean;
  hmacValid?: boolean;
  checksumValid?: boolean;
  schemaCompatible: boolean;
  currentSchemaVersion: string;
  manifest: {
    backupCode: string;
    createdAt: string;
    appVersion: string;
    schemaVersion: string;
    scope: string;
    scopeDetails?: Record<string, any> | null;
    mode: string;
    tableCount: number;
    rowCountTotal: number;
    uploadFileCount: number;
    checksumSha256: string;
  };
}

export interface PurgePreviewResult {
  option: "CUTOFF_DATE" | "CLEAR_ALL";
  cutoffDate?: string;
  counts: {
    vouchers: number;
    salesInvoices: number;
    salesOrders: number;
    grnInvoices: number;
    purchaseOrders: number;
    salesReturns: number;
    purchaseReturns: number;
    expenses: number;
    pettyCashEntries: number;
    productionOrders: number;
    stockJournals: number;
    stockAdjustments: number;
    payrollRuns: number;
    salesRepEntries?: number;
    telecallerLogs?: number;
    auditLogs: number;
  };
  totalRecordsToDelete: number;
  carriedForwardLedgersCount: number;
  mastersPreservedNote: string;
}

export interface PurgeExecutionResult {
  option: "CUTOFF_DATE" | "CLEAR_ALL";
  safetyBackup: {
    id: string;
    backupCode: string;
    fileName: string;
    sizeBytes: string;
  };
  deletedCounts: Record<string, number>;
  carriedForwardLedgersCount: number;
}

export function triggerBackupOverviewRefresh(): void {
  window.dispatchEvent(new CustomEvent("backup-restore:refresh"));
}

const CHUNK_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB chunks (safe under 10 MB proxy/API caps)

const backupRestoreService = {
  async getMetaOptions(): Promise<{
    periods: { id: number; periodName: string; startDate: string; endDate: string; isClosed: boolean }[];
    selectiveModules: string[];
  }> {
    const res = await apiClient.get("/backup-restore/meta");
    return res.data.data;
  },

  async createBackup(payload: {
    scope: "FULL" | "FINANCIAL_YEAR" | "SELECTIVE";
    financialYear?: string;
    modules?: string[];
    password?: string;
    storageTarget?: "LOCAL";
    retentionDays?: number;
    notes?: string;
  }): Promise<BackupRecordItem> {
    const res = await apiClient.post("/backup-restore/backups", payload, {
      timeout: 180000,
    });
    return res.data.data;
  },

  async listBackups(params?: {
    page?: number;
    limit?: number;
    scope?: string;
    mode?: string;
    status?: string;
  }): Promise<{ total: number; page: number; limit: number; items: BackupRecordItem[] }> {
    const res = await apiClient.get("/backup-restore/backups", { params });
    return res.data.data;
  },

  async downloadBackup(id: string, suggestedName?: string): Promise<void> {
    const res = await apiClient.get(`/backup-restore/backups/${id}/download`, {
      responseType: "blob",
      timeout: 300000,
    });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement("a");
    link.href = url;
    link.download = suggestedName || `sunsea-backup-${id}.DAT`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => window.URL.revokeObjectURL(url), 10000);
  },

  async deleteBackup(id: string): Promise<void> {
    await apiClient.delete(`/backup-restore/backups/${id}`);
  },

  async exportReadable(params: {
    module: string;
    format: "csv" | "xls" | "json";
    financialYear?: string;
  }): Promise<void> {
    const res = await apiClient.get("/backup-restore/export", {
      params,
      responseType: "blob",
    });
    const disposition = res.headers["content-disposition"] || "";
    const match = disposition.match(/filename="([^"]+)"/);
    const filename =
      match?.[1] || `sunsea-${params.module.toLowerCase()}.${params.format}`;
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => window.URL.revokeObjectURL(url), 10000);
  },

  /**
   * Smart uploader: uses direct multipart upload for <= 8 MB files,
   * and automatic 5 MB streaming chunked upload for large 200 MB+ archives.
   */
  async uploadBackupArchive(
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<{
    uploadedPath: string;
    fileName: string;
    sizeBytes: number;
    header: any;
  }> {
    if (file.size <= 8 * 1024 * 1024) {
      const form = new FormData();
      form.append("file", file);
      const res = await apiClient.post("/backup-restore/upload", form, {
        timeout: 300000,
        onUploadProgress: (evt) => {
          if (evt.total && onProgress) {
            onProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        },
      });
      return res.data.data;
    }

    // Large file chunked path
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE_BYTES);
    const initRes = await apiClient.post("/backup-restore/upload/init", {
      fileName: file.name,
      totalSize: file.size,
      totalChunks,
    });
    const { uploadId } = initRes.data.data;

    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_SIZE_BYTES;
      const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
      const blob = file.slice(start, end);
      const form = new FormData();
      form.append("chunkIndex", String(i));
      form.append("chunk", blob, `${file.name}.part${i}`);
      await apiClient.post(`/backup-restore/upload/${uploadId}/chunk`, form, {
        timeout: 120000,
      });
      onProgress?.(Math.round(((i + 1) / totalChunks) * 95));
    }

    const finRes = await apiClient.post(
      `/backup-restore/upload/${uploadId}/finalize`,
      {},
      { timeout: 120000 }
    );
    onProgress?.(100);
    return finRes.data.data;
  },

  async verifyBackupFile(payload: {
    backupRecordId?: string;
    uploadedPath?: string;
    password?: string;
  }): Promise<VerifyFileResult> {
    const res = await apiClient.post("/backup-restore/verify-file", payload, {
      timeout: 180000,
    });
    return res.data.data;
  },

  async listServerFiles(
    folder?: "archives" | "safety"
  ): Promise<ServerArchiveFile[]> {
    const res = await apiClient.get("/backup-restore/server-files", {
      params: folder ? { folder } : undefined,
    });
    return res.data.data?.items || [];
  },

  async startViewRestore(payload: {
    backupRecordId?: string;
    uploadedPath?: string;
    sourceFileName?: string;
    password?: string;
    notes?: string;
  }): Promise<RestoreSessionInfo> {
    const res = await apiClient.post("/backup-restore/restores/view", payload, {
      timeout: 300000,
    });
    return res.data.data;
  },

  async executeFullRestore(payload: {
    backupRecordId?: string;
    uploadedPath?: string;
    sourceFileName?: string;
    password?: string;
    confirmText: string;
    adminPassword: string;
    notes?: string;
  }): Promise<{
    session: RestoreSessionInfo;
    safetyBackupId?: string;
    safetyBackupCode: string;
    safetyBackupFileName?: string;
    restoredUploadCount: number;
  }> {
    const res = await apiClient.post("/backup-restore/restores/full", payload, {
      timeout: 300000,
    });
    return res.data.data;
  },

  async listRestoreSessions(): Promise<RestoreSessionInfo[]> {
    const res = await apiClient.get("/backup-restore/restores");
    return res.data.data;
  },

  async getRestoreSessionInfo(restoreId: string): Promise<RestoreSessionInfo> {
    const res = await apiClient.get(`/backup-restore/restores/${restoreId}`);
    return res.data.data;
  },

  async cleanupRestoreSession(
    restoreId: string,
    deleteData: boolean
  ): Promise<RestoreSessionInfo> {
    const res = await apiClient.delete(`/backup-restore/restores/${restoreId}`, {
      data: { deleteData },
    });
    return res.data.data;
  },

  async verifyLiveDataIntegrity(): Promise<DataVerificationReport> {
    const res = await apiClient.post("/backup-restore/verify-data", {}, { timeout: 60000 });
    return res.data.data;
  },

  async rolloverFinancialYear(payload: {
    closingPeriodId?: number;
    closingPeriodName?: string;
    nextPeriodName: string;
    nextStartDate: string;
    nextEndDate: string;
    password?: string;
    forceOnWarnings?: boolean;
    clearClosedFyTransactions?: boolean;
    adminPassword?: string;
  }) {
    const res = await apiClient.post("/backup-restore/fy-rollover", payload, {
      timeout: 180000,
    });
    return res.data.data;
  },

  async closeAccountingPeriod(id: number) {
    const res = await apiClient.post(`/backup-restore/periods/${id}/close`, {});
    return res.data.data;
  },

  async reopenAccountingPeriod(id: number, reason?: string) {
    const res = await apiClient.post(`/backup-restore/periods/${id}/reopen`, { reason });
    return res.data.data;
  },

  async listSchedules(): Promise<BackupScheduleItem[]> {
    const res = await apiClient.get("/backup-restore/schedules");
    return res.data.data;
  },

  async createSchedule(payload: {
    name: string;
    frequency: "DAILY" | "WEEKLY" | "MONTHLY";
    timeOfDay: string;
    dayOfWeek?: number;
    dayOfMonth?: number;
    scope?: "FULL" | "FINANCIAL_YEAR";
    financialYear?: string;
    retentionDays?: number;
    storageTarget?: "LOCAL";
  }): Promise<BackupScheduleItem> {
    const res = await apiClient.post("/backup-restore/schedules", payload);
    return res.data.data;
  },

  async toggleSchedule(id: string, isActive: boolean): Promise<BackupScheduleItem> {
    const res = await apiClient.patch(`/backup-restore/schedules/${id}/toggle`, {
      isActive,
    });
    return res.data.data;
  },

  async runScheduleNow(id: string): Promise<BackupRecordItem> {
    const res = await apiClient.post(
      `/backup-restore/schedules/${id}/run`,
      {},
      { timeout: 180000 }
    );
    return res.data.data;
  },

  async deleteSchedule(id: string): Promise<void> {
    await apiClient.delete(`/backup-restore/schedules/${id}`);
  },

  async previewLivePurge(payload: {
    option: "CUTOFF_DATE" | "CLEAR_ALL";
    cutoffDate?: string;
  }): Promise<PurgePreviewResult> {
    const res = await apiClient.post("/backup-restore/purge-live/preview", payload);
    return res.data.data;
  },

  async executeLivePurge(payload: {
    option: "CUTOFF_DATE" | "CLEAR_ALL";
    cutoffDate?: string;
    resetStockBalances?: boolean;
    backupPassword?: string;
    confirmText: string;
    adminPassword: string;
  }): Promise<PurgeExecutionResult> {
    const res = await apiClient.post("/backup-restore/purge-live", payload, {
      timeout: 300000,
    });
    return res.data.data;
  },
};

export default backupRestoreService;
