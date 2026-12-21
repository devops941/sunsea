import React, { useState } from "react";
import { toast } from "react-toastify";
import {
  FaCalendarTimes,
  FaDownload,
  FaEraser,
  FaExclamationTriangle,
  FaLock,
  FaSearch,
  FaShieldAlt,
  FaCheckCircle,
} from "react-icons/fa";
import BackupRestoreHeader from "../components/BackupRestoreHeader";
import DatePickerCalendar from "../../../components/ui/DatePickerCalendar/DatePickerCalendar";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
  type PurgeExecutionResult,
  type PurgePreviewResult,
} from "../../../services/backupRestoreService";
import { useAppSelector } from "../../../hooks/reduxHooks";

const INPUT_CLASS =
  "w-full px-3 py-2 rounded-xl border border-line bg-card-2 text-ink text-xs sm:text-sm font-medium focus:outline-none focus:border-teal-500 transition-colors";
const LABEL_CLASS =
  "block text-[11px] font-bold uppercase tracking-wider text-ink-subtle mb-1.5";

const ClearLiveDataPage: React.FC = () => {
  const { user } = useAppSelector((state) => state.auth);
  const isSuperAdmin = Boolean(user?.isSuperAdmin || user?.userId?.startsWith("admin_"));

  const [option, setOption] = useState<"CUTOFF_DATE" | "CLEAR_ALL">("CUTOFF_DATE");
  const [cutoffDate, setCutoffDate] = useState("2026-03-31");
  const [resetStockBalances, setResetStockBalances] = useState(false);
  const [backupPassword, setBackupPassword] = useState("");
  const [downloadSafetyCopy, setDownloadSafetyCopy] = useState(true);

  const [preview, setPreview] = useState<PurgePreviewResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [confirmText, setConfirmText] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [executing, setExecuting] = useState(false);
  const [lastResult, setLastResult] = useState<PurgeExecutionResult | null>(null);

  const handlePreview = async () => {
    if (option === "CUTOFF_DATE" && !cutoffDate) {
      toast.warning("Select a Cutoff Date first.");
      return;
    }
    setLoadingPreview(true);
    try {
      const res = await backupRestoreService.previewLivePurge({
        option,
        cutoffDate: option === "CUTOFF_DATE" ? cutoffDate : undefined,
      });
      setPreview(res);
      toast.info(
        `Preview ready: ${res.totalRecordsToDelete} records will be cleared after backup.`
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to preview purge impact");
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleExecutePurge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      toast.error("Super Admin role required to clear Live database data.");
      return;
    }
    setExecuting(true);
    try {
      const res = await backupRestoreService.executeLivePurge({
        option,
        cutoffDate: option === "CUTOFF_DATE" ? cutoffDate : undefined,
        resetStockBalances: option === "CLEAR_ALL" ? resetStockBalances : false,
        backupPassword: backupPassword.trim() || undefined,
        confirmText,
        adminPassword,
      });

      setLastResult(res);
      setPreview(null);
      setConfirmText("");
      setAdminPassword("");
      triggerBackupOverviewRefresh();
      toast.success(
        `Safety backup ${res.safetyBackup.backupCode} saved and Live transactions cleared cleanly.`
      );

      if (downloadSafetyCopy) {
        try {
          await backupRestoreService.downloadBackup(
            res.safetyBackup.id,
            res.safetyBackup.fileName
          );
        } catch {
          toast.warning(
            `Safety backup ${res.safetyBackup.backupCode} saved on server, but auto-download failed. You can download it from Backup History.`
          );
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to clear Live data");
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="bg-page py-3 sm:py-4 space-y-5">
      <BackupRestoreHeader
        title="Archive & Clear Live Data (After Backup)"
        subtitle="Backup-First Rule: Automatically saves a full .DAT safety backup before purging old/test transactions while keeping Masters safe."
      />

      {/* Option A vs Option B Choice Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => {
            setOption("CUTOFF_DATE");
            setPreview(null);
          }}
          className={`text-left p-5 rounded-2xl border-2 transition-all cursor-pointer shadow-xs ${
            option === "CUTOFF_DATE"
              ? "border-teal-500 bg-teal-500/10"
              : "border-line-soft bg-card hover:bg-card-2/70"
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-teal-500/15 text-teal-500 flex items-center justify-center shrink-0">
                <FaCalendarTimes size={16} />
              </div>
              <span className="text-sm font-extrabold text-ink">
                Option A — Purge Before Cutoff Date (FY Carry-Forward)
              </span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-teal-500/15 text-teal-500 border border-teal-500/25 text-[10px] font-extrabold shrink-0">
              YEAR-END RECOMMENDED
            </span>
          </div>
          <p className="text-xs text-ink-muted leading-relaxed">
            Carries forward net closing balances (Customers, Suppliers, Bank, Cash, Equity) into Opening Balance vouchers as of the next day, then deletes old invoices, orders, vouchers, production, and stock logs up to the selected date.
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setOption("CLEAR_ALL");
            setPreview(null);
          }}
          className={`text-left p-5 rounded-2xl border-2 transition-all cursor-pointer shadow-xs ${
            option === "CLEAR_ALL"
              ? "border-rose-500 bg-rose-500/10"
              : "border-line-soft bg-card hover:bg-card-2/70"
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                <FaEraser size={16} />
              </div>
              <span className="text-sm font-extrabold text-ink">
                Option B — Clear All Live Transactions (Keep Masters)
              </span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-500 border border-rose-500/25 text-[10px] font-extrabold shrink-0">
              FRESH START
            </span>
          </div>
          <p className="text-xs text-ink-muted leading-relaxed">
            Deletes ALL Live transactions (sales/purchase orders, invoices, vouchers, expenses, payroll runs, production, audit logs) and resets party opening dues to zero while keeping Masters (Customers, Suppliers, Products, Users, Company).
          </p>
        </button>
      </div>

      {/* Main Split: Configuration & Preview (8) + Safety Execution (4) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-card rounded-2xl border border-line-soft p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-line-soft pb-3.5">
            <div className="h-10 w-10 rounded-xl bg-teal-500/10 text-teal-500 flex items-center justify-center shrink-0">
              <FaShieldAlt size={18} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-ink">
                Step 1 — Configure Scope & Dry-Run Impact Preview
              </h2>
              <p className="text-xs text-ink-subtle">
                Inspect exact Live record counts before triggering the backup-and-clear operation.
              </p>
            </div>
          </div>

          {option === "CUTOFF_DATE" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div>
                <DatePickerCalendar
                  label="Delete Transactions On or Before Date"
                  name="cutoffDate"
                  value={cutoffDate}
                  onChange={(e) => {
                    setCutoffDate(e.target.value);
                    setPreview(null);
                  }}
                  required
                />
              </div>

              <button
                type="button"
                disabled={loadingPreview}
                onClick={handlePreview}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer shadow-xs transition-colors"
              >
                <FaSearch />
                <span>
                  {loadingPreview ? "Calculating..." : "Preview Impact Before Delete"}
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              <label className="flex items-center gap-2 text-xs font-semibold text-ink-muted cursor-pointer p-3 rounded-xl bg-card-2 border border-line">
                <input
                  type="checkbox"
                  checked={resetStockBalances}
                  onChange={(e) => setResetStockBalances(e.target.checked)}
                  className="accent-rose-600"
                />
                <span>
                  Also reset current on-hand stock quantities (Raw Material, Finished Goods, Sales Products) to 0
                </span>
              </label>

              <button
                type="button"
                disabled={loadingPreview}
                onClick={handlePreview}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer shadow-xs transition-colors"
              >
                <FaSearch />
                <span>
                  {loadingPreview ? "Calculating..." : "Preview Live Records To Delete"}
                </span>
              </button>
            </div>
          )}

          {preview && (
            <div className="rounded-xl border border-line bg-card-2/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-ink">
                  Dry-Run Summary (
                  {preview.option === "CUTOFF_DATE"
                    ? `Cutoff <= ${preview.cutoffDate}`
                    : "All Transactions"}
                  )
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-500 border border-rose-500/25 text-xs font-bold font-mono">
                  {preview.totalRecordsToDelete.toLocaleString("en-IN")} records to delete
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                {Object.entries(preview.counts).map(([k, v]) => (
                  <div
                    key={k}
                    className="p-2.5 rounded-xl bg-card border border-line-soft"
                  >
                    <div className="text-[10px] font-bold text-ink-subtle uppercase tracking-wider">
                      {k}
                    </div>
                    <div className="font-mono text-sm font-extrabold text-ink mt-0.5">
                      {v.toLocaleString("en-IN")}
                    </div>
                  </div>
                ))}
              </div>

              {preview.option === "CUTOFF_DATE" && (
                <div className="text-xs font-bold text-teal-500">
                  {preview.carriedForwardLedgersCount} Balance Sheet ledgers queued for Closing Balance → Opening Balance carry-forward.
                </div>
              )}
              <div className="text-[11px] text-ink-subtle">
                {preview.mastersPreservedNote}
              </div>
            </div>
          )}

          {lastResult && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2 text-xs">
              <div className="font-extrabold text-emerald-500 flex items-center justify-between flex-wrap gap-2">
                <span className="flex items-center gap-2">
                  <FaCheckCircle /> Live Data Cleared Safely After Backup
                </span>
                <button
                  type="button"
                  onClick={() =>
                    backupRestoreService.downloadBackup(
                      lastResult.safetyBackup.id,
                      lastResult.safetyBackup.fileName
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                >
                  <FaDownload /> Download {lastResult.safetyBackup.backupCode}
                </button>
              </div>
              <div className="text-ink-muted">
                Safety `.DAT` Archive:{" "}
                <span className="font-mono font-bold text-ink">
                  {lastResult.safetyBackup.fileName}
                </span>
                {lastResult.option === "CUTOFF_DATE"
                  ? ` · ${lastResult.carriedForwardLedgersCount} Opening Balance vouchers carried forward.`
                  : " · Fresh start completed."}
              </div>
            </div>
          )}
        </div>

        {/* Step 2: Mandatory Backup + Double Confirmation */}
        <form
          onSubmit={handleExecutePurge}
          className="lg:col-span-4 bg-card rounded-2xl border-2 border-rose-500/45 p-5 shadow-xs space-y-4"
        >
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-400">
            <FaExclamationTriangle className="mt-0.5 shrink-0" />
            <span>
              <strong>Safety Guarantee:</strong> A complete `.DAT` backup is captured automatically BEFORE deleting Live rows. Inspect cleared history anytime in <strong>View Restore</strong>.
            </span>
          </div>

          <div>
            <label className={LABEL_CLASS}>
              <FaLock className="inline mr-1 text-amber-500" /> Safety Backup Password (Optional)
            </label>
            <input
              type="password"
              value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)}
              placeholder="Encrypt pre-clear .DAT backup"
              className={INPUT_CLASS}
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-ink-muted cursor-pointer">
            <input
              type="checkbox"
              checked={downloadSafetyCopy}
              onChange={(e) => setDownloadSafetyCopy(e.target.checked)}
              className="accent-teal-600"
            />
            Auto-download safety `.DAT` file to PC
          </label>

          <div>
            <label className={LABEL_CLASS}>
              Type Exact Phrase:{" "}
              <code className="text-rose-500 font-mono">DELETE LIVE DATA</code>
            </label>
            <input
              type="text"
              required
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE LIVE DATA"
              className={`${INPUT_CLASS} font-mono`}
            />
          </div>

          <div>
            <label className={LABEL_CLASS}>Super Admin Password</label>
            <input
              type="password"
              required
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
              placeholder="Verify Super Admin password"
              className={INPUT_CLASS}
            />
          </div>

          <button
            type="submit"
            disabled={executing || !isSuperAdmin}
            className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer shadow-xs transition-colors"
          >
            {executing
              ? "Taking Backup & Clearing Live..."
              : option === "CUTOFF_DATE"
              ? "Backup & Purge Before Cutoff Date"
              : "Backup & Clear All Live Transactions"}
          </button>
        </form>
      </div>
    </div>
  );
};

export default ClearLiveDataPage;
