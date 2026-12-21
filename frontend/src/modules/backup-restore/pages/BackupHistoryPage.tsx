import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  FaDownload,
  FaEye,
  FaLock,
  FaTrash,
  FaSync,
  FaHistory,
} from "react-icons/fa";
import BackupRestoreHeader from "../components/BackupRestoreHeader";
import DataTable, {
  type DataTableColumn,
} from "../../../components/ui/table/DataTable";
import { StatusBadge } from "../../../components/ui/StatusBadge/Badge";
import CommonConfirmModal from "../../../components/ui/CommonConfirmModal/CommonConfirmModal";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
  type BackupRecordItem,
} from "../../../services/backupRestoreService";
import { enterRestoreView } from "../../../utils/restoreViewContext";

function formatBytes(raw: string | number): string {
  const bytes = Number(raw || 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const BackupHistoryPage: React.FC = () => {
  const [items, setItems] = useState<BackupRecordItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [scopeFilter, setScopeFilter] = useState("");
  const [modeFilter, setModeFilter] = useState("");
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [passwordPromptRecord, setPasswordPromptRecord] =
    useState<BackupRecordItem | null>(null);
  const [restorePassword, setRestorePassword] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<BackupRecordItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchBackups = useCallback(async () => {
    setLoading(true);
    try {
      const res = await backupRestoreService.listBackups({
        scope: scopeFilter || undefined,
        mode: modeFilter || undefined,
        limit: 50,
      });
      setItems(res.items || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load backup history");
    } finally {
      setLoading(false);
    }
  }, [scopeFilter, modeFilter]);

  useEffect(() => {
    fetchBackups();
  }, [fetchBackups]);

  const handleOpenViewRestore = useCallback(
    async (rec: BackupRecordItem, pw?: string) => {
      if (rec.encrypted && !pw) {
        setPasswordPromptRecord(rec);
        setRestorePassword("");
        return;
      }
      setOpeningId(rec.id);
      try {
        const session = await backupRestoreService.startViewRestore({
          backupRecordId: rec.id,
          sourceFileName: rec.fileName,
          password: pw,
        });
        toast.success(`Opening View Restore (${session.restoreId})...`);
        enterRestoreView(session.restoreId, "/dashboard");
      } catch (err: any) {
        toast.error(err?.response?.data?.message || "Failed to open View Restore");
      } finally {
        setOpeningId(null);
        setPasswordPromptRecord(null);
      }
    },
    []
  );

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await backupRestoreService.deleteBackup(deleteTarget.id);
      toast.success(`Backup ${deleteTarget.backupCode} deleted.`);
      setDeleteTarget(null);
      triggerBackupOverviewRefresh();
      await fetchBackups();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to delete backup");
    } finally {
      setDeleting(false);
    }
  };

  const columns: DataTableColumn<BackupRecordItem>[] = useMemo(
    () => [
      {
        header: "DATE / TIME",
        render: (rec) => (
          <span className="text-xs text-ink-subtle whitespace-nowrap">
            {new Date(rec.createdAt).toLocaleString("en-IN")}
          </span>
        ),
      },
      {
        header: "BACKUP CODE",
        render: (rec) => (
          <div className="min-w-0">
            <div className="font-mono font-bold text-xs text-ink">
              {rec.backupCode}
            </div>
            <div className="text-[10px] font-mono text-ink-subtle truncate max-w-[200px]">
              {rec.fileName}
            </div>
          </div>
        ),
      },
      {
        header: "TAKEN BY",
        render: (rec) => (
          <span className="text-xs text-ink-muted">
            {rec.createdByName || "System"}
          </span>
        ),
      },
      {
        header: "MODE",
        render: (rec) => <StatusBadge status={rec.mode} />,
      },
      {
        header: "SCOPE",
        render: (rec) => (
          <span className="text-xs font-bold text-ink">
            {rec.scope}
            {rec.scopeDetails?.financialYear
              ? ` (${rec.scopeDetails.financialYear})`
              : ""}
          </span>
        ),
      },
      {
        header: "ENCRYPTION",
        align: "center",
        render: (rec) =>
          rec.encrypted ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 text-[10px] font-extrabold">
              <FaLock className="text-[9px]" /> AES-256
            </span>
          ) : (
            <span className="text-[11px] text-ink-subtle">Standard</span>
          ),
      },
      {
        header: "ROWS",
        align: "right",
        render: (rec) => (
          <span className="font-mono text-xs font-semibold text-ink">
            {rec.rowCountTotal.toLocaleString("en-IN")}
          </span>
        ),
      },
      {
        header: "SIZE",
        align: "right",
        render: (rec) => (
          <span className="font-mono text-xs text-ink-muted">
            {formatBytes(rec.sizeBytes)}
          </span>
        ),
      },
      {
        header: "STATUS",
        align: "center",
        render: (rec) => <StatusBadge status={rec.status} />,
      },
      {
        header: "ACTIONS",
        align: "right",
        render: (rec) => (
          <div className="flex items-center justify-end gap-1.5">
            {rec.fileExists && rec.status === "COMPLETED" && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    backupRestoreService.downloadBackup(rec.id, rec.fileName)
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-card-2 border border-line hover:border-teal-500/40 text-[11px] font-bold text-ink-muted hover:text-ink cursor-pointer transition-colors"
                  title="Download .DAT archive"
                >
                  <FaDownload className="text-[9px]" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  disabled={openingId === rec.id}
                  onClick={() => handleOpenViewRestore(rec)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer transition-colors"
                  title="Open in isolated Read-Only View Restore"
                >
                  <FaEye className="text-[9px]" />
                  <span>{openingId === rec.id ? "Opening..." : "View Restore"}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setDeleteTarget(rec)}
              className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 cursor-pointer transition-colors"
              title="Delete backup"
            >
              <FaTrash className="text-[11px]" />
            </button>
          </div>
        ),
      },
    ],
    [openingId, handleOpenViewRestore]
  );

  return (
    <div className="bg-page py-3 sm:py-4 space-y-5">
      <BackupRestoreHeader
        title="Backup History & Audit Logs"
        subtitle="Inspect, download, delete, or launch View Restore directly from any stored .DAT archive."
      />

      <div className="bg-card rounded-2xl border border-line-soft shadow-xs overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between px-5 py-4 border-b border-line-soft gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
              <FaHistory size={16} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  Backup Ledger
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-card-2 text-ink-muted border border-line">
                  {items.length}
                </span>
              </div>
              <p className="text-xs text-ink-subtle">
                Every manual, scheduled, pre-restore, and FY rollover snapshot.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-line bg-card-2 text-ink text-xs font-semibold focus:outline-none focus:border-teal-500"
            >
              <option value="">All Scopes</option>
              <option value="FULL">Entire Project (FULL)</option>
              <option value="FINANCIAL_YEAR">Financial Year</option>
              <option value="SELECTIVE">Selective</option>
            </select>

            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-line bg-card-2 text-ink text-xs font-semibold focus:outline-none focus:border-teal-500"
            >
              <option value="">All Modes</option>
              <option value="MANUAL">Manual</option>
              <option value="SCHEDULED">Scheduled</option>
              <option value="PRE_RESTORE_SAFETY">Pre-Restore Safety</option>
              <option value="FY_ROLLOVER">FY Rollover</option>
            </select>

            <button
              type="button"
              onClick={fetchBackups}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-card-2 border border-line text-ink-muted hover:text-ink text-xs font-bold cursor-pointer transition-colors"
            >
              <FaSync className={`text-[10px] ${loading ? "animate-spin text-teal-500" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <DataTable
          columns={columns}
          data={items}
          rowKey={(rec) => rec.id}
          loading={loading}
          density="compact"
          emptyMessage="No backups recorded yet."
        />
      </div>

      {/* Password Modal for Encrypted Backups */}
      {passwordPromptRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-card border border-line-soft p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold text-ink flex items-center gap-2">
              <FaLock className="text-amber-500" />
              Enter Backup Password
            </h3>
            <p className="text-xs text-ink-subtle">
              Archive{" "}
              <span className="font-mono font-bold text-ink">
                {passwordPromptRecord.fileName}
              </span>{" "}
              is protected with AES-256-GCM encryption.
            </p>
            <input
              type="password"
              autoFocus
              value={restorePassword}
              onChange={(e) => setRestorePassword(e.target.value)}
              placeholder="Backup decryption password..."
              className="w-full px-3 py-2 rounded-xl border border-line bg-card-2 text-ink text-sm focus:outline-none focus:border-teal-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasswordPromptRecord(null)}
                className="px-3.5 py-2 rounded-xl bg-card-2 border border-line text-ink-muted text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!restorePassword.trim() || openingId !== null}
                onClick={() =>
                  handleOpenViewRestore(passwordPromptRecord, restorePassword)
                }
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
              >
                Decrypt & View Restore
              </button>
            </div>
          </div>
        </div>
      )}

      <CommonConfirmModal
        isOpen={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Backup Archive"
        message={`Are you sure you want to delete backup "${deleteTarget?.backupCode}" and remove its .DAT file from the server?`}
        confirmText="Delete Backup"
        confirmVariant="danger"
        isLoading={deleting}
      />
    </div>
  );
};

export default BackupHistoryPage;
