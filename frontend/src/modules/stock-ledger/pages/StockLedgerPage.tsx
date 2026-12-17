import React, { useState, useEffect, useMemo, useCallback } from "react";
import { toast } from "react-toastify";
import {
  FaWarehouse,
  FaArrowDown,
  FaArrowUp,
  FaBalanceScale,
  FaFileExcel,
  FaSync,
} from "react-icons/fa";
import SelectInput from "../../../components/form/SelectInput/SelectInput";
import AutocompleteInput, { type AutocompleteOption } from "../../../components/form/AutocompleteInput/AutocompleteInput";
import DatePickerCalendar from "../../../components/ui/DatePickerCalendar/DatePickerCalendar";
import CustomButton from "../../../components/ui/Button/Button";
import StatusBadge from "../../../components/ui/StatusBadge/Badge";
import DataTable, { type DataTableColumn } from "../../../components/ui/table/DataTable";
import { usePermission } from "../../../hooks/usePermission";
import { useSocket } from "../../../providers/SocketProvider";
import { stockLedgerService, type StockLedgerEntry, type StockLedgerResponse } from "../../../services/stockLedgerService";
import { storeService } from "../../../services/storeService";
import { rawMaterialService } from "../../../services/rawMaterialService";
import { productService } from "../../../services/productService";
import { formatDateDMY } from "../../../utils/dateUtils";
import { exportToExcel } from "../../../utils/exportToExcel";

function getMonthRange(): { start: string; end: string } {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const start = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
  const end = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return { start, end };
}

