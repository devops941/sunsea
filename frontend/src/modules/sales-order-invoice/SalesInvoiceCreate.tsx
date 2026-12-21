import { formatDate } from "../../utils/dateUtils";
import { formatAmountOnBlur } from "../../utils/pricingUtils";
import { checkCustomerCreditLimit } from "../../utils/creditLimitUtils";
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useFormShortcuts } from "../../hooks/useFormShortcuts";
import { FKEY_EVENTS } from "../../hooks/useGlobalShortcuts";
import { setCurrentLedgerContext } from "../../hooks/useCurrentLedgerContext";
import { accountService } from "../../services/accountService";
import { useFormKeyboardNav } from "../../hooks/useFormKeyboardNav";
import { useDirtyNavGuard, discardAndLeave } from "../../hooks/useDirtyNavGuard";
import { useFormDraft } from "../../hooks/useFormDraft";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import { FaSave, FaExclamationTriangle, FaCheck, FaArrowLeft, FaUndo, FaPrint, FaDownload, FaTimes } from "react-icons/fa";
import { toast } from "react-toastify";
import { useSelector, useDispatch } from "react-redux";

import TextInput from "../../components/form/TextInput/TextInput";
import AutocompleteInput, { type AutocompleteOption } from "../../components/form/AutocompleteInput/AutocompleteInput";
import CustomButton from "../../components/ui/Button/Button";
import CommonLoader from "../../components/ui/Loader/CommonLoader";
import CommonConfirmModal from "../../components/ui/CommonConfirmModal/CommonConfirmModal";
import BusyItemsTable, { DEFAULT_SUNDRY_OPTIONS } from "../../components/form/OrderItemsTable/BusyItemsTable";
import type { BusyColumn, SundryRow } from "../../components/form/OrderItemsTable/BusyItemsTable";
import {
  type ChargeRow,
  parseChargeRowsFromNarration,
  serializeChargeRowsToNarration,
  computeChargeTotals,
} from "../../components/sales/AdditionalChargesTable";
import DatePickerCalendar from "../../components/ui/DatePickerCalendar/DatePickerCalendar";
import DecimalCell from "../../components/form/DecimalCell/DecimalCell";

import { fetchCompany } from "../../features/company/companySlice";
import { invoiceSettingsService } from "../../services/invoiceSettingsService";
import { customerService } from "../../services/customerService";
import { productService } from "../../services/productService";
import { salesInvoiceService } from "../../services/salesInvoiceService";
import { salesOrderService } from "../../services/salesOrderService";
import { salesProductService } from "../../services/salesProductService";
import { finishedGoodsStockService } from "../../services/finishedGoodsStockService";
import { useSocketSync } from "../../hooks/useSocketSync";
import { triggerSafeBack } from "../../providers/NavigationHistoryProvider";

// ---- Types ----
interface InvoiceLineItem {
  id: string;
  itemId: string;
  itemName: string;
  qty: number;
  rate: number;
  weight: number;
  discountAmount: number;
  taxPercent: number;
  amount: number;
  taxAmount: number;
  total: number;
  /** True for rows that came from the linked sales order (or an existing invoice being edited).
   *  Such rows keep the ordered product read-only; freshly added rows are freely editable. */
  fromOrder?: boolean;
}

interface CustomerOption {
  id: string;
  name: string;
}

interface ItemOption {
  id: string;
  name: string;
  defaultRate: number;
  gstRate: number;
  gradeRates: Record<string, number> | null;
}

interface SalesInvoiceDraft {
  customerId: string;
  selectedSalesOrderId: string;
  invoiceDate: string;
  dueDate: string;
  notes: string;
  lines: InvoiceLineItem[];
  chargeRows: ChargeRow[];
  sundryRows: SundryRow[];
  discountType: string;
  discountValue: string;
  numberOfBundle: string;
  dcNo: string;
  selectedTransport: any;
  billingAddress: { line1: string; city: string; state: string; pincode: string };
  selectedShippingIdx: number;
  excludedComponents: Record<string, string[]>; // Sets serialized as arrays
}

const fmtSundry = (rows: any[]): SundryRow[] =>
  rows.map((r: any) => ({
    ...r,
    rate: r.rate ? Number(r.rate).toFixed(2) : r.rate,
    amount: r.amount ? Number(r.amount).toFixed(2) : r.amount,
  }));

const emptyLine = (): InvoiceLineItem => ({
  id: crypto.randomUUID(),
  itemId: "",
  itemName: "",
  qty: 0,
  rate: 0,
  weight: 0,
  discountAmount: 0,
  taxPercent: 0,
  amount: 0,
  taxAmount: 0,
  total: 0,
});

// ---- Sales-product helpers (invoice items reference SALES products, expanded to components
//      by the backend). Mirror the Sales Order / Quotation forms so all three are consistent. ----
const SP_COMPONENTS = (sp: any): any[] =>
  (sp?.components || []).filter((c: any) => c?.componentProduct?.productType === "SALES_PRODUCTION");

/** Unit price of a sales product = Σ (component rate × per-unit qty). */
const computeSalesProductUnitPrice = (sp: any): number =>
  SP_COMPONENTS(sp).reduce((sum: number, c: any) => {
    const cp = c.componentProduct;
    const rate = Number(cp?.rate) || Number(cp?.b2b) || Number(cp?.mrp) || 0;
    return sum + rate * Number(c.quantity || 1);
  }, 0);

/** Weight (kg) of one unit of a sales product = Σ (component weight × per-unit qty). */
const computeSalesProductWeightPerUnit = (sp: any): number =>
  SP_COMPONENTS(sp).reduce((sum: number, c: any) => {
    const cp = c.componentProduct;
    const raw = Number(cp?.weightPerPiece || 0);
    const uom = (cp?.weightUom || "kg").toLowerCase().trim();
    const kg = uom === "g" ? raw / 1000 : raw;
    return sum + kg * Number(c.quantity || 1);
  }, 0);

/** Live sellable stock of a sales product, limited by its scarcest component. */
const computeSalesProductLiveStock = (sp: any, stockMap: Map<string, number>): number => {
  const comps = SP_COMPONENTS(sp);
  if (comps.length === 0) return stockMap.get(String(sp?.id)) ?? 0;
  const possible = comps.map((c: any) => {
    const compStock = stockMap.get(String(c.componentProductId)) ?? 0;
    const perUnit = Number(c.quantity || 1);
    return perUnit > 0 ? Math.floor(compStock / perUnit) : 0;
  });
  return Math.max(0, Math.min(...possible));
};

