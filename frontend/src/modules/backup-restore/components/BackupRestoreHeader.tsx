import React, { useCallback, useEffect, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  FaDatabase,
  FaHistory,
  FaCloudUploadAlt,
  FaShieldAlt,
  FaCheckDouble,
  FaEraser,
  FaLock,
  FaClock,
  FaEye,
  FaSync,
} from "react-icons/fa";
import { usePermission } from "../../../hooks/usePermission";
import { useSocketSync } from "../../../hooks/useSocketSync";
import backupRestoreService from "../../../services/backupRestoreService";

const TABS = [
  {
    label: "Backup & Schedules",
    path: "/backup-restore/backups",
    icon: FaDatabase,
    permission: "backup-restore.view",
  },
  {
    label: "Backup History & Logs",
    path: "/backup-restore/history",
    icon: FaHistory,
    permission: "backup-restore.view",
  },
  {
    label: "Upload Backup File",
    path: "/backup-restore/upload",
    icon: FaCloudUploadAlt,
    permission: "backup-restore.restore",
  },
  {
    label: "Restore / View Backup",
    path: "/backup-restore/restore",
    icon: FaShieldAlt,
    permission: "backup-restore.restore",
  },
  {
    label: "Restore History & Verify",
    path: "/backup-restore/restores",
    icon: FaCheckDouble,
    permission: "backup-restore.view",
  },
  {
    label: "Clear Live Data",
    path: "/backup-restore/clear-live",
    icon: FaEraser,
    permission: "backup-restore.delete",
    danger: true,
  },
];

interface OverviewStats {
  totalBackups: number;
  encryptedBackups: number;
  latestBackupDate: string | null;
  activeViewRestores: number;
  totalRestores: number;
  activeSchedules: number;
  totalSchedules: number;
}

interface Props {
  title: string;
  subtitle?: string;
  rightAction?: React.ReactNode;
}

