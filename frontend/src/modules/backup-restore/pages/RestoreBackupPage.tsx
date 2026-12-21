import React, { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FaEye,
  FaExclamationTriangle,
  FaLock,
  FaShieldAlt,
  FaCheckCircle,
  FaFolderOpen,
} from "react-icons/fa";
import BackupRestoreHeader from "../components/BackupRestoreHeader";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
  type BackupRecordItem,
} from "../../../services/backupRestoreService";
import { enterRestoreView } from "../../../utils/restoreViewContext";
import { useAppSelector } from "../../../hooks/reduxHooks";

const INPUT_CLASS =
  "w-full px-3 py-2 rounded-xl border border-line bg-card-2 text-ink text-xs sm:text-sm font-medium focus:outline-none focus:border-teal-500 transition-colors";
const LABEL_CLASS =
  "block text-[11px] font-bold uppercase tracking-wider text-ink-subtle mb-1.5";

const RestoreBackupPage: React.FC = () => {
  const location = useLocation();
  const routeState = (location.state as any) || {};
  const { user } = useAppSelector((state) => state.auth);
  const isSuperAdmin = Boolean(user?.isSuperAdmin || user?.roleId === "ROLE_ADMIN");

  const [backups, setBackups] = useState<BackupRecordItem[]>([]);
  const [sourceType, setSourceType] = useState<"SERVER" | "UPLOADED">(
    routeState.uploadedPath ? "UPLOADED" : "SERVER"
  );
  const [selectedBackupId, setSelectedBackupId] = useState("");
  const [uploadedPath, setUploadedPath] = useState(routeState.uploadedPath || "");
  const uploadedName = routeState.fileName || "";
  const [password, setPassword] = useState("");
  const [notes, setNotes] = useState("");

  // Full Restore danger guard
  const [confirmText, setConfirmText] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [loadingView, setLoadingView] = useState(false);
  const [loadingFull, setLoadingFull] = useState(false);

  useEffect(() => {
    backupRestoreService
      .listBackups({ limit: 50, status: "COMPLETED" })
      .then((res) => {
        const list = (res.items || []).filter((b) => b.fileExists);
        setBackups(list);
        setSelectedBackupId((prev) => prev || (list.length > 0 ? list[0].id : ""));
      })
      .catch(() => {});
  }, []);

  const buildSourcePayload = () => {
    if (sourceType === "UPLOADED") {
      if (!uploadedPath) {
        throw new Error("Upload a .DAT backup archive first on Upload Backup File tab.");
      }
      return { uploadedPath, sourceFileName: uploadedName || "uploaded.DAT" };
    }
    const rec = backups.find((b) => b.id === selectedBackupId);
    if (!rec) {
      throw new Error("Select a valid server backup archive.");
    }
    return { backupRecordId: rec.id, sourceFileName: rec.fileName };
  };

  const handleViewRestore = async () => {
    try {
      const src = buildSourcePayload();
      setLoadingView(true);
      const session = await backupRestoreService.startViewRestore({
        ...src,
        password: password || undefined,
        notes: notes || undefined,
      });
      toast.success(`Opening isolated snapshot ${session.restoreId}...`);
      triggerBackupOverviewRefresh();
      enterRestoreView(session.restoreId, "/dashboard");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || "View Restore failed");
    } finally {
      setLoadingView(false);
    }
  };

  const handleFullRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      toast.error("Only Super Admin can run Full Disaster Restore.");
      return;
    }
    try {
      const src = buildSourcePayload();
      setLoadingFull(true);
      const res = await backupRestoreService.executeFullRestore({
        ...src,
        password: password || undefined,
        confirmText,
        adminPassword,
        notes: notes || undefined,
      });
      toast.success(
        `Full Restore applied cleanly! Safety backup saved: ${res.safetyBackupCode}`
      );
      setConfirmText("");
      setAdminPassword("");
      setTimeout(() => {
        window.location.assign("/dashboard");
      }, 1200);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || "Full Restore failed");
    } finally {
      setLoadingFull(false);
    }
  };

  return (
    <div className="bg-page py-3 sm:py-4 space-y-5">
      <BackupRestoreHeader
        title="Restore / View Backup"
        subtitle="Zero Double-Counting Rule: View Restore isolates restored data in a Read-Only schema without affecting Live financial totals."
      />

      {/* Archive Selector Card */}
      <div className="bg-card rounded-2xl border border-line-soft p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-line-soft pb-3.5">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-teal-500/10 text-teal-500 flex items-center justify-center shrink-0">
              <FaFolderOpen size={16} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-ink">
                Select Backup Archive Source
              </h2>
              <p className="text-xs text-ink-subtle">
                Choose a stored server snapshot or an uploaded .DAT file.
              </p>
            </div>
          </div>

          <div className="bg-card-2 border border-line p-1 rounded-xl inline-flex gap-1">
            <button
              type="button"
              onClick={() => setSourceType("SERVER")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                sourceType === "SERVER"
                  ? "bg-teal-600 text-white shadow-xs"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Server Archive
            </button>
            <button
              type="button"
              onClick={() => setSourceType("UPLOADED")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                sourceType === "UPLOADED"
                  ? "bg-teal-600 text-white shadow-xs"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Uploaded File {uploadedName ? `(${uploadedName})` : ""}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {sourceType === "SERVER" ? (
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS}>Server Backup Archive (.DAT)</label>
              <select
                value={selectedBackupId}
                onChange={(e) => setSelectedBackupId(e.target.value)}
                className={INPUT_CLASS}
              >
                {backups.length === 0 ? (
                  <option value="">No completed archives on disk</option>
                ) : (
                  backups.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.backupCode} — {b.scope} (
                      {new Date(b.createdAt).toLocaleString("en-IN")})
                      {b.encrypted ? " 🔒" : ""}
                    </option>
                  ))
                )}
              </select>
            </div>
          ) : (
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS}>Uploaded Archive Path</label>
              <input
                type="text"
                value={uploadedPath}
                onChange={(e) => setUploadedPath(e.target.value)}
                placeholder="Upload from Upload Backup File tab..."
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>
          )}

          <div>
            <label className={LABEL_CLASS}>
              <FaLock className="inline mr-1 text-amber-500" /> Backup Password (If Encrypted)
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Optional decryption key"
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div>
          <label className={LABEL_CLASS}>Restore Reason / Notes (Optional)</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Auditor verification of FY 2025-26 Balance Sheet"
            className={INPUT_CLASS}
          />
        </div>
      </div>

      {/* Mode Comparison Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Safe Default: View Restore */}
        <div className="bg-card rounded-2xl border-2 border-teal-500/45 p-5 shadow-xs flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-line-soft pb-3.5">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-teal-500/10 text-teal-500 flex items-center justify-center shrink-0">
                  <FaEye size={18} />
                </div>
                <div>
                  <h2 className="text-sm sm:text-base font-extrabold text-ink">
                    View Restore (Isolated Inspection)
                  </h2>
                  <p className="text-xs text-ink-subtle">
                    Recommended for audits, checking old invoices & ledgers
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-teal-500/15 text-teal-500 border border-teal-500/25 text-[10px] font-extrabold">
                DEFAULT · SAFE
              </span>
            </div>

            <div className="space-y-2.5 text-xs text-ink-muted">
              <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-card-2 border border-line">
                <FaCheckCircle className="text-emerald-500 mt-0.5 shrink-0" />
                <span>
                  Restores data into an isolated PostgreSQL schema (`sunsea_restore_&lt;id&gt;`) so Live ERP stays 100% untouched.
                </span>
              </div>
              <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-card-2 border border-line">
                <FaCheckCircle className="text-emerald-500 mt-0.5 shrink-0" />
                <span>
                  Opens directly at <code className="font-mono text-teal-500">/&lt;restoreId&gt;/dashboard</code> in strict Read-Only mode (all edits blocked).
                </span>
              </div>
              <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-card-2 border border-line">
                <FaCheckCircle className="text-emerald-500 mt-0.5 shrink-0" />
                <span>
                  Header displays an active Restore badge and <strong>Exit Restore View</strong> button to jump back to Live anytime.
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={loadingView}
            onClick={handleViewRestore}
            className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer shadow-xs transition-colors"
          >
            {loadingView ? "Provisioning Isolated View..." : "Launch View Restore"}
          </button>
        </div>

        {/* Disaster Recovery: Full Restore */}
        <form
          onSubmit={handleFullRestore}
          className="bg-card rounded-2xl border-2 border-rose-500/45 p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between border-b border-line-soft pb-3.5">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center shrink-0">
                <FaShieldAlt size={18} />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-ink">
                  Full Restore (Disaster Recovery)
                </h2>
                <p className="text-xs text-ink-subtle">
                  Replaces entire Live database with selected FULL archive
                </p>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-500 border border-rose-500/25 text-[10px] font-extrabold">
              SUPER ADMIN
            </span>
          </div>

          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-400">
            <FaExclamationTriangle className="mt-0.5 shrink-0" />
            <span>
              Replaces Live database & local uploads completely (never merges). Automatically captures a fresh <strong>Pre-Restore Safety Backup</strong> first and preserves Audit & Backup logs.
            </span>
          </div>

          <div>
            <label className={LABEL_CLASS}>
              Type Exact Phrase:{" "}
              <code className="text-rose-500 font-mono">RESTORE LIVE DATABASE</code>
            </label>
            <input
              type="text"
              required
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="RESTORE LIVE DATABASE"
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
            disabled={loadingFull || !isSuperAdmin}
            className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer shadow-xs transition-colors"
          >
            {loadingFull
              ? "Taking Safety Backup & Restoring Live..."
              : "Execute Full Live Restore"}
          </button>
        </form>
      </div>
    </div>
  );
};

export default RestoreBackupPage;
