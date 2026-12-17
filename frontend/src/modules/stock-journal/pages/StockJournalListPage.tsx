import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FaPlus,
  FaExchangeAlt,
  FaCheckCircle,
  FaClock,
  FaTimesCircle,
  FaFileExcel,
  FaCheck,
  FaBan,
} from "react-icons/fa";
import SearchInput from "../../../components/ui/SearchInput/SearchInput";
import SelectInput from "../../../components/form/SelectInput/SelectInput";
import DatePickerCalendar from "../../../components/ui/DatePickerCalendar/DatePickerCalendar";
import StatusBadge from "../../../components/ui/StatusBadge/Badge";
import CustomButton from "../../../components/ui/Button/Button";
import IconButton from "../../../components/ui/IconButton/IconButton";
import EditButton from "../../../components/ui/EditButton/EditButton";
import DeleteButton from "../../../components/ui/DeleteButton/DeleteButton";
import FilterPopover from "../../../components/ui/FilterPopover/FilterPopover";
import CommonConfirmModal from "../../../components/ui/CommonConfirmModal/CommonConfirmModal";
import DataTable, { type DataTableColumn } from "../../../components/ui/table/DataTable";
import { usePermission } from "../../../hooks/usePermission";
import { convertToPrimaryUom, parseBaseUom } from "../../../utils/uomConversion";
import { usePageShortcuts } from "../../../hooks/usePageShortcuts";
import { useInfiniteList } from "../../../hooks/useInfiniteList";
import { useSocket } from "../../../providers/SocketProvider";
import { stockJournalService } from "../../../services/stockJournalService";
import { formatDateDMY } from "../../../utils/dateUtils";
import { exportToExcel } from "../../../utils/exportToExcel";
import { STOCK_JOURNAL_TYPES, type StockJournal } from "../../../types/stockJournal.types";

