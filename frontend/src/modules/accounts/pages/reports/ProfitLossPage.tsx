import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  FaChartLine,
  FaSync,
  FaPrint,
  FaDownload,
  FaPlay,
} from "react-icons/fa";
import apiClient from "../../../../api/apiClient";
import DatePickerCalendar from "../../../../components/ui/DatePickerCalendar/DatePickerCalendar";
import { formatAmount } from "../../../../utils/pricingUtils";
import { useDetailCache } from "../../../../hooks/useDetailCache";
import { usePageShortcuts } from "../../../../hooks/usePageShortcuts";
import { useListCache } from "../../../../hooks/useListCache";
import { accountService, type AccountLedger } from "../../../../services/accountService";

// ─── Backend response shape ─────────────────────────────────────────
interface PLAccount {
  ledgerId: number;
  code: string;
  name: string;
  group: string;
  totalDebit: number;
  totalCredit: number;
  netAmount: number;
}
interface PLData {
  startDate: string | null;
  endDate: string | null;
  incomeAccounts: PLAccount[];
  expenseAccounts: PLAccount[];
  totalIncome: number;
  totalExpense: number;
  netProfit: number;
  isProfit: boolean;
}

// ─── Options (Busy filter parity — only the toggles that actually do something) ──
type Options = {
  showSecondLevelGroups: boolean;
  showZeroBalance: boolean;
  scaleFactor: 1 | 10 | 100 | 1000 | 10000 | 100000 | 10000000;
};

const OPTIONS_KEY = "sunsea:profit-loss:options:v1";

const isoDate = (d: Date) => d.toISOString().split("T")[0];
const today = new Date();
const fyStartYear = today.getMonth() < 3 ? today.getFullYear() - 1 : today.getFullYear();
const DEFAULT_START = isoDate(new Date(fyStartYear, 3, 1));
const DEFAULT_END = isoDate(today);

const DEFAULT_OPTIONS: Options = {
  showSecondLevelGroups: true,
  showZeroBalance: false,
  scaleFactor: 1,
};

const loadSavedOptions = (): Partial<Options> | null => {
  try {
    const raw = localStorage.getItem(OPTIONS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
};
const saveOptions = (opts: Options) => {
  try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(opts)); } catch { /* ignore */ }
};

const fmt = (n: number, scale = 1) => {
  const v = n / scale;
  if (scale === 1) return formatAmount(Math.abs(v));
  return Math.abs(v).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
};

