import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  FaTruck,
  FaSync,
  FaPrint,
  FaDownload,
  FaPlay,
  FaSearch,
  FaColumns,
  FaTimes,
} from "react-icons/fa";
import apiClient from "../../../../api/apiClient";
import DatePickerCalendar from "../../../../components/ui/DatePickerCalendar/DatePickerCalendar";
import { useDetailCache } from "../../../../hooks/useDetailCache";
import { usePageShortcuts } from "../../../../hooks/usePageShortcuts";
import { useTableCellNav } from "../../../../hooks/useTableCellNav";
import type { SupplierPayableSummary } from "../../../../services/payableService";
import { formatAmount } from "../../../../utils/pricingUtils";

// ─── Options ────────────────────────────────────────────────────────
type ShownBy = "name" | "code";
type Options = {
  shownBy: ShownBy;
  showZeroBalance: boolean;
  showOverdueOnly: boolean;
  /** When true, adds a "Mobile" column populated from Supplier.mobile
   * (primary phone number extracted server-side). */
  showMobile: boolean;
  showTxnDate: boolean;
  showDays: boolean;
};

// v4 key — removed showType
const OPTIONS_KEY = "sunsea:payable:options:v4";
const DEFAULT_OPTIONS: Options = {
  shownBy: "name",
  showZeroBalance: false,
  showOverdueOnly: false,
  showMobile: false,
  showTxnDate: true,
  showDays: true,
};

const loadSaved = (): Partial<Options> | null => {
  try { const raw = localStorage.getItem(OPTIONS_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
};
const save = (o: Options) => { try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(o)); } catch { /* ignore */ } };

const fmt = (n: number) =>
  Math.abs(n) < 0.01 ? "" : formatAmount(Math.abs(n));
