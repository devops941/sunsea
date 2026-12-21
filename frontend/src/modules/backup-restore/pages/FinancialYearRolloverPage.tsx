import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { FaCalendarAlt, FaLock, FaLockOpen, FaPlus } from "react-icons/fa";
import BackupRestoreHeader from "../components/BackupRestoreHeader";
import DataTable, {
  type DataTableColumn,
} from "../../../components/ui/table/DataTable";
import { StatusBadge } from "../../../components/ui/StatusBadge/Badge";
import CustomButton from "../../../components/ui/Button/Button";
import SearchInput from "../../../components/ui/SearchInput/SearchInput";
import CommonConfirmModal from "../../../components/ui/CommonConfirmModal/CommonConfirmModal";
import TextInput from "../../../components/form/TextInput/TextInput";
import { usePermission } from "../../../hooks/usePermission";
import { useAppSelector } from "../../../hooks/reduxHooks";
import { useSocketSync } from "../../../hooks/useSocketSync";
import { usePageShortcuts } from "../../../hooks/usePageShortcuts";
import backupRestoreService from "../../../services/backupRestoreService";

interface AccountingPeriodRow {
  id: number;
  periodName: string;
  startDate: string;
  endDate: string;
  isClosed: boolean;
  closedAt?: string | null;
}

