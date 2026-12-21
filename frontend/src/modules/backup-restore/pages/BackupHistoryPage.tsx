import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  FaDownload,
  FaEye,
  FaEyeSlash,
  FaLock,
  FaSync,
  FaHistory,
} from "react-icons/fa";
import BackupRestoreHeader from "../components/BackupRestoreHeader";
import DataTable, {
  type DataTableColumn,
} from "../../../components/ui/table/DataTable";
import { StatusBadge } from "../../../components/ui/StatusBadge/Badge";
import CommonConfirmModal from "../../../components/ui/CommonConfirmModal/CommonConfirmModal";
import CommonModal from "../../../components/ui/Modal/CommonModal";
import CustomButton from "../../../components/ui/Button/Button";
import DeleteButton from "../../../components/ui/DeleteButton/DeleteButton";
import SearchInput from "../../../components/ui/SearchInput/SearchInput";
import SelectInput from "../../../components/form/SelectInput/SelectInput";
import { usePermission } from "../../../hooks/usePermission";
import { useSocketSync } from "../../../hooks/useSocketSync";
import { usePageShortcuts } from "../../../hooks/usePageShortcuts";
import { useInfiniteList } from "../../../hooks/useInfiniteList";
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
  const { can } = usePermission();
  const [scopeFilter, setScopeFilter] = useState("");
  const [modeFilter, setModeFilter] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [showRestorePassword, setShowRestorePassword] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [passwordPromptRecord, setPasswordPromptRecord] =
    useState<BackupRecordItem | null>(null);
  const [restorePassword, setRestorePassword] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<BackupRecordItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetcher = useCallback(
    async (page: number, pageSize: number) => {
      const res = await backupRestoreService.listBackups({
        scope: scopeFilter || undefined,
        mode: modeFilter || undefined,
        page,
        limit: pageSize,
      });
      return { data: res.items || [], total: res.total ?? (res.items || []).length };
    },
    [scopeFilter, modeFilter]
  );

  const {
    items,
    total,
    loading,
    loadingMore,
    hasMore,
    loadMore,
    refresh: fetchBackups,
  } = useInfiniteList<BackupRecordItem>({
    fetcher,
    resetKey: `${scopeFilter}:${modeFilter}`,
    socketModule: "backupRestore",
    enabled: can("backup-restore.view"),
  });

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (rec) =>
        rec.backupCode.toLowerCase().includes(q) ||
        rec.fileName.toLowerCase().includes(q) ||
        (rec.notes || "").toLowerCase().includes(q) ||
        (rec.createdByName || "").toLowerCase().includes(q)
    );
  }, [items, searchTerm]);

  useSocketSync("backupRestore", undefined, fetchBackups);
  usePageShortcuts({ onRefresh: fetchBackups });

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
        setPasswordPromptRecord(null);
        setShowRestorePassword(false);
        enterRestoreView(session.restoreId, "/dashboard");
      } catch (err: any) {
        toast.error(err?.response?.data?.message || "Failed to open View Restore");
      } finally {
        setOpeningId(null);
      }
    },
    []
  );

  // Support F2 (submit) and Escape (close) inside the Enter Backup Password modal
  useEffect(() => {
    if (!passwordPromptRecord) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        e.stopPropagation();
        if (openingId !== null) return;
        if (!restorePassword.trim()) {
          toast.error("Please enter the backup password.");
          return;
        }
        handleOpenViewRestore(passwordPromptRecord, restorePassword);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setPasswordPromptRecord(null);
        setShowRestorePassword(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [passwordPromptRecord, restorePassword, openingId, handleOpenViewRestore]);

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
                {can("backup-restore.export") && (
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
                )}
                {can("backup-restore.restore") && (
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
                )}
              </>
            )}
            {can("backup-restore.delete") && (
              <DeleteButton onClick={() => setDeleteTarget(rec)} />
            )}
          </div>
        ),
      },
    ],
    [openingId, handleOpenViewRestore, can]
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
                  {total}
                </span>
              </div>
              <p className="text-xs text-ink-subtle">
                Every manual, scheduled, pre-restore, and FY rollover snapshot.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchInput
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search backups..."
              autoFocus
            />

            <div className="w-[185px]">
              <SelectInput
                name="scopeFilter"
                value={scopeFilter}
                hideLabel
                noMargin
                searchable={false}
                defaultOptionLabel="All Scopes"
                options={[
                  { label: "Entire Project (FULL)", value: "FULL" },
                  { label: "Financial Year", value: "FINANCIAL_YEAR" },
                  { label: "Selective", value: "SELECTIVE" },
                ]}
                onChange={(e) => setScopeFilter(e.target.value)}
              />
            </div>

            <div className="w-[180px]">
              <SelectInput
                name="modeFilter"
                value={modeFilter}
                hideLabel
                noMargin
                searchable={false}
                defaultOptionLabel="All Modes"
                options={[
                  { label: "Manual", value: "MANUAL" },
                  { label: "Scheduled", value: "SCHEDULED" },
                  { label: "Pre-Restore Safety", value: "PRE_RESTORE_SAFETY" },
                  { label: "FY Rollover", value: "FY_ROLLOVER" },
                ]}
                onChange={(e) => setModeFilter(e.target.value)}
              />
            </div>

            <CustomButton
              text="Refresh"
              icon={FaSync}
              variant="secondary"
              onClick={fetchBackups}
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredItems}
          rowKey={(rec) => rec.id}
          loading={loading}
          density="compact"
          emptyMessage="No backups recorded yet."
          onLoadMore={loadMore}
          loadingMore={loadingMore}
          hasMore={hasMore}
        />
      </div>

      {/* Password Modal for Encrypted Backups */}
      <CommonModal
        show={passwordPromptRecord !== null}
        onHide={() => {
          setPasswordPromptRecord(null);
          setShowRestorePassword(false);
        }}
        maxWidth="md"
        title={
          <span className="flex items-center gap-2">
            <FaLock className="text-amber-500" />
            <span>Enter Backup Password</span>
          </span>
        }
        footer={
          <>
            <CustomButton
              text="Cancel"
              variant="secondary"
              onClick={() => {
                setPasswordPromptRecord(null);
                setShowRestorePassword(false);
              }}
            />
            <CustomButton
              text={openingId !== null ? "Decrypting..." : "Decrypt & View Restore"}
              variant="primary"
              disabled={!restorePassword.trim() || openingId !== null}
              onClick={() =>
                passwordPromptRecord &&
                handleOpenViewRestore(passwordPromptRecord, restorePassword)
              }
            />
          </>
        }
      >
        {passwordPromptRecord && (
          <div className="space-y-4">
            <p className="text-xs text-ink-subtle">
              Archive{" "}
              <span className="font-mono font-bold text-ink">
                {passwordPromptRecord.fileName}
              </span>{" "}
              is protected with AES-256-GCM encryption.
            </p>
            <div className="relative">
              <input
                type={showRestorePassword ? "text" : "password"}
                autoFocus
                value={restorePassword}
                onChange={(e) => setRestorePassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && restorePassword.trim() && openingId === null) {
                    handleOpenViewRestore(passwordPromptRecord, restorePassword);
                  }
                }}
                placeholder="Backup decryption password..."
                className="w-full px-3 py-2 pr-10 rounded-xl border border-line bg-card-2 text-ink text-sm focus:outline-none focus:border-teal-500"
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowRestorePassword((v) => !v)}
                aria-label={showRestorePassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-subtle hover:text-ink p-1 cursor-pointer"
              >
                {showRestorePassword ? <FaEyeSlash className="text-sm" /> : <FaEye className="text-sm" />}
              </button>
            </div>
          </div>
        )}
      </CommonModal>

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