// ─── Print Formatting helpers ───────────────────────────────────────────
const formatMoney = (val: string | number | null | undefined) => {
  const n = Number(val ?? 0);
  return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const getMobileFromCustomer = (cust: any) => {
  if (!cust) return "";
  const m = cust.mobile;
  if (Array.isArray(m) && m.length > 0) {
    return m[0].number || m[0].value || "";
  }
  if (typeof m === "string") return m;
  return "";
};

const numberToWords = (num: number): string => {
  const a = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
    "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  const inWords = (n: number): string => {
    if (n < 20) return a[n];
    if (n < 100) return b[Math.floor(n / 10)] + (n % 10 ? " " + a[n % 10] : "");
    if (n < 1000) return a[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " + inWords(n % 100) : "");
    if (n < 100000) return inWords(Math.floor(n / 1000)) + " Thousand" + (n % 1000 ? " " + inWords(n % 1000) : "");
    if (n < 10000000) return inWords(Math.floor(n / 100000)) + " Lakh" + (n % 100000 ? " " + inWords(n % 100000) : "");
    return inWords(Math.floor(n / 10000000)) + " Crore" + (n % 10000000 ? " " + inWords(n % 10000000) : "");
  };

  const rounded = Math.round(num);
  if (rounded === 0) return "Zero Only";
  return inWords(rounded) + " Only";
};

// ---- Financial Year and Invoice Number calculations ----
const getFinancialYearForDate = (dateStr: string, settings: any) => {
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return null;

  let startYear = date.getFullYear();
  let fyStartMonth = 3;
  if (settings?.financialYearStart) {
    const sDate = new Date(settings.financialYearStart);
    if (!isNaN(sDate.getTime())) fyStartMonth = sDate.getMonth();
  }

  if (date.getMonth() < fyStartMonth) startYear -= 1;
  const endYear = startYear + 1;
  const fyLabel = `${startYear}-${String(endYear).slice(-2)}`;

  let isCurrentFy = true;
  if (settings?.financialYearStart && settings?.financialYearEnd) {
    const settingsStart = new Date(settings.financialYearStart);
    const settingsEnd = new Date(settings.financialYearEnd);
    if (!isNaN(settingsStart.getTime()) && !isNaN(settingsEnd.getTime())) {
      isCurrentFy = date >= settingsStart && date <= settingsEnd;
    }
  } else {
    const today = new Date();
    let currentFyStartYear = today.getFullYear();
    if (today.getMonth() < fyStartMonth) currentFyStartYear -= 1;
    isCurrentFy = startYear === currentFyStartYear;
  }

  return { startYear, endYear, fyLabel, isCurrentFy };
};

const extractSequenceNumber = (code: string): number => {
  if (!code) return 0;
  const match = code.match(/(\d+)\s*$/);
  return match ? parseInt(match[1], 10) : 0;
};

const calculateInvoiceNumber = (dateStr: string, settings: any, orders: any[]) => {
  if (!settings) return "";
  const fyInfo = getFinancialYearForDate(dateStr, settings);
  if (!fyInfo) return "";
  const { fyLabel, isCurrentFy } = fyInfo;

  let seq = settings.currentSequenceNumber || 1;
  let maxSeq = 0;
  orders.forEach((order: any) => {
    const orderDateStr = order.orderDate || order.invoiceDate || order.createdAt;
    if (!orderDateStr) return;
    const orderFyInfo = getFinancialYearForDate(orderDateStr, settings);
    if (orderFyInfo && orderFyInfo.fyLabel === fyLabel) {
      const orderSeq = extractSequenceNumber(order.orderNo || order.invoiceNo || "");
      if (orderSeq > maxSeq) maxSeq = orderSeq;
    }
  });

  seq = isCurrentFy ? Math.max(seq, maxSeq + 1) : maxSeq + 1;
  const paddedSeq = String(seq).padStart(settings.sequenceLength || 4, "0");
  let preview = settings.formatTemplate || "{PREFIX}-{FY}-{SEQ}";
  preview = preview.replace(/{PREFIX}/g, settings.invoicePrefix || "");
  preview = preview.replace(/{FY}/g, fyLabel);
  preview = preview.replace(/{SEQ}/g, paddedSeq);
  return preview;
};

// ---- Component ----
const SalesInvoiceForm: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const preselectedOrderId: string | undefined = (location.state as any)?.preselectedOrderId;
  const isFreshNav: boolean = Boolean((location.state as any)?.fresh);
  const isEditMode = Boolean(id);
  const dispatch = useDispatch<any>();
  const { data: company } = useSelector((state: any) => state.company);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [customersRaw, setCustomersRaw] = useState<any[]>([]);
  const [items, setItems] = useState<ItemOption[]>([]);
  const [previewInvoiceNo, setPreviewInvoiceNo] = useState<string>("");
  const [invoiceSettings, setInvoiceSettings] = useState<any>(null);
  const [allOrders, setAllOrders] = useState<any[]>([]);

  const [customerId, setCustomerId] = useState("");
  const [invoiceDate, setInvoiceDate] = useState<string>(new Date().toISOString().split("T")[0]);
  const [dueDate, setDueDate] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<InvoiceLineItem[]>([emptyLine()]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [salesOrders, setSalesOrders] = useState<any[]>([]);
  const [salesProducts, setSalesProducts] = useState<any[]>([]);
  const [expandedLineId, setExpandedLineId] = useState<string | null>(null);
  const [excludedComponents, setExcludedComponents] = useState<Record<string, Set<string>>>({});
  const [discountType, setDiscountType] = useState<string>("PERCENT");
  const [discountValue, setDiscountValue] = useState<string>("0.00");
  const [originalInvoiceAmount, setOriginalInvoiceAmount] = useState<number>(0);
  const [originalLineQtys, setOriginalLineQtys] = useState<Record<string, number>>({});
  const [billingAddress, setBillingAddress] = useState({ line1: "", city: "", state: "", pincode: "" });
  const [customerAddresses, setCustomerAddresses] = useState<any[]>([]);
  const [selectedShippingIdx, setSelectedShippingIdx] = useState<number>(0);
  const [newShippingAddress, _setNewShippingAddress] = useState({ line1: "", city: "", state: "", pincode: "" });
  const [addingNewAddress, setAddingNewAddress] = useState(false);
  const [editInvoiceSalesOrder, setEditInvoiceSalesOrder] = useState<any>(null);
  const [selectedSalesOrderId, setSelectedSalesOrderId] = useState("");
  const [stockMap, setStockMap] = useState<Map<string, number>>(new Map());

  const [chargeRows, setChargeRows] = useState<ChargeRow[]>([]);
  const [sundryRows, setSundryRows] = useState<SundryRow[]>([]);
  const [invoiceStatus, setInvoiceStatus] = useState<string>("DRAFT");
  const [customerTransports, setCustomerTransports] = useState<any[]>([]);

  const [selectedTransport, setSelectedTransport] = useState<any>(null);

  const [numberOfBundle, setNumberOfBundle] = useState<string>("");
  const [dcNo, setDcNo] = useState<string>("");
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [f2Saved, setF2Saved] = useState(false);

  const draftSnapshot = useMemo<SalesInvoiceDraft>(() => ({
    customerId,
    selectedSalesOrderId,
    invoiceDate,
    dueDate,
    notes,
    lines,
    chargeRows,
    sundryRows,
    discountType,
    discountValue,
    numberOfBundle,
    dcNo,
    selectedTransport,
    billingAddress,
    selectedShippingIdx,
    excludedComponents: Object.fromEntries(
      Object.entries(excludedComponents).map(([k, v]) => [k, Array.from(v as Set<string>)])
    ),
  }), [customerId, selectedSalesOrderId, invoiceDate, dueDate, notes, lines, chargeRows, sundryRows, discountType, discountValue, numberOfBundle, dcNo, selectedTransport, billingAddress, selectedShippingIdx, excludedComponents]);

  const { pendingDraft, markRestored, clearDraft } = useFormDraft<SalesInvoiceDraft>({
    storageKey: "sunsea:sales-invoice:create-draft",
    enabled: !isEditMode && !f2Saved,
    snapshot: draftSnapshot,
    skipRestore: Boolean(preselectedOrderId) || isFreshNav,
  });

  const formRef = useRef<HTMLFormElement>(null);
  const handleFormKeyDown = useFormKeyboardNav(formRef);
  const itemsTableRef = useRef<HTMLDivElement>(null);
  const sundryTableRef = useRef<HTMLDivElement>(null);
  const f2MovedToSundryRef = useRef(false);
  const f2SavedRef = useRef(false);
  const lastF2AtRef = useRef(0);
  const savingRef = useRef(false);
  const showPrintModalRef = useRef(false);
  const printModalDialogRef = useRef<HTMLDivElement>(null);
  const handleF2Ref = useRef<() => void>(() => {});

  useEffect(() => { savingRef.current = saving; }, [saving]);
  useEffect(() => { showPrintModalRef.current = showPrintModal; }, [showPrintModal]);

  // Auto-focus Print button & handle Enter / Arrow / Tab inside Sales Invoice Print Preview Modal
  useEffect(() => {
    if (!showPrintModal) return;
    const focusTimer = setTimeout(() => {
      const printBtn = printModalDialogRef.current?.querySelector<HTMLButtonElement>("[data-invoice-print-btn]");
      printBtn?.focus();
    }, 50);

    const handlePrintModalKeys = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Tab") {
        const btns = Array.from(
          printModalDialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? []
        );
        if (btns.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
        const prev = e.key === "ArrowLeft" || (e.key === "Tab" && e.shiftKey);
        const nextIdx = prev
          ? (idx <= 0 ? btns.length - 1 : idx - 1)
          : (idx === -1 || idx >= btns.length - 1 ? 0 : idx + 1);
        btns[nextIdx].focus();
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const active = document.activeElement as HTMLElement | null;
        if (active && printModalDialogRef.current?.contains(active) && active.tagName === "BUTTON") {
          (active as HTMLButtonElement).click();
        } else {
          const printBtn = printModalDialogRef.current?.querySelector<HTMLButtonElement>("[data-invoice-print-btn]");
          if (printBtn) printBtn.click();
          else window.print();
        }
      }
    };

    window.addEventListener("keydown", handlePrintModalKeys, true);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener("keydown", handlePrintModalKeys, true);
    };
  }, [showPrintModal]);

  const focusFieldByName = useCallback((name: string) => {
    const el = formRef.current?.querySelector<HTMLElement>(
      `input[name="${name}"][data-nav], [data-nav][name="${name}"], input[name="${name}"]`
    );
    if (el) {
      el.focus();
      return true;
    }
    return false;
  }, []);

  const focusFirstField = useCallback(() => {
    const first = formRef.current?.querySelector<HTMLElement>("[data-nav]:not([disabled])");
    first?.focus();
  }, []);

  useEffect(() => {
    if (loading) return;
    const timer = setTimeout(() => focusFirstField(), 250);
    return () => clearTimeout(timer);
  }, [loading, focusFirstField]);

  // ── Discard / Save Confirmation Modal on Esc or Back ──
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false);
  const lastFocusedElementRef = useRef<HTMLElement | null>(null);

  const isDirty = useMemo(() => {
    if (!isEditMode) {
      if (f2Saved) return false;
      return Boolean(
        customerId ||
        selectedSalesOrderId ||
        notes ||
        numberOfBundle ||
        dcNo ||
        lines.some((l) => Boolean(l.itemId)) ||
        sundryRows.length > 0
      );
    }
    return false;
  }, [isEditMode, f2Saved, customerId, selectedSalesOrderId, notes, numberOfBundle, dcNo, lines, sundryRows]);

  const openDiscardModal = useCallback(() => {
    lastFocusedElementRef.current = document.activeElement as HTMLElement | null;
    setSaveConfirmOpen(true);
  }, []);

  const handleResume = useCallback(() => {
    setSaveConfirmOpen(false);
    if (resetRef.current) { const r = resetRef.current; proceedRef.current = null; resetRef.current = null; r(); }
    setTimeout(() => {
      if (lastFocusedElementRef.current && typeof lastFocusedElementRef.current.focus === "function") {
        lastFocusedElementRef.current.focus();
      } else {
        focusFirstField();
      }
    }, 50);
  }, [focusFirstField]);

  const handleDiscard = useCallback(() => {
    setSaveConfirmOpen(false);
    if (proceedRef.current) { const p = proceedRef.current; proceedRef.current = null; resetRef.current = null; p(); return; }
    discardAndLeave(() => triggerSafeBack());
  }, [navigate]);

  // Ref to remember blocker's proceed()/reset() from the current block-attempt
  // so the existing discard modal can drive them from its buttons.
  const proceedRef = useRef<(() => void) | null>(null);
  const resetRef = useRef<(() => void) | null>(null);
  useDirtyNavGuard(isDirty, (proceed, reset) => {
    proceedRef.current = proceed;
    resetRef.current = reset;
    setSaveConfirmOpen(true);
  });

  const handleBack = useCallback(() => {
    if (isDirty) {
      openDiscardModal();
    } else {
      triggerSafeBack();
    }
  }, [isDirty, openDiscardModal, navigate]);

  const isDirtyRef = useRef(isDirty);
  useEffect(() => { isDirtyRef.current = isDirty; }, [isDirty]);
  const saveConfirmOpenRef = useRef(saveConfirmOpen);
  useEffect(() => { saveConfirmOpenRef.current = saveConfirmOpen; }, [saveConfirmOpen]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector("[data-select-portal], [data-dropdown-open='true'], [role='dialog']:not([aria-hidden='true'])")) return;

      e.preventDefault();
      e.stopPropagation();

      if (showPrintModalRef.current) {
        setShowPrintModal(false);
      } else if (saveConfirmOpenRef.current) {
        handleResume();
      } else if (isDirtyRef.current) {
        openDiscardModal();
      } else {
        triggerSafeBack();
      }
    };
    window.addEventListener("keydown", handleEsc, { capture: true });
    return () => window.removeEventListener("keydown", handleEsc, { capture: true });
  }, [handleResume, openDiscardModal, navigate]);

  useEffect(() => {
    dispatch(fetchCompany());
  }, [dispatch]);

  // ---- Load existing invoice (edit mode) ----
  useEffect(() => {
    if (!id) return;
    salesInvoiceService.fetchById(id)
      .then((invoice: any) => {
        if (!invoice) return;
        if (invoice.status === "PAID") {
          toast.error("Fully paid invoices cannot be edited");
          navigate("/sales-invoices");
          return;
        }
        setInvoiceStatus(invoice.status || "DRAFT");
        setCustomerId(invoice.customerId || "");
        setSelectedSalesOrderId(invoice.salesOrderId ? String(invoice.salesOrderId) : "");
        if (invoice.transport) setSelectedTransport(invoice.transport);
        if (invoice.numberOfBundle != null) setNumberOfBundle(String(invoice.numberOfBundle));
        if (invoice.dcNo) setDcNo(invoice.dcNo);
        if (invoice.salesOrder) {
          setEditInvoiceSalesOrder(invoice.salesOrder);
        }
        // Fetch full sales order to get addresses, bill sundry, and correct item mapping
        if (invoice.salesOrderId) {
          salesOrderService.fetchById(invoice.salesOrderId).then((fullOrder: any) => {
            if (!fullOrder) return;
            setEditInvoiceSalesOrder(fullOrder);
            const cust = fullOrder.customer;
            const addresses = cust?.addresses || [];
            setCustomerAddresses(addresses);
            setCustomerTransports(cust?.transports || []);
            const defaultAddr = addresses[0]?.address || {};
            setBillingAddress({
              line1: fullOrder.billingAddressLine1 || cust?.billingAddressLine1 || defaultAddr.addressLine1 || "",
              city: fullOrder.billingCity || cust?.billingCity || defaultAddr.city || "",
              state: fullOrder.billingState || cust?.billingState || defaultAddr.state || "",
              pincode: fullOrder.billingPincode || cust?.billingPincode || defaultAddr.pincode || "",
            });
            setSelectedShippingIdx(0);
            // In edit mode, invoice items are already loaded from invoice.items (lines 404-417)
            // with the correct unitPrice. Do NOT rebuild/overwrite from order items here,
            // as the recalculation can produce incorrect unit prices.
            // Bill sundry is already loaded from invoice.billSundry or invoice.salesOrder.billSundry
            // at lines 379-383. Only fall back to fullOrder if invoice had no sundry at all.
            setSundryRows(prev => {
              if (prev.length > 0) return prev;
              if (Array.isArray(fullOrder.billSundry) && fullOrder.billSundry.length > 0) {
                return fmtSundry(fullOrder.billSundry);
              }
              return prev;
            });
          }).catch(() => { });
        }
        if (invoice.invoiceDate) setInvoiceDate(invoice.invoiceDate.split("T")[0]);
        if (invoice.dueDate) setDueDate(invoice.dueDate.split("T")[0]);
        setNotes(invoice.notes || "");
        setPreviewInvoiceNo(invoice.invoiceNo || "");
        setOriginalInvoiceAmount(Number(invoice.grandTotal || 0));

        if (invoice.items?.length > 0) {
          const newExcluded: Record<string, Set<string>> = {};
          const origQtys: Record<string, number> = {};
          let parsedNarration: any = {};
          try {
            if (invoice.narration) parsedNarration = JSON.parse(invoice.narration);
          } catch (e) { }

          const loadedLines = invoice.items.map((item: any) => {
            const lineId = crypto.randomUUID();
            const itemId = String(item.productId || "");
            const qty = Number(item.quantity) || 0;
            if (itemId) origQtys[itemId] = (origQtys[itemId] || 0) + qty;

            if (parsedNarration.__excludedComponents__ && parsedNarration.__excludedComponents__[itemId]) {
              newExcluded[lineId] = new Set(parsedNarration.__excludedComponents__[itemId]);
            } else if (Array.isArray(item.excludedComponents)) {
              newExcluded[lineId] = new Set(item.excludedComponents);
            }

            return {
              id: lineId,
              itemId,
              itemName: item.product?.productName || "Unknown Item",
              qty: Number(item.quantity) || 0,
              rate: Number(item.unitPrice) || 0,
              weight: Number(item.weight) || 0,
              discountAmount: Number(item.discountAmount) || 0,
              taxPercent: Number(item.taxRate) || (Number(item.cgstRate || 0) + Number(item.sgstRate || 0) + Number(item.igstRate || 0)),
              amount: Number(item.lineTotal) || (Number(item.quantity) * Number(item.unitPrice)),
              taxAmount: Number(item.taxAmount) || 0,
              total: (Number(item.lineTotal) || 0) + (Number(item.taxAmount) || 0),
              fromOrder: true,
            };
          });
          setLines(loadedLines);
          setExcludedComponents(newExcluded);
          setOriginalLineQtys(origQtys);
        }
        setChargeRows(parseChargeRowsFromNarration((invoice as any).narration));

        // Load bill sundry from invoice or its sales order
        if (Array.isArray((invoice as any).billSundry) && (invoice as any).billSundry.length > 0) {
          setSundryRows(fmtSundry((invoice as any).billSundry));
        } else if (invoice.salesOrder && Array.isArray((invoice.salesOrder as any).billSundry)) {
          setSundryRows(fmtSundry((invoice.salesOrder as any).billSundry));
        }
      })
      .catch(() => {
        toast.error("Failed to load sales invoice details");
        navigate("/sales-invoices");
      });
  }, [id, navigate]);

  // ---- Load dropdown data ----
  useEffect(() => {
    Promise.all([
      customerService.fetchAll({ limit: 1000 } as any).catch(() => ({ customers: [] })),
      productService.fetchAll().catch(() => []),
      invoiceSettingsService.getConfig().catch(() => null),
      salesInvoiceService.fetchAll({ pageSize: 100 }).catch(() => ({ data: [] } as any)),
      salesOrderService.fetchAll({ pageSize: 500 }).catch(() => ({ data: [] } as any)),
      finishedGoodsStockService.fetchAll().catch(() => []),
      salesProductService.fetchAll().catch(() => []),
    ])
      .then(([customerList, productList, settings, ordersResponse, salesOrdersResponse, fgStockResponse, salesProductsData]) => {
        const customersArray = Array.isArray(customerList)
          ? customerList
          : (customerList as any)?.customers || (customerList as any)?.data || [];
        setCustomers(customersArray.map((c: any) => ({
          id: c.id,
          name: c.firmName || c.displayName || c.customerCode || "Unknown Customer",
        })));
        setCustomersRaw(customersArray);

        setItems((productList || [])
          .filter((p: any) => p.productType === 'SALES_PRODUCTION')
          .map((p: any) => ({
            id: String(p.id),
            name: p.productName,
            defaultRate: Number(p.rate) || Number(p.mrp) || Number(p.b2b) || 0,
            gstRate: Number(p.gstRate) || 0,
            gradeRates: p.gradeRates && typeof p.gradeRates === "object" ? p.gradeRates : null,
          })));

        const ordersList = ordersResponse?.data || (ordersResponse as any)?.orders || [];
        setAllOrders(ordersList);

        const rawSalesOrdersList: any[] = salesOrdersResponse?.data || (salesOrdersResponse as any)?.orders || [];
        setSalesOrders(rawSalesOrdersList.filter((so: any) => so && ['CONFIRMED', 'QUOTED'].includes(so.status)));

        const fgList: any[] = Array.isArray(fgStockResponse) ? fgStockResponse : (fgStockResponse as any).data || [];
        const fgStockMap = new Map<string, number>();
        fgList.forEach((fg: any) => {
          const prodId = (fg.productItemId || fg.productId)?.toString();
          if (prodId) fgStockMap.set(prodId, (fgStockMap.get(prodId) || 0) + Number(fg.onHandQty || 0));
        });
        setStockMap(fgStockMap);

        const spList = Array.isArray(salesProductsData) ? salesProductsData.filter((sp: any) => sp.isActive !== false) : [];
        setSalesProducts(spList);

        if (settings) {
          setInvoiceSettings(settings);
          if (!id) {
            const todayStr = new Date().toISOString().split("T")[0];
            setPreviewInvoiceNo(calculateInvoiceNumber(todayStr, settings, ordersList));
          }
        }

        // Auto-populate when navigated from Quotation List
        if (preselectedOrderId) {
          salesOrderService.fetchById(preselectedOrderId)
            .then((fullOrder: any) => {
              if (!fullOrder) return;
              const custId = fullOrder.customerId?.toString() || fullOrder.customer?.id?.toString() || "";
              if (custId) setCustomerId(custId);
              setSelectedSalesOrderId(String(fullOrder.id));
              setSalesOrders((prev: any[]) => {
                const exists = prev.some((o: any) => String(o.id) === String(fullOrder.id));
                return exists ? prev : [...prev, fullOrder];
              });
              const mapped = mapOrderToLines(fullOrder, spList);
              if (mapped.length > 0) setLines(mapped);
              setChargeRows(parseChargeRowsFromNarration((fullOrder as any).narration));
            })
            .catch(() => { })
            .finally(() => markRestored());
        } else if (pendingDraft) {
          const d = pendingDraft;
          setCustomerId(d.customerId || "");
          setSelectedSalesOrderId(d.selectedSalesOrderId || "");
          setInvoiceDate(d.invoiceDate || invoiceDate);
          setDueDate(d.dueDate || "");
          setNotes(d.notes || "");
          if (Array.isArray(d.lines) && d.lines.length) setLines(d.lines);
          if (Array.isArray(d.chargeRows)) setChargeRows(d.chargeRows);
          if (Array.isArray(d.sundryRows)) setSundryRows(d.sundryRows);
          setDiscountType(d.discountType || discountType);
          setDiscountValue(d.discountValue || discountValue);
          setNumberOfBundle(d.numberOfBundle || "");
          setDcNo(d.dcNo || "");
          if (d.selectedTransport) setSelectedTransport(d.selectedTransport);
          if (d.billingAddress) setBillingAddress(d.billingAddress);
          if (typeof d.selectedShippingIdx === "number") setSelectedShippingIdx(d.selectedShippingIdx);
          if (d.excludedComponents) {
            setExcludedComponents(
              Object.fromEntries(Object.entries(d.excludedComponents).map(([k, v]) => [k, new Set(v as string[])])) as Record<string, Set<string>>
            );
          }
          // Re-derive address/transport option lists for the restored customer so dropdowns populate.
          // Mirrors the customer onChange handler (~line 2598-2623).
          const restoredCust = customersArray.find((c: any) => String(c.id) === String(d.customerId));
          if (restoredCust) {
            const addresses = restoredCust.addresses || [];
            const transports = restoredCust.transports || [];
            setCustomerAddresses(addresses);
            setCustomerTransports(transports);
            // Only override transport from draft if the draft had one; otherwise keep draft-restored value
            if (!d.selectedTransport && transports.length === 1) {
              setSelectedTransport(transports[0]);
            }
            // Only override billing address from draft if the draft had none
            if (!d.billingAddress || (!d.billingAddress.line1 && !d.billingAddress.city)) {
              const defaultAddr = addresses[0]?.address || {};
              setBillingAddress({
                line1: defaultAddr.addressLine1 || "",
                city: defaultAddr.city || "",
                state: defaultAddr.state || "",
                pincode: defaultAddr.pincode || "",
              });
            }
          }
          markRestored();
        } else {
          markRestored();
        }
      })
      .catch(() => { toast.error("Failed to load customers/items"); markRestored(); })
      .finally(() => setLoading(false));
  }, []);

  // Recalculate invoice number when date changes
  useEffect(() => {
    if (!id && invoiceDate && invoiceSettings) {
      setPreviewInvoiceNo(calculateInvoiceNumber(invoiceDate, invoiceSettings, allOrders));
    }
  }, [id, invoiceDate, invoiceSettings, allOrders]);

  // Expose the selected customer's ledger to the global Ctrl+L shortcut so it
  // deep-links straight to that customer's statement (Standard / One Account).
  useEffect(() => {
    let cancelled = false;
    const cust = customersRaw.find((c: any) => String(c.id) === String(customerId));
    if (!customerId || !cust) {
      setCurrentLedgerContext(null);
      return;
    }
    const directId = (cust as any).accountLedger?.id ?? (cust as any).ledgerId ?? null;
    if (directId) {
      setCurrentLedgerContext(Number(directId));
      return;
    }
    // Fallback (works even before the backend include ships): resolve the
    // AccountLedger id by its exact code convention CUST-<customerCode>.
    const code = (cust as any).customerCode;
    if (!code) { setCurrentLedgerContext(null); return; }
    const expectedCode = `CUST-${code}`;
    accountService.fetchLedgers({ search: expectedCode, limit: 10 } as any)
      .then((res: any) => {
        if (cancelled) return;
        const list: any[] = Array.isArray(res?.ledgers) ? res.ledgers : [];
        // Exact match only — never guess with list[0], which could belong to a
        // different customer (e.g. CUST-001 also matches CUST-0012 in a search,
        // or customerId may be absent from the list response).
        const match = list.find(
          (l: any) => l.code === expectedCode || (l.customerId && String(l.customerId) === String(customerId))
        );
        setCurrentLedgerContext(match?.id ? Number(match.id) : null);
      })
      .catch(() => { if (!cancelled) setCurrentLedgerContext(null); });
    return () => { cancelled = true; };
  }, [customerId, customersRaw]);

  // Clear the register when leaving the page.
  useEffect(() => () => setCurrentLedgerContext(null), []);

  const loadCustomerOrders = useCallback((custId?: string) => {
    if (!custId) {
      salesOrderService.fetchAll({ pageSize: 500 })
        .then((res: any) => {
          const list = (res?.data || (res as any)?.orders || res || []).filter((so: any) => so && ['CONFIRMED', 'QUOTED'].includes(so.status));
          setSalesOrders(list);
        })
        .catch(() => { });
      return;
    }
    salesOrderService.fetchAll({ customerId: custId, pageSize: 500 })
      .then((res: any) => {
        const list = (res?.data || (res as any)?.orders || res || []).filter((so: any) => so && ['CONFIRMED', 'QUOTED'].includes(so.status));
        setSalesOrders((prev: any[]) => {
          const map = new Map<string, any>();
          prev.forEach((o: any) => map.set(String(o.id), o));
          list.forEach((o: any) => map.set(String(o.id), o));
          return Array.from(map.values());
        });
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    if (customerId) loadCustomerOrders(customerId);
  }, [customerId, loadCustomerOrders]);

  useSocketSync("salesOrder", undefined, () => {
    loadCustomerOrders(customerId);
  });

  // ── Helper: map a full sales-order/quotation into invoice line items.
  const mapOrderToLines = (fullOrder: any, activeSalesProducts: any[] = salesProducts): InvoiceLineItem[] => {
    const orderItems: any[] = fullOrder.items || [];
    if (orderItems.length === 0) return [];

    const result: InvoiceLineItem[] = [];
    const processedIds = new Set<any>();

    // Group items by salesProductId to show sales products instead of production products
    const grouped = new Map<string, any[]>();
    orderItems.forEach((item: any) => {
      const spId = item.salesProductId ? String(item.salesProductId) : null;
      if (spId) {
        if (!grouped.has(spId)) grouped.set(spId, []);
        grouped.get(spId)!.push(item);
      }
    });

    // Process grouped items (sales products)
    grouped.forEach((items, spIdStr) => {
      const sp = activeSalesProducts.find((s: any) => String(s.id) === spIdStr);
      items.forEach((oi: any) => processedIds.add(oi.id || oi.productId));

      const spComps = (sp?.components || []).filter((c: any) => c.componentProduct?.productType === "SALES_PRODUCTION");
      const firstItem = items[0];

      // Calculate order qty from first component's perUnit
      const matchingComp = spComps.find((c: any) => String(c.componentProductId) === String(firstItem.productId));
      const perUnit = Number(matchingComp?.quantity || 1);
      const orderQty = Math.max(1, Math.round(Number(firstItem.quantity || 1) / perUnit));

      // Sum up the total price across all component items
      const totalPrice = items.reduce((sum: number, oi: any) => {
        const rate = Number(oi.quotationUnitPrice) > 0 ? Number(oi.quotationUnitPrice)
          : Number(oi.unitPrice) > 0 ? Number(oi.unitPrice)
            : Number(oi.rate) || 0;
        return sum + rate * Number(oi.quantity || 0);
      }, 0);
      const unitPrice = orderQty > 0 ? Math.round((totalPrice / orderQty) * 100) / 100 : 0;

      // Get GST from order item; fall back to sales product's gstRate if order has 0%
      let taxPercent = Number(firstItem.igstRate) > 0
        ? Number(firstItem.igstRate)
        : (Number(firstItem.cgstRate || 0) + Number(firstItem.sgstRate || 0));
      if (taxPercent === 0 && sp) {
        taxPercent = Number(sp.gstRate || 0);
      }

      const amount = orderQty * unitPrice;
      const taxAmount = (amount * taxPercent) / 100;

      // Calculate weight from component products (always in kg)
      let weightPerUnit = 0;
      spComps.forEach((c: any) => {
        const rawWeight = Number(c.componentProduct?.weightPerPiece || 0);
        const wUom = (c.componentProduct?.weightUom || "kg").toLowerCase().trim();
        const weightInKg = wUom === "g" ? rawWeight / 1000 : rawWeight;
        weightPerUnit += weightInKg * Number(c.quantity || 1);
      });

      result.push({
        id: crypto.randomUUID(),
        itemId: spIdStr,
        itemName: sp?.salesProductName || sp?.salesProductCode || `Sales Product #${spIdStr}`,
        qty: orderQty,
        rate: unitPrice,
        weight: Math.round(weightPerUnit * orderQty * 100) / 100,
        discountAmount: 0,
        taxPercent,
        amount,
        taxAmount,
        total: amount + taxAmount,
        fromOrder: true,
      });
    });

    // Fallback for items without salesProductId (legacy data or unlinked items matching sales products)
    const remaining = orderItems.filter((oi: any) => !processedIds.has(oi.id || oi.productId));
    if (remaining.length > 0) {
      activeSalesProducts.forEach((sp: any) => {
        const spComps = (sp?.components || []).filter(
          (c: any) => c.componentProduct?.productType === "SALES_PRODUCTION"
        );
        const matching = remaining.filter((oi: any) =>
          !processedIds.has(oi.id || oi.productId) &&
          spComps.some((c: any) => String(c.componentProductId) === String(oi.productId))
        );
        if (matching.length > 0) {
          matching.forEach((oi: any) => processedIds.add(oi.id || oi.productId));
          const first = matching[0];
          const comp = spComps.find((c: any) => String(c.componentProductId) === String(first.productId));
          const perUnit = Number(comp?.quantity || 1);
          const orderQty = Math.max(1, Math.round(Number(first.quantity || 1) / perUnit));

          const totalPrice = matching.reduce((sum: number, oi: any) => {
            const rate = Number(oi.quotationUnitPrice) > 0 ? Number(oi.quotationUnitPrice)
              : Number(oi.unitPrice) > 0 ? Number(oi.unitPrice)
                : Number(oi.rate) || 0;
            return sum + rate * Number(oi.quantity || 0);
          }, 0);
          const unitPrice = orderQty > 0 ? Math.round((totalPrice / orderQty) * 100) / 100 : 0;

          let taxPercent = Number(first.igstRate) > 0
            ? Number(first.igstRate)
            : (Number(first.cgstRate || 0) + Number(first.sgstRate || 0));
          if (taxPercent === 0) {
            taxPercent = Number(sp.gstRate || 0);
          }

          const amount = orderQty * unitPrice;
          const taxAmount = (amount * taxPercent) / 100;

          let weightPerUnit = 0;
          spComps.forEach((c: any) => {
            const rawWeight = Number(c.componentProduct?.weightPerPiece || 0);
            const wUom = (c.componentProduct?.weightUom || "kg").toLowerCase().trim();
            const weightInKg = wUom === "g" ? rawWeight / 1000 : rawWeight;
            weightPerUnit += weightInKg * Number(c.quantity || 1);
          });

          result.push({
            id: crypto.randomUUID(),
            itemId: String(sp.id),
            itemName: sp.salesProductName || sp.salesProductCode || `Sales Product #${sp.id}`,
            qty: orderQty,
            rate: unitPrice,
            weight: Math.round(weightPerUnit * orderQty * 100) / 100,
            discountAmount: 0,
            taxPercent,
            amount,
            taxAmount,
            total: amount + taxAmount,
            fromOrder: true,
          });
        }
      });
    }

    // Process any remaining ungrouped items (standalone production products)
    const trulyUngrouped = orderItems.filter((oi: any) => !processedIds.has(oi.id || oi.productId));
    trulyUngrouped.forEach((item: any) => {
      const qty = Number(item.quantity || item.qty || 1);
      let rate = 0;
      if (Number(item.quotationUnitPrice) > 0) rate = Number(item.quotationUnitPrice);
      else if (Number(item.unitPrice) > 0) rate = Number(item.unitPrice);
      else if (Number(item.rate) > 0) rate = Number(item.rate);
      let taxPercent = Number(item.igstRate) > 0
        ? Number(item.igstRate)
        : (Number(item.cgstRate || 0) + Number(item.sgstRate || 0));
      if (taxPercent === 0) {
        const productMatch = items.find((i) => i.id === String(item.productId));
        if (productMatch) taxPercent = productMatch.gstRate ?? 0;
      }
      const amount = qty * rate;
      const taxAmount = (amount * taxPercent) / 100;
      result.push({
        id: crypto.randomUUID(),
        itemId: String(item.productId || ""),
        itemName: item.product?.productName || item.productName || "Unknown Item",
        qty, rate,
        weight: (() => { const rw = Number(item.product?.weightPerPiece || 0); const wu = (item.product?.weightUom || "kg").toLowerCase().trim(); return Math.round((wu === "g" ? rw / 1000 : rw) * qty * 100) / 100; })(),
        discountAmount: 0, taxPercent, amount, taxAmount, total: amount + taxAmount,
        fromOrder: true,
      });
    });

    return result;
  };

  const handleSalesOrderChange = async (soId: string) => {
    setSelectedSalesOrderId(soId);
    if (!soId) {
      setCustomerId("");
      setLines([emptyLine()]);
      setSundryRows([]);
      setChargeRows([]);
      setDiscountType("PERCENT");
      setDiscountValue("");
      setBillingAddress({ line1: "", city: "", state: "", pincode: "" });
      setCustomerAddresses([]);
      setSelectedShippingIdx(0);
      setAddingNewAddress(false);
      setCustomerTransports([]);
      setSelectedTransport(null);
      setExcludedComponents({});
      setExpandedLineId(null);
      setDueDate("");
      setNumberOfBundle("");
      setDcNo("");
      setNotes("");
      setErrors({});
      loadCustomerOrders("");
      return;
    }
    try {
      // Refresh stock data to get latest values
      const freshStock = await finishedGoodsStockService.fetchAll().catch(() => []);
      const freshList: any[] = Array.isArray(freshStock) ? freshStock : (freshStock as any).data || [];
      const freshMap = new Map<string, number>();
      freshList.forEach((fg: any) => {
        const prodId = (fg.productItemId || fg.productId)?.toString();
        if (prodId) freshMap.set(prodId, (freshMap.get(prodId) || 0) + Number(fg.onHandQty || 0));
      });
      setStockMap(freshMap);

      const fullOrder = await salesOrderService.fetchById(soId);
      if (!fullOrder) return;
      const orderCustId = fullOrder.customerId?.toString() || fullOrder.customer?.id?.toString() || "";
      if (orderCustId) {
        setCustomerId(orderCustId);
        setErrors((prev) => {
          const next = { ...prev };
          delete next.customerId;
          return next;
        });
      }

      setSalesOrders((prev: any[]) => {
        const exists = prev.some((o: any) => String(o.id) === String(fullOrder.id));
        return exists ? prev : [...prev, fullOrder];
      });

      const mapped = mapOrderToLines(fullOrder);
      if (mapped.length > 0) setLines(mapped);
      setChargeRows(parseChargeRowsFromNarration((fullOrder as any).narration));

      // Load bill sundry from sales order
      if (Array.isArray((fullOrder as any).billSundry) && (fullOrder as any).billSundry.length > 0) {
        setSundryRows(fmtSundry((fullOrder as any).billSundry));
      } else {
        setSundryRows([]);
      }

      // Detect excluded components: compare order items vs sales product components
      const orderItems: any[] = fullOrder.items || [];
      const orderProductIds = new Set(orderItems.map((oi: any) => String(oi.productId)));
      const newExcluded: Record<string, Set<string>> = {};
      mapped.forEach((line) => {
        const sp = salesProducts.find((s: any) => String(s.id) === line.itemId);
        const spComps = (sp?.components || []).filter((c: any) => c.componentProduct?.productType === "SALES_PRODUCTION");
        const excluded = new Set<string>();
        spComps.forEach((c: any) => {
          if (!orderProductIds.has(String(c.componentProductId))) {
            excluded.add(String(c.componentProductId));
          }
        });
        if (excluded.size > 0) newExcluded[line.id] = excluded;
      });
      setExcludedComponents(newExcluded);

      // Load discount from sales order
      if ((fullOrder as any).orderDiscountType) setDiscountType((fullOrder as any).orderDiscountType);
      if ((fullOrder as any).orderDiscountValue != null) setDiscountValue(String((fullOrder as any).orderDiscountValue));
      else setDiscountValue("");

      // Populate address and transports from order/customer
      const o = fullOrder as any;
      const cust = o.customer || (orderCustId ? customersRaw.find((c: any) => String(c.id) === orderCustId) : null);
      const addresses = cust?.addresses || [];
      const transports = cust?.transports || [];
      setCustomerAddresses(addresses);
      setCustomerTransports(transports);

      if (o.transport) {
        setSelectedTransport(o.transport);
      } else if (transports.length === 1) {
        setSelectedTransport(transports[0]);
      }

      const defaultAddr = addresses[0]?.address || {};
      setBillingAddress({
        line1: o.billingAddressLine1 || defaultAddr.addressLine1 || "",
        city: o.billingCity || defaultAddr.city || "",
        state: o.billingState || defaultAddr.state || "",
        pincode: o.billingPincode || defaultAddr.pincode || "",
      });
      setSelectedShippingIdx(0);
      setAddingNewAddress(false);
    } catch {
      // silently ignore
    }
  };

  // ---- Resolve grade-specific price for a product ----
  const getGradeRate = useCallback((product: ItemOption): number => {
    const selectedCustomer = customersRaw.find((c) => String(c.id) === customerId);
    const gradeName = selectedCustomer?.customerGrade?.name;
    if (gradeName && product.gradeRates) {
      const gClean = gradeName.toUpperCase().replace(/[^A-Z0-9]/g, "");
      for (const [k, val] of Object.entries(product.gradeRates)) {
        const kClean = k.toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (kClean === gClean || kClean.endsWith(gClean) || gClean.endsWith(kClean)) {
          if (val != null && !isNaN(Number(val)) && Number(val) > 0) {
            return Number(val);
          }
        }
      }
    }
    return product.defaultRate;
  }, [customersRaw, customerId]);

  const getComponentGradePrice = useCallback((comp: any): number => {
    const compId = String(comp?.componentProductId || comp?.componentProduct?.id || "");
    const itemOpt = items.find((i) => i.id === compId);
    if (itemOpt) return getGradeRate(itemOpt);

    const cp = comp?.componentProduct;
    if (!cp) return 0;
    const fallbackOpt: ItemOption = {
      id: compId,
      name: cp.productName || "",
      defaultRate: Number(cp.rate) || Number(cp.b2b) || Number(cp.mrp) || 0,
      gstRate: Number(cp.gstRate) || 0,
      gradeRates: cp.gradeRates && typeof cp.gradeRates === "object" ? cp.gradeRates : null,
    };
    return getGradeRate(fallbackOpt);
  }, [items, getGradeRate]);

  // ---- Line item handlers ----
  const recalcLine = (line: InvoiceLineItem): InvoiceLineItem => {
    const amount = line.qty * line.rate;
    const taxableAmount = amount - (line.discountAmount || 0);
    const taxAmount = (taxableAmount * line.taxPercent) / 100;
    return { ...line, amount, taxAmount, total: taxableAmount + taxAmount };
  };

  const updateLine = (lineId: string, field: keyof InvoiceLineItem, value: any) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line;
        const updated = { ...line, [field]: value };
        if (field === "itemId") {
          const selected = items.find((i) => i.id === value);
          if (selected) {
            updated.itemName = selected.name;
            updated.rate = getGradeRate(selected);
            updated.discountAmount = 0;
            updated.taxPercent = selected.gstRate ?? 0;
            updated.amount = updated.qty * updated.rate;
          }
        } else if (field === "qty" || field === "rate" || field === "discountAmount") {
          const oldQty = line.qty || 1;
          const qty = field === "qty" ? Number(value) : updated.qty;
          const rate = field === "rate" ? Number(value) : updated.rate;
          const disc = field === "discountAmount" ? Number(value) : updated.discountAmount;
          updated.qty = qty;
          updated.rate = rate;
          updated.discountAmount = disc;
          updated.amount = qty * rate;
          // Recalculate weight proportionally when qty changes
          if (field === "qty") {
            let weightPerUnit = 0;
            if (line.weight > 0 && oldQty > 0) {
              weightPerUnit = line.weight / oldQty;
            } else if (updated.itemId) {
              const sp = salesProducts.find((s: any) => String(s.id) === updated.itemId);
              weightPerUnit = sp ? computeSalesProductWeightPerUnit(sp) : 0;
            }
            updated.weight = Math.round(weightPerUnit * qty * 100) / 100;
          }
        } else if (field === "amount") {
          const amt = Number(value);
          updated.amount = amt;
          if (updated.qty > 0) updated.rate = amt / updated.qty;
        }
        return recalcLine(updated);
      })
    );
  };

  const isInterState = useMemo(() => {
    const selectedCustomer = customersRaw.find((c) => String(c.id) === customerId);
    if (!company?.state || !selectedCustomer?.billingState) return false;
    return company.state.toLowerCase().trim() !== selectedCustomer.billingState.toLowerCase().trim();
  }, [company, customersRaw, customerId]);

  // Recalculate line prices when customer changes (grade-based pricing)
  const prevCustomerIdRef = useRef(customerId);
  useEffect(() => {
    if (prevCustomerIdRef.current === customerId) return;
    prevCustomerIdRef.current = customerId;
    if (!customerId) return;
    setLines((prev) =>
      prev.map((line) => {
        if (!line.itemId || line.fromOrder) return line;
        const sp = salesProducts.find((s: any) => String(s.id) === line.itemId);
        let newRate: number | null = null;
        if (sp) {
          const spComps = SP_COMPONENTS(sp);
          if (spComps.length > 0) {
            const excl = excludedComponents[line.id];
            newRate = spComps.reduce((sum: number, c: any) => {
              if (excl?.has(String(c.componentProductId))) return sum;
              return sum + getComponentGradePrice(c) * Number(c.quantity || 1);
            }, 0);
          }
        }
        if (newRate === null) {
          const product = items.find((i) => i.id === line.itemId);
          if (!product) return line;
          newRate = getGradeRate(product);
        }
        const amount = line.qty * newRate;
        const taxableAmount = amount - (line.discountAmount || 0);
        const taxAmount = (taxableAmount * line.taxPercent) / 100;
        return { ...line, rate: newRate, amount, taxAmount, total: taxableAmount + taxAmount };
      })
    );
  }, [customerId, items, salesProducts, excludedComponents, getGradeRate, getComponentGradePrice]);

  // ---- Auto-calculate due date from customer creditDays ----
  useEffect(() => {
    if (!customerId || !invoiceDate) {
      setDueDate("");
      return;
    }
    const cust = customersRaw.find((c: any) => String(c.id) === customerId);
    const creditDays = Number(cust?.creditDays) || 0;
    if (creditDays > 0) {
      const invDate = new Date(invoiceDate);
      invDate.setDate(invDate.getDate() + creditDays);
      setDueDate(invDate.toISOString().split("T")[0]);
    } else {
      setDueDate("");
    }
  }, [customerId, invoiceDate, customersRaw]);

  // ---- Totals ----
  const totals = useMemo(() => {
    const subTotal = lines.reduce((sum, l) => sum + l.qty * l.rate, 0);
    const perItemDisc = lines.reduce((sum, l) => sum + (l.discountAmount || 0), 0);

    // Order-level discount
    const discNum = Number(discountValue) || 0;
    const rawOrderDisc = discountType === "PERCENT" ? (subTotal * discNum) / 100 : discNum;
    const orderDisc = Math.min(rawOrderDisc, subTotal);
    const totalDiscount = perItemDisc + orderDisc;

    // Recalculate GST on taxable amount (post-discount)
    const taxableAmount = subTotal - totalDiscount;
    let taxTotal = 0;
    if (subTotal > 0) {
      lines.forEach(l => {
        const lineAmount = l.qty * l.rate;
        const share = lineAmount / subTotal;
        const lineTaxable = lineAmount - (totalDiscount * share);
        taxTotal += (lineTaxable * l.taxPercent) / 100;
      });
    }

    const { additions, deductions } = computeChargeTotals(chargeRows);
    // Bill sundry signed net (Discount (+) adds), folded INTO grandTotal so every consumer —
    // the displayed amount, the credit-limit check, and the ledger balance — uses one figure.
    const sundryTotal = sundryRows.reduce((s, r) => {
      const a = Number(r.amount) || 0;
      const o = DEFAULT_SUNDRY_OPTIONS.find((x) => x.value === r.type);
      return s + (o?.sign === -1 ? -a : a);
    }, 0);
    const grandTotal = taxableAmount + taxTotal + additions - deductions + sundryTotal;
    const cgst = isInterState ? 0 : taxTotal / 2;
    const sgst = isInterState ? 0 : taxTotal / 2;
    const igst = isInterState ? taxTotal : 0;
    return { subTotal, totalDiscount, taxTotal, sundryTotal, grandTotal, cgst, sgst, igst, additions, deductions, discountLabel: discNum > 0 ? `${discNum}${discountType === "PERCENT" ? "%" : " Flat"}` : "" };
  }, [lines, isInterState, chargeRows, discountValue, discountType, sundryRows]);

  // ---- Auto-recalculate sundry amounts when subtotal changes ----
  useEffect(() => {
    setSundryRows((prev) => {
      let changed = false;
      const newRows = prev.map((r) => {
        if (!r.type || !r.rate) return r;
        if (r.type.startsWith("BILL_TAX") || r.type.startsWith("DISCOUNT")) {
          const rateNum = Number(r.rate) || 0;
          if (rateNum > 0) {
            const calcAmount = ((totals.subTotal * rateNum) / 100).toFixed(2);
            if (calcAmount !== r.amount) {
              changed = true;
              return { ...r, amount: calcAmount };
            }
          }
        }
        return r;
      });
      return changed ? newRows : prev;
    });
  }, [totals.subTotal]);

  // ---- Credit Limit Check ----
  const limitExceeded = useMemo(() => {
    const cust = customersRaw.find((c) => String(c.id) === customerId);
    return checkCustomerCreditLimit(cust, totals.grandTotal, {
      isEditMode,
      originalAmount: originalInvoiceAmount,
    });
  }, [customersRaw, customerId, totals.grandTotal, isEditMode, originalInvoiceAmount]);

  // ---- Validation ----
  const getValidationErrors = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (!customerId) errs.customerId = "Customer is required";
    if (!invoiceDate) errs.invoiceDate = "Invoice date is required";
    if (limitExceeded !== false) {
      errs.creditLimit = `${limitExceeded.message} Sales Invoice cannot be ${isEditMode ? "updated" : "created"}.`;
    }
    const hasValidLine = lines.some((l) => l.itemId && l.qty > 0);
    if (!hasValidLine) errs.lines = "Add at least one item with quantity greater than 0";
    const lowStockMessages: string[] = [];
    for (const l of lines) {
      if (l.itemId && l.qty > 0) {
        const sp = salesProducts.find((s: any) => String(s.id) === l.itemId);
        const allComps = SP_COMPONENTS(sp);
        const origQty = isEditMode ? (originalLineQtys[l.itemId] || 0) : 0;

        let available = 0;
        if (allComps.length > 0) {
          const lineExcluded = excludedComponents[l.id];
          const includedComps = lineExcluded
            ? allComps.filter((c: any) => !lineExcluded.has(String(c.componentProductId)))
            : allComps;
          if (includedComps.length > 0) {
            const possible = includedComps.map((c: any) => {
              const compStock = stockMap.get(String(c.componentProductId)) ?? 0;
              const perUnit = Number(c.quantity || 1);
              const effectiveStock = compStock + origQty * perUnit;
              return perUnit > 0 ? Math.floor(effectiveStock / perUnit) : 0;
            });
            available = Math.max(0, Math.min(...possible));
          }
        } else {
          available = (stockMap.get(l.itemId) || 0) + origQty;
        }

        if (l.qty > available) {
          lowStockMessages.push(`${l.itemName} (Requested: ${l.qty}, Available: ${Math.round(available * 100) / 100})`);
        }
      }
    }
    if (lowStockMessages.length > 0) {
      errs.lines = `Insufficient stock for: ${lowStockMessages.join(" • ")}`;
    }
    setErrors(errs);
    return errs;
  };

  // isLocked: only PAID invoices are read-only
  const isLocked = isEditMode && invoiceStatus === "PAID";

  // ---- Submit ----
  const handleSubmit = async (
    e?: React.SyntheticEvent,
    _asDraft: boolean = false,
    options?: { preserveForm?: boolean }
  ) => {
    if (e) e.preventDefault();
    const validationErrs = getValidationErrors();
    if (Object.keys(validationErrs).length > 0) {
      toast.error(validationErrs.creditLimit || validationErrs.lines || "Please fill all required fields.");
      setTimeout(() => {
        if (!customerId) {
          focusFieldByName("customerId");
        } else if (!invoiceDate) {
          focusFieldByName("invoiceDate");
        } else {
          const firstTableInput = formRef.current?.querySelector<HTMLElement>("[data-busy-table] input:not([disabled])");
          firstTableInput?.focus();
        }
      }, 100);
      return;
    }

    setSaving(true);

    try {
      const payload: any = {
        invoiceNo: previewInvoiceNo,
        customerId,
        invoiceDate,
        dueDate: dueDate || null,
        notes,
        narration: (() => {
          const base = JSON.parse(serializeChargeRowsToNarration(chargeRows));
          // Store excluded components per sales product in narration
          const excl: Record<string, string[]> = {};
          lines.forEach(l => {
            const ex = excludedComponents[l.id];
            if (ex && ex.size > 0) excl[l.itemId] = Array.from(ex);
          });
          if (Object.keys(excl).length > 0) base.__excludedComponents__ = excl;
          return JSON.stringify(base);
        })(),
        salesOrderId: selectedSalesOrderId ? Number(selectedSalesOrderId) : null,
        shippingAddress: (() => {
          if (addingNewAddress) return newShippingAddress;
          if (customerAddresses.length > 0) {
            const addr = customerAddresses[selectedShippingIdx]?.address || customerAddresses[selectedShippingIdx];
            return { line1: addr?.addressLine1 || "", city: addr?.city || "", state: addr?.state || "", pincode: addr?.pincode || "" };
          }
          return null;
        })(),
        items: lines
          .filter((l) => l.itemId && l.qty > 0)
          .map((l) => ({
            productId: l.itemId,
            qty: l.qty,
            rate: l.rate,
            weight: l.weight || 0,
            discountAmount: l.discountAmount,
            taxPercent: l.taxPercent,
            amount: l.amount,
            taxAmount: l.taxAmount,
            total: l.total,
            excludedComponents: excludedComponents[l.id] ? Array.from(excludedComponents[l.id]) : [],
          })),
        discountType: Number(discountValue) > 0 ? discountType : null,
        discountValue: Number(discountValue) || 0,
        billSundry: sundryRows.length > 0 ? sundryRows : null,
        transport: selectedTransport || null,
        numberOfBundle: numberOfBundle ? Number(numberOfBundle) : null,
        dcNo: dcNo.trim() || null,
        payments: [],
      };

      if (isEditMode && id) {
        await salesInvoiceService.update(id, payload);
        toast.success("Sales invoice updated!");
        if (options?.preserveForm) {
          f2SavedRef.current = true;
          setF2Saved(true);
        } else {
          triggerSafeBack();
        }
      } else {
        const created = await salesInvoiceService.create(payload);
        toast.success("Sales invoice created successfully!");
        if (options?.preserveForm) {
          if (created?.invoiceNo) setPreviewInvoiceNo(created.invoiceNo);
          f2SavedRef.current = true;
          setF2Saved(true);
          clearDraft();
        } else {
          clearDraft();
          handleClear();
        }
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to save sales invoice");
    } finally {
      setSaving(false);
    }
  };

  const handleOpenPrintPreview = useCallback(() => {
    if (!customerId) {
      toast.warning("Please select a Customer first.");
      return;
    }

    const validItems = (lines || []).filter(
      (item) => (item.itemId || item.itemName) && Number(item.qty) > 0
    );
    if (validItems.length === 0) {
      toast.warning("Please add at least one item with a quantity greater than 0.");
      return;
    }

    setShowPrintModal(true);
  }, [customerId, lines]);

  const handleDownloadPdf = async () => {
    setGeneratingPdf(true);
    try {
      const html2canvas = (await import("html2canvas-pro")).default;
      const { jsPDF } = await import("jspdf");

      const element = document.getElementById("printable-invoice-card-create");
      if (!element) {
        toast.error("Invoice print element not found");
        return;
      }

      const canvas = await html2canvas(element, { scale: 2, useCORS: true });
      const imgData = canvas.toDataURL("image/png");

      const pdf = new jsPDF("p", "mm", "a4");
      const margin = 10;
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();

      const imgWidth = pageWidth - 2 * margin;
      const availableHeight = pageHeight - 2 * margin;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      if (imgHeight <= availableHeight) {
        pdf.addImage(imgData, "PNG", margin, margin, imgWidth, imgHeight);
      } else {
        let heightLeft = imgHeight;
        let position = margin;
        pdf.addImage(imgData, "PNG", margin, position, imgWidth, imgHeight);
        heightLeft -= availableHeight;
        while (heightLeft > 0) {
          position = heightLeft - imgHeight + margin;
          pdf.addPage();
          pdf.addImage(imgData, "PNG", margin, position, imgWidth, imgHeight);
          heightLeft -= pageHeight;
        }
      }
      pdf.save(`${previewInvoiceNo || "Sales-Invoice"}.pdf`);
      toast.success("PDF downloaded successfully!");
    } catch (err) {
      console.error(err);
      toast.error("Failed to generate PDF");
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleSaveFromModal = useCallback(() => {
    setSaveConfirmOpen(false);
    setTimeout(() => {
      handleSubmit(undefined, false);
    }, 150);
  }, []);

  const handleClear = useCallback(() => {
    if (isEditMode) return;
    clearDraft();
    f2MovedToSundryRef.current = false;
    f2SavedRef.current = false;
    setF2Saved(false);
    setCustomerId("");
    setSelectedSalesOrderId("");
    setSelectedTransport(null);
    setNumberOfBundle("");
    setNotes("");
    setLines([emptyLine()]);
    setSundryRows([]);
    setChargeRows([]);
    setDcNo("");
    setDiscountType("PERCENT");
    setDiscountValue("");
    setBillingAddress({ line1: "", city: "", state: "", pincode: "" });
    setCustomerAddresses([]);
    setSelectedShippingIdx(0);
    setAddingNewAddress(false);
    setCustomerTransports([]);
    setExcludedComponents({});
    setExpandedLineId(null);
    setErrors({});
    if (invoiceSettings) {
      const todayStr = new Date().toISOString().split("T")[0];
      setInvoiceDate(todayStr);
      setPreviewInvoiceNo(calculateInvoiceNumber(todayStr, invoiceSettings, allOrders));
    }
    setTimeout(() => focusFirstField(), 100);
  }, [isEditMode, invoiceSettings, allOrders, focusFirstField, clearDraft]);

  const focusBillSundryTable = useCallback(() => {
    const st = sundryTableRef.current;
    if (!st) return;

    if (sundryRows.length === 0) {
      setSundryRows([{ ...sundryEmptyRow }]);
    }

    const focusFirstSundryCell = () => {
      const cell = st.querySelector(`[data-r="0"][data-c="0"]`) as HTMLElement | null;
      const input = cell?.querySelector("input, select, [tabindex]:not([tabindex='-1'])") as HTMLElement | null;
      if (input) {
        window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes", { detail: { source: input } }));
        input.focus();
        if (input instanceof HTMLInputElement) input.select?.();
        return true;
      }
      if (cell) {
        window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes"));
        cell.focus();
        return true;
      }
      return false;
    };

    setTimeout(() => {
      if (!focusFirstSundryCell()) {
        setTimeout(focusFirstSundryCell, 40);
      }
    }, 30);
  }, [sundryRows.length]);

  handleF2Ref.current = () => {
    const now = performance.now();
    if (now - lastF2AtRef.current < 150) return;
    lastF2AtRef.current = now;

    if (savingRef.current || saveConfirmOpenRef.current) return;

    // 4th F2 (inside Print Preview Modal): click Print button
    if (showPrintModalRef.current) {
      const printBtn = printModalDialogRef.current?.querySelector<HTMLButtonElement>("[data-invoice-print-btn]");
      if (printBtn) {
        printBtn.click();
      } else {
        window.print();
      }
      return;
    }

    // 3rd F2 (after save): Open Print Preview Modal
    if (f2SavedRef.current) {
      window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes"));
      requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes")));
      handleOpenPrintPreview();
      return;
    }

    // 1st F2 (unless already inside Bill Sundry): move focus to Bill Sundry table first
    const activeEl = document.activeElement as HTMLElement | null;
    const isInSundry = Boolean(
      sundryTableRef.current &&
      activeEl &&
      (sundryTableRef.current.contains(activeEl) || activeEl.getAttribute("name")?.includes("sundry"))
    );
    if (!f2MovedToSundryRef.current && !isInSundry) {
      f2MovedToSundryRef.current = true;
      focusBillSundryTable();
      return;
    }

    // 2nd F2 (or F2 from Bill Sundry): save invoice without clearing form
    window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes"));
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes")));
    handleSubmit(undefined, false, { preserveForm: true });
  };

  // ── Global F-Keys / Shortcuts Integration (F2 3-step / F8 Clear / F5 Refresh / F9 Delete Row) ──
  useFormShortcuts({
    onSave: () => handleF2Ref.current(),
    onDelete: () => {
      if (!isEditMode) {
        handleClear();
      }
    },
  });

  // F9: Delete Row / Bill Sundry Row (Busy ERP style)
  useEffect(() => {
    const handleF9Delete = (e?: Event) => {
      const activeEl = document.activeElement as HTMLElement | null;

      // 1. Check if focus is inside Bill Sundry table
      const isInsideSundry = Boolean(
        sundryTableRef.current && (sundryTableRef.current.contains(activeEl) || activeEl?.getAttribute("name")?.includes("sundry"))
      );

      if (isInsideSundry) {
        const cell = activeEl?.closest("[data-r]") as HTMLElement | null;
        let r = cell ? Number(cell.dataset.r) : -1;
        if (r === -1 && activeEl) {
          const match = activeEl.getAttribute("name")?.match(/sundry\.(\d+)/);
          if (match) r = parseInt(match[1], 10);
        }

        setSundryRows((prev) => {
          if (prev.length === 0) return prev;
          const targetIndex = r >= 0 && r < prev.length ? r : prev.length - 1;
          const next = prev.filter((_, idx) => idx !== targetIndex);
          const nextFocusRow = Math.min(targetIndex, Math.max(0, next.length - 1));
          setTimeout(() => {
            const st = sundryTableRef.current;
            if (!st) return;
            const focusCell = st.querySelector(`[data-r="${nextFocusRow}"][data-c="0"]`) as HTMLElement | null;
            const input = focusCell?.querySelector("input, select, [tabindex]:not([tabindex='-1'])") as HTMLElement | null;
            if (input) {
              input.focus();
              if (input instanceof HTMLInputElement) input.select?.();
            } else if (focusCell) {
              focusCell.focus();
            }
          }, 50);
          return next;
        });
        return;
      }

      // 2. Check if focus is inside Items table
      const isInsideItems = Boolean(
        itemsTableRef.current && itemsTableRef.current.contains(activeEl)
      );
      if (isInsideItems) {
        const cell = activeEl?.closest("[data-r]") as HTMLElement | null;
        const r = cell ? Number(cell.dataset.r) : -1;
        if (r >= 0) {
          setLines((prev) => {
            if (prev.length <= 1) return prev;
            if (r >= prev.length) return prev;
            const next = prev.filter((_, idx) => idx !== r);
            const nextFocusRow = Math.min(r, Math.max(0, next.length - 1));
            setTimeout(() => {
              const it = itemsTableRef.current;
              if (!it) return;
              const focusCell = it.querySelector(`[data-r="${nextFocusRow}"][data-c="0"]`) as HTMLElement | null;
              const input = focusCell?.querySelector("input, select, [tabindex]:not([tabindex='-1'])") as HTMLElement | null;
              if (input) {
                input.focus();
                if (input instanceof HTMLInputElement) input.select?.();
              } else if (focusCell) {
                focusCell.focus();
              }
            }, 50);
            return next;
          });
        }
      }
    };

    // F9 comes through FKEY_EVENTS.DELETE_ROW (dispatched by useGlobalShortcuts)
    window.addEventListener(FKEY_EVENTS.DELETE_ROW, handleF9Delete);

    return () => {
      window.removeEventListener(FKEY_EVENTS.DELETE_ROW, handleF9Delete);
    };
  }, []);

  // F5 Data Refresh
  useEffect(() => {
    const handleRefresh = async () => {
      if (isEditMode && id) {
        try {
          setLoading(true);
          const invoice = await salesInvoiceService.fetchById(id);
          if (invoice) {
            setInvoiceStatus(invoice.status || "DRAFT");
            setCustomerId(invoice.customerId || "");
            setSelectedSalesOrderId(invoice.salesOrderId ? String(invoice.salesOrderId) : "");
            if (invoice.transport) setSelectedTransport(invoice.transport);
            if (invoice.numberOfBundle != null) setNumberOfBundle(String(invoice.numberOfBundle));
            if (invoice.dcNo) setDcNo(invoice.dcNo);
            if (invoice.invoiceDate) setInvoiceDate(invoice.invoiceDate.split("T")[0]);
            setNotes(invoice.notes || "");
            setPreviewInvoiceNo(invoice.invoiceNo || "");
            if (invoice.items?.length > 0) {
              const newExcluded: Record<string, Set<string>> = {};
              let parsedNarration: any = {};
              try {
                if (invoice.narration) parsedNarration = JSON.parse(invoice.narration);
              } catch (e) { }

              const refreshedLines = invoice.items.map((item: any) => {
                const lineId = crypto.randomUUID();
                const itemId = String(item.productId || "");

                if (parsedNarration.__excludedComponents__ && parsedNarration.__excludedComponents__[itemId]) {
                  newExcluded[lineId] = new Set(parsedNarration.__excludedComponents__[itemId]);
                } else if (Array.isArray(item.excludedComponents)) {
                  newExcluded[lineId] = new Set(item.excludedComponents);
                }

                return {
                  id: lineId,
                  itemId,
                  itemName: item.product?.productName || "Unknown Item",
                  qty: Number(item.quantity) || 0,
                  rate: Number(item.unitPrice) || 0,
                  weight: Number(item.weight) || 0,
                  discountAmount: Number(item.discountAmount) || 0,
                  taxPercent: Number(item.taxRate) || (Number(item.cgstRate || 0) + Number(item.sgstRate || 0) + Number(item.igstRate || 0)),
                  amount: Number(item.lineTotal) || (Number(item.quantity) * Number(item.unitPrice)),
                  taxAmount: Number(item.taxAmount) || 0,
                  total: (Number(item.lineTotal) || 0) + (Number(item.taxAmount) || 0),
                  fromOrder: true,
                };
              });
              setLines(refreshedLines);
              setExcludedComponents(newExcluded);
            }
          }
          toast.info("Invoice details refreshed");
        } catch {
          toast.error("Failed to reload invoice details");
        } finally {
          setLoading(false);
        }
      } else if (!isEditMode) {
        handleClear();
        toast.info("Form reset");
      }
    };

    window.addEventListener("fkey-refresh", handleRefresh);
    return () => window.removeEventListener("fkey-refresh", handleRefresh);
  }, [id, isEditMode, handleClear]);

  // ---- Customer / product select options ----
  const customerAutocompleteOptions = useMemo(() =>
    customersRaw.map((c: any) => {
      const name = c.displayName || c.firmName || String(c.id);
      const group = c.customerType?.name || "—";
      const grade = c.customerGrade?.name || "—";
      const bal = Number(c.balanceAmount ?? c.netBalance ?? c.openingBalance ?? 0);
      const bType = (c.balanceType || c.openingBalanceType || "").toString().toUpperCase();
      const isDr = bType.startsWith("D");
      const balLabel = `₹${bal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${isDr ? "Dr" : bType.startsWith("C") ? "Cr" : "—"}`;

      return {
        value: String(c.id),
        label: name,
        selectedLabel: `${name} · ${group} · ${grade} · ${balLabel}`,
        info: (
          <div className="flex items-center gap-3 text-[11px]">
            <span className="text-ink-subtle">{group}</span>
            <span className="text-ink-subtle">{grade}</span>
            <span className={`font-semibold ${isDr ? "text-rose-500" : "text-emerald-500"}`}>{balLabel}</span>
          </div>
        ),
      };
    }),
    [customersRaw]
  );

  const salesOrderAutocompleteOptions = useMemo(() => {
    let filtered = salesOrders;
    if (customerId) {
      filtered = salesOrders.filter(
        (so) => String(so.customerId || so.customer?.id || "") === String(customerId)
      );
    }
    if (isEditMode && editInvoiceSalesOrder) {
      const exists = filtered.some((so) => String(so.id) === String(editInvoiceSalesOrder.id));
      if (!exists) filtered = [editInvoiceSalesOrder, ...filtered];
    }
    return filtered.map((so) => {
      const custObj = so.customer || (so.customerId ? customersRaw.find((c: any) => String(c.id) === String(so.customerId)) : null);
      const custName = custObj?.displayName || custObj?.firmName || custObj?.name || "";
      const dateStr = so.orderDate || so.createdAt;
      const formattedDate = dateStr
        ? formatDate(dateStr)
        : "";
      const formattedAmt = so.netAmount !== undefined
        ? `₹${Number(so.netAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
        : "";
      const label = (!customerId && custName)
        ? `${so.orderNo} · ${custName}${formattedDate ? ` (${formattedDate})` : ""}${formattedAmt ? ` — ${formattedAmt}` : ""}`
        : `${so.orderNo}${formattedDate ? ` (${formattedDate})` : ""}${formattedAmt ? ` — ${formattedAmt}` : ""}`;
      return {
        value: so.id.toString(),
        label,
        selectedLabel: so.orderNo,
      };
    });
  }, [salesOrders, customerId, isEditMode, editInvoiceSalesOrder, customersRaw]);

  // Product picker lists SALES products (like the Sales Order & Quotation forms), NOT the raw
  // production/component products. The backend expands the chosen sales product into its
  // components for stock. Options carry the sales product's live sellable stock.
  const productAutocompleteOptions: AutocompleteOption[] = useMemo(() =>
    salesProducts
      .filter((sp: any) => sp.isActive !== false)
      .map((sp: any) => {
        const liveStock = computeSalesProductLiveStock(sp, stockMap);
        return {
          value: String(sp.id),
          label: sp.salesProductName || sp.salesProductCode || `Sales Product #${sp.id}`,
          info: (
            <span className={`text-[11px] font-semibold ${liveStock > 0 ? "text-emerald-500" : "text-rose-500"}`}>
              {liveStock} pcs
            </span>
          ),
        };
      }),
    [salesProducts, stockMap]
  );

  // ---- Derived (non-hook) values ----
  // ── Invoice item columns for BusyItemsTable ──
  const invoiceColumns: BusyColumn<InvoiceLineItem>[] = useMemo(() => [
    {
      key: "itemName",
      header: selectedSalesOrderId ? "Sales Product" : "Product",
      width: "1fr",
      render: (row: InvoiceLineItem, index: number) => {
        // Only rows that came FROM the sales order stay read-only. Freshly added rows in an
        // SO-linked invoice fall through to the editable product picker below.
        if (selectedSalesOrderId && row.fromOrder) {
          // Compute live stock from component products
          const sp = salesProducts.find((s: any) => String(s.id) === row.itemId);
          let liveStock = stockMap.get(row.itemId) ?? 0;
          if (sp) {
            const comps = (sp.components || []).filter((c: any) => c?.componentProduct?.productType === "SALES_PRODUCTION");
            if (comps.length > 0) {
              const possible = comps.map((c: any) => {
                const compStock = stockMap.get(String(c.componentProductId)) ?? 0;
                const perUnit = Number(c.quantity || 1);
                return perUnit > 0 ? Math.floor(compStock / perUnit) : 0;
              });
              liveStock = Math.max(0, Math.min(...possible));
            }
          }
          return (
            <div
              tabIndex={0}
              className="flex items-center justify-between w-full gap-2 text-[13px] px-1 outline-none cursor-default"
            >
              <span className="text-ink font-medium truncate">{row.itemName || "—"}</span>
              <span className={`text-[11px] font-semibold shrink-0 ${liveStock > 0 ? "text-emerald-500" : "text-rose-500"}`}>
                {liveStock} pcs
              </span>
            </div>
          );
        }
        // Disable products already picked in other rows so the same item can't be added twice.
        const selectedInOtherRows = new Set(
          lines.filter((l) => l.id !== row.id).map((l) => l.itemId).filter(Boolean)
        );
        const rowOptions = productAutocompleteOptions.map((o) => ({
          ...o,
          disabled: selectedInOtherRows.has(o.value),
        }));
        return (
          <div style={{ display: "contents" }} data-enter-opens-autocomplete="true">
            <AutocompleteInput
              inline
              showOnlyOnSearch
              name={`item-${row.id}`}
              value={row.itemId}
              disabled={isLocked}
              options={rowOptions}
              placeholder="Type to search product..."
              onChange={(val) => {
                // A sales product was picked — set up the row from its components (price, weight),
                // mirroring how an order-linked row is built. itemId = salesProductId.
                const sp = salesProducts.find((s: any) => String(s.id) === val);
                setLines((prev) => prev.map((l) => {
                  if (l.id !== row.id) return l;
                  const spComps = sp ? SP_COMPONENTS(sp) : [];
                  const rate = spComps.length > 0
                    ? spComps.reduce((sum: number, c: any) => sum + getComponentGradePrice(c) * Number(c.quantity || 1), 0)
                    : (sp ? computeSalesProductUnitPrice(sp) : 0);
                  const weightPerUnit = sp ? computeSalesProductWeightPerUnit(sp) : 0;
                  const qty = l.qty || 0;
                  const amount = qty * rate;
                  return {
                    ...l,
                    itemId: val,
                    itemName: sp?.salesProductName || sp?.salesProductCode || `Sales Product #${val}`,
                    rate,
                    weight: Math.round(weightPerUnit * qty * 100) / 100,
                    discountAmount: 0,
                    taxPercent: 0,
                    amount,
                    taxAmount: 0,
                    total: amount,
                    fromOrder: false,
                  };
                }));
                setTimeout(() => {
                  const qtyCell = itemsTableRef.current?.querySelector(`[data-r="${index}"][data-c="1"]`) as HTMLElement | null;
                  const qtyInput = qtyCell?.querySelector("input") as HTMLInputElement | null;
                  if (qtyInput) {
                    qtyInput.focus();
                    qtyInput.select?.();
                  }
                }, 50);
              }}
            />
          </div>
        );
      },
    },
    {
      key: "qty",
      header: "Qty",
      width: "80px",
      align: "center" as const,
      render: (row: InvoiceLineItem) => {
        if (!row.itemId) return null;
        return (
          <div className="flex items-center justify-center w-full h-full relative">
            <input
              type="text"
              inputMode="numeric"
              value={row.qty === 0 ? "" : row.qty}
              disabled={isLocked}
              onChange={(e) => {
                const val = e.target.value.replace(/[^0-9]/g, "");
                updateLine(row.id, "qty", val === "" ? 0 : Number(val));
              }}
              className="w-full bg-transparent text-[13px] text-ink text-center outline-none border-none p-0 h-full"
              placeholder="0"
            />
          </div>
        );
      },
    },
    {
      key: "rate",
      header: "Unit Price",
      width: "100px",
      align: "right" as const,
      render: (row: InvoiceLineItem) => {
        if (!row.itemId) return null;
        return (
          <DecimalCell
            value={row.rate}
            disabled={isLocked}
            showEmpty={!row.itemId}
            onChange={(n) => updateLine(row.id, "rate", n)}
            className="w-full bg-transparent text-[13px] text-ink text-right outline-none border-none p-0 h-full"
            placeholder="0.00"
          />
        );
      },
    },
    {
      key: "weight",
      header: "Weight (kg)",
      width: "90px",
      align: "center" as const,
      render: (row: InvoiceLineItem) => {
        if (!row.itemId) return null;
        return (
          <DecimalCell
            value={row.weight}
            disabled={isLocked}
            showEmpty={!row.itemId}
            onChange={(n) => updateLine(row.id, "weight", Math.round(n * 100) / 100)}
            className="w-full bg-transparent text-[13px] text-ink text-center outline-none border-none p-0 h-full"
            placeholder="0.00"
          />
        );
      },
    },
    {
      key: "total",
      header: "Total",
      width: "110px",
      align: "right" as const,
      editable: true,
      render: (row: InvoiceLineItem) => {
        if (!row.itemId) return null;
        return (
          <DecimalCell
            value={row.amount}
            disabled={isLocked}
            showEmpty={!row.itemId}
            onChange={(newAmount) => updateLine(row.id, "amount", newAmount)}
            className="w-full bg-transparent text-[13px] text-emerald-500 font-bold text-right outline-none border-none p-0 h-full"
            placeholder="0.00"
          />
        );
      },
    },
  ], [selectedSalesOrderId, stockMap, isLocked, productAutocompleteOptions, items, updateLine, lines]);

  // ── Expanded components renderer for BusyItemsTable ──
  const renderExpandedComponents = useCallback((row: InvoiceLineItem, _index: number) => {
    const sp = salesProducts.find((s: any) => String(s.id) === row.itemId);
    const spComps = (sp?.components || []).filter((c: any) => c.componentProduct?.productType === "SALES_PRODUCTION");
    if (spComps.length === 0) return null;

    return (
      <div className="px-4 py-2">
        <div className="ml-6 rounded-md border border-line-soft overflow-hidden">
          <div className="grid grid-cols-[auto_1fr_90px_80px_70px_70px] gap-2 px-3 py-1.5 bg-card-2 border-b border-line-soft">
            <div className="w-4" />
            <span className="text-[10px] font-bold text-ink-subtle uppercase tracking-wider">Component</span>
            <span className="text-[10px] font-bold text-ink-subtle uppercase tracking-wider text-center">Available</span>
            <span className="text-[10px] font-bold text-ink-subtle uppercase tracking-wider text-right">Price</span>
            <span className="text-[10px] font-bold text-ink-subtle uppercase tracking-wider text-center">Per Unit</span>
            <span className="text-[10px] font-bold text-ink-subtle uppercase tracking-wider text-center">Qty</span>
          </div>
          {spComps.map((comp: any) => {
            const compId = String(comp.componentProductId);
            const compPerUnit = Number(comp.quantity || 1);
            const isExcluded = excludedComponents[row.id]?.has(compId) || false;
            const compQty = isExcluded ? 0 : compPerUnit * row.qty;
            const compAvailable = stockMap.get(compId) ?? 0;
            const hasEnoughStock = isExcluded || (compAvailable >= compQty && compAvailable > 0);
            const cp = comp.componentProduct;
            const compPrice = getComponentGradePrice(comp);
            return (
              <div key={compId} className={`grid grid-cols-[auto_1fr_90px_80px_70px_70px] gap-2 items-center px-3 py-1.5 border-b border-line-soft last:border-b-0 ${isExcluded ? "bg-card-2 opacity-60" : "bg-card"}`}>
                <input type="checkbox" checked={!isExcluded}
                  onChange={() => {
                    setExcludedComponents(prev => {
                      const lineSet = new Set(prev[row.id] || []);
                      if (lineSet.has(compId)) lineSet.delete(compId);
                      else lineSet.add(compId);
                      const newExcluded = { ...prev, [row.id]: lineSet };
                      setLines(prevLines => prevLines.map(l => {
                        if (l.id !== row.id) return l;
                        let w = 0;
                        let ratePerUnit = 0;
                        spComps.forEach((c: any) => {
                          if (!lineSet.has(String(c.componentProductId))) {
                            w += Number(c.componentProduct?.weightPerPiece || 0) * Number(c.quantity || 1);
                            ratePerUnit += getComponentGradePrice(c) * Number(c.quantity || 1);
                          }
                        });
                        const newRate = ratePerUnit;
                        const newAmount = newRate * l.qty;
                        const taxableAmount = newAmount - (l.discountAmount || 0);
                        const newTaxAmount = (taxableAmount * l.taxPercent) / 100;
                        return { ...l, weight: Math.round(w * l.qty * 100) / 100, rate: newRate, amount: newAmount, taxAmount: newTaxAmount, total: taxableAmount + newTaxAmount };
                      }));
                      return newExcluded;
                    });
                  }}
                  className="w-3.5 h-3.5 rounded accent-blue-600 cursor-pointer" />
                <span className={`text-xs ${isExcluded ? "line-through text-ink-subtle" : "text-ink font-medium"}`}>
                  {cp?.productName || cp?.productCode || `Product #${compId}`}
                </span>
                <span className={`text-[11px] font-semibold text-center ${hasEnoughStock ? "text-emerald-500" : "text-rose-500"}`}>
                  {Math.round(compAvailable * 100) / 100} pcs
                </span>
                <span className="text-xs text-ink font-medium text-right">
                  ₹{compPrice.toFixed(2)}
                </span>
                <span className="text-[11px] text-ink-subtle text-center">x{compPerUnit}</span>
                <span className="text-xs text-ink font-medium text-center">{isExcluded ? "0" : compQty}</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }, [selectedSalesOrderId, salesProducts, excludedComponents, stockMap, getComponentGradePrice]);

  // ── Bill Sundry columns for BusyItemsTable ──
  const subTotalRef = useRef(0);
  subTotalRef.current = totals.subTotal;

  const sundryColumns: BusyColumn<SundryRow>[] = useMemo(() => {
    return [
      {
        key: "type",
        header: "Bill Sundry",
        width: "1fr",
        render: (row: SundryRow, index: number, update: (patch: Partial<SundryRow>) => void) => {
          // Hide sundry types already chosen in other rows so each can be added only once.
          const selectedInOtherRows = new Set(
            sundryRows.filter((_, i) => i !== index).map((r) => r.type).filter(Boolean)
          );
          const opts: AutocompleteOption[] = [
            ...(row.type ? [{ value: "", label: "-- None / Remove --" }] : []),
            ...DEFAULT_SUNDRY_OPTIONS
              .filter((o) => !selectedInOtherRows.has(o.value))
              .map((o) => ({
                value: o.value,
                label: o.label,
              })),
          ];

          return (
            <div style={{ display: "contents" }} data-enter-opens-autocomplete="true">
              <AutocompleteInput
                inline
                showOnlyOnSearch
                allowClear
                name={`sundry.${index}.type`}
                value={row.type || ""}
                options={opts}
                placeholder="Type to search bill sundry..."
                onChange={(val) => {
                  if (!val) {
                    update({ type: "", rate: "", amount: "" });
                    return;
                  }
                  update({ type: val });
                  setTimeout(() => {
                    const hasRate = val.startsWith("BILL_TAX") || val.startsWith("DISCOUNT");
                    const targetCol = hasRate ? 1 : 2;
                    const cell = sundryTableRef.current?.querySelector(`[data-r="${index}"][data-c="${targetCol}"]`) as HTMLElement | null;
                    const input = cell?.querySelector("input") as HTMLInputElement | null;
                    if (input) {
                      input.focus();
                      input.select?.();
                    }
                  }, 50);
                }}
              />
            </div>
          );
        },
      },
      {
        key: "rate",
        header: "@",
        width: "100px",
        align: "right" as const,
        render: (row: SundryRow, _index: number, update: (patch: Partial<SundryRow>) => void) => {
          const hasRate = Boolean(row.type && (row.type.startsWith("BILL_TAX") || row.type.startsWith("DISCOUNT")));
          if (!hasRate) return null;
          return (
            <div className="flex items-center gap-0.5 w-full justify-end">
              <input
                type="text"
                inputMode="decimal"
                value={row.rate}
                onChange={(e) => {
                  const rate = e.target.value.replace(/[^0-9.]/g, "");
                  const rateNum = Number(rate) || 0;
                  const calcAmount = ((subTotalRef.current * rateNum) / 100).toFixed(2);
                  update({ rate, amount: calcAmount });
                }}
                onBlur={formatAmountOnBlur((v) => update({ rate: v }))}
                placeholder="0.000"
                className="w-full bg-transparent text-[13px] outline-none border-none p-0 h-full text-right"
              />
              <span className="text-[11px] text-ink-subtle">%</span>
            </div>
          );
        },
      },
      {
        key: "amount",
        header: "Amount (₹)",
        width: "120px",
        align: "right" as const,
        render: (row: SundryRow, _index: number, update: (patch: Partial<SundryRow>) => void) => {
          const isNeg = DEFAULT_SUNDRY_OPTIONS.find((o) => o.value === row.type)?.sign === -1;
          return (
            <input
              type="text"
              inputMode="decimal"
              value={row.amount}
              onChange={(e) => update({ amount: e.target.value.replace(/[^0-9.]/g, ""), rate: "" })}
              onBlur={formatAmountOnBlur((v) => update({ amount: v }))}
              placeholder="0.00"
              className="w-full bg-transparent text-[13px] outline-none border-none p-0 h-full text-right font-semibold"
              style={{ color: isNeg ? "#ef4444" : "var(--color-ink)" }}
            />
          );
        },
      },
    ];
  }, [sundryRows]);

  const sundryEmptyRow: SundryRow = useMemo(() => {
    return { id: `${Date.now()}-${Math.random()}`, type: "", rate: "", amount: "" };
  }, []);

  // ── Find expanded line index for BusyItemsTable ──
  const expandedLineIndex = useMemo(() => {
    if (!expandedLineId) return null;
    const idx = lines.findIndex(l => l.id === expandedLineId);
    return idx >= 0 ? idx : null;
  }, [expandedLineId, lines]);

  // ── Keyboard Navigation Helpers for Shipping Address & Table ──
  const focusItemsTableFirstCell = useCallback(() => {
    const table = itemsTableRef.current;
    const firstCell = table?.querySelector<HTMLElement>(
      '[data-r="0"][data-c="0"] input:not([disabled]), [data-r="0"][data-c="0"] [tabindex]:not([tabindex="-1"])'
    );
    if (firstCell) {
      firstCell.focus();
      try { (firstCell as HTMLInputElement).select?.(); } catch {}
    }
  }, []);

  const focusDcNo = useCallback(() => {
    const dc = document.querySelector<HTMLElement>('input[name="dcNo"]');
    if (dc) {
      dc.focus();
      try { (dc as HTMLInputElement).select?.(); } catch {}
    }
  }, []);

  const handleShippingKeyDown = useCallback((e: React.KeyboardEvent, idx: number) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      focusItemsTableFirstCell();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      if (idx < customerAddresses.length - 1) {
        setSelectedShippingIdx(idx + 1);
        setTimeout(() => {
          const nextRadio = document.querySelector<HTMLElement>(`input[name="shippingAddr"][data-idx="${idx + 1}"]`);
          nextRadio?.focus();
        }, 10);
      } else {
        focusItemsTableFirstCell();
      }
      return;
    }
    if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      if (idx > 0) {
        setSelectedShippingIdx(idx - 1);
        setTimeout(() => {
          const prevRadio = document.querySelector<HTMLElement>(`input[name="shippingAddr"][data-idx="${idx - 1}"]`);
          prevRadio?.focus();
        }, 10);
      } else {
        focusDcNo();
      }
      return;
    }
    if (e.key === " " || e.key === "Spacebar") {
      e.preventDefault();
      setSelectedShippingIdx(idx);
      return;
    }
  }, [customerAddresses.length, focusItemsTableFirstCell, focusDcNo]);

  const renderTaxInvoiceCard = (elementId: string) => {
    const cust = customersRaw.find((c) => String(c.id) === customerId);
    const custName = cust?.displayName || cust?.firmName || "N/A";
    const mobile = getMobileFromCustomer(cust) || (cust as any)?.phone || "";

    const billingAddr = {
      line1: billingAddress.line1 || cust?.billingAddressLine1 || "",
      city: billingAddress.city || cust?.billingCity || "",
      state: billingAddress.state || cust?.billingState || "",
      pincode: billingAddress.pincode || cust?.billingPincode || "",
    };

    let shippingAddr = { ...billingAddr };
    if (addingNewAddress && newShippingAddress.line1) {
      shippingAddr = { ...newShippingAddress };
    } else if (customerAddresses.length > 0 && customerAddresses[selectedShippingIdx]) {
      const addr = customerAddresses[selectedShippingIdx]?.address || customerAddresses[selectedShippingIdx];
      shippingAddr = {
        line1: addr?.addressLine1 || addr?.line1 || "",
        city: addr?.city || "",
        state: addr?.state || "",
        pincode: addr?.pincode || "",
      };
    }

    const formatAddr = (a: { line1: string; city: string; state: string; pincode: string }) =>
      [a.line1, a.city, a.state ? `${a.state}${a.pincode ? ` - ${a.pincode}` : ""}` : a.pincode].filter(Boolean).join(", ");

    // Customer balance calculation
    const rawOpenBal = Number(cust?.balanceAmount ?? cust?.netBalance ?? cust?.openingBalance ?? 0);
    const rawBType = (cust?.balanceType || cust?.openingBalanceType || "").toString().toUpperCase();
    let currentSignedBal = (rawBType.startsWith("C") ? -1 : 1) * rawOpenBal;
    if (isEditMode) {
      currentSignedBal -= originalInvoiceAmount;
    }
    const isDr = currentSignedBal >= 0;
    const openBal = Math.abs(currentSignedBal);
    const openLabel = isDr ? "Dr" : currentSignedBal < 0 ? "Cr" : "";
    const invoiceAmt = totals.grandTotal || 0;
    const closingSignedBal = currentSignedBal + invoiceAmt;
    const closingAbs = Math.abs(closingSignedBal);
    const closingType = closingSignedBal > 0 ? "Dr" : closingSignedBal < 0 ? "Cr" : "";

    const validLines = lines.filter((l) => (l.itemId || l.itemName) && Number(l.qty) > 0);

    return (
      <div
        id={elementId}
        className="font-[Arial,sans-serif] border-[2px] border-black bg-white text-black w-full min-h-[100mm] flex flex-col justify-between box-border text-[13px] shadow-lg font-medium p-6"
      >
        <div>
          {/* Header */}
          <div className="text-center border-b-[2px] border-black px-3 py-3">
            <div className="text-base uppercase font-bold tracking-[3px]">Invoice</div>
          </div>

          {/* Invoice meta block */}
          <div className="flex border-b-[2px] border-black">
            <div className="flex-1 border-r-[2px] border-black p-3 space-y-1.5">
              <MetaRow label="Invoice No." value={previewInvoiceNo || "—"} />
              <MetaRow label="Dated" value={formatDate(invoiceDate)} />
              <MetaRow label="Due Date" value={dueDate ? formatDate(dueDate) : "—"} />
            </div>
            <div className="flex-1 p-3 space-y-1.5">
              <MetaRow
                label="Transport"
                value={
                  selectedTransport?.name ||
                  (customersRaw.find((c) => String(c.id) === customerId)?.transport as any)?.name ||
                  "—"
                }
              />
              {(selectedSalesOrderId || editInvoiceSalesOrder?.orderNo) && (
                <MetaRow
                  label="Ref. Order No."
                  value={
                    salesOrders.find((s) => String(s.id) === String(selectedSalesOrderId))?.orderNo ||
                    editInvoiceSalesOrder?.orderNo ||
                    "—"
                  }
                />
              )}
              {numberOfBundle && <MetaRow label="No. of Bundle" value={String(numberOfBundle)} />}
              {dcNo && <MetaRow label="DC No" value={dcNo} />}
            </div>
          </div>

          {/* Billed To / Shipped To */}
          <div className="flex border-b-[2px] border-black">
            <div className="flex-1 border-r-[2px] border-black p-3">
              <div className="font-bold mb-1.5 text-[12px] uppercase tracking-wide">Billed to :</div>
              <div className="font-semibold">{custName}</div>
              <div className="font-semibold">{formatAddr(billingAddr)}</div>
              {mobile && <div className="mt-1 font-semibold">Mobile: {mobile}</div>}
            </div>
            <div className="flex-1 p-3">
              <div className="font-bold mb-1.5 text-[12px] uppercase tracking-wide">Shipped to :</div>
              <div className="font-semibold">{custName}</div>
              <div className="font-semibold">{formatAddr(shippingAddr)}</div>
            </div>
          </div>

          {/* Items Table */}
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr>
                <Th w="35px">S.N.</Th>
                <Th>Description of Goods</Th>
                <Th w="55px" align="right">Qty.</Th>
                <th
                  className="border border-black px-2 py-1 text-[11px] font-bold uppercase bg-gray-100 wt-hide"
                  style={{ width: "65px", textAlign: "right" }}
                >
                  Weight(KG)
                </th>
                <Th w="60px" align="right">Price</Th>
                <Th w="80px" align="right">Amount(Rs.)</Th>
              </tr>
            </thead>
            <tbody>
              {validLines.map((item, idx) => (
                <tr key={item.id || idx} style={{ height: "30px" }}>
                  <Td align="center">{idx + 1}.</Td>
                  <Td>{item.itemName || "N/A"}</Td>
                  <Td align="right">{item.qty}</Td>
                  <td className="border border-black px-2 py-1 text-right wt-hide">
                    {Number(item.weight || 0).toFixed(2)}
                  </td>
                  <Td align="right">{Number(item.rate || 0).toFixed(2)}</Td>
                  <Td align="right">{Number(item.amount || item.qty * item.rate).toFixed(2)}</Td>
                </tr>
              ))}
              {Array.from({
                length: Math.max(0, 8 - validLines.length),
              }).map((_, idx) => (
                <tr key={`empty-${idx}`} style={{ height: "24px" }}>
                  <Td align="center"></Td>
                  <Td></Td>
                  <Td align="right"></Td>
                  <td className="border border-black px-2 py-1 wt-hide"></td>
                  <Td align="right"></Td>
                  <Td align="right"></Td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3} className="border border-black px-2 py-1 text-right font-bold">
                  Total
                </td>
                <td className="border border-black px-2 py-1 text-right font-bold wt-hide">
                  {lines.reduce((s, l) => s + (Number(l.weight) || 0), 0).toFixed(2)}
                </td>
                <td className="border border-black px-2 py-1"></td>
                <td className="border border-black px-2 py-1 text-right font-bold">
                  {formatMoney(totals.subTotal)}
                </td>
              </tr>
              {totals.totalDiscount > 0 && (
                <>
                  <tr>
                    <td colSpan={4} className="border border-black px-2 py-1 text-right text-[13px] text-red-600">
                      Discount {totals.discountLabel ? `(${totals.discountLabel})` : ""} (-)
                    </td>
                    <td className="border border-black px-2 py-1 wt-hide"></td>
                    <td className="border border-black px-2 py-1 text-right text-[13px] text-red-600">
                      - {formatMoney(totals.totalDiscount)}
                    </td>
                  </tr>
                  <tr>
                    <td colSpan={4} className="border border-black px-2 py-1 text-right text-[13px]">
                      Taxable Amount
                    </td>
                    <td className="border border-black px-2 py-1 wt-hide"></td>
                    <td className="border border-black px-2 py-1 text-right text-[13px]">
                      {formatMoney(totals.subTotal - totals.totalDiscount)}
                    </td>
                  </tr>
                </>
              )}
              {totals.taxTotal > 0 &&
                (isInterState ? (
                  <tr>
                    <td colSpan={4} className="border border-black px-2 py-1 text-right text-[13px]">
                      IGST
                    </td>
                    <td className="border border-black px-2 py-1 wt-hide"></td>
                    <td className="border border-black px-2 py-1 text-right text-[13px]">
                      + {formatMoney(totals.igst)}
                    </td>
                  </tr>
                ) : (
                  <>
                    <tr>
                      <td colSpan={4} className="border border-black px-2 py-1 text-right text-[13px]">
                        CGST
                      </td>
                      <td className="border border-black px-2 py-1 wt-hide"></td>
                      <td className="border border-black px-2 py-1 text-right text-[13px]">
                        + {formatMoney(totals.cgst)}
                      </td>
                    </tr>
                    <tr>
                      <td colSpan={4} className="border border-black px-2 py-1 text-right text-[13px]">
                        SGST
                      </td>
                      <td className="border border-black px-2 py-1 wt-hide"></td>
                      <td className="border border-black px-2 py-1 text-right text-[13px]">
                        + {formatMoney(totals.sgst)}
                      </td>
                    </tr>
                  </>
                ))}
              {sundryRows
                .filter((r) => Number(r.amount) > 0)
                .map((r, idx) => {
                  const opt = DEFAULT_SUNDRY_OPTIONS.find((o) => o.value === r.type);
                  const sign = opt?.sign ?? 1;
                  const cleanLabel = (r.type || "Sundry")
                    .replace(/_/g, " ")
                    .replace(/\b(MINUS|PLUS|minus|plus)\b/gi, "")
                    .replace(/\s+/g, " ")
                    .trim()
                    .replace(/\b\w/g, (c: string) => c.toUpperCase());
                  const rateNum = Number(r.rate);
                  const rateText = Number.isFinite(rateNum) && rateNum > 0 ? ` (${Number(rateNum.toFixed(2))}%)` : "";
                  return (
                    <tr key={idx}>
                      <td colSpan={4} className="border border-black px-2 py-1 text-right text-[11px]">
                        {cleanLabel}{rateText}
                      </td>
                      <td className="border border-black px-2 py-1 wt-hide"></td>
                      <td className="border border-black px-2 py-1 text-right text-[11px]">
                        {sign === 1 ? "+" : "-"} {formatMoney(Number(r.amount))}
                      </td>
                    </tr>
                  );
                })}
              <tr>
                <td colSpan={4} className="border border-black px-2 py-1 text-right font-bold">
                  Grand Total
                </td>
                <td className="border border-black px-2 py-1 wt-hide"></td>
                <td className="border border-black px-2 py-1 text-right font-bold">
                  {formatMoney(totals.grandTotal)}
                </td>
              </tr>
            </tfoot>
          </table>

          {/* Amount in words */}
          <div className="px-3 py-2.5 border-t-[2px] border-black text-[13px]">
            <span className="font-bold">Amount in Words:</span> Rupees {numberToWords(totals.grandTotal)}
          </div>

          {/* Customer Balance */}
          {customerId && (
            <div className="border-t border-black">
              <table className="w-full text-[13px]">
                <tbody>
                  <tr>
                    <td className="px-2 py-1 text-right">Opening Balance</td>
                    <td className="px-2 py-1 text-right w-[120px]">
                      ₹{openBal.toLocaleString("en-IN", { minimumFractionDigits: 2 })} {openLabel}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1 text-right">Invoice Amount</td>
                    <td className="px-2 py-1 text-right">
                      ₹{invoiceAmt.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1 text-right font-bold text-[14px]">Closing Balance</td>
                    <td className="px-2 py-1 text-right font-bold text-[15px]">
                      ₹{closingAbs.toLocaleString("en-IN", { minimumFractionDigits: 2 })} {closingType}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          {/* Notes */}
          {notes && (
            <div className="px-2 py-2 border-t border-black text-[13px]">
              <span className="font-bold">Notes :</span> {notes}
            </div>
          )}

          {/* Footer: Terms + Signature */}
          <div className="flex border-t-[2px] border-black text-[13px]">
            <div className="flex-1 border-r border-black p-3">
              <div className="font-bold text-[12px] uppercase tracking-wide">Receiver's Signature :</div>
              <div className="mt-10"></div>
            </div>
            <div className="flex-1 p-3 flex flex-col justify-between">
              <div></div>
              <div className="text-right font-bold mt-10">
                For {company?.legalName || company?.companyName || "Company"}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return <CommonLoader text="Loading Invoice Form..." fullScreen={false} />;

  return (
    <div data-escape-guarded="true" className="w-full">
      <div className="bg-card rounded-2xl shadow-sm border border-line max-w-[1600px] overflow-visible no-print">

        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-line">
          <h2 className="text-lg font-bold text-ink flex items-start">
            {isEditMode ? "Sales Invoice" : " Sales Invoice"}
            <span className="text-purple-400 text-sm ml-1 mt-0.5 leading-none">*{previewInvoiceNo || "Auto"}</span>
          </h2>
          <CustomButton
            text="Back to List"
            icon={FaArrowLeft}
            variant="secondary"
            onClick={handleBack}
          />
        </div>

        <form
          ref={formRef}
          onKeyDown={handleFormKeyDown}
          data-escape-guarded
          onSubmit={(e) => handleSubmit(e, false, { preserveForm: true })}
          className="px-5 py-3 space-y-2"
          noValidate
        >
          <div className="flex flex-col gap-2">
            {/* ── Full-width Form ── */}
            <div className="w-full space-y-2">

              {/* Credit limit block banner */}
              {limitExceeded !== false && (
                <div className="bg-red-500/10 border-l-4 border-red-500 p-2.5 rounded-md flex items-start gap-2">
                  <FaExclamationTriangle className="text-red-500 mt-0.5 flex-shrink-0 text-sm" />
                  <p className="text-red-500 text-xs font-semibold">
                    {limitExceeded.message} Sales Invoice cannot be {isEditMode ? "updated" : "created"}.
                  </p>
                </div>
              )}

              {/* ── Row 1: Sales Order & Customer ── */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                <AutocompleteInput
                  horizontal
                  label="Sales Order"
                  name="selectedSalesOrderId"
                  value={selectedSalesOrderId}
                  disabled={isLocked || isEditMode}
                  options={salesOrderAutocompleteOptions}
                  placeholder="Type to search sales order..."
                  onChange={(val) => handleSalesOrderChange(val)}
                />
                <AutocompleteInput
                  horizontal
                  label="Customer"
                  name="customerId"
                  required
                  value={customerId}
                  disabled={isLocked}
                  error={errors.customerId}
                  options={customerAutocompleteOptions}
                  placeholder="Type to search customer..."
                  preventOpenOnFocus
                  onChange={(val) => {
                    setCustomerId(val);
                    if (val) {
                      loadCustomerOrders(val);
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.customerId;
                        return next;
                      });
                      const cust = customersRaw.find((c: any) => String(c.id) === String(val));
                      const addresses = cust?.addresses || [];
                      const transports = cust?.transports || [];
                      setCustomerAddresses(addresses);
                      setCustomerTransports(transports);
                      if (transports.length === 1) {
                        setSelectedTransport(transports[0]);
                      } else {
                        setSelectedTransport(null);
                      }
                      const defaultAddr = addresses[0]?.address || {};
                      setBillingAddress({
                        line1: defaultAddr.addressLine1 || "",
                        city: defaultAddr.city || "",
                        state: defaultAddr.state || "",
                        pincode: defaultAddr.pincode || "",
                      });
                      setSelectedShippingIdx(0);
                    } else {
                      loadCustomerOrders("");
                      setCustomerAddresses([]);
                      setCustomerTransports([]);
                      setSelectedTransport(null);
                      setBillingAddress({ line1: "", city: "", state: "", pincode: "" });
                      setSelectedShippingIdx(0);
                      setDueDate("");
                    }
                    if (selectedSalesOrderId) {
                      const selOrder = salesOrders.find((o) => String(o.id) === String(selectedSalesOrderId));
                      if (selOrder) {
                        const orderCustId = String(selOrder.customerId || selOrder.customer?.id || "");
                        if (!val || orderCustId !== val) {
                          setSelectedSalesOrderId("");
                          setLines([emptyLine()]);
                          setSundryRows([]);
                          setChargeRows([]);
                          setExcludedComponents({});
                          setDiscountType("PERCENT");
                          setDiscountValue("");
                        }
                      } else if (!val) {
                        setSelectedSalesOrderId("");
                        setLines([emptyLine()]);
                        setSundryRows([]);
                        setChargeRows([]);
                        setExcludedComponents({});
                        setDiscountType("PERCENT");
                        setDiscountValue("");
                      }
                    }
                  }}
                />
              </div>

              {/* ── Row 2: Invoice Date, Due Date, Transport, No. of Bundle, DC No ── */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-3">
                <DatePickerCalendar
                  label="Invoice Date"
                  name="invoiceDate"
                  value={invoiceDate}
                  disabled={isLocked}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  required
                  error={errors.invoiceDate}
                  horizontal
                />
                <DatePickerCalendar
                  label="Due Date"
                  name="dueDate"
                  value={dueDate}
                  disabled={isLocked}
                  onChange={(e) => setDueDate(e.target.value)}
                  horizontal
                />
                <AutocompleteInput
                  horizontal
                  label="Transport"
                  name="transport"
                  value={selectedTransport ? String(customerTransports.findIndex((t: any) => t.name === selectedTransport.name)) : ""}
                  options={customerTransports.map((t: any, idx: number) => ({
                    value: String(idx),
                    label: t.name || `Transport ${idx + 1}`,
                    info: t.phone ? <span className="text-[11px] text-ink-subtle">{t.phone}</span> : undefined,
                  }))}
                  placeholder={customerTransports.length > 0 ? "Select transport..." : "No transports"}
                  disabled={isLocked || customerTransports.length === 0}
                  onChange={(val) => {
                    const idx = Number(val);
                    setSelectedTransport(customerTransports[idx] || null);
                  }}
                />
                <TextInput
                  horizontal
                  label="No. of Bundle"
                  name="numberOfBundle"
                  type="number"
                  value={numberOfBundle}
                  placeholder="Enter"
                  disabled={isLocked}
                  onChange={(e) => setNumberOfBundle(e.target.value)}
                />
                <TextInput
                  horizontal
                  label="DC No"
                  name="dcNo"
                  value={dcNo}
                  placeholder="Enter DC No"
                  disabled={isLocked}
                  onChange={(e) => setDcNo(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "ArrowDown") {
                      const checkedRadio = document.querySelector<HTMLElement>('input[name="shippingAddr"]:checked');
                      if (checkedRadio && checkedRadio.offsetParent !== null) {
                        e.preventDefault();
                        e.stopPropagation();
                        checkedRadio.focus();
                      }
                    }
                  }}
                />
              </div>

              {/* ── Addresses ── */}
              {(billingAddress.line1 || billingAddress.city) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-2 border border-line-soft rounded-lg bg-card">
                    <span className="text-[10px] font-bold text-ink uppercase tracking-wide">Billing Address</span>
                    <p className="text-xs text-ink-subtle mt-1">
                      {[billingAddress.line1, billingAddress.city, billingAddress.state, billingAddress.pincode].filter(Boolean).join(", ")}
                    </p>
                  </div>
                  <div className="p-2 border border-line-soft rounded-lg bg-card">
                    <span className="text-[10px] font-bold text-ink uppercase tracking-wide">Shipping Address</span>
                    {customerAddresses.length > 0 ? (
                      <div className="space-y-1 mt-1" role="radiogroup" aria-label="Shipping Address">
                        {customerAddresses.map((a: any, idx: number) => {
                          const addr = a.address || a;
                          const addrLabel = [addr.addressLine1, addr.city, addr.state, addr.pincode].filter(Boolean).join(", ");
                          return (
                            <label
                              key={idx}
                              className={`flex items-start gap-1.5 cursor-pointer text-xs p-1.5 rounded transition-all ${
                                selectedShippingIdx === idx
                                  ? "bg-primary/10 text-primary border border-primary/30"
                                  : "text-ink-subtle hover:bg-card-2 border border-transparent"
                              } focus-within:ring-2 focus-within:ring-primary focus-within:border-primary focus-within:bg-primary/5`}
                            >
                              <input
                                type="radio"
                                data-nav
                                data-idx={idx}
                                name="shippingAddr"
                                checked={selectedShippingIdx === idx}
                                onChange={() => setSelectedShippingIdx(idx)}
                                onKeyDown={(e) => handleShippingKeyDown(e, idx)}
                                className="mt-0.5 w-3 h-3 accent-blue-600 focus:outline-none cursor-pointer"
                              />
                              <span className="font-medium">{a.label || `Address ${idx + 1}`}: {addrLabel}</span>
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-ink-subtle mt-1">Same as billing</p>
                    )}
                  </div>
                </div>
              )}

              {/* ── Line Items ── */}
              {errors.lines && (
                <div className="text-red-500 text-xs mb-2 bg-red-500/10 p-2 rounded-md border border-red-500/20">{errors.lines}</div>
              )}

              {/* ── Invoice Items (65%) + Bill Sundry (35%) ── */}
              <div className="flex gap-3">
                <div ref={itemsTableRef} className="w-[65%]">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-semibold text-ink">Invoice Items</span>
                  </div>
                  <BusyItemsTable
                    columns={invoiceColumns}
                    rows={lines}
                    disableF9
                    onChange={(newLines) => setLines(newLines)}
                    emptyRow={emptyLine()}
                    onAdd={() => setLines((prev) => [...prev, emptyLine()])}
                    onRemove={(i) => setLines((prev) => prev.length > 1 ? prev.filter((_, j) => j !== i) : prev)}
                    isRowEmpty={(row) => !row.itemId}
                    isRowDeletable={(_row, index) => lines.length > 1}
                    editable={!isLocked}
                    expandable={true}
                    canExpand={(row) => {
                      const sp = salesProducts.find((s: any) => String(s.id) === row.itemId);
                      const spComps = (sp?.components || []).filter((c: any) => c.componentProduct?.productType === "SALES_PRODUCTION");
                      return spComps.length > 0;
                    }}
                    expandedIndex={expandedLineIndex}
                    onExpandToggle={(i) => {
                      const lineId = lines[i]?.id;
                      setExpandedLineId(expandedLineId === lineId ? null : lineId);
                    }}
                    renderExpandedRow={renderExpandedComponents}
                    showTotals={[
                      { colKey: "qty", value: lines.reduce((s, l) => s + l.qty, 0) },
                      { colKey: "weight", value: lines.reduce((s, l) => s + (l.weight || 0), 0).toFixed(2) },
                      { colKey: "total", value: `₹${totals.subTotal.toFixed(2)}` },
                    ]}
                    visibleRows={10}
                    getFieldBeforeTable={() => {
                      const checkedShipping = document.querySelector('input[name="shippingAddr"]:checked') as HTMLElement | null;
                      if (checkedShipping && !checkedShipping.hasAttribute("disabled") && !(checkedShipping as any).disabled && checkedShipping.offsetParent !== null) {
                        return checkedShipping;
                      }
                      const anyShipping = document.querySelector('input[name="shippingAddr"]') as HTMLElement | null;
                      if (anyShipping && !anyShipping.hasAttribute("disabled") && !(anyShipping as any).disabled && anyShipping.offsetParent !== null) {
                        return anyShipping;
                      }
                      const dcNoEl = document.querySelector('input[name="dcNo"]') as HTMLElement | null;
                      if (dcNoEl && !dcNoEl.hasAttribute("disabled") && !(dcNoEl as any).disabled) return dcNoEl;
                      const bundle = document.querySelector('input[name="numberOfBundle"]') as HTMLElement | null;
                      if (bundle && !bundle.hasAttribute("disabled") && !(bundle as any).disabled) return bundle;
                      const transport = document.querySelector('input[name="transport"]') as HTMLElement | null;
                      if (transport && !transport.hasAttribute("disabled") && !(transport as any).disabled) return transport;
                      const invDate = document.querySelector('input[name="invoiceDate"]') as HTMLElement | null;
                      if (invDate && !invDate.hasAttribute("disabled") && !(invDate as any).disabled) return invDate;
                      const selOrder = document.querySelector('input[name="selectedSalesOrderId"]') as HTMLElement | null;
                      if (selOrder && !selOrder.hasAttribute("disabled") && !(selOrder as any).disabled) return selOrder;
                      return document.querySelector('input[name="customerId"]') as HTMLElement | null;
                    }}
                    getFieldAfterTable={() => {
                      const notes = document.querySelector('textarea[name="notes"]') as HTMLElement | null;
                      if (notes && !notes.hasAttribute("disabled") && !(notes as any).disabled) return notes;
                      return document.querySelector('button[type="submit"]') as HTMLElement | null;
                    }}
                    onNavigateRight={(row) => {
                      const st = sundryTableRef.current;
                      if (!st) return false;
                      if (sundryRows.length === 0) {
                        setSundryRows([{ ...sundryEmptyRow }]);
                        setTimeout(() => {
                          const firstCell = st.querySelector(`[data-r="0"][data-c="0"]`) as HTMLElement | null;
                          const input = firstCell?.querySelector("input, select, [tabindex]:not([tabindex='-1'])") as HTMLElement | null;
                          if (input) { input.focus(); if (input instanceof HTMLInputElement) input.select?.(); }
                          else if (firstCell) { firstCell.focus(); }
                        }, 40);
                        return true;
                      }
                      const targetRow = Math.min(row, Math.max(0, sundryRows.length - 1));
                      const doFocus = () => {
                        const cell = st.querySelector(`[data-r="${targetRow}"][data-c="0"]`) as HTMLElement | null;
                        const input = cell?.querySelector("input, select, [tabindex]:not([tabindex='-1'])") as HTMLElement | null;
                        if (input) { input.focus(); if (input instanceof HTMLInputElement) input.select?.(); return true; }
                        if (cell) { cell.focus(); return true; }
                        return false;
                      };
                      if (!doFocus()) {
                        setTimeout(doFocus, 30);
                        setTimeout(doFocus, 80);
                      }
                      return true;
                    }}
                  />
                </div>
                <div ref={sundryTableRef} className="w-[35%]">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-semibold text-ink">Bill Sundry</span>
                  </div>
                  <BusyItemsTable
                    columns={sundryColumns}
                    rows={sundryRows}
                    disableF9
                    onChange={setSundryRows}
                    emptyRow={sundryEmptyRow}
                    editable={true}
                    visibleRows={5}
                    showTotals={[
                      {
                        colKey: "amount",
                        value: (() => {
                          const t = sundryRows.reduce((s, r) => {
                            if (!r.type) return s;
                            const a = Number(r.amount) || 0;
                            const o = DEFAULT_SUNDRY_OPTIONS.find(x => x.value === r.type);
                            return s + (o?.sign === -1 ? -a : a);
                          }, 0);
                          return t !== 0 ? `${t > 0 ? "+" : "-"} ₹${Math.abs(t).toFixed(2)}` : "0.00";
                        })(),
                      },
                    ]}
                    getFieldBeforeTable={() => {
                      const bundle = document.querySelector('input[name="numberOfBundle"]') as HTMLElement | null;
                      if (bundle && !bundle.hasAttribute("disabled") && !(bundle as any).disabled) return bundle;
                      return document.querySelector('input[name="customerId"]') as HTMLElement | null;
                    }}
                    getFieldAfterTable={() => {
                      const notes = document.querySelector('textarea[name="notes"]') as HTMLElement | null;
                      if (notes && !notes.hasAttribute("disabled") && !(notes as any).disabled) return notes;
                      return document.querySelector('button[type="submit"]') as HTMLElement | null;
                    }}
                    onNavigateLeft={(row) => {
                      const it = itemsTableRef.current;
                      if (!it) return false;
                      const targetRow = Math.min(row, Math.max(0, lines.length - 1));
                      const doFocus = () => {
                        const cell = it.querySelector(`[data-r="${targetRow}"][data-c="3"]`) as HTMLElement | null;
                        const input = cell?.querySelector("input, [tabindex]:not([tabindex='-1'])") as HTMLElement | null;
                        if (input) { input.focus(); if (input instanceof HTMLInputElement) input.select?.(); return true; }
                        if (cell) { cell.focus(); return true; }
                        return false;
                      };
                      if (!doFocus()) {
                        setTimeout(doFocus, 30);
                        setTimeout(doFocus, 80);
                      }
                      return true;
                    }}
                  />
                  {/* ── Full Amount ── */}
                  <div className="flex justify-end mt-2 px-2 py-2 border border-line rounded-md bg-card-2">
                    <div className="text-right">
                      <span className="text-base font-bold text-blue-600">
                        ₹{totals.grandTotal.toFixed(2)}
                      </span>
                    </div>
                  </div>

                  {/* ── Customer Balance Summary ── */}
                  {customerId && (() => {
                    const cust = customersRaw.find((c: any) => String(c.id) === customerId);
                    if (!cust) return null;
                    const rawOpenBal = Number(cust.balanceAmount ?? cust.netBalance ?? cust.openingBalance ?? 0);
                    const rawBType = (cust.balanceType || cust.openingBalanceType || "").toString().toUpperCase();

                    // Convert to signed balance: Dr is positive, Cr is negative
                    let currentSignedBal = (rawBType.startsWith("C") ? -1 : 1) * rawOpenBal;

                    if (isEditMode) {
                      // The customer's current balance already includes this invoice (which increased Dr / decreased Cr)
                      // To find the true opening balance before this invoice, we reverse it.
                      currentSignedBal -= originalInvoiceAmount;
                    }

                    const isDr = currentSignedBal >= 0;
                    const openBal = Math.abs(currentSignedBal);
                    const openLabel = isDr ? "Dr" : currentSignedBal < 0 ? "Cr" : "";

                    const invoiceAmt = totals.grandTotal || 0;
                    const closingSignedBal = currentSignedBal + invoiceAmt;
                    const closingAbs = Math.abs(closingSignedBal);
                    const closingType = closingSignedBal > 0 ? "Dr" : closingSignedBal < 0 ? "Cr" : "";

                    return (
                      <div className="mt-3 border border-line-soft rounded-lg overflow-hidden text-xs">
                        <div className="flex justify-between px-3 py-2 border-b border-line-soft bg-card-2">
                          <span className="font-semibold text-ink-muted">Opening Balance</span>
                          <span className={`font-bold ${isDr ? "text-rose-500" : "text-emerald-500"}`}>
                            ₹{openBal.toLocaleString("en-IN", { minimumFractionDigits: 2 })} {openLabel}
                          </span>
                        </div>
                        <div className="flex justify-between px-3 py-2 border-b border-line-soft">
                          <span className="font-semibold text-ink-muted">Invoice Amount</span>
                          <span className="font-bold text-blue-500">₹{invoiceAmt.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="flex justify-between px-3 py-2 bg-card-2">
                          <span className="font-bold text-ink">Closing Balance</span>
                          <span className={`font-bold ${closingType === "Dr" ? "text-rose-500" : "text-emerald-500"}`}>
                            ₹{closingAbs.toLocaleString("en-IN", { minimumFractionDigits: 2 })} {closingType}
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* ── Notes ── */}
              <div className="w-full md:w-1/2">
                <TextInput as="textarea" label="Narration" name="notes" rows={2} value={notes} disabled={isLocked}
                  onChange={(e) => setNotes(e.target.value)} placeholder="Optional narration..." />
              </div>

            </div>{/* end full-width column */}

          </div>{/* end flex column */}

        </form>

        {/* ── Actions ── */}
        <div className="flex justify-end gap-3 px-5 py-3 border-t border-line">
          <CustomButton
            text="Print"
            icon={FaPrint}
            variant="secondary"
            type="button"
            onClick={handleOpenPrintPreview}
          />
          {!isEditMode && (
            <CustomButton
              text="Clear Form"
              type="button"
              variant="secondary"
              icon={FaUndo}
              onClick={handleClear}
            />
          )}
          <CustomButton
            text="Cancel"
            type="button"
            variant="secondary"
            onClick={handleBack}
          />
          <CustomButton
            text={saving ? "Saving..." : isEditMode ? "Update Invoice" : "Confirm Invoice"}
            icon={FaSave}
            type="submit"
            disabled={saving || isLocked || limitExceeded !== false}
            variant="primary"
            onClick={(e) => handleSubmit(e, false, { preserveForm: true })}
          />
        </div>
      </div>

      {/* Sales Invoice Print Preview Modal */}
      {showPrintModal && (
        <>
          <style>{`
            @media print {
              @page { size: A4 portrait; margin: 8mm; }
              html, body {
                background: #fff !important;
                height: auto !important;
                overflow: visible !important;
                margin: 0 !important;
                padding: 0 !important;
              }
              body * { visibility: hidden !important; }
              #print-only-invoice-section-create,
              #print-only-invoice-section-create * {
                visibility: visible !important;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
                color: #000 !important;
                border-color: #000 !important;
              }
              #print-only-invoice-section-create {
                position: absolute !important;
                left: 0 !important;
                top: 0 !important;
                width: 100% !important;
                margin: 0 !important;
                padding: 0 !important;
                box-shadow: none !important;
                display: block !important;
                background: #fff !important;
                page-break-inside: avoid !important;
                break-inside: avoid !important;
                page-break-after: avoid !important;
                break-after: avoid !important;
              }
              #print-only-invoice-section-create table {
                font-size: 11px !important;
              }
              #print-only-invoice-section-create td,
              #print-only-invoice-section-create th {
                padding: 2px 4px !important;
              }
              .no-print { display: none !important; }
              .wt-hide { display: none !important; }
            }
          `}</style>
          <div className="fixed inset-0 z-50 overflow-y-auto no-print" data-escape-guarded={true}>
            <div
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm transition-opacity"
              onClick={() => setShowPrintModal(false)}
            />
            <div className="flex min-h-full items-end justify-center p-4 text-center sm:items-center sm:p-0">
              <div
                ref={printModalDialogRef}
                className="relative transform overflow-hidden rounded-2xl bg-card text-left shadow-xl transition-all sm:my-8 sm:w-full sm:max-w-4xl"
              >
                {/* Header */}
                <div className="px-6 py-4 border-b border-line-soft flex items-center justify-between">
                  <h3 className="text-lg font-bold text-ink">
                    Sales Invoice Preview {previewInvoiceNo ? `#${previewInvoiceNo}` : ""}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowPrintModal(false)}
                    className="rounded-lg p-1 text-ink-subtle hover:bg-card-2 hover:text-ink-muted transition-colors"
                  >
                    <FaTimes size={18} />
                  </button>
                </div>

                {/* Body */}
                <div className="p-6 bg-card-2 min-h-[400px] max-h-[calc(100vh-200px)] overflow-y-auto">
                  {renderTaxInvoiceCard("printable-invoice-card-create")}
                </div>

                {/* Footer */}
                <div className="px-6 py-4 border-t border-line-soft bg-card-2 flex items-center justify-end gap-2">
                  <CustomButton
                    data-invoice-print-btn="true"
                    text="Print"
                    icon={FaPrint}
                    onClick={() => window.print()}
                    variant="primary"
                  />
                  <CustomButton
                    text={generatingPdf ? "Downloading..." : "Download PDF"}
                    icon={FaDownload}
                    onClick={handleDownloadPdf}
                    variant="secondary"
                    disabled={generatingPdf}
                  />
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Print-Only Invoice Section */}
      {customerId && (
        <div id="print-only-invoice-section-create" className="hidden print:block">
          {renderTaxInvoiceCard("printable-invoice-card-print")}
        </div>
      )}

      {/* Discard / Save Confirmation Modal on Esc or Back */}
      <CommonConfirmModal
        isOpen={saveConfirmOpen}
        onClose={handleResume}
        onCancel={handleDiscard}
        onConfirm={handleSaveFromModal}
        title="Discard Changes?"
        message="Are you sure you want to leave? Any unsaved sales invoice details will be lost."
        warningText="Save to keep your changes, or Discard to leave."
        cancelText="Discard"
        cancelVariant="danger"
        confirmText="Save"
        confirmVariant="primary"
        confirmIcon={FaCheck}
        isDangerous={false}
        defaultFocusCancel={false}
      />
    </div>
  );
};

// ─── Small table helpers for printable tax invoice ───────────────────────
const MetaRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex text-[13px]">
    <span className="w-[110px] font-bold">{label}</span>
    <span>: {value}</span>
  </div>
);

const Th: React.FC<{ children?: React.ReactNode; w?: string; align?: "left" | "center" | "right" }> = ({ children, w, align = "left" }) => (
  <th
    className={`border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-${align}`}
    style={w ? { width: w } : undefined}
  >
    {children}
  </th>
);

const Td: React.FC<{ children?: React.ReactNode; align?: "left" | "center" | "right" }> = ({ children, align = "left" }) => (
  <td className={`border border-black px-2 py-1 align-middle text-${align}`}>{children}</td>
);

export default SalesInvoiceForm;
