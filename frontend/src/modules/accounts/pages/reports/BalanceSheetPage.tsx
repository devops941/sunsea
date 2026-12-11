import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  FaBalanceScale,
  FaSync,
  FaPrint,
  FaDownload,
  FaPlay,
} from "react-icons/fa";
import apiClient from "../../../../api/apiClient";
import { useDetailCache } from "../../../../hooks/useDetailCache";
import { usePageShortcuts } from "../../../../hooks/usePageShortcuts";
import DatePickerCalendar from "../../../../components/ui/DatePickerCalendar/DatePickerCalendar";
import { formatAmount } from "../../../../utils/pricingUtils";

// ─── Types (backend response shape) ──────────────────────────────────
interface BSItem {
  ledgerId?: number;
  code: string;
  name: string;
  primaryGroup?: string;
  group: string;
  balance: number;
}

interface BalanceSheetData {
  assets: BSItem[];
  liabilities: BSItem[];
  equity: BSItem[];
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
  netProfit?: number;
  isBalanced: boolean;
}

// ─── Options (Busy filter parity) ────────────────────────────────────
type Options = {
  showSecondLevelGroups: boolean;    // Show Second Level Group Details
  groupsAndAmountsInColumns: boolean;// Show Groups and Amounts in separate columns
  showZeroBalance: boolean;          // Show Zero Balance Masters During Drill Down
  skipPnlForPeriod: boolean;         // Skip 'P/L for the period' ?
  showLossUnderLiabilities: boolean; // Tally F12: show net loss under Liabilities (deduct from Capital)
};

const OPTIONS_KEY = "sunsea:balance-sheet:options:v1";

const isoDate = (d: Date) => d.toISOString().split("T")[0];
const today = new Date();
const fyStartYear = today.getMonth() < 3 ? today.getFullYear() - 1 : today.getFullYear();
const DEFAULT_START = isoDate(new Date(fyStartYear, 3, 1));
const DEFAULT_END = isoDate(today);

