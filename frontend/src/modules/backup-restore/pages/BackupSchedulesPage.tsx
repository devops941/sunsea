import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  FaDownload,
  FaLock,
  FaPlay,
  FaPlus,
  FaTrash,
  FaFileExcel,
  FaClock,
  FaDatabase,
  FaCalendarAlt,
  FaLayerGroup,
  FaPause,
} from "react-icons/fa";
import BackupRestoreHeader from "../components/BackupRestoreHeader";
import DataTable, {
  type DataTableColumn,
} from "../../../components/ui/table/DataTable";
import { StatusBadge } from "../../../components/ui/StatusBadge/Badge";
import CommonConfirmModal from "../../../components/ui/CommonConfirmModal/CommonConfirmModal";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
  type BackupScheduleItem,
} from "../../../services/backupRestoreService";

const EXPORT_MODULES = [
  { value: "LEDGERS", label: "Account Ledgers" },
  { value: "CUSTOMERS", label: "Customers" },
  { value: "SUPPLIERS", label: "Suppliers" },
  { value: "SALES_ORDERS", label: "Sales Orders" },
  { value: "SALES_INVOICES", label: "Sales Invoices" },
  { value: "PURCHASE_ORDERS", label: "Purchase Orders" },
  { value: "VOUCHERS", label: "Accounting Vouchers" },
  { value: "STOCK", label: "Finished Goods Stock" },
  { value: "EMPLOYEES", label: "Employees" },
];

const INPUT_CLASS =
  "w-full px-3 py-2 rounded-xl border border-line bg-card-2 text-ink text-xs sm:text-sm font-medium focus:outline-none focus:border-teal-500 transition-colors";
const LABEL_CLASS =
  "block text-[11px] font-bold uppercase tracking-wider text-ink-subtle mb-1.5";

