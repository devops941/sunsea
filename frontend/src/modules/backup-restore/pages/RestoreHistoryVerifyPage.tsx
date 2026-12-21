import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  FaCheckDouble,
  FaEye,
  FaTrash,
  FaCalendarAlt,
  FaCheckCircle,
  FaExclamationTriangle,
  FaTimesCircle,
  FaHistory,
  FaLock,
} from "react-icons/fa";
import BackupRestoreHeader from "../components/BackupRestoreHeader";
import DataTable, {
  type DataTableColumn,
} from "../../../components/ui/table/DataTable";
import { StatusBadge } from "../../../components/ui/StatusBadge/Badge";
import DatePickerCalendar from "../../../components/ui/DatePickerCalendar/DatePickerCalendar";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
  type DataVerificationReport,
  type RestoreSessionInfo,
} from "../../../services/backupRestoreService";
import { enterRestoreView } from "../../../utils/restoreViewContext";
import { useAppSelector } from "../../../hooks/reduxHooks";

const INPUT_CLASS =
  "w-full px-3 py-2 rounded-xl border border-line bg-card-2 text-ink text-xs sm:text-sm font-medium focus:outline-none focus:border-teal-500 transition-colors";
const LABEL_CLASS =
  "block text-[11px] font-bold uppercase tracking-wider text-ink-subtle mb-1.5";

const RestoreHistoryVerifyPage: React.FC = () => {
  const { user } = useAppSelector((state) => state.auth);
  const isSuperAdmin = Boolean(user?.isSuperAdmin || user?.roleId === "ROLE_ADMIN");

  const [sessions, setSessions] = useState<RestoreSessionInfo[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);

  // Part C cleanup modal
  const [cleanupTarget, setCleanupTarget] = useState<RestoreSessionInfo | null>(null);
  const [alsoDeleteData, setAlsoDeleteData] = useState(true);
  const [cleaning, setCleaning] = useState(false);

  // Verification Check (TallyPrime Verify Data parity)
  const [verifyReport, setVerifyReport] = useState<DataVerificationReport | null>(null);
  const [verifying, setVerifying] = useState(false);

  // FY Archive & Rollover
  const [periods, setPeriods] = useState<
    { id: number; periodName: string; startDate: string; endDate: string; isClosed: boolean }[]
  >([]);
  const [closingPeriodId, setClosingPeriodId] = useState<string>("");
  const [nextPeriodName, setNextPeriodName] = useState("FY 2026-27");
  const [nextStartDate, setNextStartDate] = useState("2026-04-01");
  const [nextEndDate, setNextEndDate] = useState("2027-03-31");
  const [fyPassword, setFyPassword] = useState("");
  const [rollingOver, setRollingOver] = useState(false);

  const loadAll = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const [restores, meta] = await Promise.all([
        backupRestoreService.listRestoreSessions(),
        backupRestoreService.getMetaOptions(),
      ]);
      setSessions(restores || []);
      setPeriods(meta.periods || []);
      const firstOpen = (meta.periods || []).find((p) => !p.isClosed);
      if (firstOpen) setClosingPeriodId(String(firstOpen.id));
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load restore history");
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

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

  const handleFyRollover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      toast.error("Super Admin role required for Financial Year rollover.");
      return;
    }
    const closingObj = periods.find((p) => String(p.id) === closingPeriodId);
    setRollingOver(true);
    try {
      const res = await backupRestoreService.rolloverFinancialYear({
        closingPeriodId: closingObj?.id,
        closingPeriodName: closingObj?.periodName,
        nextPeriodName,
        nextStartDate,
        nextEndDate,
        password: fyPassword || undefined,
        forceOnWarnings: true,
      });
      toast.success(
        `FY Archive ${res.fyBackup.backupCode} locked and ${nextPeriodName} opened!`
      );
      setFyPassword("");
      triggerBackupOverviewRefresh();
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "FY Rollover failed");
    } finally {
      setRollingOver(false);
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
            </div>
          );
        },
      },
    ],
    []
  );

  return (
    <div className="bg-page py-3 sm:py-4 space-y-5">
      <BackupRestoreHeader
        title="Restore History, Integrity Verify & FY Rollover"
        subtitle="Manage isolated View Restore sessions, scan voucher & stock integrity, and archive Financial Years."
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
        </div>

        <DataTable
          columns={sessionColumns}
          data={sessions}
          rowKey={(s) => s.id}
          loading={loadingSessions}
          density="compact"
          minHeightClassName="min-h-[180px]"
          emptyMessage="No restore sessions recorded yet."
        />
      </div>

      {/* Row 2: Verify Data + FY Rollover */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* TallyPrime Verify Data Parity */}
        <div className="lg:col-span-6 bg-card rounded-2xl border border-line-soft p-5 shadow-xs space-y-4">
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
          ) : (
            <div className="py-12 text-center text-xs text-ink-subtle">
              Click <strong>Run Verify Data</strong> before taking Year-End backups or running a Full Restore.
            </div>
          )}
        </div>

        {/* FY Archive & Rollover */}
        <form
          onSubmit={handleFyRollover}
          className="lg:col-span-6 bg-card rounded-2xl border border-line-soft p-5 shadow-xs space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex items-center gap-3 border-b border-line-soft pb-3.5">
              <div className="h-10 w-10 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center shrink-0">
                <FaCalendarAlt size={18} />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  Financial Year (FY) Archive & Rollover
                </h2>
                <p className="text-xs text-ink-subtle">
                  Mandatory locked Year-End .DAT backup + period close before next FY
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className={LABEL_CLASS}>Period to Close</label>
                <select
                  value={closingPeriodId}
                  onChange={(e) => setClosingPeriodId(e.target.value)}
                  className={INPUT_CLASS}
                >
                  <option value="">None (First FY Setup)</option>
                  {periods.map((p) => (
                    <option key={p.id} value={p.id} disabled={p.isClosed}>
                      {p.periodName} {p.isClosed ? "(Closed)" : "(Open)"}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={LABEL_CLASS}>New FY Period Name</label>
                <input
                  type="text"
                  required
                  value={nextPeriodName}
                  onChange={(e) => setNextPeriodName(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <DatePickerCalendar
                  label="New FY Start Date"
                  name="nextStartDate"
                  value={nextStartDate}
                  onChange={(e) => setNextStartDate(e.target.value)}
                  required
                />
              </div>

              <div>
                <DatePickerCalendar
                  label="New FY End Date"
                  name="nextEndDate"
                  value={nextEndDate}
                  onChange={(e) => setNextEndDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label className={LABEL_CLASS}>
                <FaLock className="inline mr-1 text-amber-500" /> Archive Encryption Password (Optional)
              </label>
              <input
                type="password"
                value={fyPassword}
                onChange={(e) => setFyPassword(e.target.value)}
                placeholder="Lock Year-End .DAT archive with AES-256"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={rollingOver || !isSuperAdmin}
            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer shadow-xs transition-colors"
          >
            {rollingOver
              ? "Locking FY Archive & Opening New FY..."
              : "Take Mandatory FY Backup & Rollover"}
          </button>
        </form>
      </div>

      {/* Part C Removal Confirmation Modal */}
      {cleanupTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-card border border-line-soft p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold text-ink">
              Remove Restore Session ({cleanupTarget.restoreId})
            </h3>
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

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCleanupTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-card-2 border border-line text-ink-muted text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={cleaning}
                onClick={handleCleanupConfirm}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                {cleaning ? "Removing..." : "Confirm Remove"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RestoreHistoryVerifyPage;
