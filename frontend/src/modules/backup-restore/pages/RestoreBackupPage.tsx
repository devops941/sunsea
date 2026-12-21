import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { useSocketSync } from "../../../hooks/useSocketSync";
import { useFormKeyboardNav } from "../../../hooks/useFormKeyboardNav";
import { useFormShortcuts } from "../../../hooks/useFormShortcuts";
import {
  FaEye,
  FaEyeSlash,
  FaExclamationTriangle,
  FaLock,
  FaShieldAlt,
  FaCheckCircle,
  FaFolderOpen,
} from "react-icons/fa";
import BackupRestoreHeader from "../components/BackupRestoreHeader";
import TextInput from "../../../components/form/TextInput/TextInput";
import SelectInput from "../../../components/form/SelectInput/SelectInput";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
  type BackupRecordItem,
} from "../../../services/backupRestoreService";
import { enterRestoreView } from "../../../utils/restoreViewContext";
import { useAppSelector } from "../../../hooks/reduxHooks";

const RestoreBackupPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const fullFormRef = useRef<HTMLFormElement>(null);
  const handleContainerKeyDown = useFormKeyboardNav(containerRef);
  const routeState = (location.state as any) || {};
  const { user } = useAppSelector((state) => state.auth);
  const isSuperAdmin = Boolean(user?.isSuperAdmin || user?.userId?.startsWith("admin_"));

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
  const [showBackupPassword, setShowBackupPassword] = useState(false);
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    source?: string;
    backupPassword?: string;
    confirmText?: string;
    adminPassword?: string;
  }>({});

  const loadCompletedBackups = useCallback(() => {
    backupRestoreService
      .listBackups({ limit: 50, status: "COMPLETED" })
      .then((res) => {
        const list = (res.items || []).filter((b) => b.fileExists);
        setBackups(list);
        setSelectedBackupId((prev) => prev || (list.length > 0 ? list[0].id : ""));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadCompletedBackups();
  }, [loadCompletedBackups]);

  useEffect(() => {
    const t = setTimeout(() => {
      const first = containerRef.current?.querySelector<HTMLElement>("[data-nav]:not([disabled])");
      first?.focus();
    }, 50);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (document.querySelector("[data-select-portal], [role='dialog']:not([aria-hidden='true'])")) return;
        e.preventDefault();
        navigate("/backup-restore/backups");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  useSocketSync("backupRestore", undefined, loadCompletedBackups);

  const mapServerErrorToField = (msg: string) => {
    const lower = msg.toLowerCase();
    if (lower.includes("super admin")) {
      setFieldErrors((prev) => ({ ...prev, adminPassword: msg }));
    } else if (lower.includes("password") || lower.includes("decrypt") || lower.includes("encrypted")) {
      setFieldErrors((prev) => ({ ...prev, backupPassword: msg }));
    } else if (lower.includes("archive") || lower.includes("upload") || lower.includes("file")) {
      setFieldErrors((prev) => ({ ...prev, source: msg }));
    }
  };

  const buildSourcePayload = () => {
    if (sourceType === "UPLOADED") {
      if (!uploadedPath) {
        const msg = "Upload a .DAT backup archive first on Upload Backup File tab.";
        setFieldErrors((prev) => ({ ...prev, source: msg }));
        throw new Error(msg);
      }
      return {
        uploadedPath,
        sourceFileName:
          uploadedName || uploadedPath.split(/[\\/]/).filter(Boolean).pop() || "uploaded.DAT",
      };
    }
    const rec = backups.find((b) => b.id === selectedBackupId);
    if (!rec) {
      const msg = "Select a valid server backup archive.";
      setFieldErrors((prev) => ({ ...prev, source: msg }));
      throw new Error(msg);
    }
    return { backupRecordId: rec.id, sourceFileName: rec.fileName };
  };

  const handleViewRestore = async () => {
    setFieldErrors((prev) => ({ ...prev, source: undefined, backupPassword: undefined }));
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
      const msg = err?.response?.data?.message || err?.message || "View Restore failed";
      mapServerErrorToField(msg);
      toast.error(msg);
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
    const nextErrors: {
      source?: string;
      backupPassword?: string;
      confirmText?: string;
      adminPassword?: string;
    } = {};
    if (sourceType === "UPLOADED" && !uploadedPath) {
      nextErrors.source = "Upload a .DAT backup archive first on Upload Backup File tab.";
    } else if (sourceType === "SERVER" && !backups.find((b) => b.id === selectedBackupId)) {
      nextErrors.source = "Select a valid server backup archive.";
    }
    if (!confirmText.trim()) {
      nextErrors.confirmText = "Please type RESTORE LIVE DATABASE to confirm.";
    } else if (confirmText.trim() !== "RESTORE LIVE DATABASE") {
      nextErrors.confirmText = "Exact phrase must be RESTORE LIVE DATABASE.";
    }
    if (!adminPassword.trim()) {
      nextErrors.adminPassword = "Super Admin password is required.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }
    setFieldErrors({});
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
      if (res.safetyBackupId) {
        try {
          await backupRestoreService.downloadBackup(
            res.safetyBackupId,
            res.safetyBackupFileName
          );
        } catch {
          toast.warning(
            `Safety backup saved on server (${res.safetyBackupCode}), but browser auto-download was blocked — you can download it from Backup History.`
          );
        }
      }
      toast.success(
        `Full Restore applied cleanly! Safety backup saved & downloaded: ${res.safetyBackupCode}`
      );
      setConfirmText("");
      setAdminPassword("");
      setTimeout(() => {
        window.location.assign("/dashboard");
      }, 2500);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || "Full Restore failed";
      mapServerErrorToField(msg);
      toast.error(msg);
    } finally {
      setLoadingFull(false);
    }
  };

  useFormShortcuts({
    onSave: () => {
      if (document.querySelector("[role='dialog']:not([aria-hidden='true'])")) return;
      if (fullFormRef.current?.contains(document.activeElement)) {
        fullFormRef.current.requestSubmit();
      } else {
        handleViewRestore();
      }
    },
  });

  return (
    <div
      ref={containerRef}
      onKeyDown={handleContainerKeyDown}
      className="bg-page py-3 sm:py-4 space-y-5"
    >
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
              <SelectInput
                label="Server Backup Archive (.DAT)"
                name="selectedBackupId"
                value={selectedBackupId}
                options={backups.map((b) => ({
                  value: b.id,
                  label: `${b.backupCode} — ${b.scope} (${new Date(b.createdAt).toLocaleString("en-IN")})${b.encrypted ? " 🔒" : ""}`,
                }))}
                defaultOptionLabel={backups.length === 0 ? "No completed archives on disk" : undefined}
                onChange={(e) => {
                  setSelectedBackupId(e.target.value);
                  if (fieldErrors.source) setFieldErrors((prev) => ({ ...prev, source: undefined }));
                }}
                error={fieldErrors.source}
                noMargin
              />
            </div>
          ) : (
            <div className="sm:col-span-2">
              <TextInput
                label="Uploaded Archive Path"
                name="uploadedPath"
                value={uploadedPath}
                onChange={(e) => {
                  setUploadedPath(e.target.value);
                  if (fieldErrors.source) setFieldErrors((prev) => ({ ...prev, source: undefined }));
                }}
                error={fieldErrors.source}
                placeholder="Upload from Upload Backup File tab..."
                inputClassName="font-mono"
              />
            </div>
          )}

          <div>
            <TextInput
              label="Backup Password (If Encrypted)"
              name="backupPassword"
              type={showBackupPassword ? "text" : "password"}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.backupPassword) setFieldErrors((prev) => ({ ...prev, backupPassword: undefined }));
              }}
              error={fieldErrors.backupPassword}
              placeholder="Optional decryption key"
              icon={<FaLock className="text-amber-500 text-xs" />}
              trailingIcon={
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowBackupPassword((v) => !v)}
                  aria-label={showBackupPassword ? "Hide backup password" : "Show backup password"}
                  className="text-ink-subtle hover:text-ink p-1 cursor-pointer"
                >
                  {showBackupPassword ? <FaEyeSlash className="text-sm" /> : <FaEye className="text-sm" />}
                </button>
              }
            />
          </div>
        </div>

        <TextInput
          label="Restore Reason / Notes (Optional)"
          name="notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. Auditor verification of FY 2025-26 Balance Sheet"
        />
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
            {loadingView ? "Provisioning Isolated View..." : "Launch View Restore (F2)"}
          </button>
        </div>

        {/* Disaster Recovery: Full Restore */}
        <form
          ref={fullFormRef}
          noValidate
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

          <TextInput
            label="Type Exact Phrase: RESTORE LIVE DATABASE"
            name="confirmText"
            value={confirmText}
            onChange={(e) => {
              setConfirmText(e.target.value);
              if (fieldErrors.confirmText) {
                setFieldErrors((prev) => ({ ...prev, confirmText: undefined }));
              }
            }}
            placeholder="RESTORE LIVE DATABASE"
            error={fieldErrors.confirmText}
            inputClassName="font-mono"
          />

          <TextInput
            label="Super Admin Password"
            name="adminPassword"
            type={showAdminPassword ? "text" : "password"}
            value={adminPassword}
            onChange={(e) => {
              setAdminPassword(e.target.value);
              if (fieldErrors.adminPassword) {
                setFieldErrors((prev) => ({ ...prev, adminPassword: undefined }));
              }
            }}
            placeholder="Verify Super Admin password"
            error={fieldErrors.adminPassword}
            trailingIcon={
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowAdminPassword((v) => !v)}
                aria-label={showAdminPassword ? "Hide password" : "Show password"}
                className="text-ink-subtle hover:text-ink p-1 cursor-pointer"
              >
                {showAdminPassword ? <FaEyeSlash className="text-sm" /> : <FaEye className="text-sm" />}
              </button>
            }
          />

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
