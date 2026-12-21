import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  FaCheckDouble,
  FaEye,
  FaTrash,
  FaCheckCircle,
  FaExclamationTriangle,
  FaTimesCircle,
  FaHistory,
} from "react-icons/fa";
import BackupRestoreHeader from "../components/BackupRestoreHeader";
import { usePermission } from "../../../hooks/usePermission";
import { useSocketSync } from "../../../hooks/useSocketSync";
import { usePageShortcuts } from "../../../hooks/usePageShortcuts";
import DataTable, {
  type DataTableColumn,
} from "../../../components/ui/table/DataTable";
import { StatusBadge } from "../../../components/ui/StatusBadge/Badge";
import SearchInput from "../../../components/ui/SearchInput/SearchInput";
import CommonModal from "../../../components/ui/Modal/CommonModal";
import CustomButton from "../../../components/ui/Button/Button";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
  type DataVerificationReport,
  type RestoreSessionInfo,
} from "../../../services/backupRestoreService";
import { enterRestoreView } from "../../../utils/restoreViewContext";

const RestoreHistoryVerifyPage: React.FC = () => {
  const { can } = usePermission();
  const [sessions, setSessions] = useState<RestoreSessionInfo[]>([]);
  const [sessionSearch, setSessionSearch] = useState("");
  const [loadingSessions, setLoadingSessions] = useState(true);

  // Part C cleanup modal
  const [cleanupTarget, setCleanupTarget] = useState<RestoreSessionInfo | null>(null);
  const [alsoDeleteData, setAlsoDeleteData] = useState(true);
  const [cleaning, setCleaning] = useState(false);

  // Verification Check (TallyPrime Verify Data parity)
  const [verifyReport, setVerifyReport] = useState<DataVerificationReport | null>(null);
  const [verifying, setVerifying] = useState(false);

  const loadAll = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const restores = await backupRestoreService.listRestoreSessions();
      setSessions(restores || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load restore history");
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useSocketSync("restoreSession", undefined, loadAll);
  useSocketSync("backupRestore", undefined, loadAll);
  usePageShortcuts({ onRefresh: loadAll });

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.restoreId.toLowerCase().includes(q) ||
        s.sourceFileName.toLowerCase().includes(q) ||
        (s.restoredByName || "").toLowerCase().includes(q)
    );
  }, [sessions, sessionSearch]);

  const handleCleanupConfirm = async () => {
    if (!cleanupTarget) return;
    setCleaning(true);
    try {
      await backupRestoreService.cleanupRestoreSession(
        cleanupTarget.restoreId,
        alsoDeleteData
      );
      toast.success(
        alsoDeleteData
          ? "Isolated restored schema and archive file deleted."
          : "Archive file removed; isolated restored data stays viewable."
      );
      setCleanupTarget(null);
      triggerBackupOverviewRefresh();
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Cleanup failed");
    } finally {
      setCleaning(false);
    }
  };

  const handleRunVerify = async () => {
    setVerifying(true);
    try {
      const report = await backupRestoreService.verifyLiveDataIntegrity();
      setVerifyReport(report);
      toast.info(`Verification status: ${report.overallStatus}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Verification scan failed");
    } finally {
      setVerifying(false);
    }
  };

  const sessionColumns: DataTableColumn<RestoreSessionInfo>[] = useMemo(
    () => [
      {
        header: "RESTORE ID",
        render: (s) => (
          <span className="font-mono font-extrabold text-xs text-ink">
            {s.restoreId}
          </span>
        ),
      },
      {
        header: "SOURCE ARCHIVE",
        render: (s) => (
          <span
            className="text-xs font-mono text-ink-muted truncate max-w-[220px] inline-block"
            title={s.sourceFileName}
          >
            {s.sourceFileName}
          </span>
        ),
      },
      {
        header: "MODE",
        render: (s) => <StatusBadge status={s.mode} />,
      },
      {
        header: "BACKUP DATE",
        render: (s) => (
          <span className="text-xs text-ink-subtle whitespace-nowrap">
            {s.backupCreatedAt
              ? new Date(s.backupCreatedAt).toLocaleString("en-IN")
              : "—"}
          </span>
        ),
      },
      {
        header: "ROWS",
        align: "right",
        render: (s) => (
          <span className="font-mono text-xs font-semibold text-ink">
            {s.rowCountTotal.toLocaleString("en-IN")}
          </span>
        ),
      },
      {
        header: "STATUS",
        align: "center",
        render: (s) => <StatusBadge status={s.status} />,
      },
      {
        header: "RESTORED BY",
        render: (s) => (
          <span className="text-xs text-ink-muted">
            {s.restoredByName || "Admin"}
          </span>
        ),
      },
      {
        header: "ACTIONS",
        align: "right",
        render: (s) => {
          const canOpen =
            s.mode === "VIEW_RESTORE" &&
            (s.status === "ACTIVE" || s.status === "FILE_ONLY_REMOVED");
          if (!canOpen) return <span className="text-xs text-ink-subtle">—</span>;
          return (
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => enterRestoreView(s.restoreId, "/dashboard")}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold cursor-pointer transition-colors"
              >
                <FaEye className="text-[9px]" />
                <span>Open View</span>
              </button>
              {can("backup-restore.delete") && (
                <button
                  type="button"
                  onClick={() => {
                    setAlsoDeleteData(true);
                    setCleanupTarget(s);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 text-[11px] font-bold cursor-pointer transition-colors"
                >
                  <FaTrash className="text-[9px]" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          );
        },
      },
    ],
    [can]
  );

  return (
    <div className="bg-page py-3 sm:py-4 space-y-5">
      <BackupRestoreHeader
        title="Restore History & Data Integrity Verify"
        subtitle="Manage isolated View Restore sessions and scan voucher, stock & ledger integrity."
      />

      {/* Row 1: Restore Sessions History Table */}
      <div className="bg-card rounded-2xl border border-line-soft shadow-xs overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-line-soft">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
              <FaHistory size={16} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  Restore Sessions History
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-card-2 text-ink-muted border border-line">
                  {sessions.length}
                </span>
              </div>
              <p className="text-xs text-ink-subtle">
                Switch into any active View Restore snapshot or clean up old copies.
              </p>
            </div>
          </div>

          <SearchInput
            value={sessionSearch}
            onChange={(e) => setSessionSearch(e.target.value)}
            placeholder="Search restore sessions..."
            autoFocus
          />
        </div>

        <DataTable
          columns={sessionColumns}
          data={filteredSessions}
          rowKey={(s) => s.id}
          loading={loadingSessions}
          density="compact"
          minHeightClassName="min-h-[180px]"
          emptyMessage="No restore sessions recorded yet."
        />
      </div>

      {/* Row 2: Verify Data */}
      <div className="bg-card rounded-2xl border border-line-soft p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft pb-3.5">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-teal-500/10 text-teal-500 flex items-center justify-center shrink-0">
              <FaCheckDouble size={18} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-ink">
                Data Integrity Verification Check
              </h2>
              <p className="text-xs text-ink-subtle">
                Scans double-entry vouchers, stock balances & party ledgers
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={verifying}
            onClick={handleRunVerify}
            className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer shadow-xs transition-colors"
          >
            {verifying ? "Scanning..." : "Run Verify Data"}
          </button>
        </div>

        {verifyReport ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-card-2 border border-line">
              <span className="font-bold text-ink-muted">
                Overall Health ({verifyReport.summary.totalTables} tables)
              </span>
              <StatusBadge status={verifyReport.overallStatus} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {verifyReport.checks.map((chk) => (
                <div
                  key={chk.key}
                  className="p-3 rounded-xl border border-line bg-card-2/60 flex items-start gap-2.5 text-xs"
                >
                  {chk.status === "PASS" ? (
                    <FaCheckCircle className="text-emerald-500 mt-0.5 shrink-0" />
                  ) : chk.status === "WARN" ? (
                    <FaExclamationTriangle className="text-amber-500 mt-0.5 shrink-0" />
                  ) : (
                    <FaTimesCircle className="text-rose-500 mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-ink">{chk.label}</div>
                    <div className="text-ink-subtle mt-0.5">{chk.details}</div>
                    {chk.sampleIds && chk.sampleIds.length > 0 && (
                      <div className="mt-1 font-mono text-[11px] text-rose-500 truncate">
                        Samples: {chk.sampleIds.join(", ")}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="py-10 text-center text-xs text-ink-subtle">
            Click <strong>Run Verify Data</strong> before taking Year-End backups or running a Full Restore.
          </div>
        )}
      </div>

      {/* Part C Removal Confirmation Modal */}
      <CommonModal
        show={cleanupTarget !== null}
        onHide={() => setCleanupTarget(null)}
        maxWidth="md"
        title={
          cleanupTarget
            ? `Remove Restore Session (${cleanupTarget.restoreId})`
            : "Remove Restore Session"
        }
        footer={
          <>
            <CustomButton
              text="Cancel"
              variant="secondary"
              onClick={() => setCleanupTarget(null)}
            />
            <CustomButton
              text={cleaning ? "Removing..." : "Confirm Remove"}
              variant="danger"
              disabled={cleaning}
              onClick={handleCleanupConfirm}
            />
          </>
        }
      >
        {cleanupTarget && (
          <div className="space-y-4">
            <p className="text-xs text-ink-subtle">
              Source:{" "}
              <span className="font-mono font-bold text-ink">
                {cleanupTarget.sourceFileName}
              </span>
            </p>

            <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-card-2 border border-line cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={alsoDeleteData}
                onChange={(e) => setAlsoDeleteData(e.target.checked)}
                className="mt-0.5 accent-rose-600"
              />
              <div>
                <div className="font-bold text-ink">
                  Also delete the restored data
                </div>
                <div className="text-ink-subtle mt-0.5">
                  {alsoDeleteData
                    ? "Checked: Drops isolated PostgreSQL schema AND removes uploaded archive file."
                    : "Unchecked (Delete file only): Deletes uploaded archive file to save disk space while keeping restored data viewable."}
                </div>
              </div>
            </label>
          </div>
        )}
      </CommonModal>
    </div>
  );
};

export default RestoreHistoryVerifyPage;
