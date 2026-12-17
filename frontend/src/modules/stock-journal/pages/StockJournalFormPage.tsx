import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { FaSave, FaCheckCircle, FaPaste } from "react-icons/fa";
import BackButton from "../../../components/ui/BackButton/BackButton";
import CustomButton from "../../../components/ui/Button/Button";
import TextInput from "../../../components/form/TextInput/TextInput";
import SelectInput from "../../../components/form/SelectInput/SelectInput";
import DatePickerCalendar from "../../../components/ui/DatePickerCalendar/DatePickerCalendar";
import AutocompleteInput, { type AutocompleteOption } from "../../../components/form/AutocompleteInput/AutocompleteInput";
import BusyItemsTable, { type BusyColumn } from "../../../components/form/OrderItemsTable/BusyItemsTable";
import CommonLoader from "../../../components/ui/Loader/CommonLoader";
import RecordAuditInfo, { type AuditData } from "../../../components/ui/RecordAuditInfo/RecordAuditInfo";
import StatusBadge from "../../../components/ui/StatusBadge/Badge";
import { useFormShortcuts } from "../../../hooks/useFormShortcuts";
import { useFormKeyboardNav } from "../../../hooks/useFormKeyboardNav";
import { stockJournalService } from "../../../services/stockJournalService";
import { storeService } from "../../../services/storeService";
import { rawMaterialService } from "../../../services/rawMaterialService";
import { productService } from "../../../services/productService";
import { salesProductService } from "../../../services/salesProductService";
import {
  readStockJournalClipboard,
  type StockJournalClipboardPayload,
} from "../../../utils/stockJournalClipboard";
import { getUomOptions, convertUomQty, parseBaseUom } from "../../../utils/uomConversion";
import {
  STOCK_JOURNAL_TYPES,
  STOCK_JOURNAL_ITEM_TYPES,
  type StockJournalItemType,
  type StockJournalType,
  type StockJournalStatus,
} from "../../../types/stockJournal.types";

interface JournalSheetRow {
  itemType: StockJournalItemType;
  itemId: string;
  storeId: string;
  quantity: string;
  uom: string;
  rate: string;
  remarks: string;
}