const DEFAULT_OPTIONS: Options = {
  showSecondLevelGroups: true,
  groupsAndAmountsInColumns: true,
  showZeroBalance: false,
  skipPnlForPeriod: false,
  showLossUnderLiabilities: false,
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

const fmt = (n: number) => formatAmount(Math.abs(n));

const displayDate = (iso: string) => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}-${m}-${y}`;
};

// Keyboard field navigation for the Busy-style dialogs. On a focused <select>
// the ↑/↓ arrows change the value, so field-to-field movement uses Enter (next)
// and Backspace (previous) — Backspace has no default action on a <select>, so
// it's free to repurpose for reverse navigation. Mirrors the ↑/↓ reverse/forward
// nav the date inputs already have.
function focusDialogSibling(el: HTMLElement, dir: 1 | -1) {
  const tabbables = Array.from(
    document.querySelectorAll<HTMLElement>(
      'input:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]'
    )
  ).filter((t) => t.getAttribute("tabindex") !== "-1");
  const idx = tabbables.indexOf(el);
  if (idx < 0) return;
  const target = tabbables[idx + dir];
  if (target) {
    target.focus();
    if (target instanceof HTMLInputElement) target.select?.();
  }
}

interface SubGroupSection {
  group: string;
  total: number;
}
interface PrimaryGroupSection {
  primaryGroup: string;
  total: number;
  subGroups: SubGroupSection[];
}

const PRIMARY_ORDER_LEFT = ["Capital Account", "Loans (Liability)", "Current Liabilities"];
const PRIMARY_ORDER_RIGHT = ["Fixed Assets", "Investments", "Current Assets"];
const SUB_ORDER_LEFT = ["Capital A/c", "Reserves & Surplus", "Duties & Taxes", "Provisions", "Sundry Creditors"];
const SUB_ORDER_RIGHT = ["Bank Accounts", "Cash-in-hand", "Stock-in-hand", "Sundry Debtors", "Loans & Advances", "Duties & Taxes (Input)"];

const classifyClientSide = (
  it: BSItem,
  side: "ASSET" | "LIABILITY" | "EQUITY"
): { primaryGroup: string; group: string } => {
  const g = (it.group || "Others").trim();
  const lower = g.toLowerCase();
  if (it.primaryGroup) {
    if (lower === "sales representatives" || lower === "sales rep settlements") {
      return { primaryGroup: "Current Assets", group: "Cash-in-hand" };
    }
    return { primaryGroup: it.primaryGroup, group: g };
  }
  if (side === "EQUITY") {
    if (lower.includes("reserve") || lower.includes("surplus") || lower.includes("retained")) {
      return { primaryGroup: "Capital Account", group: "Reserves & Surplus" };
    }
    return {
      primaryGroup: "Capital Account",
      group: lower === "equity" || lower === "opening balance equity" ? "Capital A/c" : g,
    };
  }
  if (side === "LIABILITY") {
    if (it.code === "CRED-001" || lower.includes("creditor")) {
      return { primaryGroup: "Current Liabilities", group: "Sundry Creditors" };
    }
    if (lower.includes("provision")) {
      return { primaryGroup: "Current Liabilities", group: "Provisions" };
    }
    if (lower.includes("tax") || lower.includes("duties") || lower.includes("gst")) {
      return { primaryGroup: "Current Liabilities", group: "Duties & Taxes" };
    }
    if (lower.includes("loan") || lower.includes("borrow") || lower.includes("overdraft")) {
      return { primaryGroup: "Loans (Liability)", group: g };
    }
    return { primaryGroup: "Current Liabilities", group: g };
  }
  if (it.code === "DEBT-001" || lower.includes("debtor")) {
    return { primaryGroup: "Current Assets", group: "Sundry Debtors" };
  }
  if (lower.includes("bank")) {
    return { primaryGroup: "Current Assets", group: "Bank Accounts" };
  }
  if (
    lower === "cash in hand" ||
    lower === "cash-in-hand" ||
    lower === "sales representatives" ||
    lower === "sales rep settlements"
  ) {
    return { primaryGroup: "Current Assets", group: "Cash-in-hand" };
  }
  if (lower.includes("stock") || lower.includes("inventory")) {
    return { primaryGroup: "Current Assets", group: "Stock-in-hand" };
  }
  if (lower.includes("tax") || lower.includes("duties") || lower.includes("gst")) {
    return { primaryGroup: "Current Assets", group: "Duties & Taxes (Input)" };
  }
  if (lower.includes("fixed") || lower.includes("machin") || lower.includes("furniture") || lower.includes("vehicle")) {
    return { primaryGroup: "Fixed Assets", group: g };
  }
  if (lower.includes("invest")) {
    return { primaryGroup: "Investments", group: g };
  }
  // Loans & Advances AFTER fixed/investments (stronger keywords win).
  if (lower.includes("advance") || lower.includes("loans & advances") || lower.includes("loan")) {
    return { primaryGroup: "Current Assets", group: "Loans & Advances" };
  }
  return { primaryGroup: "Current Assets", group: g };
};

const buildHierarchy = (
  tagged: Array<{ item: BSItem; side: "ASSET" | "LIABILITY" | "EQUITY" }>,
  primaryOrder: string[],
  subOrder: string[]
): PrimaryGroupSection[] => {
  const pMap = new Map<string, Map<string, number>>();
  for (const { item, side } of tagged) {
    const { primaryGroup, group } = classifyClientSide(item, side);
    if (!pMap.has(primaryGroup)) pMap.set(primaryGroup, new Map());
    const sMap = pMap.get(primaryGroup)!;
    sMap.set(group, (sMap.get(group) || 0) + item.balance);
  }

  const orderCmp = (order: string[]) => (a: string, b: string) => {
    const ia = order.findIndex((x) => x.toLowerCase() === a.toLowerCase());
    const ib = order.findIndex((x) => x.toLowerCase() === b.toLowerCase());
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  };

  return Array.from(pMap.entries())
    .sort(([a], [b]) => orderCmp(primaryOrder)(a, b))
    .map(([primaryGroup, sMap]) => {
      const subGroups = Array.from(sMap.entries())
        .sort(([a], [b]) => orderCmp(subOrder)(a, b))
        .map(([group, total]) => ({ group, total }));
      const total = subGroups.reduce((s, sg) => s + sg.total, 0);
      return { primaryGroup, total, subGroups };
    });
};

const BalanceSheetPage: React.FC = () => {
  // ─── Committed state (drives the fetch + table render) ──────────────
  const [startDate, setStartDate] = useState<string>(DEFAULT_START);
  const [endDate, setEndDate] = useState<string>(DEFAULT_END);
  const [options, setOptions] = useState<Options>(() => {
    const saved = loadSavedOptions();
    return saved ? { ...DEFAULT_OPTIONS, ...saved } : DEFAULT_OPTIONS;
  });
  // Persist on every change so next open starts with the last-picked values.
  useEffect(() => { saveOptions(options); }, [options]);

  // ─── Options dialog — treated as a "page" in a mini nav stack.
  // On first visit the dialog opens. Once the operator commits it, the
  // fact is persisted to sessionStorage so re-entering the page from
  // elsewhere (via Ledger drill-back etc.) lands directly on the table,
  // not on a fresh modal. Esc from the table re-opens the dialog; Esc
  // from the dialog (when we have data to show) closes it back to the
  // table; Esc from the dialog on a fresh visit navigates back. ──────
  const VIEW_KEY = "sunsea:balance-sheet:view";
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

  // Focus first field (Starting Date) whenever the dialog opens.
  useEffect(() => {
    if (!showOptionsDialog) return;
    setDraftStartDate(startDate);
    setDraftEndDate(endDate);
    setDraftOptions(options);
    requestAnimationFrame(() => {
      document.querySelector<HTMLInputElement>('input[name="bsStartDate"]')?.focus();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showOptionsDialog]);

  // ─── Fetch — cached + socket-synced ─────────────────────────────────
  const groupByCategoryParam = options.groupsAndAmountsInColumns || options.showSecondLevelGroups;
  const cacheKey = `accounts:balance-sheet:${endDate}:${options.showZeroBalance}:${groupByCategoryParam}`;

  const fetcher = useCallback(
    async (signal: AbortSignal): Promise<BalanceSheetData> => {
      const params = new URLSearchParams({
        asOnDate: endDate,
        showZeroBalance: String(options.showZeroBalance),
        groupByCategory: String(groupByCategoryParam),
      });
      const res = await apiClient.get(`/accounts/balance-sheet?${params.toString()}`, { signal });
      return res.data.data as BalanceSheetData;
    },
    [endDate, options.showZeroBalance, groupByCategoryParam]
  );

  const { data, loading, refreshing, refresh } = useDetailCache<BalanceSheetData>({
    cacheKey,
    socketModule: "voucher",
    fetcher,
  });

  // F5 = refresh (centralised via usePageShortcuts).
  usePageShortcuts({ onRefresh: refresh });

  const navigate = useNavigate();

  // Open dedicated table page for the selected group (or P&L report for Profit & Loss)
  const openGroupPage = useCallback(
    (groupName: string, scope: "primary" | "sub", isPnl: boolean) => {
      if (isPnl) {
        navigate("/accounts/profit-loss");
        return;
      }
      const params = new URLSearchParams({
        group: groupName,
        scope,
        from: startDate,
        to: endDate,
        showZero: options.showZeroBalance ? "Y" : "N",
      });
      navigate(`/accounts/balance-sheet/group?${params.toString()}`);
    },
    [navigate, startDate, endDate, options.showZeroBalance]
  );

  // ─── Commit / Apply (F2) ────────────────────────────────────────────
  const commitOptions = useCallback(() => {
    setStartDate(draftStartDate);
    setEndDate(draftEndDate);
    setOptions(draftOptions);
    setShowOptionsDialog(false);
  }, [draftStartDate, draftEndDate, draftOptions]);

  // Modal nav stack — Esc walks back one "page":
  //   table   → Esc → open options dialog
  //   options → Esc → navigate away (leave the page)
  //
  // Uses REFS for the state read inside the keydown listener so we can
  // register the effect ONCE (not every render) — a stale-closure race
  // was previously letting the wrong branch fire and popping the user
  // out of the page instead of re-opening the modal. Also stops the
  // event so no other listener (or browser default) can swallow it.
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
      // Options dialog open → Esc leaves the page (walk history back).
      // Table view Esc → re-open the options dialog with current filters pre-loaded
      // (draft state is synced from committed state in the dialog-open effect).
      if (showOptionsDialogRef.current) {
        navigate(-1);
      } else {
        setShowOptionsDialog(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // commitOptions/navigate are stable; refs handle the reactive state.
  }, [commitOptions, navigate]);

  // ─── Derived Busy-style 2-level T-format view ─────────────────────────
  const view = useMemo(() => {
    if (!data) return null;

    const isPnlItem = (it: BSItem) =>
      it.code === "NET-PNL" || /profit.*loss|net profit|net loss/i.test(it.name || "");

    const equityNonPnl = data.equity.filter((it) => !isPnlItem(it));
    const pnlItems = options.skipPnlForPeriod ? [] : data.equity.filter(isPnlItem);
    const netPnlBalance = options.skipPnlForPeriod
      ? 0
      : pnlItems.length > 0
        ? pnlItems.reduce((s, i) => s + i.balance, 0)
        : Number(data.netProfit || 0);

    const leftSections = buildHierarchy(
      [
        ...equityNonPnl.map((item) => ({ item, side: "EQUITY" as const })),
        ...data.liabilities.map((item) => ({ item, side: "LIABILITY" as const })),
      ],
      PRIMARY_ORDER_LEFT,
      SUB_ORDER_LEFT
    );

    const rightSections = buildHierarchy(
      data.assets.map((item) => ({ item, side: "ASSET" as const })),
      PRIMARY_ORDER_RIGHT,
      SUB_ORDER_RIGHT
    );

    // Tally "Show loss also under Liabilities" (F12): when ON, the net P&L
    // (profit OR loss) sits on the Liabilities side — profit adds to, loss
    // deducts from Capital — and nothing is placed on the Assets side. When OFF
    // (default), it follows Tally's default: profit on Liabilities, loss on Assets.
    const showLossLeft = options.showLossUnderLiabilities;
    const profitForPeriod = showLossLeft
      ? netPnlBalance
      : (netPnlBalance > 0.005 ? netPnlBalance : 0);
    const lossAdjusted = showLossLeft
      ? 0
      : (netPnlBalance < -0.005 ? Math.abs(netPnlBalance) : 0);

    const leftTotal = leftSections.reduce((s, g) => s + g.total, 0) + profitForPeriod;
    const rightTotal = rightSections.reduce((s, g) => s + g.total, 0) + lossAdjusted;

    return {
      leftSections,
      rightSections,
      profitForPeriod,
      lossAdjusted,
      leftTotal,
      rightTotal,
      isBalanced: Math.abs(leftTotal - rightTotal) < 0.01,
    };
  }, [data, options.skipPnlForPeriod, options.showLossUnderLiabilities]);

  // ─── Row navigation — column-aware ─────────────────────────────────
  // Down/Up walks WITHIN the current side; Left/Right jumps between the
  // LIABILITIES and ASSETS columns (matching Busy's T-format flow).
  type Side = "L" | "R";
  const [nav, setNav] = useState<{ side: Side; idx: number }>({ side: "L", idx: -1 });
  const navRef = useRef(nav);
  useEffect(() => { navRef.current = nav; }, [nav]);

  type FlatRow = {
    kind: "pnl" | "primary" | "sub" | "spacer";
    name: string;
    balance: number;
    pct: number | null;
    scope?: "primary" | "sub";
    isPnl?: boolean;
    isLoss?: boolean;
  };

  const { leftRows, rightRows } = useMemo(() => {
    if (!view) return { leftRows: [] as FlatRow[], rightRows: [] as FlatRow[] };

    const pctOf = (amt: number, total: number): number | null => {
      if (Math.abs(total) < 0.01) return null;
      return (amt / total) * 100;
    };

    const buildRows = (
      sections: PrimaryGroupSection[],
      sideTotal: number,
      pnlRow: FlatRow | null
    ): FlatRow[] => {
      const out: FlatRow[] = [];
      if (pnlRow) {
        out.push(pnlRow);
        out.push({ kind: "spacer", name: "", balance: 0, pct: null });
      }
      sections.forEach((sec, idx) => {
        out.push({
          kind: "primary",
          name: sec.primaryGroup,
          balance: sec.total,
          pct: pctOf(sec.total, sideTotal),
          scope: "primary",
        });
        if (options.showSecondLevelGroups) {
          sec.subGroups.forEach((sub) => {
            out.push({
              kind: "sub",
              name: sub.group,
              balance: sub.total,
              pct: pctOf(sub.total, sideTotal),
              scope: "sub",
            });
          });
        }
        if (idx < sections.length - 1) {
          out.push({ kind: "spacer", name: "", balance: 0, pct: null });
        }
      });
      return out;
    };

    const leftPnl: FlatRow | null =
      options.skipPnlForPeriod || Math.abs(view.profitForPeriod) < 0.005
        ? null
        : {
            kind: "pnl",
            name: "Profit & Loss A/c",
            balance: view.profitForPeriod,
            pct: null,
            isPnl: true,
            isLoss: view.profitForPeriod < -0.005,
          };
    const rightPnl: FlatRow | null =
      options.skipPnlForPeriod || Math.abs(view.lossAdjusted) < 0.005
        ? null
        : {
            kind: "pnl",
            name: "Profit & Loss A/c",
            balance: view.lossAdjusted,
            pct: null,
            isPnl: true,
            isLoss: view.lossAdjusted > 0,
          };

    return {
      leftRows: buildRows(view.leftSections, view.leftTotal, leftPnl),
      rightRows: buildRows(view.rightSections, view.rightTotal, rightPnl),
    };
  }, [view, options.showSecondLevelGroups, options.skipPnlForPeriod, options.showLossUnderLiabilities]);

  // Auto-select first row when table becomes visible.
  useEffect(() => {
    if (showOptionsDialog) return;
    if (nav.idx < 0 && (leftRows.length > 0 || rightRows.length > 0)) {
      setNav({ side: leftRows.length > 0 ? "L" : "R", idx: 0 });
    }
  }, [showOptionsDialog, leftRows.length, rightRows.length, nav.idx]);
  // Scroll highlighted row into view (min-scroll pattern, same as ledger).
  useEffect(() => {
    if (nav.idx < 0) return;
    const row = document.querySelector<HTMLElement>(`[data-bs-row="${nav.side}-${nav.idx}"]`);
    if (row) row.scrollIntoView({ block: "nearest" });
  }, [nav]);

  // Table arrow-key handler — only active while the dialog is closed.
  useEffect(() => {
    if (showOptionsDialog) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const cur = navRef.current;
      const sideRows = cur.side === "L" ? leftRows : rightRows;
      const maxIdx = sideRows.length - 1;
      const nextInteractive = (rows: FlatRow[], start: number, dir: 1 | -1): number => {
        let i = start;
        while (i >= 0 && i < rows.length) {
          if (rows[i].kind !== "spacer") return i;
          i += dir;
        }
        return cur.idx;
      };
      const firstInteractive = (rows: FlatRow[]) => rows.findIndex((r) => r.kind !== "spacer");
      const lastInteractive = (rows: FlatRow[]) => {
        for (let i = rows.length - 1; i >= 0; i--) if (rows[i].kind !== "spacer") return i;
        return -1;
      };

      if (e.key === "ArrowDown") { e.preventDefault(); setNav({ ...cur, idx: nextInteractive(sideRows, Math.min(cur.idx + 1, maxIdx), 1) }); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setNav({ ...cur, idx: nextInteractive(sideRows, Math.max(cur.idx - 1, 0), -1) }); }
      else if (e.key === "ArrowRight" && cur.side === "L") {
        e.preventDefault();
        const target = Math.min(cur.idx, rightRows.length - 1);
        const valid = rightRows[target]?.kind !== "spacer" ? target : nextInteractive(rightRows, target, 1);
        setNav({ side: "R", idx: valid });
      }
      else if (e.key === "ArrowLeft" && cur.side === "R") {
        e.preventDefault();
        const target = Math.min(cur.idx, leftRows.length - 1);
        const valid = leftRows[target]?.kind !== "spacer" ? target : nextInteractive(leftRows, target, 1);
        setNav({ side: "L", idx: valid });
      }
      else if (e.key === "Home") { e.preventDefault(); setNav({ ...cur, idx: Math.max(0, firstInteractive(sideRows)) }); }
      else if (e.key === "End") { e.preventDefault(); setNav({ ...cur, idx: Math.max(0, lastInteractive(sideRows)) }); }
      else if (e.key === "PageDown") { e.preventDefault(); setNav({ ...cur, idx: nextInteractive(sideRows, Math.min(cur.idx + 10, maxIdx), 1) }); }
      else if (e.key === "PageUp") { e.preventDefault(); setNav({ ...cur, idx: nextInteractive(sideRows, Math.max(cur.idx - 10, 0), -1) }); }
      else if (e.key === "Enter" && cur.idx >= 0) {
        e.preventDefault();
        const row = (cur.side === "L" ? leftRows : rightRows)[cur.idx];
        if (!row || row.kind === "spacer") return;
        openGroupPage(row.name, row.scope || "sub", !!row.isPnl);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showOptionsDialog, leftRows, rightRows, openGroupPage]);

  // ─── Export / Print ─────────────────────────────────────────────────
  const handlePrint = () => window.print();
  const csvCell = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const exportCSV = () => {
    if (!view) return;
    const lines: string[][] = [];
    lines.push([csvCell("Balance Sheet")]);
    lines.push([csvCell("At the end of:"), csvCell(displayDate(endDate))]);
    lines.push([]);
    lines.push(["LIABILITIES", "Amount", "%", "ASSETS", "Amount", "%"].map(csvCell));
    const maxRows = Math.max(leftRows.length, rightRows.length);
    for (let i = 0; i < maxRows; i++) {
      const l = leftRows[i];
      const r = rightRows[i];
      const lLabel = l && l.kind !== "spacer" ? (l.kind === "sub" ? `  ${l.name}` : l.name) : "";
      const rLabel = r && r.kind !== "spacer" ? (r.kind === "sub" ? `  ${r.name}` : r.name) : "";
      lines.push([
        csvCell(lLabel),
        l && l.kind !== "spacer" ? l.balance.toFixed(2) : "",
        l?.pct != null ? `${l.pct.toFixed(2)}%` : "",
        csvCell(rLabel),
        r && r.kind !== "spacer" ? r.balance.toFixed(2) : "",
        r?.pct != null ? `${r.pct.toFixed(2)}%` : "",
      ]);
    }
    lines.push([]);
    lines.push([
      csvCell("Total"),
      view.leftTotal.toFixed(2),
      "100.00%",
      csvCell("Total"),
      view.rightTotal.toFixed(2),
      "100.00%",
    ]);
    const csv = lines.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `balance-sheet-${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ─── Render ─────────────────────────────────────────────────────────
  // `data-escape-guarded` opts this page OUT of the global Esc→back
  // shortcut (see useGlobalShortcuts.ts) so our own Esc handler above
  // can walk the local modal stack (table ↔ options) instead of the
  // browser navigating away.
  return (
    <div data-escape-guarded className="w-full flex-1 flex flex-col min-h-0 p-2 font-sans text-ink">
      {/* Top action bar — hidden while the filter dialog is open so the
         background stays clean (matches Busy: opening the filter clears the
         screen and shows only the filter card). */}
      {!showOptionsDialog && (
      <div className="bg-card rounded border border-line px-3 py-1.5 mb-2 flex items-center gap-3">
        <h3 className="text-sm font-bold text-ink flex items-center gap-2 mr-2">
          <FaBalanceScale className="text-red-500 text-sm" /> Balance Sheet
        </h3>
        {view && (
          <span className="text-[13px] text-ink-muted">
            At the end of <b className="text-ink">{displayDate(endDate)}</b>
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

      {/* ─── T-Format Table (Busy-style) ─────────────────────────────── */}
      {!showOptionsDialog && (
        <>
          {!view && loading && (
            <div className="bg-card border border-line rounded p-12 text-center text-xs text-ink-subtle">
              Loading…
            </div>
          )}
          {!view && !loading && (
            <div className="bg-card border border-line rounded p-12 text-center text-xs text-ink-subtle">
              <FaBalanceScale className="text-red-500/40 text-3xl mx-auto mb-2" />
              No data for the selected period.
            </div>
          )}
          {view && (
            <div
              className="w-full flex-1 flex flex-col bg-card rounded-2xl shadow-sm border border-line overflow-hidden min-h-0"
            >
              {/* "At the end of : date" strip */}
              <div className="px-3 py-1 border-b border-line text-[13px] text-ink-muted shrink-0">
                At the end of : <b className="text-ink">{displayDate(endDate)}</b>
              </div>

              {/* Scrollable body — sticky header + sticky footer keep totals
                 pinned as the operator arrow-keys through long ledgers. */}
              <div className="overflow-auto flex-1 min-h-0">
              <table className="w-full text-left border-collapse table-fixed">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-head border-b-2 border-line">
                    <th className="px-3 py-1 text-[13px] font-bold uppercase text-blue-600 border-r border-line w-[33%] bg-head" style={{ letterSpacing: "0.15em" }}>L I A B I L I T I E S</th>
                    <th className="px-3 py-1 text-[13px] font-bold text-right text-ink border-r border-line w-[17%] bg-head">Amount (₹)</th>
                    <th className="px-3 py-1 text-[13px] font-bold uppercase text-blue-600 border-r border-line w-[33%] bg-head" style={{ letterSpacing: "0.15em" }}>A S S E T S</th>
                    <th className="px-3 py-1 text-[13px] font-bold text-right text-ink w-[17%] bg-head">Amount (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const maxLen = Math.max(leftRows.length, rightRows.length);
                    const rows: React.ReactElement[] = [];

                    const renderAmountCell = (row: FlatRow, _hl: boolean) => {
                      const neg = row.balance < 0;
                      const amtText = `${neg ? "-" : ""}${fmt(Math.abs(row.balance))}`;
                      return (
                        <span className="inline-flex items-baseline justify-end gap-1.5">
                          <span>{amtText}</span>
                        </span>
                      );
                    };

                    const rowTextClass = (row: FlatRow, hl: boolean) => {
                      if (hl) return "bg-black text-white";
                      if (row.kind === "pnl") {
                        return row.isLoss ? "text-red-500 font-semibold" : "text-blue-500 font-semibold";
                      }
                      if (row.kind === "primary") return "text-blue-500 font-bold";
                      return "text-ink font-medium";
                    };

                    for (let i = 0; i < maxLen; i++) {
                      const L = leftRows[i];
                      const R = rightRows[i];
                      const lActive = L && L.kind !== "spacer";
                      const rActive = R && R.kind !== "spacer";
                      const lHl = !!lActive && nav.side === "L" && nav.idx === i;
                      const rHl = !!rActive && nav.side === "R" && nav.idx === i;

                      const onLClick = () => {
                        if (!lActive) return;
                        setNav({ side: "L", idx: i });
                        openGroupPage(L.name, L.scope || "sub", !!L.isPnl);
                      };
                      const onRClick = () => {
                        if (!rActive) return;
                        setNav({ side: "R", idx: i });
                        openGroupPage(R.name, R.scope || "sub", !!R.isPnl);
                      };

                      rows.push(
                        <tr key={`row-${i}`} className="border-b border-line-soft/60 hover:bg-card-2/40">
                          {/* LEFT SIDE */}
                          {lActive ? (
                            <>
                              <td
                                data-bs-row={`L-${i}`}
                                onClick={onLClick}
                                title={L.isPnl ? "Click to open Profit & Loss report" : `Click to view ${L.name} accounts table`}
                                className={`py-1 text-[13px] border-r border-line-soft/50 cursor-pointer ${
                                  L.kind === "sub" ? "pl-7 pr-3" : "px-3"
                                } ${rowTextClass(L, lHl)}`}
                              >
                                <span className="flex items-center justify-between gap-2">
                                  <span>{L.name}</span>
                                  {L.kind !== "pnl" && <span className="text-[11px] opacity-40 font-normal">→</span>}
                                </span>
                              </td>
                              <td
                                onClick={onLClick}
                                className={`px-3 py-1 text-[13px] text-right font-mono border-r border-line-soft/50 cursor-pointer ${rowTextClass(L, lHl)}`}
                              >
                                {renderAmountCell(L, lHl)}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                              <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                            </>
                          )}
                          {/* RIGHT SIDE */}
                          {rActive ? (
                            <>
                              <td
                                data-bs-row={`R-${i}`}
                                onClick={onRClick}
                                title={R.isPnl ? "Click to open Profit & Loss report" : `Click to view ${R.name} accounts table`}
                                className={`py-1 text-[13px] border-r border-line-soft/50 cursor-pointer ${
                                  R.kind === "sub" ? "pl-7 pr-3" : "px-3"
                                } ${rowTextClass(R, rHl)}`}
                              >
                                <span className="flex items-center justify-between gap-2">
                                  <span>{R.name}</span>
                                  {R.kind !== "pnl" && <span className="text-[11px] opacity-40 font-normal">→</span>}
                                </span>
                              </td>
                              <td
                                onClick={onRClick}
                                className={`px-3 py-1 text-[13px] text-right font-mono cursor-pointer ${rowTextClass(R, rHl)}`}
                              >
                                {renderAmountCell(R, rHl)}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                              <td className="px-3 py-0.5">&nbsp;</td>
                            </>
                          )}
                        </tr>
                      );
                    }
                    return rows;
                  })()}
                  {/* Filler rows so the grid always looks full even when
                     the data is sparse — matches the Payment/Receipt list
                     pages' Busy-style layout. */}
                  {(() => {
                    const maxLen = Math.max(leftRows.length, rightRows.length);
                    const need = Math.max(0, 25 - maxLen);
                    return Array.from({ length: need }).map((_, i) => (
                      <tr key={`empty-${i}`} className="border-b border-line-soft/60">
                        <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                        <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                        <td className="px-3 py-0.5 border-r border-line-soft/50">&nbsp;</td>
                        <td className="px-3 py-0.5">&nbsp;</td>
                      </tr>
                    ));
                  })()}
                </tbody>
                <tfoot className="sticky bottom-0 z-10">
                  <tr className="bg-card-2 border-t-2 border-line">
                    <td className="px-3 py-1 text-[13px] font-bold uppercase text-ink border-r border-line bg-card-2">Total</td>
                    <td className={`px-3 py-1 text-[13px] text-right font-mono font-bold border-r border-line bg-card-2 ${view.isBalanced ? "text-ink" : "text-red-600"}`}>
                      {fmt(view.leftTotal)}
                    </td>
                    <td className="px-3 py-1 text-[13px] font-bold uppercase text-ink border-r border-line bg-card-2">Total</td>
                    <td className={`px-3 py-1 text-[13px] text-right font-mono font-bold bg-card-2 ${view.isBalanced ? "text-ink" : "text-red-600"}`}>
                      {fmt(view.rightTotal)}
                    </td>
                  </tr>
                  {!view.isBalanced && (
                    <tr className="bg-red-500/5">
                      <td colSpan={4} className="px-3 py-1 text-[13px] text-center text-red-600 font-semibold bg-red-500/5">
                        Not balanced · Difference: ₹{fmt(Math.abs(view.leftTotal - view.rightTotal))}
                      </td>
                    </tr>
                  )}
                </tfoot>
              </table>
              </div>

              <div className="px-3 py-1 text-[13px] text-ink-subtle italic border-t border-line bg-card-2/40 flex items-center gap-3 shrink-0">
                <span><kbd className="px-1 border border-line rounded bg-card">↑ ↓ ← →</kbd> nav</span>
                <span><kbd className="px-1 border border-line rounded bg-card">Enter</kbd> open group table</span>
                <span><kbd className="px-1 border border-line rounded bg-card">Home / End</kbd> jump</span>
                <span><kbd className="px-1 border border-line rounded bg-card">Esc</kbd> filters</span>
              </div>
            </div>
          )}
        </>
      )}

      {/* ─── Options Dialog (Busy-style) ─────────────────────────────── */}
      {showOptionsDialog && (
        <div className="fixed top-[80px] left-4 z-30 w-[420px] max-w-[95vw]">
          <div className="bg-card border border-line rounded-md shadow-2xl w-full overflow-hidden flex flex-col">
            {/* Red header */}
            <div className="text-white text-[13px] font-bold uppercase tracking-wide flex items-center justify-between px-2 py-1 border-b border-line bg-red-600/90 shrink-0">
              <span className="flex-1 text-center">Balance Sheet</span>
            </div>

            {/* Body — 12-col grid, compact Busy density */}
            <div className="px-3 py-2 overflow-auto grid grid-cols-12 gap-x-2 gap-y-1 text-[13px] items-center">
              {/* Starting Date */}
              <label className="col-span-6 text-ink-subtle font-semibold">Starting Date</label>
              <div className="col-span-6">
                <DatePickerCalendar
                  name="bsStartDate"
                  value={draftStartDate}
                  onChange={(e) => setDraftStartDate(e.target.value)}
                />
              </div>

              {/* Ending Date */}
              <label className="col-span-6 text-ink-subtle font-semibold">Ending Date</label>
              <div className="col-span-6">
                <DatePickerCalendar
                  name="bsEndDate"
                  value={draftEndDate}
                  onChange={(e) => setDraftEndDate(e.target.value)}
                />
              </div>

              {/* Y/N toggles — Busy layout: label (col-9) + Y/N select (col-3). */}
              {(() => {
                type Row = { key: keyof Options; label: string };
                const rows: Row[] = [
                  { key: "showSecondLevelGroups", label: "Show Second Level Group Details" },
                  { key: "groupsAndAmountsInColumns", label: "Show Groups and Amounts in separate columns" },
                  { key: "showZeroBalance", label: "Show Zero Balance Masters During Drill Down" },
                  { key: "skipPnlForPeriod", label: "Skip 'P/L for the period' ?" },
                  { key: "showLossUnderLiabilities", label: "Show Loss under Liabilities ?" },
                ];
                return rows.map((r) => (
                  <React.Fragment key={r.key}>
                    <label className="col-span-9 font-semibold text-ink-subtle">
                      {r.label}
                    </label>
                    <div className="col-span-3">
                      <select
                        value={(draftOptions[r.key] as boolean) ? "Y" : "N"}
                        onChange={(e) => setOpt(r.key, (e.target.value === "Y") as any)}
                        onKeyDown={(e) => {
                          // Enter → next field, Backspace → previous field.
                          // (↑/↓ still toggle the Y/N value.)
                          if (e.key === "Enter") {
                            e.preventDefault();
                            focusDialogSibling(e.currentTarget, 1);
                          } else if (e.key === "Backspace") {
                            e.preventDefault();
                            focusDialogSibling(e.currentTarget, -1);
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

              {/* Cur. String (Busy placeholder — grayed) */}
              <label className="col-span-6 text-ink-subtle/50 font-semibold italic">Cur. String</label>
              <div className="col-span-6 text-[13px] text-ink-subtle/50 italic">—</div>
            </div>

            {/* Footer — OK(F2) button + hint */}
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

export default BalanceSheetPage;