const displayDate = (iso: string) => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}-${m}-${y}`;
};

// ─── Ledger → Trading vs P&L bucket rules ───────────────────────────
// Busy splits the P&L statement into two tiers:
//   • Trading A/c (top):  Opening Stock + Purchase + Direct Exp   →  Closing Stock + Sales + Direct Income
//                         balancing entry is Gross Profit (or Gross Loss on Cr).
//   • P&L A/c    (below): Indirect Exp  →  Gross Profit b/d + Indirect Income
//                         balancing entry is Nett Profit (or Nett Loss on Cr).
//
// Classification is done by the ledger's group name (case-insensitive
// substring match) so a fresh company with "Direct Expenses", "Purchase
// Accounts", etc. maps out of the box. Anything that doesn't match a
// Trading category falls through to Indirect — safe default.
const isSalesReturnAcct = (a: Pick<PLAccount, "code" | "name" | "group">) =>
  a.code === "SRT-001" || /sales.*return/i.test(a.name || "") || /sales.*return/i.test(a.group || "");
const isPurchaseReturnAcct = (a: Pick<PLAccount, "code" | "name" | "group">) =>
  a.code === "PRT-001" || /purchase.*return/i.test(a.name || "") || /purchase.*return/i.test(a.group || "");

const isTradingDrAcct = (a: Pick<PLAccount, "code" | "name" | "group">) =>
  isPurchaseReturnAcct(a) || /opening.*stock|stock.*opening|purchase|direct.*expens/i.test(a.group || "");
const isTradingCrAcct = (a: Pick<PLAccount, "code" | "name" | "group">) =>
  isSalesReturnAcct(a) || /closing.*stock|stock.*closing|(^|\W)sales?(\W|$)|direct.*incom/i.test(a.group || "");

// ─── Section groupings (Busy header labels) ─────────────────────────
// Sales Return nets under SALES and Purchase Return nets under PURCHASE,
// matching Tally/Busy Trading A/c conventions instead of showing negative
// Direct Income / Direct Expenses.
const canonSection = (a: Pick<PLAccount, "code" | "name" | "group">): string => {
  const s = a.group || "Other";
  if (isSalesReturnAcct(a)) return "SALES";
  if (isPurchaseReturnAcct(a)) return "PURCHASE";
  if (/opening.*stock|stock.*opening/i.test(s)) return "Opening Stock";
  if (/purchase/i.test(s)) return "PURCHASE";
  if (/direct.*expens/i.test(s)) return "DIRECT EXPENSES";
  if (/closing.*stock|stock.*closing/i.test(s)) return "Closing Stock";
  if (/direct.*incom/i.test(s)) return "DIRECT INCOME";
  if (/(^|\W)sales?(\W|$)/i.test(s)) return "SALES";
  return s;
};

const ProfitLossPage: React.FC = () => {
  // ─── Committed state ────────────────────────────────────────────
  const [startDate, setStartDate] = useState<string>(DEFAULT_START);
  const [endDate, setEndDate] = useState<string>(DEFAULT_END);
  const [options, setOptions] = useState<Options>(() => {
    const saved = loadSavedOptions();
    return saved ? { ...DEFAULT_OPTIONS, ...saved } : DEFAULT_OPTIONS;
  });
  useEffect(() => { saveOptions(options); }, [options]);

  // ─── Options dialog — persisted view (see BalanceSheetPage for docs).
  // Re-entering the page after a previous commit lands on the table, not
  // a fresh modal. Esc walks table → options → back-navigate. ────────
  const VIEW_KEY = "sunsea:profit-loss:view";
  const [showOptionsDialog, setShowOptionsDialog] = useState<boolean>(() => {
    try { return sessionStorage.getItem(VIEW_KEY) !== "table"; } catch { return true; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(VIEW_KEY, showOptionsDialog ? "options" : "table"); } catch { /* ignore */ }
  }, [showOptionsDialog]);
  const [draftStartDate, setDraftStartDate] = useState<string>(startDate);
  const [draftEndDate, setDraftEndDate] = useState<string>(endDate);
  const [draftOptions, setDraftOptions] = useState<Options>(options);
  const setOpt = <K extends keyof Options>(k: K, v: Options[K]) =>
    setDraftOptions((prev) => ({ ...prev, [k]: v }));

  useEffect(() => {
    if (!showOptionsDialog) return;
    setDraftStartDate(startDate);
    setDraftEndDate(endDate);
    setDraftOptions(options);
    requestAnimationFrame(() => {
      document.querySelector<HTMLInputElement>('input[name="plStartDate"]')?.focus();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showOptionsDialog]);

  // ─── Fetch — cached + socket-synced ─────────────────────────────
  const cacheKey = `accounts:profit-loss:${startDate}:${endDate}:${options.showZeroBalance}`;
  const fetcher = useCallback(
    async (signal: AbortSignal): Promise<PLData> => {
      const params = new URLSearchParams({
        startDate,
        endDate,
        showZeroBalance: String(options.showZeroBalance),
      });
      const res = await apiClient.get(`/accounts/profit-loss?${params.toString()}`, { signal });
      return res.data.data as PLData;
    },
    [startDate, endDate, options.showZeroBalance]
  );
  const { data, loading, refreshing, refresh } = useDetailCache<PLData>({
    cacheKey,
    socketModule: "voucher",
    fetcher,
  });
  usePageShortcuts({ onRefresh: refresh });

  // ─── Ledger list + drill helpers ────────────────────────────────
  const navigate = useNavigate();
  const ledgersFetcher = useCallback(async () => {
    const res = await accountService.fetchLedgers({ page: 1, limit: 1000 });
    const list = res.ledgers || [];
    return { data: list, total: list.length };
  }, []);
  const { data: ledgers } = useListCache<AccountLedger>({
    cacheKey: "accounts:ledgers:all",
    socketModule: "accountLedger",
    fetcher: ledgersFetcher,
  });
  const ledgerByCode = useMemo(() => {
    const m = new Map<string, AccountLedger>();
    for (const l of ledgers) if (l.code) m.set(l.code, l);
    return m;
  }, [ledgers]);
  const drillItem = useCallback((code: string) => {
    const l = ledgerByCode.get(code);
    if (!l) return;
    navigate(`/accounts/ledger-statement?fmt=std&mode=one&acc=${l.id}&from=${startDate}&to=${endDate}`);
  }, [navigate, ledgerByCode, startDate, endDate]);

  // ─── Commit / F2 / Esc ──────────────────────────────────────────
  const commitOptions = useCallback(() => {
    setStartDate(draftStartDate);
    setEndDate(draftEndDate);
    setOptions(draftOptions);
    setShowOptionsDialog(false);
  }, [draftStartDate, draftEndDate, draftOptions]);

  // Modal nav stack — Esc walks: table → options → navigate away.
  // Uses refs so the listener is registered once (no stale-closure race).
  const showOptionsDialogRef = useRef(showOptionsDialog);
  useEffect(() => { showOptionsDialogRef.current = showOptionsDialog; }, [showOptionsDialog]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2" && showOptionsDialogRef.current) {
        e.preventDefault();
        e.stopPropagation();
        commitOptions();
        return;
      }
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      // Options dialog open Esc → leave the page (one Esc past the modal exits).
      // Table view Esc → open the options dialog with current filters pre-loaded.
      if (showOptionsDialogRef.current) {
        navigate(-1);
      } else {
        setShowOptionsDialog(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [commitOptions, navigate]);

  // ─── Derived view — Trading + P&L buckets ───────────────────────
  type Bucket = { section: string; items: PLAccount[]; total: number };
  const view = useMemo(() => {
    if (!data) return null;
    const bucketBy = (items: PLAccount[], keyOf: (a: PLAccount) => string) => {
      const map: Record<string, PLAccount[]> = {};
      for (const a of items) {
        const k = keyOf(a);
        if (!map[k]) map[k] = [];
        map[k].push(a);
      }
      return Object.entries(map)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([section, list]) => ({
          section,
          items: list.sort((a, b) => (a.name || "").localeCompare(b.name || "")),
          total: list.reduce((s, i) => s + i.netAmount, 0),
        })) as Bucket[];
    };

    // Split expense/income into Trading vs Indirect (Sales Return -> SALES, Purchase Return -> PURCHASE)
    const tradingDrAccts = data.expenseAccounts.filter((a) => isTradingDrAcct(a));
    const indirectExpAccts = data.expenseAccounts.filter((a) => !isTradingDrAcct(a));
    const tradingCrAccts = data.incomeAccounts.filter((a) => isTradingCrAcct(a));
    const indirectIncAccts = data.incomeAccounts.filter((a) => !isTradingCrAcct(a));

    const tradingDrGroups = bucketBy(tradingDrAccts, canonSection);
    const tradingCrGroups = bucketBy(tradingCrAccts, canonSection);
    const indirectExpGroups = bucketBy(indirectExpAccts, (a) => (a.group || "INDIRECT EXP").toUpperCase());
    const indirectIncGroups = bucketBy(indirectIncAccts, (a) => (a.group || "INDIRECT INCOME").toUpperCase());

    const tradingDrTotal = tradingDrGroups.reduce((s, g) => s + g.total, 0);
    const tradingCrTotal = tradingCrGroups.reduce((s, g) => s + g.total, 0);
    const grossProfit = tradingCrTotal - tradingDrTotal; // Dr side balancing entry if > 0
    // If gross loss, Cr side gets the balancing entry instead.
    const tradingDrClosingTotal = tradingDrTotal + Math.max(grossProfit, 0);
    const tradingCrClosingTotal = tradingCrTotal + Math.max(-grossProfit, 0);

    const indirectExpTotal = indirectExpGroups.reduce((s, g) => s + g.total, 0);
    const indirectIncTotal = indirectIncGroups.reduce((s, g) => s + g.total, 0);
    // P&L side inputs: Cr side gets Gross Profit b/d (or "" if gross loss) +
    // Indirect Income; Dr side gets Indirect Exp + Nett Profit balancing.
    const grossProfitBd = Math.max(grossProfit, 0);
    const grossLossBd = Math.max(-grossProfit, 0);
    const pnlCrInput = grossProfitBd + indirectIncTotal;   // credits available
    const pnlDrInput = grossLossBd + indirectExpTotal;      // debits demanded
    const netProfit = pnlCrInput - pnlDrInput;              // Dr balancing if > 0 (profit)
    const pnlDrClosingTotal = pnlDrInput + Math.max(netProfit, 0);
    const pnlCrClosingTotal = pnlCrInput + Math.max(-netProfit, 0);

    return {
      tradingDrGroups,
      tradingCrGroups,
      grossProfit,       // > 0 → gross profit; < 0 → gross loss
      tradingDrClosingTotal,
      tradingCrClosingTotal,
      indirectExpGroups,
      indirectIncGroups,
      grossProfitBd,
      grossLossBd,
      netProfit,         // > 0 → net profit (dr side); < 0 → net loss (cr side)
      pnlDrClosingTotal,
      pnlCrClosingTotal,
    };
  }, [data]);

  // ─── Flat row nav (arrow keys + left/right toggle sides) ────────
  type Side = "L" | "R";
  const [nav, setNav] = useState<{ side: Side; idx: number }>({ side: "L", idx: -1 });
  const navRef = useRef(nav);
  useEffect(() => { navRef.current = nav; }, [nav]);

  // Per-side accordion: set of section names that are currently expanded.
  const [expandedGroups, setExpandedGroups] = useState<{ L: Set<string>; R: Set<string> }>({
    L: new Set(),
    R: new Set(),
  });
  const toggleGroup = useCallback((side: Side, name: string) => {
    setExpandedGroups(prev => {
      const s = new Set(prev[side]);
      if (s.has(name)) s.delete(name); else s.add(name);
      return { ...prev, [side]: s };
    });
  }, []);

  type FlatRow = { kind: "section" | "item" | "total" | "sub" | "blank"; name: string; balance: number; sign?: "dr" | "cr"; code?: string };
  const { leftRows, rightRows } = useMemo(() => {
    if (!view) return { leftRows: [] as FlatRow[], rightRows: [] as FlatRow[] };

    const L: FlatRow[] = [];
    const R: FlatRow[] = [];

    const padSides = () => {
      while (L.length < R.length) L.push({ kind: "blank", name: "", balance: 0 });
      while (R.length < L.length) R.push({ kind: "blank", name: "", balance: 0 });
    };

    const emitBucket = (arr: FlatRow[], groups: Bucket[], side: Side) => {
      for (const g of groups) {
        arr.push({ kind: "section", name: g.section, balance: g.total });
        if (options.showSecondLevelGroups && expandedGroups[side].has(g.section)) {
          for (const it of g.items) {
            arr.push({ kind: "item", name: it.name, balance: it.netAmount, code: it.code });
          }
        }
      }
    };

    // Trading tier — Dr side
    emitBucket(L, view.tradingDrGroups, "L");
    if (view.grossProfit > 0) L.push({ kind: "sub", name: "Gross Profit", balance: view.grossProfit });

    // Trading tier — Cr side
    emitBucket(R, view.tradingCrGroups, "R");
    if (view.grossProfit < 0) R.push({ kind: "sub", name: "Gross Loss", balance: -view.grossProfit });

    // Trading totals row on both sides (pad shorter side so Total aligns on the same row)
    padSides();
    L.push({ kind: "total", name: "Total", balance: view.tradingDrClosingTotal });
    R.push({ kind: "total", name: "Total", balance: view.tradingCrClosingTotal });

    // ── P&L tier ─────────────────────────────────────────────
    if (view.grossProfitBd > 0) R.push({ kind: "sub", name: "Gross Profit b/d", balance: view.grossProfitBd });
    if (view.grossLossBd > 0) L.push({ kind: "sub", name: "Gross Loss b/d", balance: view.grossLossBd });
    emitBucket(L, view.indirectExpGroups, "L");
    emitBucket(R, view.indirectIncGroups, "R");
    if (view.netProfit > 0) L.push({ kind: "sub", name: "Nett Profit", balance: view.netProfit });
    if (view.netProfit < 0) R.push({ kind: "sub", name: "Nett Loss", balance: -view.netProfit });

    // Final totals (pad shorter side so Total aligns on the same row)
    padSides();
    L.push({ kind: "total", name: "Total", balance: view.pnlDrClosingTotal });
    R.push({ kind: "total", name: "Total", balance: view.pnlCrClosingTotal });

    return { leftRows: L, rightRows: R };
  }, [view, options.showSecondLevelGroups, expandedGroups]);

  useEffect(() => {
    if (showOptionsDialog) return;
    if (nav.idx < 0 && (leftRows.length > 0 || rightRows.length > 0)) {
      setNav({ side: leftRows.length > 0 ? "L" : "R", idx: 0 });
    }
  }, [showOptionsDialog, leftRows.length, rightRows.length, nav.idx]);
  useEffect(() => {
    if (nav.idx < 0) return;
    const row = document.querySelector<HTMLElement>(`[data-pl-row="${nav.side}-${nav.idx}"]`);
    if (row) row.scrollIntoView({ block: "nearest" });
  }, [nav]);

  useEffect(() => {
    if (showOptionsDialog) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const cur = navRef.current;
      const sideRows = cur.side === "L" ? leftRows : rightRows;
      const maxIdx = sideRows.length - 1;
      if (e.key === "ArrowDown") { e.preventDefault(); setNav({ ...cur, idx: Math.min(cur.idx + 1, maxIdx) }); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setNav({ ...cur, idx: Math.max(cur.idx - 1, 0) }); }
      else if (e.key === "ArrowRight" && cur.side === "L") {
        e.preventDefault();
        setNav({ side: "R", idx: Math.min(cur.idx, rightRows.length - 1) });
      }
      else if (e.key === "ArrowLeft" && cur.side === "R") {
        e.preventDefault();
        setNav({ side: "L", idx: Math.min(cur.idx, leftRows.length - 1) });
      }
      else if (e.key === "Home") { e.preventDefault(); setNav({ ...cur, idx: 0 }); }
      else if (e.key === "End") { e.preventDefault(); setNav({ ...cur, idx: maxIdx }); }
      else if (e.key === "PageDown") { e.preventDefault(); setNav({ ...cur, idx: Math.min(cur.idx + 10, maxIdx) }); }
      else if (e.key === "PageUp") { e.preventDefault(); setNav({ ...cur, idx: Math.max(cur.idx - 10, 0) }); }
      else if (e.key === "Enter" && cur.idx >= 0) {
        e.preventDefault();
        const row = (cur.side === "L" ? leftRows : rightRows)[cur.idx];
        if (!row) return;
        if (row.kind === "section") toggleGroup(cur.side, row.name);
        else if (row.kind === "item" && row.code) drillItem(row.code);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showOptionsDialog, leftRows, rightRows, toggleGroup, drillItem]);

  // ─── Print / Export ─────────────────────────────────────────────
  const handlePrint = () => window.print();
  const csvCell = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const exportCSV = () => {
    if (!view) return;
    const lines: string[][] = [];
    lines.push([csvCell("Profit & Loss A/c")]);
    lines.push([csvCell("For the period ending"), csvCell(displayDate(endDate))]);
    lines.push([csvCell("From:"), csvCell(displayDate(startDate))]);
    lines.push([]);
    lines.push(["DEBIT (Rs.)", "Amount", "CREDIT (Rs.)", "Amount"].map(csvCell));

    // Bug A fix: build export rows with ALL items always included, independent of
    // expandedGroups UI state. Mirrors the emitBucket logic in leftRows/rightRows
    // useMemo but always emits item rows regardless of expand state.
    const buildExportRows = (groups: Bucket[]): FlatRow[] => {
      const rows: FlatRow[] = [];
      for (const g of groups) {
        rows.push({ kind: "section", name: g.section, balance: g.total });
        if (options.showSecondLevelGroups) {
          for (const it of g.items) {
            rows.push({ kind: "item", name: `  ${it.name}`, balance: it.netAmount, code: it.code });
          }
        }
      }
      return rows;
    };

    const expL: FlatRow[] = [];
    const expR: FlatRow[] = [];

    const padExp = () => {
      while (expL.length < expR.length) expL.push({ kind: "blank", name: "", balance: 0 });
      while (expR.length < expL.length) expR.push({ kind: "blank", name: "", balance: 0 });
    };

    // Trading tier
    for (const r of buildExportRows(view.tradingDrGroups)) expL.push(r);
    if (view.grossProfit > 0) expL.push({ kind: "sub", name: "Gross Profit", balance: view.grossProfit });
    for (const r of buildExportRows(view.tradingCrGroups)) expR.push(r);
    if (view.grossProfit < 0) expR.push({ kind: "sub", name: "Gross Loss", balance: -view.grossProfit });
    padExp();
    expL.push({ kind: "total", name: "Total", balance: view.tradingDrClosingTotal });
    expR.push({ kind: "total", name: "Total", balance: view.tradingCrClosingTotal });

    // P&L tier
    if (view.grossProfitBd > 0) expR.push({ kind: "sub", name: "Gross Profit b/d", balance: view.grossProfitBd });
    if (view.grossLossBd > 0) expL.push({ kind: "sub", name: "Gross Loss b/d", balance: view.grossLossBd });
    for (const r of buildExportRows(view.indirectExpGroups)) expL.push(r);
    for (const r of buildExportRows(view.indirectIncGroups)) expR.push(r);
    if (view.netProfit > 0) expL.push({ kind: "sub", name: "Nett Profit", balance: view.netProfit });
    if (view.netProfit < 0) expR.push({ kind: "sub", name: "Nett Loss", balance: -view.netProfit });
    padExp();
    expL.push({ kind: "total", name: "Total", balance: view.pnlDrClosingTotal });
    expR.push({ kind: "total", name: "Total", balance: view.pnlCrClosingTotal });

    const maxLen = Math.max(expL.length, expR.length);
    for (let i = 0; i < maxLen; i++) {
      const L = expL[i];
      const R = expR[i];
      lines.push([
        csvCell(L && L.kind !== "blank" ? L.name : ""),
        L && L.kind !== "blank" ? (L.balance / options.scaleFactor).toFixed(2) : "",
        csvCell(R && R.kind !== "blank" ? R.name : ""),
        R && R.kind !== "blank" ? (R.balance / options.scaleFactor).toFixed(2) : "",
      ]);
    }
    const csv = lines.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `profit-loss-${startDate}-to-${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ─── Render ─────────────────────────────────────────────────────
  // `data-escape-guarded` opts this page OUT of the global Esc→back
  // shortcut so our own Esc handler owns the local modal-stack nav.
  return (
    <div data-escape-guarded className="w-full flex-1 flex flex-col min-h-0 p-2 font-sans text-ink">
      {/* Top action bar — hidden while filter dialog is open. */}
      {!showOptionsDialog && (
      <div className="bg-card rounded border border-line px-3 py-1.5 mb-2 flex items-center gap-3">
        <h3 className="text-sm font-bold text-ink flex items-center gap-2 mr-2">
          <FaChartLine className="text-red-500 text-sm" /> Profit &amp; Loss A/c
        </h3>
        {view && (
          <span className="text-[13px] text-ink-muted">
            For the period ending <b className="text-ink">{displayDate(endDate)}</b>
            {options.scaleFactor > 1 && (
              <span className="ml-2 text-ink-subtle">· Scale × {options.scaleFactor.toLocaleString("en-IN")}</span>
            )}
          </span>
        )}
        {refreshing && (
          <span className="flex items-center gap-1 text-[13px] text-red-400">
            <FaSync className="animate-spin" /> Syncing…
          </span>
        )}
        <div className="flex items-center gap-1.5 ml-auto">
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

      {/* ─── T-Format Table (Busy-style) ────────────────────────── */}
      {!showOptionsDialog && (
        <>
          {!view && loading && (
            <div className="bg-card border border-line rounded p-12 text-center text-xs text-ink-subtle">
              Loading…
            </div>
          )}
          {!view && !loading && (
            <div className="bg-card border border-line rounded p-12 text-center text-xs text-ink-subtle">
              <FaChartLine className="text-red-500/40 text-3xl mx-auto mb-2" />
              No data for the selected period.
            </div>
          )}
          {view && (
            <div
              className="w-full flex-1 flex flex-col bg-card rounded-2xl shadow-sm border border-line overflow-hidden min-h-0"
            >
              {/* "For the period ending" strip */}
              <div className="px-3 py-1 border-b border-line text-[13px] text-ink-muted shrink-0">
                For the period ending <b className="text-ink">{displayDate(endDate)}</b>
              </div>

              <div className="overflow-auto flex-1 min-h-0">
                <table className="w-full text-left border-collapse table-fixed">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-head border-b-2 border-line">
                      <th className="px-3 py-1 text-[13px] font-bold uppercase text-blue-600 border-r border-line w-[38%] bg-head" style={{ letterSpacing: "0.15em" }}>D E B I T &nbsp;(Rs.)</th>
                      <th className="px-3 py-1 text-[13px] font-bold text-right text-ink border-r border-line w-[12%] bg-head">Amount ({options.scaleFactor === 1 ? "₹" : `₹ × ${options.scaleFactor}`})</th>
                      <th className="px-3 py-1 text-[13px] font-bold uppercase text-blue-600 border-r border-line w-[38%] bg-head" style={{ letterSpacing: "0.15em" }}>C R E D I T &nbsp;(Rs.)</th>
                      <th className="px-3 py-1 text-[13px] font-bold text-right text-ink w-[12%] bg-head">Amount ({options.scaleFactor === 1 ? "₹" : `₹ × ${options.scaleFactor}`})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const maxLen = Math.max(leftRows.length, rightRows.length);
                      const rows: React.ReactElement[] = [];
                      for (let i = 0; i < maxLen; i++) {
                        const L = leftRows[i];
                        const R = rightRows[i];
                        const lHl = nav.side === "L" && nav.idx === i;
                        const rHl = nav.side === "R" && nav.idx === i;

                        const rowClassL = (r?: FlatRow) => {
                          if (!r) return "text-ink-muted";
                          if (r.kind === "section") return "font-bold uppercase text-ink";
                          if (r.kind === "total") return "font-bold uppercase text-ink bg-card-2";
                          if (r.kind === "sub") return "font-bold text-emerald-600";
                          return "pl-6 text-ink-muted";
                        };
                        const amtClassL = (r?: FlatRow) => {
                          if (!r) return "text-ink-muted";
                          if (r.kind === "section") return "font-bold text-ink";
                          if (r.kind === "total") return "font-bold text-ink bg-card-2";
                          if (r.kind === "sub") return "font-bold text-emerald-600";
                          return "text-ink-muted";
                        };
                        const rowClassR = rowClassL;
                        const amtClassR = amtClassL;

                        // Click: section → expand/collapse; item → drill into ledger.
                        const canInteract = (r?: FlatRow) => r && (r.kind === "section" || (r.kind === "item" && !!r.code));
                        const onLClick = () => {
                          setNav({ side: "L", idx: i });
                          if (!L) return;
                          if (L.kind === "section") toggleGroup("L", L.name);
                          else if (L.kind === "item" && L.code) drillItem(L.code);
                        };
                        const onLDbl = onLClick;
                        const onRClick = () => {
                          setNav({ side: "R", idx: i });
                          if (!R) return;
                          if (R.kind === "section") toggleGroup("R", R.name);
                          else if (R.kind === "item" && R.code) drillItem(R.code);
                        };
                        const onRDbl = onRClick;
                        const lCursor = canInteract(L) ? "cursor-pointer" : "";
                        const rCursor = canInteract(R) ? "cursor-pointer" : "";

                        rows.push(
                          <tr key={`plrow-${i}`} className="border-b border-line-soft/60 hover:bg-card-2/40">
                            {/* LEFT (Debit) */}
                            {L ? (
                              <>
                                <td
                                  data-pl-row={`L-${i}`}
                                  onClick={onLClick}
                                  onDoubleClick={onLDbl}
                                  title={L.kind === "section" ? (expandedGroups.L.has(L.name) ? "Click to collapse" : "Click to expand") : canInteract(L) ? "Click to drill into ledger" : undefined}
                                  className={`px-3 py-0.5 text-[13px] border-r border-line-soft/50 ${lCursor} ${rowClassL(L)} ${lHl ? "bg-black text-white" : ""}`}
                                >
                                  {L.kind === "section" && options.showSecondLevelGroups ? (
                                    <span className="flex items-center gap-1.5">
                                      <span className="text-[9px] opacity-60">{expandedGroups.L.has(L.name) ? "▼" : "▶"}</span>
                                      {L.name}
                                    </span>
                                  ) : (L.name || "\u00A0")}
                                </td>
                                <td
                                  onClick={onLClick}
                                  onDoubleClick={onLDbl}
                                  className={`px-3 py-0.5 text-[13px] text-right font-mono border-r border-line-soft/50 ${lCursor} ${amtClassL(L)} ${lHl ? "bg-black text-white" : ""}`}
                                >
                                  {L.balance !== 0 && `${L.balance < 0 ? "-" : ""}${fmt(Math.abs(L.balance), options.scaleFactor)}`}
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                                <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                              </>
                            )}
                            {/* RIGHT (Credit) */}
                            {R ? (
                              <>
                                <td
                                  data-pl-row={`R-${i}`}
                                  onClick={onRClick}
                                  onDoubleClick={onRDbl}
                                  title={R.kind === "section" ? (expandedGroups.R.has(R.name) ? "Click to collapse" : "Click to expand") : canInteract(R) ? "Click to drill into ledger" : undefined}
                                  className={`px-3 py-0.5 text-[13px] border-r border-line-soft/50 ${rCursor} ${rowClassR(R)} ${rHl ? "bg-black text-white" : ""}`}
                                >
                                  {R.kind === "section" && options.showSecondLevelGroups ? (
                                    <span className="flex items-center gap-1.5">
                                      <span className="text-[9px] opacity-60">{expandedGroups.R.has(R.name) ? "▼" : "▶"}</span>
                                      {R.name}
                                    </span>
                                  ) : (R.name || "\u00A0")}
                                </td>
                                <td
                                  onClick={onRClick}
                                  onDoubleClick={onRDbl}
                                  className={`px-3 py-0.5 text-[13px] text-right font-mono ${rCursor} ${amtClassR(R)} ${rHl ? "bg-black text-white" : ""}`}
                                >
                                  {R.balance !== 0 && `${R.balance < 0 ? "-" : ""}${fmt(Math.abs(R.balance), options.scaleFactor)}`}
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="px-3 py-0.5">&nbsp;</td>
                                <td className="px-3 py-0.5">&nbsp;</td>
                              </>
                            )}
                          </tr>
                        );
                      }
                      // Filler rows so the grid always looks full.
                      const need = Math.max(0, 25 - maxLen);
                      for (let i = 0; i < need; i++) {
                        rows.push(
                          <tr key={`plempty-${i}`} className="border-b border-line-soft/60">
                            <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                            <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                            <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                            <td className="px-3 py-0.5">&nbsp;</td>
                          </tr>
                        );
                      }
                      return rows;
                    })()}
                  </tbody>
                </table>
              </div>

              {/* Footer strip */}
              <div className="px-3 py-1 text-[13px] text-ink-subtle italic border-t border-line bg-card-2/40 flex items-center gap-3 shrink-0">
                <span><kbd className="px-1 border border-line rounded bg-card">↑ ↓ ← →</kbd> nav</span>
                <span><kbd className="px-1 border border-line rounded bg-card">Enter</kbd> expand / drill into ledger</span>
                <span><kbd className="px-1 border border-line rounded bg-card">Home / End</kbd> jump</span>
                <span><kbd className="px-1 border border-line rounded bg-card">Esc</kbd> filters</span>
                <span className="ml-auto">
                  {view.netProfit >= 0 ? (
                    <span className="text-emerald-600 font-semibold">Nett Profit: ₹{fmt(Math.abs(view.netProfit), options.scaleFactor)}</span>
                  ) : (
                    <span className="text-red-600 font-semibold">Nett Loss: ₹{fmt(Math.abs(view.netProfit), options.scaleFactor)}</span>
                  )}
                </span>
              </div>
            </div>
          )}
        </>
      )}

      {/* ─── Options Dialog (Busy-style) ────────────────────────── */}
      {showOptionsDialog && (
        <div className="fixed top-[80px] left-4 z-30 w-[420px] max-w-[95vw]">
          <div className="bg-card border border-line rounded-md shadow-2xl w-full overflow-hidden flex flex-col">
            <div className="text-white text-[13px] font-bold uppercase tracking-wide flex items-center justify-between px-2 py-1 border-b border-line bg-red-600/90 shrink-0">
              <span className="flex-1 text-center">Profit &amp; Loss A/c</span>
            </div>

            <div className="px-3 py-2 overflow-auto grid grid-cols-12 gap-x-2 gap-y-1 text-[13px] items-center">
              <label className="col-span-6 text-ink-subtle font-semibold">Starting Date</label>
              <div className="col-span-6">
                <DatePickerCalendar
                  name="plStartDate"
                  value={draftStartDate}
                  onChange={(e) => setDraftStartDate(e.target.value)}
                />
              </div>

              <label className="col-span-6 text-ink-subtle font-semibold">Ending Date</label>
              <div className="col-span-6">
                <DatePickerCalendar
                  name="plEndDate"
                  value={draftEndDate}
                  onChange={(e) => setDraftEndDate(e.target.value)}
                />
              </div>

              {(() => {
                type Row = { key: keyof Options; label: string };
                const rows: Row[] = [
                  { key: "showSecondLevelGroups", label: "Show Second Level Group Details" },
                  { key: "showZeroBalance", label: "Show Zero Balance Masters During Drill Down" },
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

              <label className="col-span-6 text-ink-subtle font-semibold">Specify Scale Factor</label>
              <div className="col-span-6">
                <select
                  value={String(draftOptions.scaleFactor)}
                  onChange={(e) => setOpt("scaleFactor", Number(e.target.value) as Options["scaleFactor"])}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitOptions();
                    }
                  }}
                  className="w-[110px] px-1 py-0.5 border border-line bg-card rounded text-[13px] text-ink focus:ring-1 focus:ring-red-500/40 focus:border-red-500 focus:outline-none"
                >
                  <option value="1">1</option>
                  <option value="10">10</option>
                  <option value="100">100</option>
                  <option value="1000">1,000</option>
                  <option value="10000">10,000</option>
                  <option value="100000">1 Lakh</option>
                  <option value="10000000">1 Crore</option>
                </select>
              </div>
            </div>

            <div className="px-3 py-1.5 border-t border-line bg-card-2 flex items-center justify-between shrink-0 text-[13px]">
              <span className="text-ink-subtle italic">
                Press <b>F2</b> or click OK to load report · <b>Esc</b> to go back
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={commitOptions}
                  className="px-3 py-0.5 text-[13px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded flex items-center gap-1"
                >
                  <FaPlay className="text-[9px]" /> OK (F2)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProfitLossPage;