export const StockLedgerPage: React.FC = () => {
  const { can } = usePermission();
  const canExport = can("stock-ledger.export");
  const { socket } = useSocket();

  const initialRange = useMemo(() => getMonthRange(), []);
  const [itemType, setItemType] = useState<"ALL" | "RAW_MATERIAL" | "FINISHED_GOOD">("ALL");
  const [itemId, setItemId] = useState("all");
  const [storeId, setStoreId] = useState("all");
  const [startDate, setStartDate] = useState(initialRange.start);
  const [endDate, setEndDate] = useState(initialRange.end);

  const [stores, setStores] = useState<any[]>([]);
  const [rawMaterials, setRawMaterials] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [ledger, setLedger] = useState<StockLedgerResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    Promise.all([
      storeService.fetchAll({ limit: 200 }).catch(() => ({ data: [] })),
      rawMaterialService.fetchAll({ limit: 500 }).catch(() => ({ data: [] })),
      productService.fetchAll({ limit: 500 }).catch(() => ({ data: [] })),
    ]).then(([stRes, rmRes, prRes]) => {
      const stList = Array.isArray(stRes) ? stRes : stRes?.stores || stRes?.data || [];
      const rmList = Array.isArray(rmRes) ? rmRes : rmRes?.rawMaterials || rmRes?.data || [];
      const prList = Array.isArray(prRes) ? prRes : prRes?.products || prRes?.data || [];
      setStores(stList);
      setRawMaterials(rmList);
      setProducts(prList);
    });
  }, []);

  const itemOptions: AutocompleteOption[] = useMemo(() => {
    const allOpt: AutocompleteOption = { value: "all", label: "All Items" };
    if (itemType === "ALL") {
      return [
        allOpt,
        ...rawMaterials.map((r) => ({
          value: r.rawMaterialId,
          label: `${r.materialName} (${r.rawMaterialId})`,
          subLabel: `RM • Stock: ${Number(r.onHandQty || 0)} ${(r.baseUom || "").split(",")[0].trim()}`,
        })),
        ...products.map((p) => ({
          value: String(p.id),
          label: `${p.productName} (${p.productCode})`,
          subLabel: "FG",
        })),
      ];
    }
    if (itemType === "RAW_MATERIAL") {
      return [
        allOpt,
        ...rawMaterials.map((r) => ({
          value: r.rawMaterialId,
          label: `${r.materialName} (${r.rawMaterialId})`,
          subLabel: `Stock: ${Number(r.onHandQty || 0)} ${(r.baseUom || "").split(",")[0].trim()}`,
        })),
      ];
    }
    return [
      allOpt,
      ...products.map((p) => ({
        value: String(p.id),
        label: `${p.productName} (${p.productCode})`,
      })),
    ];
  }, [itemType, rawMaterials, products]);

  const fetchLedger = useCallback(async () => {
    setLoading(true);
    try {
      const res = await stockLedgerService.getLedger({
        itemType,
        itemId: itemId || "all",
        storeId: storeId !== "all" ? storeId : undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      setLedger(res);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load stock ledger");
      setLedger(null);
    } finally {
      setLoading(false);
    }
  }, [itemType, itemId, storeId, startDate, endDate]);

  useEffect(() => {
    fetchLedger();
  }, [fetchLedger]);

  useEffect(() => {
    if (!socket) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const reload = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fetchLedger();
      }, 50);
    };
    const events = [
      "stockJournal:created",
      "stockJournal:updated",
      "stockJournal:deleted",
      "stockAdjustment:created",
      "stockAdjustment:updated",
      "stockAdjustment:deleted",
      "grnInvoice:created",
      "grnInvoice:updated",
      "grnInvoice:deleted",
      "salesInvoice:created",
      "salesInvoice:updated",
      "salesInvoice:deleted",
      "rawMaterial:updated",
      "finishedStock:updated",
      "inventory:stockUpdated",
    ];
    events.forEach((ev) => socket.on(ev, reload));
    return () => {
      if (timer) clearTimeout(timer);
      events.forEach((ev) => socket.off(ev, reload));
    };
  }, [socket, fetchLedger]);

  const handleItemTypeChange = (nextType: "ALL" | "RAW_MATERIAL" | "FINISHED_GOOD") => {
    setItemType(nextType);
    setItemId("all");
  };

  const handleExport = () => {
    if (!ledger || ledger.entries.length === 0) {
      toast.info("No stock ledger entries to export");
      return;
    }
    exportToExcel({
      data: ledger.entries,
      filename: `stock-ledger-${ledger.item.code}-${startDate || "all"}-to-${endDate || "all"}.xls`,
      sheetName: "Stock Ledger",
      metaRows: [
        { label: "Item", value: `${ledger.item.name} (${ledger.item.code})` },
        { label: "UOM", value: ledger.item.uom },
        { label: "Period", value: `${startDate || "Start"} to ${endDate || "End"}` },
        { label: "Opening Stock", value: String(ledger.openingStock) },
        { label: "Total Inward", value: String(ledger.totalInward) },
        { label: "Total Outward", value: String(ledger.totalOutward) },
        { label: "Closing Stock", value: String(ledger.closingStock) },
      ],
      columns: [
        { header: "Date", accessor: (r) => formatDateDMY(r.txnDateTime) },
        { header: "Store", accessor: (r) => r.storeName },
        { header: "Txn Type", accessor: (r) => r.txnType.replace(/_/g, " ") },
        { header: "Ref Doc", accessor: (r) => r.refDoc || "" },
        { header: "Remarks", accessor: (r) => r.remarks || "" },
        { header: "Inward (+)", accessor: (r) => r.inward || 0 },
        { header: "Outward (-)", accessor: (r) => r.outward || 0 },
        { header: "Balance", accessor: (r) => r.balance },
      ],
    });
  };

  const uom = ledger?.item?.uom || "";

  const columns: DataTableColumn<StockLedgerEntry>[] = [
    { header: "#", width: "50px", render: (_r, idx) => idx + 1 },
    {
      header: "DATE & TIME",
      render: (r) => (
        <div className="whitespace-nowrap">
          <div className="font-mono text-xs font-medium text-ink">{formatDateDMY(r.txnDateTime)}</div>
          <div className="text-[11px] text-ink-subtle">
            {new Date(r.txnDateTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </div>
        </div>
      ),
    },
    {
      header: "ITEM",
      render: (r) => (
        <div>
          <div className="text-xs font-semibold text-ink">{r.itemName || "—"}</div>
          {r.itemCode && <div className="text-[11px] font-mono text-ink-subtle">{r.itemCode}</div>}
        </div>
      ),
    },
    {
      header: "STORE",
      render: (r) => <span className="text-xs font-medium text-ink">{r.storeName}</span>,
    },
    {
      header: "TXN TYPE",
      render: (r) => <StatusBadge status={r.txnType.replace(/_/g, " ")} />,
    },
    {
      header: "REF DOC",
      render: (r) => <span className="font-mono text-xs text-accent">{r.refDoc || "—"}</span>,
    },
    {
      header: "NARRATION / REMARKS",
      render: (r) => <span className="text-xs text-ink-subtle line-clamp-2 max-w-xs">{r.remarks || "—"}</span>,
    },
    {
      header: "INWARD (+)",
      align: "right",
      render: (r) =>
        r.inward > 0 ? (
          <span className="font-mono text-xs font-bold text-emerald-500">+{r.inward}</span>
        ) : (
          <span className="text-xs text-ink-subtle">—</span>
        ),
    },
    {
      header: "OUTWARD (-)",
      align: "right",
      render: (r) =>
        r.outward > 0 ? (
          <span className="font-mono text-xs font-bold text-rose-500">-{r.outward}</span>
        ) : (
          <span className="text-xs text-ink-subtle">—</span>
        ),
    },
    {
      header: "BALANCE",
      align: "right",
      render: (r) => (
        <span className="font-mono text-xs font-extrabold text-ink">
          {r.balance} {(r.uom || uom || "").split(",")[0].trim()}
        </span>
      ),
    },
  ];

  return (
    <div className="w-full p-4 sm:p-5 space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Opening Stock", value: `${ledger?.openingStock ?? 0} ${uom}`, icon: <FaWarehouse className="text-sky-500" /> },
          { label: "Total Inwards (+)", value: `+${ledger?.totalInward ?? 0} ${uom}`, icon: <FaArrowDown className="text-emerald-500" /> },
          { label: "Total Outwards (-)", value: `-${ledger?.totalOutward ?? 0} ${uom}`, icon: <FaArrowUp className="text-rose-500" /> },
          { label: "Closing Balance", value: `${ledger?.closingStock ?? 0} ${uom}`, icon: <FaBalanceScale className="text-accent" /> },
        ].map((c) => (
          <div key={c.label} className="rounded-xl border border-line bg-card p-3.5 shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
                {c.label}
              </span>
              <span className="text-sm">{c.icon}</span>
            </div>
            <div className="mt-1.5 text-xl font-bold font-mono text-ink">{c.value}</div>
          </div>
        ))}
      </div>

      {/* Main Card */}
      <div className="w-full bg-card rounded-2xl shadow-sm border border-line overflow-hidden">
        <div className="px-5 py-3.5 border-b border-line flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-bold text-ink">Stock Ledger</h2>
            {ledger?.item && (
              <span className="text-xs font-semibold text-accent">
                *{ledger.item.name} ({ledger.item.code})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <CustomButton
              variant="secondary"
              size="sm"
              icon={FaSync}
              text="Refresh"
              onClick={fetchLedger}
            />
            {canExport && (
              <CustomButton
                variant="secondary"
                size="sm"
                icon={FaFileExcel}
                text="Export Excel"
                onClick={handleExport}
              />
            )}
          </div>
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 gap-3 p-4 border-b border-line bg-card-2/30 sm:grid-cols-2 lg:grid-cols-5">
          <SelectInput
            label="ITEM TYPE"
            name="itemType"
            value={itemType}
            noMargin
            onChange={(e) => handleItemTypeChange(e.target.value as "ALL" | "RAW_MATERIAL" | "FINISHED_GOOD")}
            options={[
              { value: "ALL", label: "All" },
              { value: "RAW_MATERIAL", label: "Raw Material" },
              { value: "FINISHED_GOOD", label: "Finished Good" },
            ]}
          />
          <AutocompleteInput
            label="SELECT ITEM"
            name="itemId"
            value={itemId}
            options={itemOptions}
            placeholder="Search item..."
            onChange={(val) => setItemId(val || "all")}
          />
          <SelectInput
            label="STORE"
            name="storeId"
            value={storeId}
            noMargin
            onChange={(e) => setStoreId(e.target.value)}
            options={[
              { value: "all", label: "All Stores" },
              ...stores.map((s) => ({ value: s.storeId, label: `${s.storeName} (${s.storeId})` })),
            ]}
          />
          <DatePickerCalendar
            label="FROM DATE"
            name="startDate"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
          <DatePickerCalendar
            label="TO DATE"
            name="endDate"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>

        <DataTable
          columns={columns}
          data={ledger?.entries || []}
          rowKey={(r) => r.id}
          loading={loading}
          emptyMessage="No stock movements found for the selected item and period."
        />
      </div>
    </div>
  );
};

export default StockLedgerPage;
