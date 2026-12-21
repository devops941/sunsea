import React, { useEffect, useState } from "react";
import { FaSignOutAlt, FaHistory } from "react-icons/fa";
import LiveBadge from "../ui/LiveBadge/LiveBadge";
import {
  exitRestoreView,
  getActiveRestoreId,
} from "../../utils/restoreViewContext";
import backupRestoreService, {
  type RestoreSessionInfo,
} from "../../services/backupRestoreService";

interface RestoreViewHeaderControlProps {
  compact?: boolean;
}

/**
 * In Live mode: renders the normal LiveBadge untouched.
 * In Restore View mode (`/<restoreId>/...`): shows the active Restore ID pill
 * and an "Exit Restore View" button to jump straight back to Live ERP.
 */
const RestoreViewHeaderControl: React.FC<RestoreViewHeaderControlProps> = ({
  compact = false,
}) => {
  const restoreId = getActiveRestoreId();
  const [info, setInfo] = useState<RestoreSessionInfo | null>(null);

  useEffect(() => {
    if (!restoreId) return;
    let cancelled = false;
    backupRestoreService
      .getRestoreSessionInfo(restoreId)
      .then((res) => {
        if (!cancelled) setInfo(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [restoreId]);

  if (!restoreId) {
    return <LiveBadge size="xs" />;
  }

  const backupDateLabel = info?.backupCreatedAt
    ? new Date(info.backupCreatedAt).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "";

  return (
    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
      <div
        title={`Viewing Restored Backup (${restoreId})${backupDateLabel ? ` • Dated ${backupDateLabel}` : ""} • Read-Only`}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/12 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-[11px] font-semibold tracking-tight"
      >
        <FaHistory className="text-[10px] shrink-0 text-amber-500" />
        <span className="whitespace-nowrap">
          {compact
            ? restoreId
            : backupDateLabel
            ? `Snapshot: ${backupDateLabel}`
            : `Snapshot: ${restoreId}`}
        </span>
        {!compact && (
          <span className="hidden xl:inline text-[10px] font-mono opacity-75">
            ({restoreId})
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => exitRestoreView()}
        title="Exit Restore View and return to Live ERP"
        className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shadow-xs transition-colors cursor-pointer whitespace-nowrap"
      >
        <FaSignOutAlt className="text-[11px]" />
        <span>{compact ? "Exit" : "Exit Restore View"}</span>
      </button>
    </div>
  );
};

export default RestoreViewHeaderControl;