const FinancialYearRolloverPage: React.FC = () => {
  const navigate = useNavigate();
  const { can } = usePermission();
  const { user } = useAppSelector((state) => state.auth);
  const isSuperAdmin = Boolean(user?.isSuperAdmin || user?.userId?.startsWith("admin_"));
  const canRollover = isSuperAdmin && can("backup-restore.create");

  const [periods, setPeriods] = useState<AccountingPeriodRow[]>([]);
  const [loadingPeriods, setLoadingPeriods] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");

  const [periodModalTarget, setPeriodModalTarget] = useState<AccountingPeriodRow | null>(null);
  const [reopenReason, setReopenReason] = useState("");
  const [updatingPeriod, setUpdatingPeriod] = useState(false);

  const loadPeriods = useCallback(async () => {
    setLoadingPeriods(true);
    try {
      const meta = await backupRestoreService.getMetaOptions();
      setPeriods(meta.periods || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load accounting periods");
    } finally {
      setLoadingPeriods(false);
    }
  }, []);

  useEffect(() => {
    loadPeriods();
  }, [loadPeriods]);

  useSocketSync("backupRestore", undefined, loadPeriods);
  usePageShortcuts({
    onNew: canRollover ? () => navigate("/backup-restore/financial-year/create") : undefined,
    onRefresh: loadPeriods,
  });

  const handleConfirmTogglePeriod = async () => {
    if (!periodModalTarget) return;
    setUpdatingPeriod(true);
    try {
      if (periodModalTarget.isClosed) {
        await backupRestoreService.reopenAccountingPeriod(
          periodModalTarget.id,
          reopenReason.trim() || undefined
        );
        toast.success(`Reopened period "${periodModalTarget.periodName}"`);
      } else {
        await backupRestoreService.closeAccountingPeriod(periodModalTarget.id);
        toast.success(`Closed & locked period "${periodModalTarget.periodName}"`);
      }
      setPeriodModalTarget(null);
      setReopenReason("");
      await loadPeriods();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update accounting period");
    } finally {
      setUpdatingPeriod(false);
    }
  };

  const filteredPeriods = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return periods;
    return periods.filter((p) => p.periodName.toLowerCase().includes(q));
  }, [periods, searchTerm]);

  const periodColumns: DataTableColumn<AccountingPeriodRow>[] = [
    {
      header: "#",
      align: "center",
      width: "60px",
      render: (_p, idx) => (
        <span className="text-xs font-semibold text-ink-subtle">{idx + 1}</span>
      ),
    },
    {
      header: "PERIOD NAME",
      render: (p) => <span className="font-bold text-ink text-xs">{p.periodName}</span>,
    },
    {
      header: "START DATE",
      render: (p) => (
        <span className="text-xs text-ink-subtle">
          {new Date(p.startDate).toLocaleDateString("en-IN")}
        </span>
      ),
    },
    {
      header: "END DATE",
      render: (p) => (
        <span className="text-xs text-ink-subtle">
          {new Date(p.endDate).toLocaleDateString("en-IN")}
        </span>
      ),
    },
    {
      header: "STATUS",
      align: "center",
      render: (p) => <StatusBadge status={p.isClosed ? "CLOSED" : "ACTIVE"} />,
    },
    ...(isSuperAdmin
      ? [
          {
            header: "ACTIONS",
            align: "right" as const,
            render: (p: AccountingPeriodRow) => (
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setReopenReason("");
                    setPeriodModalTarget(p);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                    p.isClosed
                      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 border border-amber-500/30"
                      : "bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 border border-rose-500/30"
                  }`}
                >
                  {p.isClosed ? <FaLockOpen className="text-[10px]" /> : <FaLock className="text-[10px]" />}
                  <span>{p.isClosed ? "Reopen" : "Close Lock"}</span>
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="bg-page py-3 sm:py-4 space-y-5">
      <BackupRestoreHeader
        title="Financial Year (FY) Periods & Rollover"
        subtitle="Manage configured Financial Years, enforce closed-period locks, and run Year-End Archive & Rollover."
      />

      <div className="bg-card rounded-2xl border border-line-soft shadow-xs overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between px-5 py-4 border-b border-line-soft gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center shrink-0">
              <FaCalendarAlt size={16} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  Accounting Periods
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-card-2 text-ink-muted border border-line">
                  {periods.length}
                </span>
              </div>
              <p className="text-xs text-ink-subtle">
                Closed periods strictly block posting or editing entries in that date range.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <SearchInput
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search periods..."
              autoFocus
            />
            {canRollover && (
              <CustomButton
                text="New FY Rollover"
                icon={FaPlus}
                onClick={() => navigate("/backup-restore/financial-year/create")}
                className="whitespace-nowrap text-xs"
              />
            )}
          </div>
        </div>

        <DataTable
          columns={periodColumns}
          data={filteredPeriods}
          rowKey={(p) => String(p.id)}
          loading={loadingPeriods}
          density="compact"
          minHeightClassName="min-h-[260px]"
          emptyMessage="No accounting periods configured yet. Click 'New FY Rollover' to create one."
        />
      </div>

      <CommonConfirmModal
        isOpen={periodModalTarget !== null}
        onClose={() => {
          setPeriodModalTarget(null);
          setReopenReason("");
        }}
        onConfirm={handleConfirmTogglePeriod}
        title={
          periodModalTarget?.isClosed
            ? `Reopen Period "${periodModalTarget?.periodName}"`
            : `Close & Lock Period "${periodModalTarget?.periodName}"`
        }
        message={
          periodModalTarget?.isClosed ? (
            <div className="space-y-3 text-left">
              <p>
                Reopening <strong>{periodModalTarget.periodName}</strong> allows creating, editing, or deleting entries within its dates. This action is audit-logged.
              </p>
              <TextInput
                label="Reason for Reopening (Optional)"
                name="reopenReason"
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="e.g. Auditor year-end adjustment"
              />
            </div>
          ) : (
            `Closing "${periodModalTarget?.periodName}" will immediately block creating, editing, or deleting invoices, orders, vouchers, expenses, and stock entries inside its date range.`
          )
        }
        confirmText={
          updatingPeriod
            ? "Updating..."
            : periodModalTarget?.isClosed
            ? "Reopen Period"
            : "Close & Lock Period"
        }
        confirmVariant={periodModalTarget?.isClosed ? "warning" : "danger"}
        isLoading={updatingPeriod}
      />
    </div>
  );
};

export default FinancialYearRolloverPage;
