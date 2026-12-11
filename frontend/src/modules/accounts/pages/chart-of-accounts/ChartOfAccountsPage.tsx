import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  FaSearch,
  FaPlus,
  FaSitemap,
  FaSync,
  FaCheckCircle,
  FaTimesCircle,
  FaTimes,
  FaFolder,
} from "react-icons/fa";
import { toast } from "react-toastify";
import SelectInput from "../../../../components/form/SelectInput/SelectInput";
import CreatableSelectInput from "../../../../components/form/CreatableSelectInput/CreatableSelectInput";
import ExportCSVButton from "../../../../components/ui/ExportCSVButton/ExportCSVButton";
import { accountService, type AccountLedger } from "../../../../services/accountService";
import { useListCache, prependToListCacheByPrefix } from "../../../../hooks/useListCache";
import { usePageShortcuts } from "../../../../hooks/usePageShortcuts";
import { useTableCellNav } from "../../../../hooks/useTableCellNav";
import { useFormKeyboardNav } from "../../../../hooks/useFormKeyboardNav";
import { FKEY_EVENTS } from "../../../../hooks/useGlobalShortcuts";
import { usePermission } from "../../../../hooks/usePermission";

export const ChartOfAccountsPage: React.FC = () => {
  const { can } = usePermission();
  const navigate = useNavigate();
  // Applied filter state
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [selectedType, setSelectedType] = useState<string>("ALL");

  // Draft filter state for Apply / Clear All
  const [draftSearchTerm, setDraftSearchTerm] = useState<string>(searchTerm);
  const [draftSelectedType, setDraftSelectedType] = useState<string>(selectedType);

  const [showModal, setShowModal] = useState<boolean>(false);

  // New Ledger Form State
  const [formData, setFormData] = useState({
    code: "",
    name: "",
    type: "ASSET" as "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE" | "EQUITY",
    group: "",
  });
  const [submitting, setSubmitting] = useState<boolean>(false);

  const cacheKey = `accounts:chart-of-accounts`;

  const fetcher = useCallback(async (_signal: AbortSignal) => {
    try {
      const res = await accountService.fetchLedgers({ page: 1, limit: 10000 });
      const list = res.ledgers || [];
      return { data: list, total: list.length };
    } catch (err: any) {
      toast.error(err?.message || "Failed to load Chart of Accounts");
      throw err;
    }
  }, []);

  const { data: ledgers, loading, refreshing, refresh } = useListCache<AccountLedger>({
    cacheKey,
    socketModule: "accountLedger",
    fetcher,
  });
  // F5 = refresh, Insert = open New Ledger modal (centralised via usePageShortcuts).
  usePageShortcuts({ onRefresh: refresh, onNew: () => setShowModal(true) });

  // Ref for the modal Code input — used for autofocus on open.
  const codeInputRef = useRef<HTMLInputElement>(null);
  // Ref for the modal <form> — used by useFormKeyboardNav for Enter→next-field.
  const modalFormRef = useRef<HTMLFormElement>(null);

  // Esc handler — page is data-escape-guarded so the global Esc→back is
  // suppressed here. Install our own so Esc still leaves the page (and closes
  // the New Ledger modal first when it's open).
  const showModalRef = useRef(showModal);
  useEffect(() => { showModalRef.current = showModal; }, [showModal]);

  // Autofocus the Code field whenever the modal opens.
  useEffect(() => {
    if (!showModal) return;
    const timer = setTimeout(() => codeInputRef.current?.focus(), 80);
    return () => clearTimeout(timer);
  }, [showModal]);

  // F2 → Save Ledger (only while the modal is open).
  // Clicks the submit button so native form validation also runs.
  useEffect(() => {
    const handleSave = () => {
      if (!showModalRef.current) return;
      const submitBtn = modalFormRef.current?.querySelector<HTMLButtonElement>('button[type="submit"]');
      submitBtn?.click();
    };
    window.addEventListener(FKEY_EVENTS.SAVE, handleSave);
    return () => window.removeEventListener(FKEY_EVENTS.SAVE, handleSave);
  }, []);
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // If a SelectInput dropdown portal is open, let it own the Esc first.
      if (document.querySelector("[data-select-portal]")) return;
      e.preventDefault();
      e.stopPropagation();
      if (showModalRef.current) {
        setShowModal(false);
      } else {
        navigate(-1);
      }
    };
    window.addEventListener("keydown", handleEsc, { capture: true });
    return () => window.removeEventListener("keydown", handleEsc, { capture: true });
  }, [navigate]);

  const handleApplyFilters = () => {
    setSearchTerm(draftSearchTerm);
    setSelectedType(draftSelectedType);
  };

  const handleClearFilters = () => {
    setDraftSearchTerm("");
    setDraftSelectedType("ALL");
    setSearchTerm("");
    setSelectedType("ALL");
  };

  const filteredLedgers = useMemo(() => {
    return ledgers.filter((item) => {
      const matchesSearch =
        item.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.group.toLowerCase().includes(searchTerm.toLowerCase());

      const matchesType = selectedType === "ALL" || item.type === selectedType;
      return matchesSearch && matchesType;
    });
  }, [ledgers, searchTerm, selectedType]);

  // Cell-level nav — 7 fixed columns (#, Code, Name, Type, Group, Linked, Status).
  // Disabled while the New Ledger modal is open so its own key handling wins.
  const CHART_COL_COUNT = 7;
  const { rowIdx, colIdx, setCell } = useTableCellNav({
    rowCount: filteredLedgers.length,
    colCount: CHART_COL_COUNT,
    disabled: showModal,
    // Enter on a focused row → open that ledger's statement.
    onEnter: (r) => {
      const ledger = filteredLedgers[r];
      if (ledger) {
        navigate(`/accounts/ledger-statement?fmt=std&mode=one&acc=${ledger.id}&step=options`);
      }
    },
  });

  // Enter→next-field navigation inside the New Ledger modal form.
  const handleModalKeyDown = useFormKeyboardNav(modalFormRef);

  const handleCreateLedger = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.code || !formData.name || !formData.group) {
      toast.error("Please fill all required fields");
      return;
    }

    setSubmitting(true);
    try {
      const created = await accountService.createLedger({
        code: formData.code,
        name: formData.name,
        type: formData.type,
        group: formData.group,
        isActive: true,
      });
      // Optimistic list update — new ledger appears instantly.
      if (created?.id) {
        prependToListCacheByPrefix<AccountLedger>("accounts:chart-of-accounts", created);
      }
      toast.success("Account ledger created successfully");
      setShowModal(false);
      setFormData({ code: "", name: "", type: "ASSET", group: "" });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || "Failed to create ledger");
    } finally {
      setSubmitting(false);
    }
  };

  const getTypeBadgeClass = (type: string) => {
    switch (type) {
      case "ASSET":
        return "bg-emerald-500/10 text-emerald-600 border-emerald-500/20";
      case "LIABILITY":
        return "bg-amber-500/10 text-amber-600 border-amber-500/20";
      case "INCOME":
        return "bg-blue-500/10 text-blue-600 border-blue-500/20";
      case "EXPENSE":
        return "bg-rose-500/10 text-rose-600 border-rose-500/20";
      case "EQUITY":
        return "bg-purple-500/10 text-purple-600 border-purple-500/20";
      default:
        return "bg-card-2 text-ink-muted border-line";
    }
  };

  // CSV Export Configuration
  const { csvData, csvColumns, csvFilename } = useMemo(() => {
    const columns = [
      { header: "Code", accessor: (item: AccountLedger) => item.code },
      { header: "Account Name", accessor: (item: AccountLedger) => item.name },
      { header: "Account Type", accessor: (item: AccountLedger) => item.type },
      { header: "Group Category", accessor: (item: AccountLedger) => item.group },
      {
        header: "Linked Party / System",
        accessor: (item: AccountLedger) =>
          item.customer
            ? `Customer: ${item.customer.firmName} (${item.customer.customerCode})`
            : item.supplier
            ? `Supplier: ${item.supplier.legalName} (${item.supplier.supplierCode})`
            : "General System Ledger",
      },
      { header: "Status", accessor: (item: AccountLedger) => (item.isActive ? "Active" : "Inactive") },
    ];

    return {
      csvData: filteredLedgers,
      csvColumns: columns,
      csvFilename: `Chart_of_Accounts_${new Date().toISOString().split("T")[0]}.csv`,
    };
  }, [filteredLedgers]);

  // Sidebar summary counts (from FULL ledger list, not filtered — user wants
  // an at-a-glance picture of the whole chart of accounts).
  const summary = useMemo(() => {
    const s = {
      total: ledgers.length,
      active: 0,
      inactive: 0,
      groups: new Set<string>(),
      byType: { ASSET: 0, LIABILITY: 0, INCOME: 0, EXPENSE: 0, EQUITY: 0 } as Record<string, number>,
    };
    for (const l of ledgers) {
      if (l.isActive) s.active++; else s.inactive++;
      if (l.group) s.groups.add(l.group);
      if (s.byType[l.type] !== undefined) s.byType[l.type]++;
    }
    return {
      total: s.total,
      active: s.active,
      inactive: s.inactive,
      groupsCount: s.groups.size,
      byType: s.byType,
    };
  }, [ledgers]);

  return (
    // Opt out of the global Esc→back shortcut so accounts-module Esc
    // handling stays consistent across sibling pages.
    <div data-escape-guarded className="flex gap-3 w-full items-start font-sans text-ink">
      <div className="flex-1 space-y-2 min-w-0 max-w-7xl">

        {/* Single-row header — filters + actions */}
        <div className="bg-card rounded-md border border-line shadow-sm px-3 py-2 flex flex-wrap items-end gap-2">
          <div className="w-[220px]">
            
            <div className="relative">
              <input
                type="text"
                autoFocus
                data-search-input
                className="w-full border border-line bg-card rounded pl-7 pr-2 py-1.5 text-xs text-ink focus:outline-none focus:ring-1 focus:ring-slate-500/40 focus:border-slate-500"
                value={draftSearchTerm}
                onChange={(e) => setDraftSearchTerm(e.target.value)}
                placeholder="Code / name / group..."
              />
              <FaSearch className="absolute left-2.5 top-2.5 text-ink-subtle text-[13px]" />
            </div>
          </div>

          <div className="w-[180px]">
            
            <SelectInput
              name="draftSelectedType"
              value={draftSelectedType}
              options={[
                { label: "All Account Types", value: "ALL" },
                { label: "Asset Accounts", value: "ASSET" },
                { label: "Liability Accounts", value: "LIABILITY" },
                { label: "Income Accounts", value: "INCOME" },
                { label: "Expense Accounts", value: "EXPENSE" },
                { label: "Equity Accounts", value: "EQUITY" },
              ]}
              hideLabel
              searchable={false}
              onChange={(e) => setDraftSelectedType(e.target.value)}
            />
          </div>

          <button
            onClick={handleClearFilters}
            className="px-2.5 py-1.5 text-xs font-semibold text-ink-muted hover:text-ink hover:bg-card rounded border border-line"
          >
            Clear
          </button>
          <button
            onClick={handleApplyFilters}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-700 hover:bg-slate-800 rounded"
          >
            Apply
          </button>

          <div className="flex items-center gap-1.5 ml-auto">
            <button
              onClick={refresh}
              className="flex items-center gap-1 px-2 py-1.5 bg-card-2 hover:bg-line text-ink-muted rounded text-xs font-semibold border border-line"
              title="Refresh"
            >
              <FaSync className={refreshing ? "animate-spin text-slate-500" : ""} /> Refresh
            </button>
            {(can("chart-of-accounts.export") || can("accounts.export")) && (
              <ExportCSVButton
                data={csvData}
                columns={csvColumns}
                filename={csvFilename}
                text="Export"
              />
            )}
            <button
              onClick={() => setShowModal(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-700 hover:bg-slate-800 text-white rounded text-xs font-semibold cursor-pointer"
            >
              <FaPlus className="text-[13px]" /> New Ledger
            </button>
          </div>
        </div>

        {/* Spreadsheet-style table (Busy density) */}
        <div
          className="bg-card border border-line rounded-md overflow-hidden shadow-sm flex flex-col"
          style={{ height: "calc(100vh - 200px)" }}
        >
          {/* Table toolbar */}
          <div className="px-3 py-1.5 border-b border-line bg-card-2 flex items-center justify-between gap-2 shrink-0">
            <h2 className="text-xs font-semibold text-ink flex items-center gap-1.5">
              <FaSitemap className="text-slate-500 text-xs" /> Chart of Accounts
              {refreshing && <FaSync className="animate-spin text-slate-500 text-[13px]" />}
            </h2>
            <span className="text-[13px] text-ink-subtle font-mono">
              Total: {filteredLedgers.length}
            </span>
          </div>

          {filteredLedgers.length === 0 ? (
            <div className="p-8 text-center text-xs text-ink-subtle flex-1">
              {loading ? (
                <span className="inline-flex items-center gap-2">
                  <FaSync className="animate-spin text-slate-500 text-[13px]" />
                  Loading chart of accounts…
                </span>
              ) : (
                "No account ledgers found matching criteria."
              )}
            </div>
          ) : (
            <div className="overflow-auto flex-1">
              <table className="w-full text-left text-[13px] text-ink-muted border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-card-2 text-ink uppercase font-bold text-[13px] tracking-wide border-b border-line">
                    <th className="px-2 py-1.5 border-r border-line w-10 text-center">#</th>
                    <th className="px-2 py-1.5 border-r border-line w-28">Code</th>
                    <th className="px-2 py-1.5 border-r border-line">Account Name</th>
                    <th className="px-2 py-1.5 border-r border-line w-24 text-center">Type</th>
                    <th className="px-2 py-1.5 border-r border-line w-52">Group</th>
                    <th className="px-2 py-1.5 border-r border-line">Linked Party / System</th>
                    <th className="px-2 py-1.5 w-20 text-center">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLedgers.map((item, i) => {
                    const isSelected = rowIdx === i;
                    // Ring only on active cell within active row
                    const ringFor = (col: number) =>
                      isSelected && colIdx === col ? " ring-2 ring-yellow-400 ring-inset" : "";
                    const clickFor = (col: number) => (e: React.MouseEvent) => {
                      e.stopPropagation();
                      setCell(i, col);
                    };
                    return (
                      <tr
                        key={item.id}
                        onClick={() => setCell(i, 0)}
                        className={`border-b border-line-soft cursor-pointer ${
                          isSelected
                            ? "bg-slate-500/20 text-ink"
                            : i % 2 === 0
                              ? "hover:bg-card-2/70"
                              : "bg-card-2/20 hover:bg-card-2/70"
                        }`}
                      >
                        <td onClick={clickFor(0)} className={`px-2 py-1 border-r border-line-soft text-center font-mono text-[13px] text-ink-subtle${ringFor(0)}`}>
                          {i + 1}
                        </td>
                        <td onClick={clickFor(1)} className={`px-2 py-1 border-r border-line-soft font-mono font-bold text-ink whitespace-nowrap${ringFor(1)}`}>
                          {item.code}
                        </td>
                        <td onClick={clickFor(2)} className={`px-2 py-1 border-r border-line-soft font-semibold text-ink${ringFor(2)}`}>
                          {item.name}
                        </td>
                        <td onClick={clickFor(3)} className={`px-2 py-1 border-r border-line-soft text-center${ringFor(3)}`}>
                          <span className={`inline-block px-1.5 py-0.5 rounded text-[13px] font-bold border ${getTypeBadgeClass(item.type)}`}>
                            {item.type}
                          </span>
                        </td>
                        <td onClick={clickFor(4)} className={`px-2 py-1 border-r border-line-soft${ringFor(4)}`}>
                          <span className="flex items-center gap-1 text-ink-muted text-[13px]">
                            <FaFolder className="text-slate-500 text-[9px] shrink-0" /> {item.group}
                          </span>
                        </td>
                        <td onClick={clickFor(5)} className={`px-2 py-1 border-r border-line-soft${ringFor(5)}`}>
                          {item.customer ? (
                            <span className="px-1.5 py-0.5 rounded text-[13px] bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                              Customer: {item.customer.firmName} ({item.customer.customerCode})
                            </span>
                          ) : item.supplier ? (
                            <span className="px-1.5 py-0.5 rounded text-[13px] bg-amber-500/10 text-amber-600 border border-amber-500/20">
                              Supplier: {item.supplier.legalName} ({item.supplier.supplierCode})
                            </span>
                          ) : (
                            <span className="text-[13px] text-ink-subtle italic">General System Ledger</span>
                          )}
                        </td>
                        <td onClick={clickFor(6)} className={`px-2 py-1 text-center${ringFor(6)}`}>
                          {item.isActive ? (
                            <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-emerald-600 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                              <FaCheckCircle className="text-[9px]" /> Active
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-subtle bg-card-2 px-1.5 py-0.5 rounded border border-line">
                              <FaTimesCircle className="text-[9px]" /> Inactive
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {/* Busy-style empty filler rows */}
                  {Array.from({ length: Math.max(0, 25 - filteredLedgers.length) }).map((_, i) => (
                    <tr key={`empty-${i}`} className="border-b border-line-soft">
                      <td className="px-2 py-1 border-r border-line-soft">&nbsp;</td>
                      <td className="px-2 py-1 border-r border-line-soft"></td>
                      <td className="px-2 py-1 border-r border-line-soft"></td>
                      <td className="px-2 py-1 border-r border-line-soft"></td>
                      <td className="px-2 py-1 border-r border-line-soft"></td>
                      <td className="px-2 py-1 border-r border-line-soft"></td>
                      <td className="px-2 py-1"></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Busy-style status bar */}
          <div className="border-t border-line bg-card-2/60 px-3 py-1 flex items-center justify-between text-[13px] font-mono text-ink-subtle shrink-0">
            <div className="flex gap-4">
              <span>
                Entry No: <b className="text-ink">{filteredLedgers.length > 0 ? 1 : 0} / {filteredLedgers.length}</b>
              </span>
              <span>
                Row No: <b className="text-ink">
                  {filteredLedgers.length > 0 ? rowIdx + 1 : 0}
                  {" / "}{filteredLedgers.length}
                </b>
              </span>
            </div>
            <div className="flex gap-3 uppercase tracking-wide">
              <span>Ledgers: <b className="text-ink">{ledgers.length}</b></span>
              <span>Groups: <b className="text-ink">{summary.groupsCount}</b></span>
            </div>
          </div>
        </div>
      </div>

      {/* Right sidebar — Summary. Amounts render on their own row so
         crores-scale values never squeeze the label or overflow the card. */}
      <aside className="w-[220px] shrink-0 bg-card border border-line rounded-md shadow-sm overflow-hidden self-start">
        <div className="px-3 py-1.5 bg-card-2 border-b border-line text-[13px] font-bold uppercase tracking-wide text-ink flex items-center gap-1.5">
          <FaSitemap className="text-slate-500 text-xs" /> Summary
        </div>
        <div className="divide-y divide-line-soft">
          <div className="px-3 py-2 bg-slate-500/5">
            <div className="text-[13px] font-semibold text-ink-muted mb-1">Total Ledgers</div>
            <div className="text-sm font-mono font-bold text-ink break-all leading-tight">
              {summary.total}
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[13px] font-semibold text-ink-muted mb-1">Active</div>
            <div className="text-sm font-mono font-bold text-emerald-600 break-all leading-tight">
              {summary.active}
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[13px] font-semibold text-ink-muted mb-1">Inactive</div>
            <div className="text-sm font-mono font-bold text-ink-subtle break-all leading-tight">
              {summary.inactive}
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[13px] font-semibold text-ink-muted mb-1">Groups</div>
            <div className="text-sm font-mono font-bold text-ink break-all leading-tight">
              {summary.groupsCount}
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[13px] font-semibold text-ink-muted mb-2">By Type</div>
            <div className="space-y-1 text-[13px]">
              <div className="flex items-center justify-between">
                <span className="text-emerald-600 font-semibold">Assets</span>
                <span className="font-mono font-bold text-ink">{summary.byType.ASSET}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-amber-600 font-semibold">Liabilities</span>
                <span className="font-mono font-bold text-ink">{summary.byType.LIABILITY}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-blue-600 font-semibold">Income</span>
                <span className="font-mono font-bold text-ink">{summary.byType.INCOME}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-rose-600 font-semibold">Expenses</span>
                <span className="font-mono font-bold text-ink">{summary.byType.EXPENSE}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-purple-600 font-semibold">Equity</span>
                <span className="font-mono font-bold text-ink">{summary.byType.EQUITY}</span>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* CREATE LEDGER MODAL — Busy-compact */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-3">
          <div className="bg-card rounded-md border border-line w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-3 py-1.5 border-b border-line bg-slate-700 text-white flex items-center justify-between">
              <h2 className="text-[13px] font-bold uppercase tracking-wide flex items-center gap-2">
                <FaSitemap className="text-xs" /> New Account Ledger
              </h2>
              <button
                onClick={() => setShowModal(false)}
                className="p-1 text-white/80 hover:text-white hover:bg-white/10 rounded cursor-pointer"
              >
                <FaTimes className="text-xs" />
              </button>
            </div>

            <form
              ref={modalFormRef}
              onSubmit={handleCreateLedger}
              onKeyDown={handleModalKeyDown}
              className="p-3 space-y-2"
            >
              <div>
                <label className="block mb-0.5 text-[13px] uppercase tracking-wide font-semibold text-ink-subtle">
                  Ledger Code <span className="text-red-500">*</span>
                </label>
                <input
                  ref={codeInputRef}
                  type="text"
                  data-nav
                  name="code"
                  value={formData.code}
                  onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                  placeholder="e.g. ACC-1001"
                  className="w-full px-2 py-1.5 border border-line bg-card rounded text-xs text-ink font-mono focus:outline-none focus:ring-1 focus:ring-slate-500/40 focus:border-slate-500"
                  required
                />
              </div>

              <div>
                <label className="block mb-0.5 text-[13px] uppercase tracking-wide font-semibold text-ink-subtle">
                  Account Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  data-nav
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g. Office Stationery Expenses"
                  className="w-full px-2 py-1.5 border border-line bg-card rounded text-xs text-ink focus:outline-none focus:ring-1 focus:ring-slate-500/40 focus:border-slate-500"
                  required
                />
              </div>

              <div>
                <label className="block mb-0.5 text-[13px] uppercase tracking-wide font-semibold text-ink-subtle">
                  Ledger Type <span className="text-red-500">*</span>
                </label>
                <SelectInput
                  label="Ledger Type"
                  hideLabel
                  noMargin
                  required
                  searchable={false}
                  value={formData.type}
                  onChange={(e) => setFormData({ ...formData, type: e.target.value as any })}
                  options={[
                    { value: "ASSET", label: "ASSET" },
                    { value: "LIABILITY", label: "LIABILITY" },
                    { value: "INCOME", label: "INCOME" },
                    { value: "EXPENSE", label: "EXPENSE" },
                    { value: "EQUITY", label: "EQUITY" },
                  ]}
                />
              </div>

              <div>
                <label className="block mb-0.5 text-[13px] uppercase tracking-wide font-semibold text-ink-subtle">
                  Group Name <span className="text-red-500">*</span>
                </label>
                <CreatableSelectInput
                  label=""
                  name="group"
                  value={formData.group}
                  options={(() => {
                    const existing = Array.from(
                      new Set(ledgers.map((l) => l.group).filter(Boolean) as string[])
                    );
                    // Keep the just-typed/created group visible even before it is
                    // saved as a real ledger group.
                    if (formData.group && !existing.includes(formData.group)) {
                      existing.push(formData.group);
                    }
                    return existing
                      .sort((a, b) => a.localeCompare(b))
                      .map((g) => ({ label: g, value: g }));
                  })()}
                  onChange={(val) => setFormData({ ...formData, group: (val as string) || "" })}
                  onCreateOption={(input) => setFormData({ ...formData, group: input })}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  disabled={submitting}
                  // Skip Cancel in Enter's tab order so Enter after the last
                  // field lands on Save.
                  tabIndex={-1}
                  className="px-3 py-1.5 text-xs font-semibold text-ink-muted hover:text-ink hover:bg-card-2 rounded border border-line disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-700 hover:bg-slate-800 rounded disabled:opacity-50"
                >
                  {submitting ? "Saving..." : "Save Ledger"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ChartOfAccountsPage;