const displayDate = (iso: string) => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}-${m}-${y}`;
};
const isoToday = () => new Date().toISOString().split("T")[0];

const getDaysElapsed = (txnDateStr?: string | null, targetDateStr?: string): string | number => {
  if (!txnDateStr) return "";
  const txn = new Date(txnDateStr);
  const target = new Date(targetDateStr || new Date().toISOString().split("T")[0]);
  if (isNaN(txn.getTime()) || isNaN(target.getTime())) return "";
  const diffTime = target.getTime() - txn.getTime();
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  return diffDays >= 0 ? diffDays : 0;
};

// Backend returns payable summaries either as a bare array OR as
// { data, total, page, totalPages }. Normalise here so the rest of the
// page can treat it as a flat array.
type PayableResponse = SupplierPayableSummary[] | { data: SupplierPayableSummary[] };
const asList = (r: PayableResponse): SupplierPayableSummary[] =>
  Array.isArray(r) ? r : (r?.data ?? []);

const AmountPayablePage: React.FC = () => {
  const navigate = useNavigate();

  const [asOnDate, setAsOnDate] = useState<string>(isoToday());
  const [options, setOptions] = useState<Options>(() => {
    const saved = loadSaved();
    return saved ? { ...DEFAULT_OPTIONS, ...saved } : DEFAULT_OPTIONS;
  });
  useEffect(() => { save(options); }, [options]);

  // ─── Options dialog — persisted view (see BalanceSheetPage for docs).
  // Re-entering after a previous commit lands on the table, not a fresh
  // modal. Esc walks table → options → close (if data) or navigate back.
  const VIEW_KEY = "sunsea:payable:view";
  const [showOptionsDialog, setShowOptionsDialog] = useState<boolean>(() => {
    try { return sessionStorage.getItem(VIEW_KEY) !== "table"; } catch { return true; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(VIEW_KEY, showOptionsDialog ? "options" : "table"); } catch { /* ignore */ }
  }, [showOptionsDialog]);
  const [draftAsOnDate, setDraftAsOnDate] = useState<string>(asOnDate);
  const [draftOptions, setDraftOptions] = useState<Options>(options);
  const setOpt = <K extends keyof Options>(k: K, v: Options[K]) =>
    setDraftOptions((prev) => ({ ...prev, [k]: v }));

  // Inline row search + Columns popover — table-level "change filter"
  // controls so the operator can re-narrow rows / toggle columns without
  // re-opening the whole Options dialog (Busy convention).
  const [rowSearch, setRowSearch] = useState<string>("");
  const [showColumnsMenu, setShowColumnsMenu] = useState<boolean>(false);
  const rowSearchRef = useRef<HTMLInputElement>(null);
  const columnsMenuRef = useRef<HTMLDivElement>(null);

  // Click-to-sort on Supplier / Net Balance column headers.
  // - name:  alphabetical A→Z (asc) or Z→A (desc)
  // - balance: signed netBalance, ascending (lowest first) or desc (highest first)
  // Sessionstorage persists so refresh keeps the order the operator picked.
  const SORT_KEY = "sunsea:payable:sort:v1";
  type SortKey = "name" | "balance";
  type SortDir = "asc" | "desc";
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>(() => {
    try {
      const raw = sessionStorage.getItem(SORT_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if ((p.key === "name" || p.key === "balance") && (p.dir === "asc" || p.dir === "desc")) return p;
      }
    } catch { /* ignore */ }
    return { key: "name" as SortKey, dir: "asc" as SortDir };
  });
  useEffect(() => {
    try { sessionStorage.setItem(SORT_KEY, JSON.stringify(sort)); } catch { /* ignore */ }
  }, [sort]);
  const toggleSort = useCallback((key: SortKey) => {
    setSort((prev) => {
      if (prev.key === key) return { key, dir: prev.dir === "asc" ? "desc" : "asc" };
      // First click on a new column defaults to the intuitive direction:
      //   name → A→Z, balance → highest first (desc)
      return { key, dir: key === "balance" ? "desc" : "asc" };
    });
  }, []);

  // ─── Resizable Column Widths ──────────────────────────────────
  type ColumnKey = "name" | "mobile" | "balance" | "txnDate" | "days";
  const COL_WIDTHS_KEY = "sunsea:payable:colWidths:v1";
  const DEFAULT_COL_WIDTHS: Record<ColumnKey, number> = {
    name: 320,
    mobile: 150,
    balance: 160,
    txnDate: 150,
    days: 100,
  };

  const [colWidths, setColWidths] = useState<Record<ColumnKey, number>>(() => {
    try {
      const raw = localStorage.getItem(COL_WIDTHS_KEY);
      return raw ? { ...DEFAULT_COL_WIDTHS, ...JSON.parse(raw) } : DEFAULT_COL_WIDTHS;
    } catch {
      return DEFAULT_COL_WIDTHS;
    }
  });

  const startResizing = useCallback((colKey: ColumnKey, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = colWidths[colKey] || DEFAULT_COL_WIDTHS[colKey];

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const newWidth = Math.max(70, startWidth + deltaX);
      setColWidths((prev) => {
        const next = { ...prev, [colKey]: newWidth };
        try { localStorage.setItem(COL_WIDTHS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, [colWidths]);

  const activeColKeys = useMemo<ColumnKey[]>(() => {
    const keys: ColumnKey[] = ["name"];
    if (options.showMobile) keys.push("mobile");
    keys.push("balance");
    if (options.showTxnDate) keys.push("txnDate");
    if (options.showDays) keys.push("days");
    return keys;
  }, [options.showMobile, options.showTxnDate, options.showDays]);

  const totalTableWidth = useMemo(() => {
    return activeColKeys.reduce((sum, key) => sum + (colWidths[key] || DEFAULT_COL_WIDTHS[key]), 0);
  }, [activeColKeys, colWidths]);

  useEffect(() => {
    if (!showColumnsMenu) return;
    const onClick = (e: MouseEvent) => {
      if (!columnsMenuRef.current?.contains(e.target as Node)) setShowColumnsMenu(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [showColumnsMenu]);

  useEffect(() => {
    if (!showOptionsDialog) return;
    setDraftAsOnDate(asOnDate);
    setDraftOptions(options);
    requestAnimationFrame(() => {
      document.querySelector<HTMLInputElement>('input[name="apAsOnDate"]')?.focus();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showOptionsDialog]);

  // ─── Fetch ─────────────────────────────────────────────────────
  const cacheKey = `accounts:payable:${asOnDate}`;
  const fetcher = useCallback(async (signal: AbortSignal): Promise<SupplierPayableSummary[]> => {
    const res = await apiClient.get("/accounts/payable", { params: { asOnDate }, signal });
    const raw = res.data?.data ?? res.data ?? [];
    return asList(raw as PayableResponse);
  }, [asOnDate]);
  const { data, loading, refreshing, refresh } = useDetailCache<SupplierPayableSummary[]>({
    cacheKey,
    socketModule: "voucher",
    fetcher,
  });
  // F5 = refresh (centralised via usePageShortcuts).  usePageShortcuts({ onRefresh: refresh });

  const rows = useMemo<SupplierPayableSummary[]>(() => {
    let list = data ?? [];
    if (!options.showZeroBalance) list = list.filter((r) => Math.abs(r.balanceAsOnDate) > 0.01);
    if (options.showOverdueOnly) list = list.filter((r) => r.isOverdue);
    const q = rowSearch.trim().toLowerCase();
    if (q) {
      list = list.filter((r) =>
        (r.legalName || "").toLowerCase().includes(q) ||
        (r.supplierCode || "").toLowerCase().includes(q) ||
        (r.vendorType || "").toLowerCase().includes(q)
      );
    }
    // Click-to-sort by column header (name or balance). Direction from `sort`.
    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sort.key === "balance") {
        cmp = (a.balanceAsOnDate || 0) - (b.balanceAsOnDate || 0);
      } else {
        // name — respects the "Account shown by" (Name / Code) preference
        const aStr = options.shownBy === "code" ? (a.supplierCode || "") : (a.legalName || "");
        const bStr = options.shownBy === "code" ? (b.supplierCode || "") : (b.legalName || "");
        cmp = aStr.localeCompare(bStr);
      }
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [data, options.showZeroBalance, options.showOverdueOnly, options.shownBy, rowSearch, sort]);

  const totals = useMemo(() => {
    // Only the signed Net Balance total is shown in the footer now — Debit /
    // Credit split columns were dropped per the simplified UI spec. Overdue
    // amount is still summed for the badge on the status line.
    const net = rows.reduce((s, r) => s + (r.balanceAsOnDate || 0), 0);
    const overdue = rows.reduce((s, r) => s + (r.overdueAmount || 0), 0);
    return { net, overdue };
  }, [rows]);

  const commitOptions = useCallback(() => {
    setAsOnDate(draftAsOnDate);
    setOptions(draftOptions);
    setShowOptionsDialog(false);
  }, [draftAsOnDate, draftOptions]);

  // Modal nav stack — Esc walks: table → options → navigate away.
  const showOptionsDialogRef = useRef(showOptionsDialog);
  const rowSearchValRef = useRef(rowSearch);
  useEffect(() => { showOptionsDialogRef.current = showOptionsDialog; }, [showOptionsDialog]);
  useEffect(() => { rowSearchValRef.current = rowSearch; }, [rowSearch]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2" && showOptionsDialogRef.current) {
        e.preventDefault();
        e.stopPropagation();
        commitOptions();
        return;
      }
      if (e.key === "F3" && !showOptionsDialogRef.current) {
        e.preventDefault();
        e.stopPropagation();
        rowSearchRef.current?.focus();
        rowSearchRef.current?.select();
        return;
      }
      if (e.key !== "Escape") return;
      // Search input inside the table gets special first-Esc-clears behaviour;
      // second Esc walks the stack.
      if (e.target === rowSearchRef.current) {
        e.preventDefault();
        e.stopPropagation();
        if (rowSearchValRef.current) setRowSearch("");
        else rowSearchRef.current?.blur();
        return;
      }
      // Previously we returned early for ANY INPUT/TEXTAREA/SELECT, which
      // meant the Options modal's auto-focused Report Date input swallowed Esc
      // and the operator couldn't close the modal or walk back. Now:
      //   - From table view  → open options (pre-loaded with current filters)
      //   - From options view → navigate back (browser -1)
      // Both handled regardless of which form control has focus.
      e.preventDefault();
      e.stopPropagation();
      if (showOptionsDialogRef.current) {
        navigate(-1);
      } else {
        setShowOptionsDialog(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [commitOptions, navigate]);

  // Cell-level keyboard nav — ↑↓←→ for row/column, Home/End/PageUp/Down,
  // Enter to drill. Row-level Home/End behavior is preserved for muscle memory
  // (Home = first column; but rowIdx already lives at row 0 after mount, so
  // the observable effect is the same as before). Disabled while the Options
  // dialog is open so the modal's own key handlers win.
  const { rowIdx, colIdx, setCell, setRowIdx } = useTableCellNav({
    rowCount: rows.length,
    colCount: activeColKeys.length,
    onEnter: (r) => {
      if (rows[r]) navigate(`/accounts/payable/${rows[r].supplierId}`);
    },
    disabled: showOptionsDialog,
  });
  // Scroll the highlighted row into view when it changes.
  useEffect(() => {
    if (rowIdx < 0) return;
    document.querySelector<HTMLElement>(`[data-ap-row="${rowIdx}"]`)?.scrollIntoView({ block: "nearest" });
  }, [rowIdx]);

  const handlePrint = () => window.print();
  const exportCSV = () => {
    if (!rows.length) return;
    const lines: string[][] = [];
    lines.push(["Amount Payable"]);
    lines.push(["As On:", displayDate(asOnDate)]);
    lines.push([]);
    const header = ["Supplier"];
    if (options.showMobile) header.push("Mobile");
    header.push("Net Balance");
    header.push("Dr/Cr");
    header.push("Overdue");
    if (options.showTxnDate) header.push("Transaction Date");
    if (options.showDays) header.push("Days");
    lines.push(header);
    for (const r of rows) {
      const line: string[] = [options.shownBy === "code" ? r.supplierCode : r.legalName];
      if (options.showMobile) line.push(r.phone || "");
      line.push(fmt(r.balanceAsOnDate));
      line.push(r.balanceAsOnDate >= 0 ? "Dr" : "Cr");
      line.push(r.isOverdue ? "Yes" : "No");
      if (options.showTxnDate) line.push(r.lastTransactionDate ? displayDate(r.lastTransactionDate) : "");
      if (options.showDays) line.push(String(getDaysElapsed(r.lastTransactionDate, asOnDate)));
      lines.push(line);
    }
    lines.push([]);
    const totalLine: string[] = ["TOTAL"];
    if (options.showMobile) totalLine.push("");
    totalLine.push(fmt(totals.net));
    totalLine.push(totals.net >= 0 ? "Dr" : "Cr");
    totalLine.push("");
    if (options.showTxnDate) totalLine.push("");
    if (options.showDays) totalLine.push("");
    lines.push(totalLine);
    const csv = lines.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `amount-payable-${asOnDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    // `data-escape-guarded` opts out of the global Esc→back shortcut so
    // our own handler owns the local modal-stack nav.
    <div data-escape-guarded className="w-full flex-1 flex flex-col min-h-0 p-2 sm:p-5 font-sans text-ink">
      {!showOptionsDialog && (
        <div className="bg-card rounded border border-line px-3 py-1.5 mb-2 flex items-center gap-3 shrink-0">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2 mr-2">
            <FaTruck className="text-red-500 text-sm" /> Amount Payable
          </h3>
          <span className="text-[13px] text-ink-muted">
            As On <b className="text-ink">{displayDate(asOnDate)}</b>
            <span className="text-ink-subtle"> · </span>
            <b className="text-ink">{rows.length} supplier{rows.length === 1 ? "" : "s"}</b>
          </span>
          {refreshing && (
            <span className="flex items-center gap-1 text-[13px] text-red-400">
              <FaSync className="animate-spin" /> Syncing…
            </span>
          )}
          <div className="flex items-center gap-1.5 ml-auto">
            {/* Inline row search — F3 to focus, matches Busy's Search-F3. */}
            <div className="relative">
              <FaSearch className="absolute left-2 top-1/2 -translate-y-1/2 text-[13px] text-ink-subtle" />
              <input
                ref={rowSearchRef}
                type="text"
                value={rowSearch}
                onChange={(e) => setRowSearch(e.target.value)}
                placeholder="Search name/code…"
                className="w-40 pl-6 pr-6 py-1 border border-line bg-card rounded text-[13px] text-ink focus:ring-1 focus:ring-red-500/40 focus:border-red-500 focus:outline-none"
              />
              {rowSearch && (
                <button
                  onClick={() => setRowSearch("")}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-subtle hover:text-ink text-[13px]"
                  title="Clear"
                >
                  <FaTimes />
                </button>
              )}
            </div>

            {/* Columns — toggle column visibility inline. */}
            <div className="relative" ref={columnsMenuRef}>
              <button
                onClick={() => setShowColumnsMenu((s) => !s)}
                className="flex items-center gap-1 px-2 py-1 bg-card-2 hover:bg-line text-ink-muted rounded text-[13px] font-semibold border border-line"
                title="Show / hide columns"
              >
                <FaColumns className="text-[13px]" /> Columns
              </button>
              {showColumnsMenu && (
                <div className="absolute right-0 top-full mt-1 w-56 bg-card border border-line rounded shadow-2xl z-30 py-1 text-[13px]">
                  {([
                    { key: "showMobile", label: "Mobile Number" },
                    { key: "showTxnDate", label: "Transaction Date" },
                    { key: "showDays", label: "Days" },
                  ] as { key: "showMobile" | "showTxnDate" | "showDays"; label: string }[]).map((c) => {
                    const on = options[c.key] as boolean;
                    return (
                      <button
                        key={c.key}
                        onClick={() => setOptions((p) => ({ ...p, [c.key]: !on }))}
                        className={`w-full flex items-center gap-2 px-3 py-1 text-left hover:bg-card-2 ${on ? "text-ink" : "text-ink-subtle"
                          }`}
                      >
                        <span className="w-3 text-center">{on ? "✓" : ""}</span>
                        <span>{c.label}</span>
                      </button>
                    );
                  })}
                  <div className="border-t border-line my-1"></div>
                  {([
                    { key: "showZeroBalance", label: "Show Zero Balance" },
                    { key: "showOverdueOnly", label: "Show Only Overdue" },
                  ] as { key: "showZeroBalance" | "showOverdueOnly"; label: string }[]).map((c) => {
                    const on = options[c.key] as boolean;
                    return (
                      <button
                        key={c.key}
                        onClick={() => setOptions((p) => ({ ...p, [c.key]: !on }))}
                        className={`w-full flex items-center gap-2 px-3 py-1 text-left hover:bg-card-2 ${on ? "text-ink" : "text-ink-subtle"
                          }`}
                      >
                        <span className="w-3 text-center">{on ? "✓" : ""}</span>
                        <span>{c.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              onClick={() => setShowOptionsDialog(true)}
              className="flex items-center gap-1 px-2 py-1 bg-card-2 hover:bg-line text-ink-muted rounded text-[13px] font-semibold border border-line"
              title="Change filters (Esc)"
            >
              Filters
            </button>
            <button onClick={handlePrint} disabled={!data}
              className="flex items-center gap-1 px-2 py-1 bg-card-2 hover:bg-line text-ink-muted rounded text-[13px] font-semibold border border-line disabled:opacity-50">
              <FaPrint /> Print
            </button>
            <button onClick={exportCSV} disabled={!data}
              className="flex items-center gap-1 px-2 py-1 bg-card-2 hover:bg-line text-ink-muted rounded text-[13px] font-semibold border border-line disabled:opacity-50">
              <FaDownload /> Export
            </button>
            <button onClick={refresh} disabled={refreshing}
              className="flex items-center gap-1 px-2 py-1 bg-card-2 hover:bg-line text-ink-muted rounded text-[13px] font-semibold border border-line disabled:opacity-50">
              <FaSync className={refreshing ? "animate-spin text-red-500" : ""} /> Refresh
            </button>
          </div>
        </div>
      )}

      {!showOptionsDialog && (
        <>
          {!data && loading && (
            <div className="bg-card border border-line rounded p-12 text-center text-xs text-ink-subtle">Loading…</div>
          )}
          {!data && !loading && (
            <div className="bg-card border border-line rounded p-12 text-center text-xs text-ink-subtle">
              <FaTruck className="text-red-500/40 text-3xl mx-auto mb-2" />
              No suppliers with outstanding balances.
            </div>
          )}
          {data && (
            <div
              className="w-full flex-1 flex flex-col bg-card border border-line rounded-md overflow-hidden shadow-sm min-h-0"
            >
              <div className="px-3 py-1 border-b border-line text-[13px] text-ink-muted shrink-0 flex items-center justify-between flex-wrap">
                <span>As On : <b className="text-ink">{displayDate(asOnDate)}</b></span>
                <span className="text-ink font-semibold">
                  {options.showOverdueOnly ? "Overdue Only" : "All Payables"}
                </span>
              </div>

              <div className="overflow-auto flex-1 min-h-0">
                <table
                  className="w-full text-left border-collapse table-fixed"
                  style={{ minWidth: `${totalTableWidth}px` }}
                >
                  <colgroup>
                    {activeColKeys.map((key) => (
                      <col key={key} style={{ width: `${colWidths[key]}px` }} />
                    ))}
                    <col />
                  </colgroup>
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-head border-b-2 border-line">
                      <th
                        style={{ width: `${colWidths.name}px` }}
                        onClick={() => toggleSort("name")}
                        title="Click to sort — A→Z / Z→A"
                        className="relative px-3 py-1 text-[13px] font-bold text-ink border-r border-line bg-head cursor-pointer select-none hover:bg-line/60"
                      >
                        {options.shownBy === "code" ? "Code / Supplier" : "Supplier"}
                        <span className="ml-1 text-[10px] text-ink-subtle">
                          {sort.key === "name" ? (sort.dir === "asc" ? "▲" : "▼") : "⇅"}
                        </span>
                        <div
                          onMouseDown={(e) => startResizing("name", e)}
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-red-500/50 z-20"
                          title="Drag to resize column"
                        />
                      </th>

                      {options.showMobile && (
                        <th
                          style={{ width: `${colWidths.mobile}px` }}
                          className="relative px-3 py-1 text-[13px] font-bold text-ink border-r border-line bg-head select-none"
                        >
                          Mobile
                          <div
                            onMouseDown={(e) => startResizing("mobile", e)}
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-red-500/50 z-20"
                            title="Drag to resize column"
                          />
                        </th>
                      )}
                      <th
                        style={{ width: `${colWidths.balance}px` }}
                        onClick={() => toggleSort("balance")}
                        title="Click to sort — Highest / Lowest"
                        className="relative px-3 py-1 text-[13px] font-bold text-right text-ink border-r border-line bg-head cursor-pointer select-none hover:bg-line/60"
                      >
                        Net Balance
                        <span className="ml-1 text-[10px] text-ink-subtle">
                          {sort.key === "balance" ? (sort.dir === "desc" ? "▼" : "▲") : "⇅"}
                        </span>
                        <div
                          onMouseDown={(e) => startResizing("balance", e)}
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-red-500/50 z-20"
                          title="Drag to resize column"
                        />
                      </th>
                      {options.showTxnDate && (
                        <th
                          style={{ width: `${colWidths.txnDate}px` }}
                          className="relative px-3 py-1 text-[13px] font-bold text-center text-ink border-r border-line bg-head select-none"
                        >
                          Transaction Date
                          <div
                            onMouseDown={(e) => startResizing("txnDate", e)}
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-red-500/50 z-20"
                            title="Drag to resize column"
                          />
                        </th>
                      )}
                      {options.showDays && (
                        <th
                          style={{ width: `${colWidths.days}px` }}
                          className="relative px-3 py-1 text-[13px] font-bold text-right text-ink border-r border-line bg-head select-none"
                        >
                          Days
                          <div
                            onMouseDown={(e) => startResizing("days", e)}
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-red-500/50 z-20"
                            title="Drag to resize column"
                          />
                        </th>
                      )}
                      <th className="bg-head border-b-2 border-line">&nbsp;</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => {
                      const isHl = rowIdx === i;
                      const cls = "";
                      // Compute each cell's column index from activeColKeys so
                      // conditional columns don't shift the indexing. Ring is
                      // only rendered on the current row's current column.
                      const ringFor = (colKey: typeof activeColKeys[number]) =>
                        isHl && colIdx === activeColKeys.indexOf(colKey)
                          ? " bg-primary/15 font-semibold text-ink"
                          : "";
                      const clickFor = (colKey: typeof activeColKeys[number]) => (e: React.MouseEvent) => {
                        e.stopPropagation();
                        setCell(i, activeColKeys.indexOf(colKey));
                      };
                      return (
                        <tr
                          key={r.supplierId}
                          data-ap-row={i}
                          onClick={() => setRowIdx(i)}
                          onDoubleClick={() => navigate(`/accounts/payable/${r.supplierId}`)}
                          className={`border-b border-line-soft/50 cursor-pointer transition-all duration-150 ${
                            isHl
                              ? "bg-primary/10 text-ink"
                              : "hover:bg-card-2/70 text-ink-muted"
                          }`}
                          title="Double-click (or Enter) to drill into supplier breakdown"
                        >
                          <td
                            onClick={clickFor("name")}
                            className={`px-3 py-0.5 text-[13px] border-r border-line-soft/50 uppercase ${cls}${ringFor("name")}`}
                          >
                            {options.shownBy === "code" ? (
                              <>
                                <span className="font-mono text-[13px] text-ink-subtle mr-2">{r.supplierCode}</span>
                                {r.legalName}
                              </>
                            ) : (
                              r.legalName
                            )}
                          </td>

                          {options.showMobile && (
                            <td
                              onClick={clickFor("mobile")}
                              className={`px-3 py-0.5 text-[13px] border-r border-line-soft/50 font-mono ${cls}${ringFor("mobile")}`}
                            >
                              {r.phone || ""}
                            </td>
                          )}
                          <td
                            onClick={clickFor("balance")}
                            className={`px-3 py-0.5 text-[13px] text-right font-mono font-semibold border-r border-line-soft/50 ${!isHl && r.balanceAsOnDate > 0 ? "text-red-600" :
                                !isHl && r.balanceAsOnDate < 0 ? "text-emerald-600" :
                                  ""
                              } ${cls}${ringFor("balance")}`}
                          >
                            {fmt(Math.abs(r.balanceAsOnDate))}
                          </td>
                          {options.showTxnDate && (
                            <td
                              onClick={clickFor("txnDate")}
                              className={`px-3 py-0.5 text-[13px] text-center font-mono border-r border-line-soft/50 ${cls}${ringFor("txnDate")}`}
                            >
                              {r.lastTransactionDate ? displayDate(r.lastTransactionDate) : ""}
                            </td>
                          )}
                          {options.showDays && (
                            <td
                              onClick={clickFor("days")}
                              className={`px-3 py-0.5 text-[13px] text-right font-mono border-r border-line-soft/50 ${!isHl && r.isOverdue ? "text-red-600 font-semibold" : "text-ink-subtle"
                                } ${cls}${ringFor("days")}`}
                            >
                              {getDaysElapsed(r.lastTransactionDate, asOnDate)}
                            </td>
                          )}
                          {/* Trailing spacer column — not navigable, no ring, no click handler */}
                          <td className={`px-3 py-0.5 text-[13px] ${cls}`}>&nbsp;</td>
                        </tr>
                      );
                    })}
                    {Array.from({ length: Math.max(0, 25 - rows.length) }).map((_, i) => (
                      <tr key={`ap-empty-${i}`} className="border-b border-line-soft/60">
                        <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                        {options.showMobile && <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>}
                        <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                        {options.showTxnDate && <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>}
                        {options.showDays && <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>}
                        <td className="px-3 py-0.5">&nbsp;</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="sticky bottom-0 z-10">
                    <tr className="bg-card-2 border-t-2 border-line">
                      <td className="px-3 py-1 text-[13px] font-bold uppercase text-ink border-r border-line bg-card-2">TOTAL</td>
                      {options.showMobile && <td className="px-3 py-1 border-r border-line bg-card-2">&nbsp;</td>}
                      <td className="px-3 py-1 text-[13px] text-right font-mono font-bold text-ink border-r border-line bg-card-2">{fmt(Math.abs(totals.net))}</td>
                      {options.showTxnDate && <td className="px-3 py-1 border-r border-line bg-card-2">&nbsp;</td>}
                      {options.showDays && <td className="px-3 py-1 border-r border-line bg-card-2">&nbsp;</td>}
                      <td className="px-3 py-1 bg-card-2">&nbsp;</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="px-3 py-1 text-[13px] border-t border-line bg-card-2/40 flex items-center gap-3 shrink-0 italic text-ink-subtle">
                <span><kbd className="px-1 border border-line rounded bg-card">↑ ↓ ← →</kbd> cell</span>
                <span><kbd className="px-1 border border-line rounded bg-card">Enter</kbd> drill</span>
                <span><kbd className="px-1 border border-line rounded bg-card">Esc</kbd> filters</span>
                <span className="ml-auto not-italic text-red-600 font-semibold">
                  Overdue: ₹{fmt(totals.overdue)}
                </span>
              </div>
            </div>
          )}
        </>
      )}

      {/* ─── Options Dialog ────────────────────────────────────── */}
      {showOptionsDialog && (
        <div className="fixed top-[80px] left-4 z-30 w-[420px] max-w-[95vw]">
          <div className="bg-card border border-line rounded-md shadow-2xl w-full overflow-hidden flex flex-col">
            <div className="text-white text-[13px] font-bold uppercase tracking-wide px-2 py-1 border-b border-line bg-red-600/90 text-center shrink-0">
              Amount Payable
            </div>

            <div className="px-3 py-2 overflow-auto grid grid-cols-12 gap-x-2 gap-y-1 text-[13px] items-center">
              <label className="col-span-6 text-ink-subtle font-semibold">Report Date</label>
              <div className="col-span-6">
                <DatePickerCalendar
                  name="apAsOnDate"
                  value={draftAsOnDate}
                  onChange={(e) => setDraftAsOnDate(e.target.value)}
                />
              </div>

              <label className="col-span-9 text-ink-subtle font-semibold">Account to be shown by</label>
              <div className="col-span-3">
                <select
                  value={draftOptions.shownBy}
                  onChange={(e) => setOpt("shownBy", e.target.value as ShownBy)}
                  className="w-full px-1 py-0.5 border border-line bg-card rounded text-[13px] text-ink focus:ring-1 focus:ring-red-500/40 focus:border-red-500 focus:outline-none"
                >
                  <option value="name">Name</option>
                  <option value="code">Code</option>
                </select>
              </div>

              {(() => {
                type Row = {
                  key: "showZeroBalance" | "showOverdueOnly" | "showMobile" | "showTxnDate" | "showDays";
                  label: string;
                };
                const rows: Row[] = [
                  { key: "showZeroBalance", label: "Show Zero Balance Suppliers ?" },
                  { key: "showOverdueOnly", label: "Show Only Overdue ?" },
                  { key: "showMobile", label: "Show Mobile Number ?" },
                  { key: "showTxnDate", label: "Show Transaction Date Column ?" },
                  { key: "showDays", label: "Show Days Column ?" },
                ];
                return rows.map((r) => (
                  <React.Fragment key={r.key}>
                    <label className="col-span-9 font-semibold text-ink-subtle">{r.label}</label>
                    <div className="col-span-3">
                      <select
                        value={(draftOptions[r.key] as boolean) ? "Y" : "N"}
                        onChange={(e) => setOpt(r.key, (e.target.value === "Y") as any)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const tabbables = Array.from(
                              document.querySelectorAll<HTMLElement>(
                                'input:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]'
                              )
                            ).filter((el) => el.getAttribute("tabindex") !== "-1");
                            const idx = tabbables.indexOf(e.currentTarget);
                            if (idx >= 0 && tabbables[idx + 1]) tabbables[idx + 1].focus();
                          }
                        }}
                        className="w-[50px] px-1 py-0.5 border border-line bg-card rounded text-[13px] text-ink focus:ring-1 focus:ring-red-500/40 focus:border-red-500 focus:outline-none"
                      >
                        <option value="Y">Y</option>
                        <option value="N">N</option>
                      </select>
                    </div>
                  </React.Fragment>
                ));
              })()}
            </div>

            <div className="px-3 py-1.5 border-t border-line bg-card-2 flex items-center justify-between shrink-0 text-[13px]">
              <span className="text-ink-subtle italic">
                Press <b>F2</b> or click OK to load report · <b>Esc</b> to go back
              </span>
              <button
                onClick={commitOptions}
                className="px-3 py-0.5 text-[13px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded flex items-center gap-1"
              >
                <FaPlay className="text-[9px]" /> OK (F2)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AmountPayablePage;
