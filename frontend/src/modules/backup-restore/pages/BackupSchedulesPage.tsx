import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FaPlay,
  FaPlus,
  FaClock,
  FaPause,
  FaFileExcel,
  FaDatabase,
} from "react-icons/fa";
import BackupRestoreHeader from "../components/BackupRestoreHeader";
import DataTable, {
  type DataTableColumn,
} from "../../../components/ui/table/DataTable";
import { StatusBadge } from "../../../components/ui/StatusBadge/Badge";
import CommonConfirmModal from "../../../components/ui/CommonConfirmModal/CommonConfirmModal";
import CustomButton from "../../../components/ui/Button/Button";
import DeleteButton from "../../../components/ui/DeleteButton/DeleteButton";
import SearchInput from "../../../components/ui/SearchInput/SearchInput";
import { usePermission } from "../../../hooks/usePermission";
import { useSocketSync } from "../../../hooks/useSocketSync";
import { usePageShortcuts } from "../../../hooks/usePageShortcuts";
import { useInfiniteList } from "../../../hooks/useInfiniteList";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
  type BackupScheduleItem,
} from "../../../services/backupRestoreService";

const BackupSchedulesPage: React.FC = () => {
  const navigate = useNavigate();
  const { can } = usePermission();

  const [searchTerm, setSearchTerm] = useState("");
  const [runningSchedId, setRunningSchedId] = useState<string | null>(null);
  const [deleteSchedTarget, setDeleteSchedTarget] =
    useState<BackupScheduleItem | null>(null);
  const [deletingSched, setDeletingSched] = useState(false);

  const fetcher = useCallback(async (page: number, pageSize: number) => {
    const all = await backupRestoreService.listSchedules();
    const start = (page - 1) * pageSize;
    return { data: all.slice(start, start + pageSize), total: all.length };
  }, []);

  const {
    items: schedules,
    loading,
    loadingMore,
    hasMore,
    loadMore,
    refresh: loadData,
  } = useInfiniteList<BackupScheduleItem>({
    fetcher,
    resetKey: "schedules",
    socketModule: "backupSchedule",
    enabled: can("backup-restore.view"),
  });

  const filteredSchedules = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return schedules;
    return schedules.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.frequency.toLowerCase().includes(q) ||
        s.cronExpression.toLowerCase().includes(q)
    );
  }, [schedules, searchTerm]);

  useSocketSync("backupSchedule", undefined, loadData);
  useSocketSync("backupRestore", undefined, loadData);

  usePageShortcuts({
    onRefresh: loadData,
    onNew: can("backup-restore.create")
      ? () => navigate("/backup-restore/backups/create")
      : undefined,
  });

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
      if (rec?.id) {
        try {
          await backupRestoreService.downloadBackup(rec.id, rec.fileName);
          toast.success(`Scheduled backup completed & downloaded: ${rec.backupCode}`);
        } catch {
          toast.success(`Scheduled backup completed: ${rec.backupCode}`);
          toast.warning("Auto-download was skipped or requires export permission. Download from Backup History.");
        }
      } else {
        toast.success(`Scheduled backup completed: ${rec.backupCode}`);
      }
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
        <div className="flex flex-col">
          <span className="text-xs text-ink-subtle whitespace-nowrap">
            {s.lastRunAt ? new Date(s.lastRunAt).toLocaleString("en-IN") : "Never"}
          </span>
          {s.lastStatus && (
            <span
              className={`text-[10px] font-semibold ${
                s.lastStatus.toUpperCase().includes("FAIL")
                  ? "text-rose-500"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {s.lastStatus.toUpperCase().includes("FAIL") ? "Failed" : "Success"}
            </span>
          )}
        </div>
      ),
    },
    {
      header: "AUTO-SCHEDULE",
      align: "center",
      render: (s) => (
        <StatusBadge
          status={runningSchedId === s.id ? "RUNNING" : s.isActive ? "ACTIVE" : "PAUSED"}
        />
      ),
    },
    {
      header: "ACTIONS",
      align: "right",
      render: (s) => (
        <div className="flex items-center justify-end gap-1.5">
          {can("backup-restore.create") && (
            <>
              <button
                type="button"
                disabled={runningSchedId === s.id}
                onClick={() => handleToggleSchedule(s)}
                title={
                  s.isActive
                    ? "Pause future automatic scheduled runs"
                    : "Resume automatic scheduled runs"
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-card-2 border border-line hover:border-teal-500/40 disabled:opacity-60 text-[11px] font-bold text-ink-muted hover:text-ink cursor-pointer transition-colors"
              >
                {s.isActive ? <FaPause className="text-[9px]" /> : <FaPlay className="text-[9px]" />}
                <span>{s.isActive ? "Pause Auto" : "Resume Auto"}</span>
              </button>
              <button
                type="button"
                disabled={runningSchedId === s.id}
                onClick={() => handleRunScheduleNow(s)}
                title="Trigger an immediate manual backup & download now"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer transition-colors"
              >
                <FaPlay className="text-[9px]" />
                <span>
                  {runningSchedId === s.id
                    ? "Running..."
                    : s.lastRunAt
                    ? "Backup Again"
                    : "Backup Now"}
                </span>
              </button>
            </>
          )}
          {can("backup-restore.delete") && (
            <DeleteButton onClick={() => setDeleteSchedTarget(s)} />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="bg-page py-3 sm:py-4 space-y-5">
      <BackupRestoreHeader
        title="Backup & Auto-Backup Center"
        subtitle="Manage automated backup schedules or create encrypted .DAT snapshots."
      />

      {/* Automated Cron Schedules Card with Create Button before Table List */}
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

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <SearchInput
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search schedules..."
              autoFocus
            />

            {can("backup-restore.create") && (
              <CustomButton
                text="Create Backup (.DAT)"
                icon={FaDatabase}
                onClick={() => navigate("/backup-restore/backups/create")}
              />
            )}

            {can("backup-restore.export") && (
              <CustomButton
                text="Readable Export"
                icon={FaFileExcel}
                variant="secondary"
                onClick={() => navigate("/backup-restore/backups/export")}
              />
            )}

            {can("backup-restore.create") && (
              <CustomButton
                text="Add Auto Schedule"
                icon={FaPlus}
                variant="secondary"
                onClick={() => navigate("/backup-restore/backups/schedule")}
              />
            )}
          </div>
        </div>

        <DataTable
          columns={scheduleColumns}
          data={filteredSchedules}
          rowKey={(s) => s.id}
          loading={loading}
          density="compact"
          minHeightClassName="min-h-[160px]"
          emptyMessage="No auto-backup schedules configured yet."
          onLoadMore={loadMore}
          loadingMore={loadingMore}
          hasMore={hasMore}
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