const BackupRestoreHeader: React.FC<Props> = ({
  title,
  subtitle,
  rightAction,
}) => {
  const { can } = usePermission();
  const navigate = useNavigate();
  const [stats, setStats] = useState<OverviewStats>({
    totalBackups: 0,
    encryptedBackups: 0,
    latestBackupDate: null,
    activeViewRestores: 0,
    totalRestores: 0,
    activeSchedules: 0,
    totalSchedules: 0,
  });
  const [syncing, setSyncing] = useState(false);

  const loadStats = useCallback(async () => {
    setSyncing(true);
    try {
      const [backupsRes, restoresRes, schedulesRes] = await Promise.all([
        backupRestoreService.listBackups({ limit: 50 }).catch(() => null),
        backupRestoreService.listRestoreSessions().catch(() => []),
        backupRestoreService.listSchedules().catch(() => []),
      ]);

      const backups = backupsRes?.items || [];
      const restores = Array.isArray(restoresRes) ? restoresRes : [];
      const schedules = Array.isArray(schedulesRes) ? schedulesRes : [];

      const activeViews = restores.filter(
        (r) =>
          r.mode === "VIEW_RESTORE" &&
          (r.status === "ACTIVE" || r.status === "FILE_ONLY_REMOVED")
      ).length;

      setStats({
        totalBackups: backupsRes?.total ?? backups.length,
        encryptedBackups: backups.filter((b) => b.encrypted).length,
        latestBackupDate: backups[0]?.createdAt || null,
        activeViewRestores: activeViews,
        totalRestores: restores.length,
        activeSchedules: schedules.filter((s) => s.isActive).length,
        totalSchedules: schedules.length,
      });
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    loadStats();
    const handler = () => loadStats();
    window.addEventListener("backup-restore:refresh", handler);
    return () => window.removeEventListener("backup-restore:refresh", handler);
  }, [loadStats]);

  useSocketSync("backupRestore", undefined, loadStats);
  useSocketSync("backupSchedule", undefined, loadStats);
  useSocketSync("restoreSession", undefined, loadStats);

  const statCards = [
    {
      title: "Total Archives (.DAT)",
      value: stats.totalBackups,
      sub: stats.latestBackupDate
        ? `Latest: ${new Date(stats.latestBackupDate).toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
          })}`
        : "No backups yet",
      gradient: "linear-gradient(135deg, #064e3b 0%, #065f46 50%, #047857 100%)",
      borderColor: "rgba(52,211,153,0.28)",
      titleColor: "text-emerald-200",
      dotColor: "bg-emerald-400",
      subColor: "text-emerald-100/85",
      Icon: FaDatabase,
      onClick: () => navigate("/backup-restore/history"),
    },
    {
      title: "Encrypted Backups",
      value: stats.encryptedBackups,
      sub: "AES-256-GCM + HMAC signed",
      gradient: "linear-gradient(135deg, #1e3a5f 0%, #1e40af 50%, #1d4ed8 100%)",
      borderColor: "rgba(96,165,250,0.28)",
      titleColor: "text-blue-200",
      dotColor: "bg-blue-400",
      subColor: "text-blue-100/85",
      Icon: FaLock,
      onClick: () => navigate("/backup-restore/backups"),
    },
    {
      title: "Active View Restores",
      value: stats.activeViewRestores,
      sub: `${stats.totalRestores} total restore session(s)`,
      gradient: "linear-gradient(135deg, #451a03 0%, #78350f 50%, #92400e 100%)",
      borderColor: "rgba(251,191,36,0.28)",
      titleColor: "text-amber-200",
      dotColor: "bg-amber-400",
      subColor: "text-amber-100/85",
      Icon: FaEye,
      onClick: () => navigate("/backup-restore/restores"),
    },
    {
      title: "Auto-Backup Schedules",
      value: stats.activeSchedules,
      sub: `${stats.totalSchedules} configured cron job(s)`,
      gradient: "linear-gradient(135deg, #042f2e 0%, #115e59 50%, #0d9488 100%)",
      borderColor: "rgba(45,212,191,0.28)",
      titleColor: "text-teal-200",
      dotColor: "bg-teal-400",
      subColor: "text-teal-100/85",
      Icon: FaClock,
      onClick: () => navigate("/backup-restore/backups"),
    },
  ];

  return (
    <div className="space-y-4 mb-5">
      {/* Top Title Row (Matching DashboardPage Header) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-lg sm:text-xl font-black tracking-tight text-ink">
              {title}
            </h1>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[10.5px] font-extrabold uppercase tracking-wider bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/25">
              BUSY .DAT · Isolated Schema Engine
            </span>
          </div>
          {subtitle && (
            <p className="text-xs text-ink-subtle mt-1">{subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadStats}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-card border border-line-soft text-ink-muted hover:text-ink hover:bg-card-2 transition-colors cursor-pointer shadow-xs"
          >
            <FaSync className={`text-[10px] ${syncing ? "animate-spin text-teal-500" : ""}`} />
            <span>{syncing ? "Syncing..." : "Refresh Stats"}</span>
          </button>
          {rightAction}
        </div>
      </div>

      {/* Dashboard-Style Hero Stat Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {statCards.map((card) => {
          const Watermark = card.Icon;
          return (
            <div
              key={card.title}
              role="button"
              tabIndex={0}
              onClick={card.onClick}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  card.onClick();
                }
              }}
              className="relative text-left rounded-2xl overflow-hidden cursor-pointer group transition-all duration-300 hover:-translate-y-1 w-full select-none shadow-xs"
              style={{
                background: card.gradient,
                border: `1px solid ${card.borderColor}`,
              }}
            >
              <div
                className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none rounded-2xl"
                style={{
                  background:
                    "radial-gradient(circle at 100% 100%, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.04) 45%, transparent 70%)",
                }}
              />
              <Watermark
                className="absolute -right-2 -bottom-2 text-white/15 group-hover:text-white/25 transition-all duration-300 group-hover:scale-110 group-hover:-rotate-6 pointer-events-none"
                style={{ fontSize: "4.75rem" }}
              />
              <div className="relative z-10 p-4">
                <div className="flex items-center justify-between mb-1.5">
                  <span
                    className={`text-[11px] uppercase tracking-wider font-extrabold ${card.titleColor}`}
                  >
                    {card.title}
                  </span>
                </div>
                <div className="text-2xl sm:text-3xl font-black text-white tracking-tight font-mono">
                  {card.value}
                </div>
                <div className={`mt-2 flex items-center gap-1.5 text-[11px] font-semibold ${card.subColor}`}>
                  <span className={`inline-block w-2 h-2 rounded-full ${card.dotColor}`} />
                  <span className="truncate">{card.sub}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Segmented Navigation Pill Strip (PayrollDashboard Style) — hidden per request
      <div className="bg-card border border-line-soft p-1.5 rounded-2xl flex flex-wrap items-center gap-1.5 shadow-xs">
        {TABS.filter((t) => !t.permission || can(t.permission)).map((tab) => {
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.path}
              to={tab.path}
              className={({ isActive }) =>
                `inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold no-underline transition-all duration-200 ${
                  isActive
                    ? tab.danger
                      ? "bg-rose-600 text-white shadow-xs"
                      : "bg-teal-600 text-white shadow-xs"
                    : tab.danger
                    ? "text-rose-500 hover:bg-rose-500/10"
                    : "text-ink-muted hover:text-ink hover:bg-card-2"
                }`
              }
            >
              <Icon className="text-[12px]" />
              <span>{tab.label}</span>
            </NavLink>
          );
        })}
      </div>
      */}
    </div>
  );
};

export default BackupRestoreHeader;