function getTodayYMD(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function createEmptyRow(defaultStoreId = ""): JournalSheetRow {
  return {
    itemType: "RAW_MATERIAL",
    itemId: "",
    storeId: defaultStoreId,
    quantity: "",
    uom: "",
    rate: "0",
    remarks: "",
  };
}

export const StockJournalFormPage: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id?: string }>();
  const isEdit = Boolean(id);
  const formRef = useRef<HTMLDivElement>(null);
  const destSectionRef = useRef<HTMLDivElement>(null);
  const sourceSectionRef = useRef<HTMLDivElement>(null);
  const handleFormKeyDown = useFormKeyboardNav(formRef);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [journalNo, setJournalNo] = useState("");
  const [journalDate, setJournalDate] = useState(getTodayYMD());
  const [journalType, setJournalType] = useState<StockJournalType>("TRANSFER");
  const [status, setStatus] = useState<StockJournalStatus>("DRAFT");
  const [narration, setNarration] = useState("");
  const [auditData, setAuditData] = useState<AuditData | null>(null);

  const [stores, setStores] = useState<any[]>([]);
  const [fromStoreId, setFromStoreId] = useState("");
  const [toStoreId, setToStoreId] = useState("");
  const [rawMaterials, setRawMaterials] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [salesProducts, setSalesProducts] = useState<any[]>([]);

  const [sourceRows, setSourceRows] = useState<JournalSheetRow[]>([createEmptyRow()]);
  const [destRows, setDestRows] = useState<JournalSheetRow[]>([createEmptyRow()]);
  const [clipboardData, setClipboardData] = useState<StockJournalClipboardPayload | null>(() =>
    readStockJournalClipboard()
  );

  useEffect(() => {
    const syncClipboard = () => setClipboardData(readStockJournalClipboard());
    window.addEventListener("focus", syncClipboard);
    window.addEventListener("storage", syncClipboard);
    window.addEventListener("stock-journal-clipboard-updated", syncClipboard);
    return () => {
      window.removeEventListener("focus", syncClipboard);
      window.removeEventListener("storage", syncClipboard);
      window.removeEventListener("stock-journal-clipboard-updated", syncClipboard);
    };
  }, []);

  const isReadOnly = isEdit && status !== "DRAFT";

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const [stRes, rmRes, prRes, spRes] = await Promise.all([
          storeService.fetchAll({ limit: 200 }).catch(() => ({ data: [] })),
          rawMaterialService.fetchAll({ limit: 500 }).catch(() => ({ data: [] })),
          productService.fetchAll({ limit: 500 }).catch(() => ({ data: [] })),
          salesProductService.fetchAll({ limit: 500 }).catch(() => ({ data: [] })),
        ]);
        const stList = Array.isArray(stRes) ? stRes : stRes?.stores || stRes?.data || [];
        const rmList = Array.isArray(rmRes) ? rmRes : rmRes?.rawMaterials || rmRes?.data || [];
        const prList = Array.isArray(prRes) ? prRes : prRes?.products || prRes?.data || [];
        const spList = Array.isArray(spRes) ? spRes : spRes?.salesProducts || spRes?.data || [];

        setStores(stList);
        setRawMaterials(rmList);
        setProducts(prList);
        setSalesProducts(spList);

        const defStore = stList[0]?.storeId || "";

        if (isEdit && id) {
          const j = await stockJournalService.getById(id);
          setJournalNo(j.journalNo);
          setJournalDate(String(j.journalDate).slice(0, 10));
          setJournalType(j.journalType);
          setStatus(j.status);
          setNarration(j.narration || "");
          setAuditData({
            createdBy: j.createdByName || j.createdBy || undefined,
            createdAt: j.createdAt,
            editHistory: j.editHistory || [],
          });

          const mapRow = (it: any): JournalSheetRow => ({
            itemType: it.itemType,
            itemId:
              it.itemType === "RAW_MATERIAL"
                ? it.rawMaterialId || ""
                : it.itemType === "FINISHED_GOOD"
                  ? String(it.productItemId || "")
                  : String(it.salesProductId || ""),
            storeId: it.storeId || defStore,
            quantity: String(it.quantity || ""),
            uom: it.uom || "",
            rate: String(it.rate || 0),
            remarks: it.remarks || "",
          });

          const src = (j.items || []).filter((i) => i.side === "SOURCE").map(mapRow);
          const dst = (j.items || []).filter((i) => i.side === "DESTINATION").map(mapRow);
          const loadedFromStore = src[0]?.storeId || defStore;
          const loadedToStore = dst[0]?.storeId || defStore;
          setFromStoreId(loadedFromStore);
          setToStoreId(loadedToStore);
          setSourceRows(src.length > 0 ? src : [createEmptyRow(loadedFromStore)]);
          setDestRows(dst.length > 0 ? dst : [createEmptyRow(loadedToStore)]);
        } else {
          const nextNo = await stockJournalService.getNextNumber().catch(() => "");
          setJournalNo(nextNo);
          setFromStoreId(defStore);
          setToStoreId(defStore);
          setSourceRows([createEmptyRow(defStore)]);
          setDestRows([createEmptyRow(defStore)]);
        }
      } catch {
        toast.error("Failed to load stock journal data");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [id, isEdit]);

  const storeOptions = useMemo(
    () => stores.map((s) => ({ value: s.storeId, label: `${s.storeName} (${s.storeId})` })),
    [stores]
  );

  const getItemOptions = useCallback(
    (itemType: StockJournalItemType): AutocompleteOption[] => {
      if (itemType === "RAW_MATERIAL") {
        return rawMaterials.map((r) => ({
          value: r.rawMaterialId,
          label: `${r.materialName} (${r.rawMaterialId})`,
          subLabel: `Stock: ${Number(r.onHandQty || 0)} ${parseBaseUom(r.baseUom).primary}`,
        }));
      }
      if (itemType === "FINISHED_GOOD") {
        return products.map((p) => ({
          value: String(p.id),
          label: `${p.productName} (${p.productCode})`,
          subLabel: `Rate: ₹${Number(p.rate || 0)}`,
        }));
      }
      return salesProducts.map((sp) => ({
        value: String(sp.id),
        label: `${sp.salesProductName} (${sp.salesProductCode})`,
        subLabel: `Rate: ₹${Number(sp.rate || 0)}`,
      }));
    },
    [rawMaterials, products, salesProducts]
  );

  const getItemUomString = useCallback(
    (itemType: StockJournalItemType, itemId: string): string => {
      if (itemType === "RAW_MATERIAL") {
        const rm = rawMaterials.find((r) => r.rawMaterialId === itemId);
        return rm?.baseUom || "kg";
      }
      if (itemType === "FINISHED_GOOD") {
        const pr = products.find((p) => String(p.id) === itemId);
        return pr?.uom?.uomCode || pr?.uom?.code || pr?.baseUom || "PCS";
      }
      const sp = salesProducts.find((s) => String(s.id) === itemId);
      return sp?.uom?.uomCode || "PCS";
    },
    [rawMaterials, products, salesProducts]
  );

  const resolveItemDefaults = useCallback(
    (itemType: StockJournalItemType, itemId: string) => {
      const uomStr = getItemUomString(itemType, itemId);
      const primary = parseBaseUom(uomStr).primary;
      const defaultUom = primary === "N/A" ? "PCS" : primary;
      if (itemType === "RAW_MATERIAL") {
        const rm = rawMaterials.find((r) => r.rawMaterialId === itemId);
        return { uom: defaultUom, rate: String(Number(rm?.rate || 0)) };
      }
      if (itemType === "FINISHED_GOOD") {
        const pr = products.find((p) => String(p.id) === itemId);
        return { uom: defaultUom, rate: String(Number(pr?.rate || 0)) };
      }
      const sp = salesProducts.find((s) => String(s.id) === itemId);
      return { uom: defaultUom, rate: String(Number(sp?.rate || 0)) };
    },
    [getItemUomString, rawMaterials, products, salesProducts]
  );

  const getLiveStock = useCallback(
    (itemType: StockJournalItemType, itemId: string, activeStoreId?: string): { qty: number; uom: string } | null => {
      if (!itemId) return null;
      if (itemType === "RAW_MATERIAL") {
        const rm = rawMaterials.find((r) => r.rawMaterialId === itemId);
        if (!rm) return null;
        const primary = parseBaseUom(rm.baseUom || "kg").primary;
        return { qty: Number(rm.onHandQty || 0), uom: primary === "N/A" ? "kg" : primary };
      }
      if (itemType === "FINISHED_GOOD") {
        const pr = products.find((p) => String(p.id) === itemId);
        if (!pr) return null;
        const stocks: any[] = Array.isArray(pr.finishedGoodsStocks) ? pr.finishedGoodsStocks : [];
        let qty = 0;
        if (stocks.length > 0) {
          const match = activeStoreId ? stocks.find((s) => s.storeId === activeStoreId) : null;
          qty = match ? Number(match.onHandQty || 0) : stocks.reduce((s, x) => s + Number(x.onHandQty || 0), 0);
        } else {
          qty = Number(pr.currentStock ?? pr.onHandQty ?? 0);
        }
        const primary = parseBaseUom(pr.uom?.uomCode || pr.uom?.code || pr.baseUom || "PCS").primary;
        return { qty, uom: primary === "N/A" ? "PCS" : primary };
      }
      const sp = salesProducts.find((s) => String(s.id) === itemId);
      if (!sp) return null;
      const stocks: any[] = Array.isArray(sp.salesProductStocks) ? sp.salesProductStocks : [];
      let qty = 0;
      if (stocks.length > 0) {
        const match = activeStoreId ? stocks.find((s) => s.storeId === activeStoreId) : null;
        qty = match ? Number(match.onHandQty || 0) : stocks.reduce((s, x) => s + Number(x.onHandQty || 0), 0);
      } else {
        qty = Number(sp.currentStock ?? sp.onHandQty ?? 0);
      }
      return { qty, uom: "PCS" };
    },
    [rawMaterials, products, salesProducts]
  );

  const buildColumns = useCallback(
    (sideLabel: string): BusyColumn<JournalSheetRow>[] => [
      {
        key: "itemType",
        header: "Item Type",
        width: "145px",
        render: (row, _idx, update) => (
          <select
            value={row.itemType}
            disabled={isReadOnly}
            onChange={(e) =>
              update({
                itemType: e.target.value as StockJournalItemType,
                itemId: "",
                uom: "",
                rate: "0",
              })
            }
            className="w-full bg-transparent text-[13px] text-ink outline-none border-none cursor-pointer h-full"
          >
            {STOCK_JOURNAL_ITEM_TYPES.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-card text-ink">
                {opt.label}
              </option>
            ))}
          </select>
        ),
      },
      {
        key: "itemId",
        header: "Item",
        width: "290px",
        render: (row, idx, update) => {
          const activeStoreId = sideLabel === "dst" ? toStoreId : fromStoreId;
          const liveStock = row.itemId ? getLiveStock(row.itemType, row.itemId, activeStoreId) : null;
          return (
            <div className="flex items-center justify-between gap-1.5 w-full h-full">
              <div className="flex-1 min-w-0">
                <AutocompleteInput
                  inline
                  name={`${sideLabel}.${idx}.itemId`}
                  value={row.itemId}
                  options={getItemOptions(row.itemType)}
                  placeholder="Type to search item..."
                  disabled={isReadOnly}
                  onChange={(val) => {
                    const defs = resolveItemDefaults(row.itemType, val);
                    update({ itemId: val, uom: defs.uom, rate: defs.rate });
                  }}
                />
              </div>
              {liveStock !== null && (
                <span
                  title="Current Live Stock"
                  className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                    liveStock.qty > 0
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-rose-500/15 text-rose-400"
                  }`}
                >
                  {Number(liveStock.qty.toFixed(3))} {liveStock.uom}
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: "quantity",
        header: "Qty",
        width: "90px",
        align: "right",
        render: (row, _idx, update) => (
          <input
            type="number"
            min="0"
            step="any"
            disabled={isReadOnly}
            value={row.quantity}
            onChange={(e) => update({ quantity: e.target.value })}
            placeholder="0"
            className="w-full bg-transparent text-right text-[13px] font-mono text-ink outline-none border-none p-0 h-full"
          />
        ),
      },
      {
        key: "uom",
        header: "UOM",
        width: "85px",
        align: "center",
        render: (row, _idx, update) => {
          const uomStr = row.itemId ? getItemUomString(row.itemType, row.itemId) : (row.uom || "PCS");
          const opts = getUomOptions(uomStr);
          const uomChoices = opts.length > 0 ? opts : [row.uom || "PCS"];
          const currentUom = uomChoices.includes(row.uom) ? row.uom : uomChoices[0];
          return (
            <select
              disabled={isReadOnly || !row.itemId}
              value={currentUom}
              onChange={(e) => update({ uom: e.target.value })}
              className="w-full bg-transparent text-center text-[12px] font-mono text-ink outline-none border-none p-0 h-full cursor-pointer disabled:cursor-default"
            >
              {uomChoices.map((u) => (
                <option key={u} value={u} className="bg-card text-ink">
                  {u}
                </option>
              ))}
            </select>
          );
        },
      },
      {
        key: "rate",
        header: "Rate (₹)",
        width: "95px",
        align: "right",
        render: (row, _idx, update) => (
          <input
            type="number"
            min="0"
            step="any"
            disabled={isReadOnly}
            value={row.rate}
            onChange={(e) => update({ rate: e.target.value })}
            placeholder="0.00"
            className="w-full bg-transparent text-right text-[13px] font-mono text-ink outline-none border-none p-0 h-full"
          />
        ),
      },
      {
        key: "amount",
        header: "Amount (₹)",
        width: "110px",
        align: "right",
        editable: false,
        render: (row) => {
          const primary = row.itemId ? parseBaseUom(getItemUomString(row.itemType, row.itemId)).primary : row.uom;
          const convQty = convertUomQty(Number(row.quantity) || 0, row.uom, primary !== "N/A" ? primary : row.uom);
          const amt = convQty * (Number(row.rate) || 0);
          return (
            <span className="font-mono text-[13px] font-semibold text-ink">
              {amt.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          );
        },
      },
      {
        key: "remarks",
        header: "Remarks",
        width: "160px",
        render: (row, _idx, update) => (
          <input
            type="text"
            disabled={isReadOnly}
            value={row.remarks}
            onChange={(e) => update({ remarks: e.target.value })}
            placeholder="Notes..."
            className="w-full bg-transparent text-[13px] text-ink outline-none border-none p-0 h-full"
          />
        ),
      },
    ],
    [getItemOptions, resolveItemDefaults, getItemUomString, getLiveStock, toStoreId, fromStoreId, isReadOnly]
  );

  const handlePasteFromClipboard = useCallback(
    (side: "DESTINATION" | "SOURCE") => {
      const data = readStockJournalClipboard();
      if (!data || data.items.length === 0) {
        toast.warning("No copied Sales Return items found.");
        return;
      }

      const activeStore =
        data.storeId ||
        (side === "DESTINATION" ? toStoreId : fromStoreId) ||
        stores[0]?.storeId ||
        "";

      if (data.storeId) {
        if (side === "DESTINATION") setToStoreId(data.storeId);
        else setFromStoreId(data.storeId);
      }
      if (!narration.trim() && data.narration) {
        setNarration(data.narration);
      }

      const mappedRows: JournalSheetRow[] = data.items.map((it) => {
        let resolvedType: StockJournalItemType = it.itemType;
        if (
          resolvedType === "FINISHED_GOOD" &&
          !products.some((p) => String(p.id) === String(it.itemId)) &&
          salesProducts.some((sp) => String(sp.id) === String(it.itemId))
        ) {
          resolvedType = "SALES_PRODUCT";
        }
        const defs = resolveItemDefaults(resolvedType, it.itemId);
        return {
          itemType: resolvedType,
          itemId: it.itemId,
          storeId: activeStore,
          quantity: it.quantity,
          uom: it.uom || defs.uom,
          rate: Number(it.rate) > 0 ? it.rate : defs.rate,
          remarks: it.remarks || "",
        };
      });

      const mergeRows = (prev: JournalSheetRow[]) => {
        const filled = prev.filter((r) => r.itemId && Number(r.quantity) > 0);
        return [...filled, ...mappedRows];
      };

      if (side === "DESTINATION") {
        setDestRows(mergeRows);
      } else {
        setSourceRows(mergeRows);
      }

      toast.success(
        `Pasted ${mappedRows.length} item(s) into ${side === "DESTINATION" ? "Destination" : "Source"}`
      );
    },
    [toStoreId, fromStoreId, stores, products, salesProducts, narration, resolveItemDefaults]
  );

  const sourceColumns = useMemo(() => buildColumns("src"), [buildColumns]);
  const destColumns = useMemo(() => buildColumns("dst"), [buildColumns]);

  const toPayloadItems = (
    rows: JournalSheetRow[],
    side: "SOURCE" | "DESTINATION",
    selectedStoreId: string
  ) =>
    rows
      .filter((r) => r.itemId && Number(r.quantity) > 0 && (selectedStoreId || r.storeId))
      .map((r) => ({
        side,
        itemType: r.itemType,
        rawMaterialId: r.itemType === "RAW_MATERIAL" ? r.itemId : null,
        productItemId: r.itemType === "FINISHED_GOOD" ? r.itemId : null,
        salesProductId: r.itemType === "SALES_PRODUCT" ? r.itemId : null,
        storeId: selectedStoreId || r.storeId,
        quantity: Number(r.quantity),
        rate: Number(r.rate) || 0,
        uom: r.uom || null,
        remarks: r.remarks || null,
      }));

  const handleSubmit = useCallback(
    async (targetStatus: "DRAFT" | "POSTED") => {
      if (saving || isReadOnly) return;
      const items = [
        ...toPayloadItems(sourceRows, "SOURCE", fromStoreId),
        ...toPayloadItems(destRows, "DESTINATION", toStoreId),
      ];
      if (items.length === 0) {
        toast.warning("Please enter at least one valid item with Store and Quantity.");
        return;
      }

      setSaving(true);
      try {
        const payload = {
          journalNo,
          journalDate,
          journalType,
          status: targetStatus,
          narration: narration.trim() || null,
          items,
        };
        if (isEdit && id) {
          await stockJournalService.update(id, payload);
          if (targetStatus === "POSTED") {
            await stockJournalService.post(id);
            toast.success("Stock Journal posted and stock updated");
          } else {
            toast.success("Stock Journal draft updated");
          }
        } else {
          await stockJournalService.create(payload);
          toast.success(
            targetStatus === "POSTED"
              ? "Stock Journal posted and stock updated"
              : "Stock Journal saved as draft"
          );
        }
        navigate("/inventory/stock-journal");
      } catch (err: any) {
        toast.error(err?.response?.data?.message || "Failed to save stock journal");
      } finally {
        setSaving(false);
      }
    },
    [saving, isReadOnly, sourceRows, destRows, journalNo, journalDate, journalType, narration, isEdit, id, navigate]
  );

  useFormShortcuts({
    onSave: () => {
      const active = document.activeElement;
      if (active && destSectionRef.current?.contains(active)) {
        const firstSourceInput = sourceSectionRef.current?.querySelector<HTMLElement>(
          'input:not([disabled]), select:not([disabled]), [data-nav]:not([disabled])'
        );
        if (firstSourceInput) {
          sourceSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
          firstSourceInput.focus();
          return;
        }
      }
      handleSubmit("POSTED");
    },
  });

  if (loading) {
    return (
      <div className="py-20">
        <CommonLoader />
      </div>
    );
  }

  const calcTotals = (rows: JournalSheetRow[]) => ({
    qty: rows.reduce((s, r) => {
      const primary = r.itemId ? parseBaseUom(getItemUomString(r.itemType, r.itemId)).primary : r.uom;
      return s + convertUomQty(Number(r.quantity) || 0, r.uom, primary !== "N/A" ? primary : r.uom);
    }, 0),
    amt: rows.reduce((s, r) => {
      const primary = r.itemId ? parseBaseUom(getItemUomString(r.itemType, r.itemId)).primary : r.uom;
      const convQty = convertUomQty(Number(r.quantity) || 0, r.uom, primary !== "N/A" ? primary : r.uom);
      return s + convQty * (Number(r.rate) || 0);
    }, 0),
  });
  const srcTot = calcTotals(sourceRows);
  const dstTot = calcTotals(destRows);
  const defStore = stores[0]?.storeId || "";

  return (
    <div ref={formRef} onKeyDown={handleFormKeyDown} className="w-full p-4 sm:p-5 space-y-4">
      <div className="w-full bg-card rounded-2xl shadow-sm border border-line overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-line">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-bold text-ink">
                {isEdit ? "Stock Journal" : "New Stock Journal"}
              </h2>
              {journalNo && <span className="text-xs font-semibold text-accent">*{journalNo}</span>}
              {isEdit && <StatusBadge status={status} />}
            </div>
            {isEdit && auditData && (
              <RecordAuditInfo auditData={auditData} title={`Stock Journal (${journalNo})`} />
            )}
          </div>
          <BackButton to="/inventory/stock-journal" />
        </div>

        {/* Voucher Header Fields */}
        <div className="grid grid-cols-1 gap-4 p-5 border-b border-line sm:grid-cols-2 lg:grid-cols-3 bg-card-2/30">
          <TextInput
            label="Journal No"
            name="journalNo"
            value={journalNo}
            onChange={(e) => setJournalNo(e.target.value)}
            disabled={isEdit}
            required
          />
          <DatePickerCalendar
            label="Journal Date *"
            name="journalDate"
            value={journalDate}
            disabled={isReadOnly}
            onChange={(e) => setJournalDate(e.target.value)}
          />
          <SelectInput
            label="Journal Type *"
            name="journalType"
            value={journalType}
            disabled={isReadOnly}
            onChange={(e) => setJournalType(e.target.value as StockJournalType)}
            options={STOCK_JOURNAL_TYPES}
          />
          <SelectInput
            label="From Store (Source) *"
            name="fromStoreId"
            value={fromStoreId}
            disabled={isReadOnly}
            onChange={(e) => {
              const val = e.target.value;
              setFromStoreId(val);
              setSourceRows((prev) => prev.map((r) => ({ ...r, storeId: val })));
            }}
            options={storeOptions}
          />
          <SelectInput
            label="To Store (Destination) *"
            name="toStoreId"
            value={toStoreId}
            disabled={isReadOnly}
            onChange={(e) => {
              const val = e.target.value;
              setToStoreId(val);
              setDestRows((prev) => prev.map((r) => ({ ...r, storeId: val })));
            }}
            options={storeOptions}
          />
          <TextInput
            label="Narration / Remarks"
            name="narration"
            value={narration}
            disabled={isReadOnly}
            onChange={(e) => setNarration(e.target.value)}
            placeholder="Reason for transfer / conversion..."
          />
        </div>

        {/* Destination (Stock In / Generated) — Top */}
        <div ref={destSectionRef} className="p-5 space-y-2 border-b border-line">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-500">
                Destination — Stock In / Generated
              </h3>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => handlePasteFromClipboard("DESTINATION")}
                  title={
                    clipboardData
                      ? `Paste ${clipboardData.items.length} item(s) from ${clipboardData.refNo || "Sales Return"}`
                      : "Copy a Sales Return first, then click Paste"
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                    clipboardData
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 border-emerald-500/30"
                      : "bg-card-2 text-ink-subtle hover:text-ink border-line-soft opacity-70"
                  }`}
                >
                  <FaPaste className="w-3 h-3" />
                  <span>
                    {clipboardData
                      ? `Paste from Return (${clipboardData.items.length})`
                      : "Paste from Return"}
                  </span>
                </button>
              )}
            </div>
            <span className="text-xs font-mono text-ink-subtle">
              Qty: <strong>{dstTot.qty}</strong> • Value:{" "}
              <strong>₹{dstTot.amt.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
            </span>
          </div>
          <BusyItemsTable
            columns={destColumns}
            rows={destRows}
            onChange={setDestRows}
            emptyRow={createEmptyRow(toStoreId || defStore)}
            editable={!isReadOnly}
          />
        </div>

        {/* Source (Stock Out / Consumed) — Below Destination */}
        <div ref={sourceSectionRef} className="p-5 space-y-2 border-b border-line">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-rose-500">
                Source — Stock Out / Consumed
              </h3>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => handlePasteFromClipboard("SOURCE")}
                  title={
                    clipboardData
                      ? `Paste ${clipboardData.items.length} item(s) from ${clipboardData.refNo || "Sales Return"}`
                      : "Copy a Sales Return first, then click Paste"
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                    clipboardData
                      ? "bg-rose-500/15 text-rose-500 hover:bg-rose-500/25 border-rose-500/30"
                      : "bg-card-2 text-ink-subtle hover:text-ink border-line-soft opacity-70"
                  }`}
                >
                  <FaPaste className="w-3 h-3" />
                  <span>
                    {clipboardData
                      ? `Paste from Return (${clipboardData.items.length})`
                      : "Paste from Return"}
                  </span>
                </button>
              )}
            </div>
            <span className="text-xs font-mono text-ink-subtle">
              Qty: <strong>{srcTot.qty}</strong> • Value:{" "}
              <strong>₹{srcTot.amt.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
            </span>
          </div>
          <BusyItemsTable
            columns={sourceColumns}
            rows={sourceRows}
            onChange={setSourceRows}
            emptyRow={createEmptyRow(fromStoreId || defStore)}
            editable={!isReadOnly}
          />
        </div>

        {/* Footer Actions */}
        {!isReadOnly && (
          <div className="flex flex-wrap items-center justify-end gap-2.5 px-5 py-4 bg-card-2/20">
            <CustomButton
              variant="secondary"
              icon={FaSave}
              text={saving ? "Saving..." : "Save as Draft"}
              disabled={saving}
              onClick={() => handleSubmit("DRAFT")}
            />
            <CustomButton
              variant="primary"
              icon={FaCheckCircle}
              text={saving ? "Posting..." : "Post Stock Journal"}
              disabled={saving}
              onClick={() => handleSubmit("POSTED")}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default StockJournalFormPage;
