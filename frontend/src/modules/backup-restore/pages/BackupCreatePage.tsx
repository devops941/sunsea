import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FaArrowLeft,
  FaDownload,
  FaEraser,
  FaLock,
  FaDatabase,
  FaCalendarAlt,
  FaLayerGroup,
  FaEye,
  FaEyeSlash,
} from "react-icons/fa";
import CustomButton from "../../../components/ui/Button/Button";
import CommonConfirmModal from "../../../components/ui/CommonConfirmModal/CommonConfirmModal";
import TextInput from "../../../components/form/TextInput/TextInput";
import SelectInput from "../../../components/form/SelectInput/SelectInput";
import Checkbox from "../../../components/form/CheckboxInput/CheckboxInput";
import { useFormKeyboardNav } from "../../../hooks/useFormKeyboardNav";
import { useFormShortcuts } from "../../../hooks/useFormShortcuts";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
} from "../../../services/backupRestoreService";

const BackupCreatePage: React.FC = () => {
  const navigate = useNavigate();
  const formRef = useRef<HTMLFormElement>(null);
  const handleFormKeyDown = useFormKeyboardNav(formRef);
  const f2ActionRef = useRef<() => void>(() => {});
  const confirmOpenRef = useRef(false);

  useFormShortcuts({
    onSave: () => f2ActionRef.current(),
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (confirmOpenRef.current) {
          e.preventDefault();
          setConfirmOpen(false);
          return;
        }
        if (document.querySelector("[data-select-portal], [role='dialog']:not([aria-hidden='true'])")) return;
        e.preventDefault();
        navigate("/backup-restore/backups");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const [scope, setScope] = useState<"FULL" | "FINANCIAL_YEAR" | "SELECTIVE">("FULL");
  const [financialYear, setFinancialYear] = useState("2025-26");
  const [selectedModules, setSelectedModules] = useState<string[]>([
    "ACCOUNTS",
    "SALES",
  ]);
  const [availableModules, setAvailableModules] = useState<string[]>([
    "ACCOUNTS",
    "SALES",
    "PURCHASE",
    "INVENTORY",
    "PRODUCTION",
    "PAYROLL",
  ]);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [storageTarget, setStorageTarget] = useState<"LOCAL">("LOCAL");
  const [retentionDays, setRetentionDays] = useState("30");
  const [notes, setNotes] = useState("");
  const [autoDownload, setAutoDownload] = useState(true);
  const [creating, setCreating] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  confirmOpenRef.current = confirmOpen;

  useEffect(() => {
    backupRestoreService
      .getMetaOptions()
      .then((meta) => {
        if (meta.selectiveModules?.length) {
          setAvailableModules(meta.selectiveModules);
        }
      })
      .catch(() => {});
  }, []);

  const toggleModule = (mod: string) => {
    setSelectedModules((prev) =>
      prev.includes(mod) ? prev.filter((m) => m !== mod) : [...prev, mod]
    );
  };

  const handleClear = () => {
    setScope("FULL");
    setFinancialYear("2025-26");
    setSelectedModules(["ACCOUNTS", "SALES"]);
    setPassword("");
    setShowPassword(false);
    setStorageTarget("LOCAL");
    setRetentionDays("30");
    setNotes("");
    setAutoDownload(true);
  };

  const openConfirmModal = () => {
    if (creating) return;
    if (scope === "SELECTIVE" && selectedModules.length === 0) {
      toast.warning("Select at least one module for selective backup.");
      return;
    }
    setConfirmOpen(true);
  };

  const handleCreateBackup = (e: React.FormEvent) => {
    e.preventDefault();
    openConfirmModal();
  };

  const executeCreateBackup = async () => {
    if (creating) return;
    if (scope === "SELECTIVE" && selectedModules.length === 0) {
      toast.warning("Select at least one module for selective backup.");
      return;
    }

    setCreating(true);
    try {
      const rec = await backupRestoreService.createBackup({
        scope,
        financialYear: scope === "FINANCIAL_YEAR" ? financialYear : undefined,
        modules: scope === "SELECTIVE" ? selectedModules : undefined,
        password: password.trim() || undefined,
        storageTarget,
        retentionDays: Number(retentionDays) || 0,
        notes: notes.trim() || undefined,
      });
      setConfirmOpen(false);
      toast.success(`Backup ${rec.backupCode} created cleanly.`);
      setPassword("");
      setNotes("");
      triggerBackupOverviewRefresh();
      if (autoDownload) {
        try {
          await backupRestoreService.downloadBackup(rec.id, rec.fileName);
        } catch {
          toast.warning(
            `Backup ${rec.backupCode} saved on server, but auto-download was skipped or blocked. You can download it from Backup History.`
          );
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Backup creation failed");
    } finally {
      setCreating(false);
    }
  };

  f2ActionRef.current = () => {
    if (confirmOpen) {
      executeCreateBackup();
    } else {
      openConfirmModal();
    }
  };

  return (
    <div className="max-w-[1400px] xl:mr-auto">
      <div className="bg-card rounded-2xl shadow-sm border border-line overflow-visible">
        <div className="flex items-center justify-between gap-2.5 sm:gap-3 px-3.5 sm:px-5 py-3 sm:py-4 border-b border-line">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-xs sm:text-sm min-[992px]:text-base font-bold text-ink truncate">
              Create Backup Snapshot (.DAT)
            </h3>
            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-500/10 text-teal-500 border border-teal-500/25 text-[10.5px] font-bold shrink-0">
              <FaLock className="text-[9px]" /> AES-256 + HMAC
            </span>
          </div>
          <div className="shrink-0">
            <CustomButton
              text="Back to List"
              icon={FaArrowLeft}
              variant="secondary"
              onClick={() => navigate("/backup-restore/backups")}
              className="whitespace-nowrap shrink-0 text-xs sm:text-sm"
            />
          </div>
        </div>

        <form
          ref={formRef}
          id="backup-create-form"
          onSubmit={handleCreateBackup}
          onKeyDown={handleFormKeyDown}
          className="p-3.5 sm:p-5 space-y-4 sm:space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(
              [
                {
                  id: "FULL",
                  title: "Entire Project Backup",
                  desc: "All models & uploads (Full + View Restore)",
                  icon: FaDatabase,
                  color: "text-teal-500 bg-teal-500/10",
                },
                {
                  id: "FINANCIAL_YEAR",
                  title: "Financial Year (FY)",
                  desc: "Apr–Mar scoped with master closure",
                  icon: FaCalendarAlt,
                  color: "text-blue-500 bg-blue-500/10",
                },
                {
                  id: "SELECTIVE",
                  title: "Selective Modules",
                  desc: "Chosen modules + core masters",
                  icon: FaLayerGroup,
                  color: "text-violet-500 bg-violet-500/10",
                },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const selected = scope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-nav
                  data-nav-default={opt.id === "FULL" ? "true" : undefined}
                  onClick={() => setScope(opt.id)}
                  className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                    selected
                      ? "border-teal-500 bg-teal-500/10 ring-1 ring-teal-500/40"
                      : "border-line bg-card-2/60 hover:bg-card-2"
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className={`h-7 w-7 rounded-lg flex items-center justify-center ${opt.color}`}>
                      <Icon size={13} />
                    </span>
                    <span className="text-xs font-extrabold text-ink">
                      {opt.title}
                    </span>
                  </div>
                  <div className="text-[11px] text-ink-subtle leading-snug">
                    {opt.desc}
                  </div>
                </button>
              );
            })}
          </div>

          {scope === "FINANCIAL_YEAR" && (
            <div className="sm:w-72">
              <SelectInput
                label="Financial Year (Apr–Mar)"
                name="financialYear"
                value={financialYear}
                options={[
                  { value: "2023-24", label: "2023-24 (Apr 2023 – Mar 2024)" },
                  { value: "2024-25", label: "2024-25 (Apr 2024 – Mar 2025)" },
                  { value: "2025-26", label: "2025-26 (Apr 2025 – Mar 2026)" },
                  { value: "2026-27", label: "2026-27 (Apr 2026 – Mar 2027)" },
                  { value: "2027-28", label: "2027-28 (Apr 2027 – Mar 2028)" },
                ]}
                onChange={(e) => setFinancialYear(e.target.value)}
                searchable={false}
                noMargin
              />
            </div>
          )}

          {scope === "SELECTIVE" && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-subtle mb-1.5">
                Select Modules to Include
              </label>
              <div className="flex flex-wrap gap-2">
                {availableModules.map((mod) => {
                  const active = selectedModules.includes(mod);
                  return (
                    <button
                      key={mod}
                      type="button"
                      onClick={() => toggleModule(mod)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition-all ${
                        active
                          ? "bg-teal-600 text-white border-teal-600 shadow-xs"
                          : "bg-card-2 text-ink-muted border-line hover:text-ink"
                      }`}
                    >
                      {mod}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <TextInput
              label="Backup Password (Optional)"
              name="backupPassword"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Encrypt with AES-256-GCM"
              trailingIcon={
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="text-ink-subtle hover:text-ink cursor-pointer p-1"
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <FaEyeSlash size={14} /> : <FaEye size={14} />}
                </button>
              }
            />

            <SelectInput
              label="Storage Destination"
              name="storageTarget"
              value={storageTarget}
              options={[{ label: "Server Archive + Download", value: "LOCAL" }]}
              onChange={(e) => setStorageTarget(e.target.value as "LOCAL")}
              searchable={false}
              noMargin
            />

            <TextInput
              label="Retention Policy (Days)"
              name="retentionDays"
              type="number"
              min={0}
              max={3650}
              preventNegative
              value={retentionDays}
              onChange={(e) => setRetentionDays(e.target.value)}
              placeholder="30"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <TextInput
              label="Notes / Label (Optional)"
              name="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Month-end audited snapshot"
            />

            <div className="pt-4">
              <Checkbox
                label="Download .DAT archive to PC / Pen-Drive immediately"
                name="autoDownload"
                checked={autoDownload}
                onChange={(e) => setAutoDownload(e.target.checked)}
              />
            </div>
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-end gap-2.5 px-3.5 sm:px-5 py-3 sm:py-4 border-t border-line">
          <CustomButton
            text="Clear"
            icon={FaEraser}
            variant="secondary"
            type="button"
            onClick={handleClear}
            disabled={creating}
          />
          <CustomButton
            text={creating ? "Creating..." : "Create Backup Now"}
            icon={FaDownload}
            type="button"
            onClick={openConfirmModal}
            disabled={creating}
          />
        </div>
      </div>

      <CommonConfirmModal
        isOpen={confirmOpen}
        onClose={() => { if (!creating) setConfirmOpen(false); }}
        onConfirm={executeCreateBackup}
        title="Confirm Create Backup (.DAT)"
        message={`Create ${
          scope === "FULL"
            ? "Entire Project"
            : scope === "FINANCIAL_YEAR"
            ? `Financial Year (${financialYear})`
            : `Selective (${selectedModules.join(", ")})`
        } backup${password.trim() ? " with AES-256 encryption" : ""}${autoDownload ? " and download .DAT file" : ""}?`}
        confirmText={creating ? "Creating Backup..." : "Confirm & Download"}
        isLoading={creating}
      />
    </div>
  );
};

export default BackupCreatePage;