const BackupSchedulesPage: React.FC = () => {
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
  const [storageTarget, setStorageTarget] = useState<"LOCAL">("LOCAL");
  const [retentionDays, setRetentionDays] = useState(30);
  const [notes, setNotes] = useState("");
  const [autoDownload, setAutoDownload] = useState(true);
  const [creating, setCreating] = useState(false);

  // Readable export
  const [exportModule, setExportModule] = useState("LEDGERS");
  const [exportFormat, setExportFormat] = useState<"csv" | "xls" | "json">("xls");
  const [exportFy, setExportFy] = useState("");
  const [exporting, setExporting] = useState(false);

  // Schedules
  const [schedules, setSchedules] = useState<BackupScheduleItem[]>([]);
  const [schedName, setSchedName] = useState("Nightly Full Backup");
  const [schedFreq, setSchedFreq] = useState<"DAILY" | "WEEKLY" | "MONTHLY">("DAILY");
  const [schedTime, setSchedTime] = useState("02:00");
  const [schedDow, setSchedDow] = useState(0);
  const [schedDom, setSchedDom] = useState(1);
  const [schedRetention, setSchedRetention] = useState(30);
  const [schedStorage, setSchedStorage] = useState<"LOCAL">("LOCAL");
  const [savingSched, setSavingSched] = useState(false);
  const [runningSchedId, setRunningSchedId] = useState<string | null>(null);
  const [deleteSchedTarget, setDeleteSchedTarget] =
    useState<BackupScheduleItem | null>(null);
  const [deletingSched, setDeletingSched] = useState(false);

  const loadData = async () => {
    try {
      const [meta, scheds] = await Promise.all([
        backupRestoreService.getMetaOptions(),
        backupRestoreService.listSchedules(),
      ]);
      if (meta.selectiveModules?.length) {
        setAvailableModules(meta.selectiveModules);
      }
      setSchedules(scheds);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load backup options");
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const toggleModule = (mod: string) => {
    setSelectedModules((prev) =>
      prev.includes(mod) ? prev.filter((m) => m !== mod) : [...prev, mod]
    );
  };

  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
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
        retentionDays,
        notes: notes.trim() || undefined,
      });
      toast.success(`Backup ${rec.backupCode} created cleanly.`);
      triggerBackupOverviewRefresh();
      if (autoDownload) {
        await backupRestoreService.downloadBackup(rec.id, rec.fileName);
      }
      setPassword("");
      setNotes("");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Backup creation failed");
    } finally {
      setCreating(false);
    }
  };

  const handleExportReadable = async () => {
    setExporting(true);
    try {
      await backupRestoreService.exportReadable({
        module: exportModule,
        format: exportFormat,
        financialYear: exportFy.trim() || undefined,
      });
      toast.success("Readable export downloaded.");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSched(true);
    try {
      await backupRestoreService.createSchedule({
        name: schedName,
        frequency: schedFreq,
        timeOfDay: schedTime,
        dayOfWeek: schedFreq === "WEEKLY" ? schedDow : undefined,
        dayOfMonth: schedFreq === "MONTHLY" ? schedDom : undefined,
        scope: "FULL",
        retentionDays: schedRetention,
        storageTarget: schedStorage,
      });
      toast.success("Auto-backup schedule saved.");
      triggerBackupOverviewRefresh();
      await loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to save schedule");
    } finally {
      setSavingSched(false);
    }
  };

  const handleToggleSchedule = async (s: BackupScheduleItem) => {
    try {
      await backupRestoreService.toggleSchedule(s.id, !s.isActive);
      toast.success(`Schedule "${s.name}" ${!s.isActive ? "enabled" : "paused"}.`);
      triggerBackupOverviewRefresh();
      await loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to toggle schedule");
    }
  };

  const handleRunScheduleNow = async (s: BackupScheduleItem) => {
    setRunningSchedId(s.id);
    try {
      const rec = await backupRestoreService.runScheduleNow(s.id);
      toast.success(`Scheduled backup completed: ${rec.backupCode}`);
      triggerBackupOverviewRefresh();
      await loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Scheduled backup run failed");
    } finally {
      setRunningSchedId(null);
    }
  };

  const handleConfirmDeleteSchedule = async () => {
    if (!deleteSchedTarget) return;
    setDeletingSched(true);
    try {
      await backupRestoreService.deleteSchedule(deleteSchedTarget.id);
      toast.success("Schedule removed.");
      setDeleteSchedTarget(null);
      triggerBackupOverviewRefresh();
      await loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to remove schedule");
    } finally {
      setDeletingSched(false);
    }
  };

  const scheduleColumns: DataTableColumn<BackupScheduleItem>[] = [
    {
      header: "SCHEDULE NAME",
      render: (s) => <span className="font-bold text-ink text-xs">{s.name}</span>,
    },
    {
      header: "CADENCE",
      render: (s) => (
        <span className="text-xs font-medium text-ink-muted">
          {s.frequency} · {s.timeOfDay} IST
        </span>
      ),
    },
    {
      header: "CRON",
      render: (s) => (
        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-card-2 border border-line text-ink-muted">
          {s.cronExpression}
        </span>
      ),
    },
    {
      header: "RETENTION",
      align: "center",
      render: (s) => (
        <span className="text-xs font-semibold text-ink">{s.retentionDays}d</span>
      ),
    },
    {
      header: "LAST RUN",
      render: (s) => (
        <span className="text-xs text-ink-subtle whitespace-nowrap">
          {s.lastRunAt ? new Date(s.lastRunAt).toLocaleString("en-IN") : "Never"}
        </span>
      ),
    },
    {
      header: "STATUS",
      align: "center",
      render: (s) => (
        <StatusBadge
          status={s.isActive ? s.lastStatus || "ACTIVE" : "INACTIVE"}
        />
      ),
    },
    {
      header: "ACTIONS",
      align: "right",
      render: (s) => (
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => handleToggleSchedule(s)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-card-2 border border-line hover:border-teal-500/40 text-[11px] font-bold text-ink-muted hover:text-ink cursor-pointer transition-colors"
          >
            {s.isActive ? <FaPause className="text-[9px]" /> : <FaPlay className="text-[9px]" />}
            <span>{s.isActive ? "Pause" : "Resume"}</span>
          </button>
          <button
            type="button"
            disabled={runningSchedId === s.id}
            onClick={() => handleRunScheduleNow(s)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer transition-colors"
          >
            <FaPlay className="text-[9px]" />
            <span>{runningSchedId === s.id ? "Running..." : "Run Now"}</span>
          </button>
          <button
            type="button"
            onClick={() => setDeleteSchedTarget(s)}
            className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 cursor-pointer transition-colors"
            title="Delete schedule"
          >
            <FaTrash className="text-[11px]" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="bg-page py-3 sm:py-4 space-y-5">
      <BackupRestoreHeader
        title="Backup & Auto-Backup Center"
        subtitle="Create encrypted BUSY-style .DAT archives, export readable auditor sheets, and schedule automated backups."
      />

      {/* Row 1: Create Backup (8 cols) + Readable Export (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form
          onSubmit={handleCreateBackup}
          className="lg:col-span-8 bg-card rounded-2xl border border-line-soft p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between border-b border-line-soft pb-3.5">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-teal-500/10 text-teal-500 flex items-center justify-center shrink-0">
                <FaDatabase size={18} />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  Create Backup Snapshot (.DAT)
                </h2>
                <p className="text-xs text-ink-subtle">
                  Packages database tables, sequences, uploads, and HMAC-signed manifest.
                </p>
              </div>
            </div>
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-teal-500/10 text-teal-500 border border-teal-500/25 text-[11px] font-bold">
              <FaLock className="text-[10px]" /> AES-256 + HMAC
            </span>
          </div>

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
            <div className="sm:w-64">
              <label className={LABEL_CLASS}>Financial Year (Apr–Mar)</label>
              <input
                type="text"
                value={financialYear}
                onChange={(e) => setFinancialYear(e.target.value)}
                placeholder="2025-26"
                className={INPUT_CLASS}
              />
            </div>
          )}

          {scope === "SELECTIVE" && (
            <div>
              <label className={LABEL_CLASS}>Select Modules to Include</label>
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className={LABEL_CLASS}>
                <FaLock className="inline mr-1 text-amber-500" /> Backup Password (Optional)
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Encrypt with AES-256-GCM"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label className={LABEL_CLASS}>Storage Destination</label>
              <select
                value={storageTarget}
                onChange={(e) => setStorageTarget(e.target.value as "LOCAL")}
                className={INPUT_CLASS}
              >
                <option value="LOCAL">Server Archive + Download</option>
              </select>
            </div>

            <div>
              <label className={LABEL_CLASS}>Retention Policy (Days)</label>
              <input
                type="number"
                min={0}
                max={3650}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value))}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label className={LABEL_CLASS}>Notes / Label (Optional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Month-end audited snapshot"
                className={INPUT_CLASS}
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-ink-muted pb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoDownload}
                onChange={(e) => setAutoDownload(e.target.checked)}
                className="accent-teal-600"
              />
              Download `.DAT` archive to PC / Pen-Drive immediately
            </label>
          </div>

          <div className="pt-1">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-xs cursor-pointer transition-colors"
            >
              <FaDownload />
              <span>{creating ? "Creating .DAT Backup..." : "Create Backup Now"}</span>
            </button>
          </div>
        </form>

        {/* Readable Export (Excel / CSV / JSON) Card */}
        <div className="lg:col-span-4 bg-card rounded-2xl border border-line-soft p-5 shadow-xs flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center gap-3 border-b border-line-soft pb-3.5">
              <div className="h-10 w-10 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
                <FaFileExcel size={18} />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  Readable Export
                </h2>
                <p className="text-xs text-ink-subtle">
                  Auditor Excel / CSV / JSON sheets
                </p>
              </div>
            </div>

            <div>
              <label className={LABEL_CLASS}>ERP Module</label>
              <select
                value={exportModule}
                onChange={(e) => setExportModule(e.target.value)}
                className={INPUT_CLASS}
              >
                {EXPORT_MODULES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={LABEL_CLASS}>Export Format</label>
              <select
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as any)}
                className={INPUT_CLASS}
              >
                <option value="xls">Excel (.xls)</option>
                <option value="csv">CSV (.csv)</option>
                <option value="json">JSON (.json)</option>
              </select>
            </div>

            <div>
              <label className={LABEL_CLASS}>Financial Year Filter (Optional)</label>
              <input
                type="text"
                value={exportFy}
                onChange={(e) => setExportFy(e.target.value)}
                placeholder="e.g. 2025-26 (blank = all)"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <button
            type="button"
            disabled={exporting}
            onClick={handleExportReadable}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer transition-colors shadow-xs"
          >
            <FaDownload />
            <span>{exporting ? "Exporting..." : "Download Readable Export"}</span>
          </button>
        </div>
      </div>

      {/* Row 2: Automated Auto-Backup Schedules Card with DataTable */}
      <div className="bg-card rounded-2xl border border-line-soft shadow-xs overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between px-5 py-4 border-b border-line-soft gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-violet-500/10 text-violet-500 flex items-center justify-center shrink-0">
              <FaClock size={16} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  Automated Cron Schedules
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-card-2 text-ink-muted border border-line">
                  {schedules.length}
                </span>
              </div>
              <p className="text-xs text-ink-subtle">
                Runs automatically in IST timezone with expired-archive retention cleanup.
              </p>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleCreateSchedule}
          className="p-5 bg-card-2/40 border-b border-line-soft grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
        >
          <div className="lg:col-span-2">
            <label className={LABEL_CLASS}>Schedule Name</label>
            <input
              type="text"
              required
              value={schedName}
              onChange={(e) => setSchedName(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className={LABEL_CLASS}>Frequency</label>
            <select
              value={schedFreq}
              onChange={(e) => setSchedFreq(e.target.value as any)}
              className={INPUT_CLASS}
            >
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
            </select>
          </div>

          <div>
            <label className={LABEL_CLASS}>Time (IST)</label>
            <input
              type="time"
              value={schedTime}
              onChange={(e) => setSchedTime(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          {schedFreq === "WEEKLY" && (
            <div>
              <label className={LABEL_CLASS}>Day of Week</label>
              <select
                value={schedDow}
                onChange={(e) => setSchedDow(Number(e.target.value))}
                className={INPUT_CLASS}
              >
                <option value={0}>Sunday</option>
                <option value={1}>Monday</option>
                <option value={2}>Tuesday</option>
                <option value={3}>Wednesday</option>
                <option value={4}>Thursday</option>
                <option value={5}>Friday</option>
                <option value={6}>Saturday</option>
              </select>
            </div>
          )}

          {schedFreq === "MONTHLY" && (
            <div>
              <label className={LABEL_CLASS}>Day (1–28)</label>
              <input
                type="number"
                min={1}
                max={28}
                value={schedDom}
                onChange={(e) => setSchedDom(Number(e.target.value))}
                className={INPUT_CLASS}
              />
            </div>
          )}

          <div>
            <label className={LABEL_CLASS}>Retention (Days)</label>
            <input
              type="number"
              min={1}
              max={365}
              value={schedRetention}
              onChange={(e) => setSchedRetention(Number(e.target.value))}
              className={INPUT_CLASS}
            />
          </div>

          {schedFreq === "DAILY" && (
            <div>
              <label className={LABEL_CLASS}>Storage</label>
              <select
                value={schedStorage}
                onChange={(e) => setSchedStorage(e.target.value as "LOCAL")}
                className={INPUT_CLASS}
              >
                <option value="LOCAL">Server Archive + Download</option>
              </select>
            </div>
          )}

          <div className="sm:col-span-2 lg:col-span-6 flex justify-end">
            <button
              type="submit"
              disabled={savingSched}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer shadow-xs transition-colors"
            >
              <FaPlus />
              <span>{savingSched ? "Adding..." : "Add Auto-Backup Schedule"}</span>
            </button>
          </div>
        </form>

        <DataTable
          columns={scheduleColumns}
          data={schedules}
          rowKey={(s) => s.id}
          density="compact"
          minHeightClassName="min-h-[160px]"
          emptyMessage="No auto-backup schedules configured yet."
        />
      </div>

      <CommonConfirmModal
        isOpen={deleteSchedTarget !== null}
        onClose={() => setDeleteSchedTarget(null)}
        onConfirm={handleConfirmDeleteSchedule}
        title="Delete Backup Schedule"
        message={`Are you sure you want to delete schedule "${deleteSchedTarget?.name}"?`}
        confirmText="Delete Schedule"
        confirmVariant="danger"
        isLoading={deletingSched}
      />
    </div>
  );
};

export default BackupSchedulesPage;