export const StockJournalListPage: React.FC = () => {
  const navigate = useNavigate();
  const { can } = usePermission();
  const canCreate = can("stock-journal.create");
  const canEdit = can("stock-journal.edit");
  const canDelete = can("stock-journal.delete");
  const canExport = can("stock-journal.export");
  const { socket } = useSocket();

  const [search, setSearch] = useState("");
  const [journalType, setJournalType] = useState("all");
  const [status, setStatus] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const [draftType, setDraftType] = useState("all");
  const [draftStatus, setDraftStatus] = useState("all");
  const [draftStart, setDraftStart] = useState("");
  const [draftEnd, setDraftEnd] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<StockJournal | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetcher = useCallback(async (page: number, pageSize: number) => {
    const res = await stockJournalService.getAll({
      page,
      pageSize,
      search: search || undefined,
      journalType: journalType !== "all" ? journalType : undefined,
      status: status !== "all" ? status : undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
    });
    return {
      data: res.data || [],
      total: res.pagination?.total ?? (res.data?.length || 0),
    };
  }, [search, journalType, status, startDate, endDate]);

  const resetKey = `${search}:${journalType}:${status}:${startDate}:${endDate}`;

  const {
    items: journals,
    total: totalItems,
    loading,
    loadingMore,
    hasMore,
    loadMore,
    refresh: fetchAll,
  } = useInfiniteList({
    fetcher,
    resetKey,
  });

  usePageShortcuts({
    onNew: () => canCreate && navigate("/inventory/stock-journal/create"),
    onRefresh: fetchAll,
  });

  useEffect(() => {
    if (!socket) return;
    const reload = () => fetchAll();
    socket.on("stockJournal:created", reload);
    socket.on("stockJournal:updated", reload);
    socket.on("stockJournal:deleted", reload);
    return () => {
      socket.off("stockJournal:created", reload);
      socket.off("stockJournal:updated", reload);
      socket.off("stockJournal:deleted", reload);
    };
  }, [socket, fetchAll]);

  const handleApplyFilters = () => {
    setJournalType(draftType);
    setStatus(draftStatus);
    setStartDate(draftStart);
    setEndDate(draftEnd);
  };

  const handleClearFilters = () => {
    setJournalType("all");
    setStatus("all");
    setStartDate("");
    setEndDate("");
    setDraftType("all");
    setDraftStatus("all");
    setDraftStart("");
    setDraftEnd("");
  };

  const activeFilterCount =
    (journalType !== "all" ? 1 : 0) +
    (status !== "all" ? 1 : 0) +
    (startDate || endDate ? 1 : 0);

  const handlePost = async (row: StockJournal) => {
    try {
      await stockJournalService.post(row.id);
      toast.success(`Stock Journal ${row.journalNo} posted`);
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to post stock journal");
    }
  };

  const handleCancel = async (row: StockJournal) => {
    try {
      await stockJournalService.cancel(row.id);
      toast.success(`Stock Journal ${row.journalNo} cancelled and stock reversed`);
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to cancel stock journal");
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await stockJournalService.delete(deleteTarget.id);
      toast.success(`Stock Journal ${deleteTarget.journalNo} deleted`);
      setDeleteTarget(null);
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to delete stock journal");
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = () => {
    if (journals.length === 0) {
      toast.info("No stock journals to export");
      return;
    }
    exportToExcel({
      data: journals,
      filename: `stock-journals-${new Date().toISOString().slice(0, 10)}.xls`,
      sheetName: "Stock Journals",
      columns: [
        { header: "Journal No", accessor: (r) => r.journalNo },
        { header: "Date", accessor: (r) => formatDateDMY(r.journalDate) },
        { header: "Type", accessor: (r) => r.journalType },
        { header: "Status", accessor: (r) => r.status },
        { header: "Source Items", accessor: (r) => (r.items || []).filter((i) => i.side === "SOURCE").length },
        { header: "Destination Items", accessor: (r) => (r.items || []).filter((i) => i.side === "DESTINATION").length },
        { header: "Narration", accessor: (r) => r.narration || "" },
      ],
    });
  };

  const postedCount = journals.filter((j) => j.status === "POSTED").length;
  const draftCount = journals.filter((j) => j.status === "DRAFT").length;
  const cancelledCount = journals.filter((j) => j.status === "CANCELLED").length;

  const columns: DataTableColumn<StockJournal>[] = [
    { header: "#", width: "50px", render: (_r, idx) => idx + 1 },
    {
      header: "JOURNAL NO",
      render: (r) => <span className="font-mono font-bold text-accent">{r.journalNo}</span>,
    },
    {
      header: "DATE",
      render: (r) => <span className="font-mono text-xs text-ink">{formatDateDMY(r.journalDate)}</span>,
    },
    {
      header: "TYPE",
      render: (r) => {
        const label = STOCK_JOURNAL_TYPES.find((t) => t.value === r.journalType)?.label || r.journalType;
        return <span className="text-xs font-semibold text-ink">{label}</span>;
      },
    },
    {
      header: "CONSUMED (OUT)",
      align: "center",
      render: (r) => {
        const src = (r.items || []).filter((i) => i.side === "SOURCE");
        const qty = src.reduce((s, i: any) => {
          const baseStr = i.rawMaterial?.baseUom || i.product?.uom?.uomCode || i.uom || "";
          return s + convertToPrimaryUom(Number(i.quantity || 0), i.uom || "", baseStr);
        }, 0);
        const firstUom = src[0] ? parseBaseUom((src[0] as any).rawMaterial?.baseUom || (src[0] as any).product?.uom?.uomCode || src[0].uom).primary : "";
        return (
          <span className="text-xs font-mono text-rose-500 font-semibold">
            {src.length} item(s) • {Number(qty.toFixed(3))}{firstUom && firstUom !== "N/A" ? ` ${firstUom}` : ""}
          </span>
        );
      },
    },
    {
      header: "GENERATED (IN)",
      align: "center",
      render: (r) => {
        const dst = (r.items || []).filter((i) => i.side === "DESTINATION");
        const qty = dst.reduce((s, i: any) => {
          const baseStr = i.rawMaterial?.baseUom || i.product?.uom?.uomCode || i.uom || "";
          return s + convertToPrimaryUom(Number(i.quantity || 0), i.uom || "", baseStr);
        }, 0);
        const firstUom = dst[0] ? parseBaseUom((dst[0] as any).rawMaterial?.baseUom || (dst[0] as any).product?.uom?.uomCode || dst[0].uom).primary : "";
        return (
          <span className="text-xs font-mono text-emerald-500 font-semibold">
            {dst.length} item(s) • {Number(qty.toFixed(3))}{firstUom && firstUom !== "N/A" ? ` ${firstUom}` : ""}
          </span>
        );
      },
    },
    {
      header: "NARRATION",
      render: (r) => (
        <span className="line-clamp-1 max-w-xs text-xs text-ink-subtle">{r.narration || "—"}</span>
      ),
    },
    {
      header: "STATUS",
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      header: "ACTIONS",
      align: "right",
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          {canEdit && r.status === "DRAFT" && (
            <IconButton icon={FaCheck} title="Post Stock Journal" onClick={() => handlePost(r)} />
          )}
          {canEdit && r.status === "POSTED" && (
            <IconButton icon={FaBan} title="Cancel & Reverse Stock" onClick={() => handleCancel(r)} />
          )}
          <EditButton onClick={() => navigate(`/inventory/stock-journal/edit/${r.id}`)} />
          {canDelete && <DeleteButton onClick={() => setDeleteTarget(r)} />}
        </div>
      ),
    },
  ];

  return (
    <div className="w-full p-4 sm:p-5 space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Total Journals", value: totalItems, icon: <FaExchangeAlt className="text-indigo-500" /> },
          { label: "Posted", value: postedCount, icon: <FaCheckCircle className="text-emerald-500" /> },
          { label: "Drafts", value: draftCount, icon: <FaClock className="text-amber-500" /> },
          { label: "Cancelled", value: cancelledCount, icon: <FaTimesCircle className="text-rose-500" /> },
        ].map((c) => (
          <div key={c.label} className="rounded-xl border border-line bg-card p-3.5 shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
                {c.label}
              </span>
              <span className="text-sm">{c.icon}</span>
            </div>
            <div className="mt-1.5 text-xl font-bold text-ink">{c.value}</div>
          </div>
        ))}
      </div>

      {/* Main Card */}
      <div className="w-full bg-card rounded-2xl shadow-sm border border-line overflow-hidden">
        <div className="shrink-0 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 px-5 py-3.5 border-b border-line">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-bold text-ink">Stock Journal</h2>
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-card-2 text-ink-subtle border border-line-soft">
              {totalItems}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-56 sm:w-64">
              <SearchInput
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                }}
                placeholder="Search journal no or narration..."
              />
            </div>

            <FilterPopover
              activeFilterCount={activeFilterCount}
              hasActiveFilters={activeFilterCount > 0}
              onOpen={() => {
                setDraftType(journalType);
                setDraftStatus(status);
                setDraftStart(startDate);
                setDraftEnd(endDate);
              }}
              onApply={handleApplyFilters}
              onClear={handleClearFilters}
            >
              <div className="space-y-3">
                <SelectInput
                  label="JOURNAL TYPE"
                  name="draftType"
                  value={draftType}
                  noMargin
                  onChange={(e) => setDraftType(e.target.value)}
                  options={[{ value: "all", label: "All Types" }, ...STOCK_JOURNAL_TYPES]}
                />
                <SelectInput
                  label="STATUS"
                  name="draftStatus"
                  value={draftStatus}
                  noMargin
                  onChange={(e) => setDraftStatus(e.target.value)}
                  options={[
                    { value: "all", label: "All Status" },
                    { value: "POSTED", label: "Posted" },
                    { value: "DRAFT", label: "Draft" },
                    { value: "CANCELLED", label: "Cancelled" },
                  ]}
                />
                <DatePickerCalendar
                  label="FROM DATE"
                  name="draftStart"
                  value={draftStart}
                  placeholder="dd-mm-yyyy"
                  onChange={(e) => setDraftStart(e.target.value)}
                />
                <DatePickerCalendar
                  label="TO DATE"
                  name="draftEnd"
                  value={draftEnd}
                  placeholder="dd-mm-yyyy"
                  onChange={(e) => setDraftEnd(e.target.value)}
                />
              </div>
            </FilterPopover>

            {canCreate && (
              <CustomButton
                variant="primary"
                size="sm"
                icon={FaPlus}
                text="New Stock Journal"
                onClick={() => navigate("/inventory/stock-journal/create")}
              />
            )}
            {/* {canExport && (
              <CustomButton
                variant="secondary"
                size="sm"
                icon={FaFileExcel}
                text="Export Excel"
                onClick={handleExport}
              />
            )} */}
          </div>
        </div>

        <DataTable
          columns={columns}
          data={journals}
          rowKey={(r) => r.id}
          loading={loading}
          emptyMessage="No stock journals found."
          onLoadMore={loadMore}
          loadingMore={loadingMore}
          hasMore={hasMore}
        />
      </div>

      <CommonConfirmModal
        show={!!deleteTarget}
        title="Delete Stock Journal"
        message={`Are you sure you want to delete ${deleteTarget?.journalNo}? If posted, its stock movements will be reversed.`}
        confirmText="Delete"
        confirmVariant="danger"
        isLoading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export default StockJournalListPage;
