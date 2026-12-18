import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { formatDate } from "../../../../utils/dateUtils";
import { useFormShortcuts } from "../../../../hooks/useFormShortcuts";
import { FaSave, FaPaperPlane, FaCheck, FaPrint, FaDownload, FaTimes } from "react-icons/fa";
import TextArea from "../../../../components/form/TextArea/TextArea";
import BusyItemsTable from "../../../../components/form/OrderItemsTable/BusyItemsTable";
import type { BusyColumn } from "../../../../components/form/OrderItemsTable/BusyItemsTable";
import AutocompleteInput from "../../../../components/form/AutocompleteInput/AutocompleteInput";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import { toast } from "react-toastify";
import { useSelector } from "react-redux";
import CustomButton from "../../../../components/ui/Button/Button";
import CommonLoader from "../../../../components/ui/Loader/CommonLoader";
import CommonConfirmModal from "../../../../components/ui/CommonConfirmModal/CommonConfirmModal";

import SelectInput from "../../../../components/form/SelectInput/SelectInput";
import DecimalCell from "../../../../components/form/DecimalCell/DecimalCell";
import DatePickerCalendar from "../../../../components/ui/DatePickerCalendar/DatePickerCalendar";


import { validatePurchaseOrder } from "../validations/purchaseOrderValidation";
import type { PurchaseOrderFormData, PurchaseOrderItem } from "../../../../features/purchaseOrder/types";
import { getUomMultiplier } from "../utils/uomUtils";
import { useSuppliers } from "../../../../hooks/useSuppliers";
import { useUOMs } from "../../../../hooks/useUOMs";
import { rawMaterialService } from "../../../../services/rawMaterialService";
import { rawMaterialStockService } from "../../../../services/rawMaterialStockService";
import type { RawMaterial } from "../../../../features/raw-materials/types";
import { usePurchaseOrders } from "../../../../hooks/usePurchaseOrder";
import { purchaseOrderService } from "../../../../services/purchaseOrderService";
import { grnInvoiceService } from "../../../../services/grnInvoiceService";
import BackButton from "../../../../components/ui/BackButton/BackButton";
import { useAppDispatch, useAppSelector } from "../../../../hooks/reduxHooks";
import { fetchStores } from "../../../../features/stores/storeSlice";
import { useSocketSync } from "../../../../hooks/useSocketSync";
import { useFormKeyboardNav } from "../../../../hooks/useFormKeyboardNav";
import { useDirtyNavGuard, discardAndLeave } from "../../../../hooks/useDirtyNavGuard";
import { triggerSafeBack } from "../../../../providers/NavigationHistoryProvider";


const emptyPOItem: PurchaseOrderItem = {
  productId: "",
  uom: "",
  quantity: 0,
  unitPrice: 0,
  tax: 0,
  taxableAmount: 0,
  cgstRate: 0,
  cgstAmount: 0,
  sgstRate: 0,
  sgstAmount: 0,
  igstRate: 0,
  igstAmount: 0,
  lineTotal: 0,
};

const initialFormData: PurchaseOrderFormData = {
  poNumber: "",
  poDate: new Date().toISOString().split("T")[0],
  expectedDeliveryDate: new Date().toISOString().split("T")[0],
  supplierId: "",
  storeId: "",
  status: "DRAFT",
  createdByOn: "",

  billingAddressLine1: "",
  billingCountry: "India",
  billingCity: "",
  billingState: "",
  billingPincode: "",
  sameAsBilling: false,
  shippingAddressLine1: "",
  shippingCountry: "India",
  shippingCity: "",
  shippingState: "",
  shippingPincode: "",

  remarks: "",

  items: [{ ...emptyPOItem }],

  subtotal: 0,
  discountType: "PERCENT",
  discountValue: 0,
  totalDiscount: 0,
  totalTax: 0,
  totalCgst: 0,
  totalSgst: 0,
  totalIgst: 0,
  netAmount: 0,
};

const mapPOToFormData = (po: any): PurchaseOrderFormData => {
  if (!po) return initialFormData;

  return {
    poNumber: po.poNumber ?? "",
    poDate: po.poDate ? po.poDate.split("T")[0] : "",
    expectedDeliveryDate: po.expectedDeliveryDate ? po.expectedDeliveryDate.split("T")[0] : "",
    supplierId: po.supplierId ? String(po.supplierId) : "",
    status: po.status ?? "DRAFT",
    createdByOn: po.createdBy ? String(po.createdBy) : "",

    billingAddressLine1: po.billingAddressLine1 ?? "",
    billingCountry: po.billingCountry ?? "India",
    billingCity: po.billingCity ?? "",
    billingState: po.billingState ?? "",
    billingPincode: po.billingPincode ?? "",
    sameAsBilling: po.sameAsBilling ?? false,
    storeId: po.storeId ? String(po.storeId) : "",

    shippingAddressLine1: po.shippingAddressLine1 ?? "",
    shippingCountry: po.shippingCountry ?? "India",
    shippingCity: po.shippingCity ?? "",
    shippingState: po.shippingState ?? "",
    shippingPincode: po.shippingPincode ?? "",
    remarks: po.remarks ?? "",

    items: (po.items && po.items.length > 0)
      ? po.items.map((i: any) => ({
          id: i.id,
          productId: i.productId ? String(i.productId) : "",
          product: i.product,
          uom: i.uom ?? "",
          quantity: Number(i.quantity ?? 0),
          unitPrice: Number(i.unitPrice ?? 0),
          tax: Number(i.tax ?? 0),
          taxableAmount: Number(i.taxableAmount ?? 0),
          cgstRate: Number(i.cgstRate ?? 0),
          cgstAmount: Number(i.cgstAmount ?? 0),
          sgstRate: Number(i.sgstRate ?? 0),
          sgstAmount: Number(i.sgstAmount ?? 0),
          igstRate: Number(i.igstRate ?? 0),
          igstAmount: Number(i.igstAmount ?? 0),
          lineTotal: Number(i.lineTotal ?? 0),
        }))
      : [{ ...emptyPOItem }],

    subtotal: Number(po.subtotal ?? 0),
    discountType: po.discountType ?? "PERCENT",
    discountValue: Number(po.discountValue ?? 0),
    totalDiscount: Number(po.totalDiscount ?? 0),
    totalTax: Number(po.totalTax ?? 0),
    totalCgst: Number(po.totalCgst ?? 0),
    totalSgst: Number(po.totalSgst ?? 0),
    totalIgst: Number(po.totalIgst ?? 0),
    netAmount: Number(po.netAmount ?? 0),
    hasGrnInvoice: Boolean(po.hasGrnInvoice || (po.grnInvoicesCount && po.grnInvoicesCount > 0)),
    grnInvoicesCount: po.grnInvoicesCount ?? 0,
  };
};

const PurchaseOrderForm: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const isEdit = !!id;
  const navigate = useNavigate();
  const dispatch = useAppDispatch();

  const { addPurchaseOrder, editPurchaseOrder } = usePurchaseOrders();
  const user = useSelector((state: any) => state?.auth?.user);
  const { suppliers, loadSuppliers } = useSuppliers();


  const [formData, setFormData] = useState<PurchaseOrderFormData>(initialFormData);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([]);
  const [rmStockMap, setRmStockMap] = useState<Map<string, number>>(new Map());
  const [rmAvgCostMap, setRmAvgCostMap] = useState<Map<string, number>>(new Map());
  const { data: company } = useSelector((state: any) => state.company);
  const { data: stores } = useAppSelector(state => state.stores);
  const { activeUOMs, loadActiveUOMs } = useUOMs();
  const companyState = company?.state;
  const [loading, setLoading] = useState(isEdit);
  const [shippingResetKey, setShippingResetKey] = useState(0);
  const [poNotFound, setPoNotFound] = useState(false);
  const [fetchError, setFetchError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmittingForApproval, setIsSubmittingForApproval] = useState(false);

  // ── Keyboard nav / Escape modal ─────────────────────────────────────────
  const [isDirty, setIsDirty] = useState(false);
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const handleSaveRef = useRef<() => void>(() => {});
  const isDirtyRef = useRef(isDirty);
  const saveConfirmOpenRef = useRef(saveConfirmOpen);
  const showPrintModalRef = useRef(false);
  const printModalDialogRef = useRef<HTMLDivElement>(null);
  const f2SavedRef = useRef(false);
  const [savedPoId, setSavedPoId] = useState<string | null>(null);
  const lastF2AtRef = useRef(0);
  const savedPoIdRef = useRef<string | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => { isDirtyRef.current = isDirty; }, [isDirty]);
  useEffect(() => { saveConfirmOpenRef.current = saveConfirmOpen; }, [saveConfirmOpen]);
  useEffect(() => { showPrintModalRef.current = showPrintModal; }, [showPrintModal]);

  // Auto-focus Print button & handle Enter / Arrow / Tab / Escape inside PO Print Preview Modal
  useEffect(() => {
    if (!showPrintModal) return;
    const focusTimer = setTimeout(() => {
      const printBtn = printModalDialogRef.current?.querySelector<HTMLButtonElement>("[data-po-print-btn]");
      printBtn?.focus();
    }, 50);

    const handlePrintModalKeys = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setShowPrintModal(false);
        return;
      }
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
          const printBtn = printModalDialogRef.current?.querySelector<HTMLButtonElement>("[data-po-print-btn]");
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

  // Ref to remember blocker's proceed()/reset() from the current block-attempt
  // so the existing discard modal can drive them from its buttons.
  const proceedRef = useRef<(() => void) | null>(null);
  const resetRef = useRef<(() => void) | null>(null);
  useDirtyNavGuard(isDirty, (proceed, reset) => {
    proceedRef.current = proceed;
    resetRef.current = reset;
    setSaveConfirmOpen(true);
  });

  const focusFirstField = useCallback(() => {
    const first = formRef.current?.querySelector<HTMLElement>("[data-nav]:not([disabled])");
    first?.focus();
  }, []);

  // F8 — clear form (create mode only; isLocked is always false in create mode)
  const handleF8 = useCallback(() => {
    if (!isEdit) {
      f2SavedRef.current = false;
      savedPoIdRef.current = null;
      setFormData({ ...initialFormData, poNumber: formData.poNumber, createdByOn: formData.createdByOn });
      setErrors({});
      setIsDirty(false);
      setTimeout(() => focusFirstField(), 100);
    }
  }, [isEdit, formData.poNumber, formData.createdByOn, focusFirstField]);

  useFormShortcuts({ onSave: () => handleSaveRef.current(), onDelete: handleF8 });

  const handleFormKeyDown = useFormKeyboardNav(formRef);

  // Auto-focus first field when loading finishes (edit mode: formRef is null during load)
  useEffect(() => {
    if (loading) return;
    const timer = setTimeout(() => focusFirstField(), 250);
    return () => clearTimeout(timer);
  }, [loading, focusFirstField]);

  const handleCreateInvoiceNavigate = useCallback(() => {
    const effectivePoId = id || savedPoIdRef.current;
    if (!effectivePoId) {
      toast.error("Please save the purchase order first before creating an invoice.");
      return;
    }
    if (formData.hasGrnInvoice || (formData.grnInvoicesCount && formData.grnInvoicesCount > 0)) {
      grnInvoiceService.fetchAll({ poId: effectivePoId })
        .then((res: any) => {
          const invoices = Array.isArray(res) ? res : (res?.data || res?.invoices || []);
          if (invoices && invoices.length > 0) {
            navigate(`/invoice/edit/${invoices[0].id}`);
          } else {
            navigate("/invoice/create", { state: { preselectedPoId: String(effectivePoId) } });
          }
        })
        .catch(() => {
          navigate("/invoice/create", { state: { preselectedPoId: String(effectivePoId) } });
        });
    } else {
      navigate("/invoice/create", { state: { preselectedPoId: String(effectivePoId) } });
    }
  }, [id, formData.hasGrnInvoice, formData.grnInvoicesCount, navigate]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (saveConfirmOpenRef.current || showPrintModalRef.current) return;
        if (document.querySelector("[data-select-portal], [data-dropdown-open='true'], [role='dialog']:not([aria-hidden='true'])")) return;
        e.preventDefault();
        e.stopPropagation();
        if (isDirtyRef.current) {
          lastFocusedRef.current = document.activeElement as HTMLElement;
          setSaveConfirmOpen(true);
        } else {
          triggerSafeBack();
        }
      } else if (e.key === "F6") {
        e.preventDefault();
        e.stopPropagation();
        handleCreateInvoiceNavigate();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [navigate, handleCreateInvoiceNavigate]);

  const selectedSupplier = useMemo(() => (suppliers || []).find(
    (s) => String(s?.id) === String(formData.supplierId)
  ), [suppliers, formData.supplierId]);

  const isLocked = useMemo(() => {
    if (!isEdit) return false;
    return Boolean(
      formData.hasGrnInvoice ||
      (formData.grnInvoicesCount && formData.grnInvoicesCount > 0) ||
      formData.status === "COMPLETED" ||
      formData.status === "CANCELLED"
    );
  }, [isEdit, formData.hasGrnInvoice, formData.grnInvoicesCount, formData.status]);

  const isInterState = useMemo(() => {
    if (!companyState || !formData.billingState) return false;
    return (
      companyState.toLowerCase().trim() !==
      formData.billingState.toLowerCase().trim()
    );
  }, [companyState, formData.billingState]);

  // Re-run GST split (CGST/SGST ↔ IGST) whenever inter-state flag changes
  useEffect(() => {
    setFormData((prev) => {
      const updatedItems = (prev.items || []).map((item) => {
        const qty = Number(item.quantity) || 0;
        const price = Number(item.unitPrice) || 0;
        const rawMaterial = (rawMaterials || []).find(
          (rm: any) => String(rm.rawMaterialId) === String(item.productId)
        );
        const mult = getUomMultiplier(item.uom, rawMaterial?.baseUom);
        const lineSubtotal = qty * mult * price;
        const taxableAmount = lineSubtotal;
        const totalGstRate = Number(item.tax) || 0;
        const totalGstAmount = (taxableAmount * totalGstRate) / 100;

        let cgstRate = 0, cgstAmount = 0, sgstRate = 0, sgstAmount = 0, igstRate = 0, igstAmount = 0;
        if (isInterState) {
          igstRate = totalGstRate;
          igstAmount = totalGstAmount;
        } else {
          cgstRate = totalGstRate / 2;
          sgstRate = totalGstRate / 2;
          cgstAmount = totalGstAmount / 2;
          sgstAmount = totalGstAmount / 2;
        }

        return {
          ...item,
          taxableAmount,
          cgstRate, cgstAmount,
          sgstRate, sgstAmount,
          igstRate, igstAmount,
          lineTotal: taxableAmount + totalGstAmount,
        };
      });

      return {
        ...prev,
        items: updatedItems,
        ...recalculateTotals(updatedItems, isInterState)(prev),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isInterState]);

  const gstRateBreakdown = useMemo(() => {
    const map = new Map<number, number>();
    (formData.items || []).forEach((item) => {
      const qty = Number(item.quantity) || 0;
      const price = Number(item.unitPrice) || 0;
      const rawMaterial = (rawMaterials || []).find(
        (rm: any) => String(rm.rawMaterialId) === String(item.productId)
      );
      const mult = getUomMultiplier(item.uom, rawMaterial?.baseUom);
      const taxable = qty * mult * price;
      const rate = Number(item.tax) || 0;
      map.set(rate, (map.get(rate) || 0) + taxable);
    });

    const sortedRates = Array.from(map.keys()).sort((a, b) => a - b);

    return sortedRates.map((rate) => {
      const taxableForRate = map.get(rate) || 0;
      const cgstRate = rate / 2;
      const sgstRate = rate / 2;
      const cgstAmount = taxableForRate * (cgstRate / 100);
      const sgstAmount = taxableForRate * (sgstRate / 100);
      const igstAmount = taxableForRate * (rate / 100);
      return {
        gstRate: rate,
        cgstRate,
        sgstRate,
        cgstAmount,
        sgstAmount,
        igstAmount,
      };
    });
  }, [formData.items, rawMaterials]);



  const refreshSuppliers = useCallback(() => {
    loadSuppliers({ limit: 1000 });
  }, [loadSuppliers]);

  const refreshRawMaterials = useCallback(async () => {
    try {
      const res = await rawMaterialService.fetchAll();
      const materials = Array.isArray(res) ? res : (res?.rawMaterials ?? []);
      setRawMaterials(materials);
    } catch {
      toast.error("Failed to load raw materials");
    }
  }, []);

  const refreshRmStock = useCallback(async () => {
    try {
      const res = await rawMaterialStockService.fetchAll({
        ...(formData.storeId ? { storeId: formData.storeId } : {}),
        limit: 1000,
      });
      const rows = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? (res as any) : [];
      const map = new Map<string, number>();
      const costMap = new Map<string, number>();
      for (const s of rows) {
        const key = String(s.rawMaterialId || "");
        if (!key) continue;
        map.set(key, (map.get(key) || 0) + Number(s.onHandQty || 0));
        const cost = Number(s.avgCost || 0);
        if (cost > 0 && !costMap.has(key)) costMap.set(key, cost);
      }
      setRmStockMap(map);
      setRmAvgCostMap(costMap);
    } catch {
      // Silently ignore stock fetch failures
    }
  }, [formData.storeId]);

  const refreshStores = useCallback(() => {
    dispatch(fetchStores({ storeCategory: "RAW_MATERIAL" }));
  }, [dispatch]);

  const fetchNextCode = useCallback(async () => {
    try {
      const nextCode = await purchaseOrderService.fetchNextCode();
      if (nextCode) {
        setFormData((prev) => ({ ...prev, poNumber: nextCode }));
      }
    } catch {
      // Silently fail - PO number will be generated server-side
    }
  }, []);

  // Real-time socket listeners
  useSocketSync("supplier", undefined, refreshSuppliers);
  useSocketSync("rawMaterial", undefined, refreshRawMaterials);
  useSocketSync("rawMaterialStock", undefined, refreshRmStock);
  useSocketSync("inventory", undefined, refreshRmStock);
  useSocketSync("store", undefined, refreshStores);
  useSocketSync("purchaseOrder", undefined, fetchNextCode);

  useEffect(() => {
    refreshRmStock();
  }, [refreshRmStock]);

  useEffect(() => {
    refreshSuppliers();
    refreshStores();
    loadActiveUOMs();
    refreshRawMaterials();
    if (!isEdit) {
      fetchNextCode();
    }
  }, [refreshSuppliers, dispatch, refreshStores, loadActiveUOMs, refreshRawMaterials, fetchNextCode, isEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isEdit && user) {
      setFormData((prev) => ({
        ...prev,
        createdByOn: user?.username || "",
      }));
    }
  }, [user, isEdit]);

  // Auto-populate billing address from company profile (always company address)
  useEffect(() => {
    if (company && !isEdit) {
      setFormData((prev) => ({
        ...prev,
        billingAddressLine1: company.addressLine1 || "",
        billingCity: company.city || "",
        billingState: company.state || "",
        billingPincode: company.zipcode || "",
        billingCountry: company.country || "India",
      }));
    }
  }, [company, isEdit]);

  // Load PO data for Edit Mode
  useEffect(() => {
    if (!isEdit || !id) return;

    let mounted = true;
    const fetchData = async () => {
      setFetchError(false);
      setPoNotFound(false);
      setLoading(true);
      try {
        const po = await purchaseOrderService.fetchById(id);
        if (mounted) {
          if (!po) {
            setPoNotFound(true);
            return;
          }
          const poData = mapPOToFormData(po);
          setFormData(poData);

        }
      } catch {
        if (mounted) {
          setFetchError(true);
          toast.error("Failed to load purchase order");
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };

    fetchData();
    return () => {
      mounted = false;
    };
  }, [id, isEdit]);

  const recalculateTotals = (
    items: PurchaseOrderItem[],
    _interState: boolean = isInterState
  ) => {
    let subtotal = 0;

    items.forEach((item) => {
      const qty = Number(item.quantity) || 0;
      const price = Number(item.unitPrice) || 0;
      const rawMaterial = (rawMaterials || []).find(
        (rm: any) => String(rm.rawMaterialId) === String(item.productId)
      );
      const mult = getUomMultiplier(item.uom, rawMaterial?.baseUom);
      subtotal += qty * mult * price;
    });

    return (prev: PurchaseOrderFormData) => ({
      subtotal,
      totalDiscount: 0,
      totalTax: prev.totalTax,
      totalCgst: prev.totalCgst,
      totalSgst: prev.totalSgst,
      totalIgst: prev.totalIgst,
      netAmount: subtotal + (prev.totalTax || 0),
    });
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    setIsDirty(true);
    const { name, value } = e.target;

    if (name === "supplierId") {
      const selectedSup = suppliers.find((s) => String(s.id) === String(value));
      setFormData((prev) => ({
        ...prev,
        supplierId: value,
        billingAddressLine1: company?.addressLine1 || "",
        billingCity: company?.city || "",
        billingState: company?.state || "",
        billingPincode: company?.zipcode || "",
        billingCountry: company?.country || "India",
        items: [{ ...emptyPOItem }],
        subtotal: 0,
        totalDiscount: 0,
        totalTax: 0,
        totalCgst: 0,
        totalSgst: 0,
        totalIgst: 0,
        netAmount: 0,
      }));
      if (errors.supplierId) {
        setErrors((prev) => ({ ...prev, supplierId: "" }));
      }
      return;
    }

    if (name === "storeId") {
      const selectedStore = stores.find((s: any) => s.storeId === value);
      // Store address is saved as JSON in locationDesc
      let addr: any = null;
      if (selectedStore?.locationDesc) {
        try { addr = JSON.parse(selectedStore.locationDesc); } catch { /* not JSON */ }
      }
      setFormData((prev) => ({
        ...prev,
        storeId: value,
        shippingAddressLine1: addr?.addressLine || company?.addressLine1 || "",
        shippingCity: addr?.city || company?.city || "",
        shippingState: addr?.state || company?.state || "",
        shippingCountry: addr?.country || company?.country || "India",
        shippingPincode: addr?.zipcode || company?.zipcode || "",
      }));
      setShippingResetKey((k) => k + 1);
      if (errors.storeId) {
        setErrors((prev) => ({ ...prev, storeId: "" }));
      }
      return;
    }

    if (name === "poDate") {
      setFormData((prev) => {
        const selectedSupObj = suppliers.find((s) => String(s.id) === String(prev.supplierId));
        const supplierPrices = selectedSupObj?.materialPrices || [];
        const dateToCheck = value || new Date().toISOString().split("T")[0];

        const updatedItems = prev.items.map((item) => {
          const rawMaterial = rawMaterials.find(
            (rm) => String(rm.rawMaterialId) === String(item.productId)
          );
          const mult = getUomMultiplier(item.uom, rawMaterial?.baseUom);

          const activePriceObj = supplierPrices.find((p: any) => {
            const validFromDate = p.validFrom ? p.validFrom.split("T")[0] : "";
            const validToDate = p.validTo ? p.validTo.split("T")[0] : "";
            return String(p.rawMaterialId) === String(item.productId) &&
              validFromDate <= dateToCheck &&
              (!validToDate || validToDate >= dateToCheck);
          });

          const parsedUnitPrice = activePriceObj
            ? (typeof activePriceObj.price === "string" ? parseFloat(activePriceObj.price) : Number(activePriceObj.price))
            : (rawMaterial?.rate
              ? (typeof rawMaterial.rate === "string" ? parseFloat(rawMaterial.rate) : Number(rawMaterial.rate))
              : 0);

          const qty = Number(item.quantity) || 0;
          const lineSubtotal = qty * mult * parsedUnitPrice;

          const taxableAmount = lineSubtotal;
          const totalGstRate = Number(item.tax) || 0;
          const totalGstAmount = (taxableAmount * totalGstRate) / 100;

          let cgstRate = 0;
          let cgstAmount = 0;
          let sgstRate = 0;
          let sgstAmount = 0;
          let igstRate = 0;
          let igstAmount = 0;

          if (isInterState) {
            igstRate = totalGstRate;
            igstAmount = totalGstAmount;
          } else {
            cgstRate = totalGstRate / 2;
            sgstRate = totalGstRate / 2;
            cgstAmount = totalGstAmount / 2;
            sgstAmount = totalGstAmount / 2;
          }

          return {
            ...item,
            unitPrice: parsedUnitPrice,
            taxableAmount,
            cgstRate,
            cgstAmount,
            sgstRate,
            sgstAmount,
            igstRate,
            igstAmount,
            lineTotal: taxableAmount + totalGstAmount,
            product: item.product
              ? {
                ...item.product,
                unitPrice: parsedUnitPrice,
              }
              : undefined,
          };
        });

        return {
          ...prev,
          poDate: value,
          expectedDeliveryDate: value,
          items: updatedItems,
          ...recalculateTotals(updatedItems, isInterState)(prev),
        };
      });
      if (errors.poDate) {
        setErrors((prev) => ({ ...prev, poDate: "" }));
      }
      return;
    }

    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: "" }));
    }
  };

  const handleBillingStateChange = (stateName: string) => {
    setFormData((prev) => ({
      ...prev,
      billingState: stateName,
      billingCity: "",
    }));
    setErrors((prev) => ({
      ...prev,
      billingState: "",
      billingCity: "",
    }));
  };

  const handleBillingCityChange = (cityName: string) => {
    setFormData((prev) => ({ ...prev, billingCity: cityName }));
    setErrors((prev) => ({ ...prev, billingCity: "" }));
  };

  const handleShippingStateChange = (stateName: string) => {
    setFormData((prev) => ({
      ...prev,
      shippingState: stateName,
      shippingCity: "",
    }));
    setErrors((prev) => ({
      ...prev,
      shippingState: "",
      shippingCity: "",
    }));
  };

  const handleShippingCityChange = (cityName: string) => {
    setFormData((prev) => ({ ...prev, shippingCity: cityName }));
    setErrors((prev) => ({ ...prev, shippingCity: "" }));
  };



  const handleItemChange = (index: number, field: keyof PurchaseOrderItem | "uom", value: any, selectedUom?: string) => {
    setIsDirty(true);
    setFormData((prev) => {
      const items = [...prev.items];
      const updatedUom = selectedUom !== undefined ? selectedUom : (field === "uom" ? value : items[index].uom);
      items[index] = { ...items[index], [field]: value, uom: updatedUom };

      const item = items[index];
      const qty = Number(item.quantity) || 0;
      const price = Number(item.unitPrice) || 0;
      const rawMaterial = (rawMaterials || []).find((rm: any) => String(rm.rawMaterialId) === String(item.productId));
      const mult = getUomMultiplier(item.uom, rawMaterial?.baseUom);
      const lineSubtotal = qty * mult * price;

      const taxableAmount = lineSubtotal;
      const totalGstRate = Number(item.tax) || 0;
      const totalGstAmount = (taxableAmount * totalGstRate) / 100;

      let cgstRate = 0;
      let cgstAmount = 0;
      let sgstRate = 0;
      let sgstAmount = 0;
      let igstRate = 0;
      let igstAmount = 0;

      if (isInterState) {
        igstRate = totalGstRate;
        igstAmount = totalGstAmount;
      } else {
        cgstRate = totalGstRate / 2;
        sgstRate = totalGstRate / 2;
        cgstAmount = totalGstAmount / 2;
        sgstAmount = totalGstAmount / 2;
      }

      items[index] = {
        ...item,
        taxableAmount,
        cgstRate,
        cgstAmount,
        sgstRate,
        sgstAmount,
        igstRate,
        igstAmount,
        lineTotal: taxableAmount + totalGstAmount,
      };

      return {
        ...prev,
        items,
        ...recalculateTotals(items, isInterState)(prev),
      };
    });

    setErrors((prev) => {
      const next = { ...prev };
      delete next[`items.${index}.${field}`];
      return next;
    });
  };

  const handleItemProductChange = (index: number, productId: string) => {
    setIsDirty(true);
    const rawMaterial = rawMaterials.find(
      (rm) => String(rm.rawMaterialId) === String(productId)
    );

    let parsedUnitPrice = 0;
    setFormData((prev) => {
      const selectedSupObj = suppliers.find((s) => String(s.id) === String(prev.supplierId));
      const supplierPrices = selectedSupObj?.materialPrices || [];
      const dateToCheck = prev.poDate || new Date().toISOString().split("T")[0];
      const activePriceObj = supplierPrices.find((p: any) => {
        const validFromDate = p.validFrom ? p.validFrom.split("T")[0] : "";
        const validToDate = p.validTo ? p.validTo.split("T")[0] : "";
        return String(p.rawMaterialId) === String(productId) &&
          validFromDate <= dateToCheck &&
          (!validToDate || validToDate >= dateToCheck);
      });

      const rawRate = rawMaterial?.rate ?? (rawMaterial as any)?.unitPrice;
      const numericRawRate = rawRate !== undefined && rawRate !== null && rawRate !== "" ? Number(rawRate) : 0;
      const fallbackAvgCost = rmAvgCostMap.get(String(productId)) || 0;
      parsedUnitPrice = activePriceObj
        ? Number(activePriceObj.price ?? (activePriceObj as any).unitPrice ?? 0)
        : (numericRawRate > 0 ? numericRawRate : fallbackAvgCost);

      const defaultTaxRate = 0;

      const defaultUom = rawMaterial?.baseUom ? rawMaterial.baseUom.split(",")[0].trim() : "";
      const mult = getUomMultiplier(defaultUom, rawMaterial?.baseUom);

      const items = [...prev.items];
      const item = items[index];
      const qty = productId ? (item.productId ? Number(item.quantity) || 0 : 0) : 0;
      const lineSubtotal = qty * mult * parsedUnitPrice;

      const taxableAmount = lineSubtotal;
      const totalGstRate = defaultTaxRate;
      const totalGstAmount = (taxableAmount * totalGstRate) / 100;

      let cgstRate = 0;
      let cgstAmount = 0;
      let sgstRate = 0;
      let sgstAmount = 0;
      let igstRate = 0;
      let igstAmount = 0;

      if (isInterState) {
        igstRate = totalGstRate;
        igstAmount = totalGstAmount;
      } else {
        cgstRate = totalGstRate / 2;
        sgstRate = totalGstRate / 2;
        cgstAmount = totalGstAmount / 2;
        sgstAmount = totalGstAmount / 2;
      }

      items[index] = {
        ...item,
        productId,
        quantity: qty,
        product: rawMaterial
          ? {
            id: rawMaterial.rawMaterialId,
            productCode: rawMaterial.rawMaterialId,
            productName: rawMaterial.materialName,
            unit: rawMaterial.baseUom,
            unitPrice: parsedUnitPrice,
          }
          : undefined,
        unitPrice: parsedUnitPrice,
        uom: rawMaterial?.baseUom ? rawMaterial.baseUom.split(",")[0].trim() : "",
        tax: totalGstRate,
        taxableAmount,
        cgstRate,
        cgstAmount,
        sgstRate,
        sgstAmount,
        igstRate,
        igstAmount,
        lineTotal: taxableAmount + totalGstAmount,
      };

      return {
        ...prev,
        items,
        ...recalculateTotals(items, isInterState)(prev),
      };
    });

    setErrors((prev) => {
      const next = { ...prev };
      delete next[`items.${index}.productId`];
      if (parsedUnitPrice > 0) {
        delete next[`items.${index}.unitPrice`];
      }
      return next;
    });
  };

  const addItem = () => {
    setIsDirty(true);
    setFormData((prev) => {
      const items = [
        ...prev.items,
        { ...emptyPOItem },
      ];
      return {
        ...prev,
        items,
        ...recalculateTotals(items, isInterState)(prev),
      };
    });
  };

  const removeItem = (index: number) => {
    setIsDirty(true);
    setFormData((prev) => {
      const items = prev.items.filter((_, i) => i !== index);
      const finalItems = items.length > 0 ? items : [{ ...emptyPOItem }];
      return {
        ...prev,
        items: finalItems,
        ...recalculateTotals(finalItems, isInterState)(prev),
      };
    });
  };

  const handleClear = () => {
    f2SavedRef.current = false;
    savedPoIdRef.current = null;
    setSavedPoId(null);
    savedPoIdRef.current = null;
    if (isEdit) {
      // In edit mode, reload the saved PO data
      const fetchData = async () => {
        try {
          const po = await purchaseOrderService.fetchById(id!);
          if (po) setFormData(mapPOToFormData(po));
        } catch {
          // ignore
        }
      };
      fetchData();
    } else {
      // In create mode, reset to initial with preserved poNumber
      setFormData((prev) => ({
        ...initialFormData,
        poNumber: prev.poNumber,
        createdByOn: prev.createdByOn,
        billingAddressLine1: prev.billingAddressLine1,
        billingCity: prev.billingCity,
        billingState: prev.billingState,
        billingPincode: prev.billingPincode,
        billingCountry: prev.billingCountry,
        items: [{ ...emptyPOItem }],
      }));
    }
    setErrors({});
  };

  const handleSubmit = async (
    e: React.FormEvent,
    submitStatus: "DRAFT" | "APPROVED",
    options?: { preserveForm?: boolean }
  ) => {
    e.preventDefault();

    if (isLocked) {
      toast.error("This Purchase Order is in a read-only state and cannot be updated.");
      return;
    }

    const validItems = (formData.items || []).filter(
      (item) => item.productId && Number(item.quantity) > 0
    );

    if (validItems.length === 0) {
      setErrors({ items: "At least one valid raw material item is required" });
      toast.error("Please add at least one valid raw material item.");
      return;
    }

    const validationErrors = validatePurchaseOrder({
      ...formData,
      items: validItems,
    });
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      toast.error("Please fill all required fields correctly.");
      return;
    }

    if (submitStatus === "DRAFT") setIsSubmitting(true);
    else setIsSubmittingForApproval(true);

    const payload = {
      poDate: formData.poDate,
      expectedDeliveryDate: formData.expectedDeliveryDate,
      supplierId: formData.supplierId,

      billingAddressLine1: formData.billingAddressLine1,
      billingCountry: formData.billingCountry || "India",
      billingCity: formData.billingCity,
      billingState: formData.billingState,
      billingPincode: formData.billingPincode,
      shippingAddressLine1: formData.shippingAddressLine1,
      shippingCountry: formData.shippingCountry || "India",
      shippingCity: formData.shippingCity,
      shippingState: formData.shippingState,
      shippingPincode: formData.shippingPincode,
      remarks: formData.remarks,
      storeId: formData.storeId,
      discountType: formData.discountType,
      discountValue: formData.discountValue,

      items: validItems.map((item) => ({
        productId: item.productId,
        uom: item.uom,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice) || 0,
        tax: Number(item.tax) || 0,
        taxableAmount: item.taxableAmount || 0,
        cgstRate: item.cgstRate || 0,
        cgstAmount: item.cgstAmount || 0,
        sgstRate: item.sgstRate || 0,
        sgstAmount: item.sgstAmount || 0,
        igstRate: item.igstRate || 0,
        igstAmount: item.igstAmount || 0,
      })),

      totalDiscount: formData.totalDiscount,
      totalTax: formData.totalTax,
      totalCgst: formData.totalCgst,
      totalSgst: formData.totalSgst,
      totalIgst: formData.totalIgst,
      roundingAdjust: 0,
      netAmount: formData.netAmount,

      status: submitStatus,
    };

    try {
      const targetId = savedPoIdRef.current || id;
      if (isEdit || targetId) {
        await editPurchaseOrder(targetId!, payload);
        toast.success("Purchase Order updated successfully!");
      } else {
        const created: any = await addPurchaseOrder(payload);
        const createdId = created?.id ?? created?.data?.id;
        if (options?.preserveForm) {
          if (createdId != null) {
            savedPoIdRef.current = String(createdId);
            setSavedPoId(String(createdId));
          }
          if (created?.poNumber) {
            setFormData((prev) => ({ ...prev, poNumber: created.poNumber }));
          }
        }
        toast.success(
          submitStatus === "DRAFT"
            ? "Purchase Order saved as draft!"
            : "Purchase Order approved successfully!"
        );
      }
      setIsDirty(false);
      if (options?.preserveForm) {
        f2SavedRef.current = true;
      } else {
        navigate("/purchase-orders");
      }
    } catch (error: any) {
      toast.error(error?.message || `Failed to ${isEdit ? "update" : "create"} purchase order`);
    } finally {
      setIsSubmitting(false);
      setIsSubmittingForApproval(false);
    }
  };

  // Wire F2 ref — 1st F2 saves preserving form, 2nd F2 opens print preview, 3rd F2 clicks Print
  handleSaveRef.current = () => {
    const now = performance.now();
    if (now - lastF2AtRef.current < 150) return;
    lastF2AtRef.current = now;

    if (showPrintModalRef.current) {
      const printBtn = printModalDialogRef.current?.querySelector<HTMLButtonElement>("[data-po-print-btn]");
      if (printBtn) {
        printBtn.click();
      } else {
        window.print();
      }
      return;
    }

    if (isSubmitting || isSubmittingForApproval || isLocked || saveConfirmOpenRef.current) return;

    if (f2SavedRef.current) {
      window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes"));
      requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes")));
      handleOpenPrintPreview();
      return;
    }

    window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes"));
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes")));
    const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
    handleSubmit(fakeEvent, "APPROVED", { preserveForm: true });
  };

  const handleOpenPrintPreview = useCallback(() => {
    const validItems = (formData.items || []).filter(
      (item) => item.productId && Number(item.quantity) > 0
    );
    if (validItems.length === 0) {
      toast.warning("Please add at least one item with a quantity greater than 0.");
      return;
    }
    setShowPrintModal(true);
  }, [formData.items]);

  const handleDownloadPdf = async () => {
    setGeneratingPdf(true);
    try {
      const html2canvas = (await import("html2canvas-pro")).default;
      const { jsPDF } = await import("jspdf");

      const element = document.getElementById("printable-po-preview-card");
      if (!element) return;

      const canvas = await html2canvas(element, { scale: 3, useCORS: true });
      const imgData = canvas.toDataURL("image/png");

      const pdf = new jsPDF("p", "mm", "a4");
      const margin = 10;
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();

      const imgWidth = pageWidth - 2 * margin;
      const availableHeight = pageHeight - 2 * margin;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;
      const renderHeight = imgHeight < availableHeight ? availableHeight : imgHeight;

      let heightLeft = renderHeight;
      let position = margin;

      pdf.addImage(imgData, "PNG", margin, position, imgWidth, renderHeight);
      heightLeft -= availableHeight;

      while (heightLeft > 0) {
        position -= availableHeight;
        pdf.addPage();
        pdf.addImage(imgData, "PNG", margin, position, imgWidth, imgHeight);
        heightLeft -= availableHeight;
      }

      pdf.save(`${formData.poNumber || "Purchase-Order"}.pdf`);
    } catch {
      toast.error("Failed to generate PDF");
    } finally {
      setGeneratingPdf(false);
    }
  };

  const renderPoDocumentCard = (cardId: string) => {
    const validItems = (formData.items || []).filter(
      (item) => item.productId && Number(item.quantity) > 0
    );
    const itemsMapped = validItems.map((item, idx) => {
      const qty = Number(item.quantity ?? 0);
      const rate = Number(item.unitPrice ?? 0);
      const rm = (rawMaterials || []).find(
        (m: any) => String(m.rawMaterialId) === String(item.productId) || String(m.id) === String(item.productId)
      );
      const mult = getUomMultiplier(item.uom, rm?.baseUom);
      const amount = qty * mult * rate;
      const taxPercent = Number(item.tax ?? 0);
      const taxAmount = (amount * taxPercent) / 100;
      const totalAmount = amount + taxAmount;
      const description = rm?.materialName || item.productId || "N/A";
      return {
        idx: idx + 1,
        description,
        qty,
        unit: item.uom || "kg",
        rate,
        amount,
        taxPercent,
        taxAmount,
        totalAmount,
      };
    });

    const totalQty = itemsMapped.reduce((s, i) => s + i.qty, 0);
    const totalAmount = itemsMapped.reduce((s, i) => s + i.amount, 0);
    const grandTotal = itemsMapped.reduce((s, i) => s + i.totalAmount, 0);

    const supplierAddress = (() => {
      const line1 = selectedSupplier?.billingAddressLine1 || formData.billingAddressLine1 || "";
      const city = selectedSupplier?.billingCity || formData.billingCity || "";
      const state = selectedSupplier?.billingState || formData.billingState || "";
      const pincode = selectedSupplier?.billingPincode || formData.billingPincode || "";
      const cityStatePin = [city, state].filter(Boolean).join(", ") + (pincode ? ` - ${pincode}` : "");
      return { line1, cityStatePin };
    })();

    const emptyRowCount = Math.max(0, 10 - itemsMapped.length);

    return (
      <div
        id={cardId}
        className="font-sans text-black bg-white border border-black w-full min-h-[262mm] flex flex-col box-border shadow-lg p-0"
      >
        {/* Header */}
        <div className="text-center border-b border-black py-[15px] px-[10px] shrink-0">
          <div className="text-[12px] uppercase font-bold tracking-[2px] mb-[2px]">Purchase Order</div>
          <h1 className="text-[24px] font-extrabold m-0 tracking-[3px]">PURCHASE ORDER</h1>
        </div>

        {/* Content area */}
        <div className="flex-1 flex flex-col justify-between">
          <div>
            {/* Supplier Details + Order Details */}
            <div className="flex border-b border-black">
              {/* Supplier Details */}
              <div className="flex-[1.2] border-r border-black p-3 text-[14px] leading-[1.5]">
                <div className="font-bold mb-1">Supplier Details :</div>
                <div className="font-semibold text-slate-800">
                  {(selectedSupplier as any)?.supplierName || selectedSupplier?.displayName || selectedSupplier?.legalName || "N/A"}
                </div>
                <div className="text-slate-600 mt-1">
                  {supplierAddress.line1 && <div>{supplierAddress.line1}</div>}
                  {supplierAddress.cityStatePin && <div>{supplierAddress.cityStatePin}</div>}
                  {!supplierAddress.line1 && !supplierAddress.cityStatePin && (
                    <div className="text-slate-400 italic">Address not specified</div>
                  )}
                </div>
                {selectedSupplier?.gstin && (
                  <div className="mt-1 text-[13px]">GSTIN : {selectedSupplier.gstin}</div>
                )}
              </div>
              {/* Order Details */}
              <div className="flex-[0.8] p-3 text-[14px] leading-[1.6]">
                <div className="flex mb-1.5">
                  <span className="w-[90px] font-bold">Order No.</span>
                  <span className="flex-1">: {formData.poNumber || "PO-DRAFT"}</span>
                </div>
                <div className="flex mb-1.5">
                  <span className="w-[90px] font-bold">Dated</span>
                  <span className="flex-1">: {formData.poDate ? formatDate(formData.poDate) : "-"}</span>
                </div>
              </div>
            </div>

            {/* Intro text */}
            <div className="px-3 py-2.5 text-[14px] border-b border-black text-slate-700">
              We are pleased to place the order for the following items :
            </div>

            {/* Items Table */}
            <table className="w-full border-collapse text-[14px]">
              <thead>
                <tr style={{ height: "32px" }}>
                  <th className="text-center border border-black px-2.5 py-0 align-middle font-bold bg-[#f7f7f7]" style={{ width: "45px" }}>S.N.</th>
                  <th className="text-left border border-black px-2.5 py-0 align-middle font-bold bg-[#f7f7f7]">Description of Goods</th>
                  <th className="text-right border border-black px-2.5 py-0 align-middle font-bold bg-[#f7f7f7]" style={{ width: "70px" }}>Qty.</th>
                  <th className="text-center border border-black px-2.5 py-0 align-middle font-bold bg-[#f7f7f7]" style={{ width: "70px" }}>Unit</th>
                  <th className="text-right border border-black px-2.5 py-0 align-middle font-bold bg-[#f7f7f7]" style={{ width: "90px" }}>Rate (₹)</th>
                  <th className="text-right border border-black px-2.5 py-0 align-middle font-bold bg-[#f7f7f7]" style={{ width: "100px" }}>Amount (₹)</th>
                </tr>
              </thead>
              <tbody>
                {itemsMapped.map((item) => (
                  <tr key={item.idx} style={{ height: "28px" }}>
                    <td className="text-center border border-black px-2.5 py-0 align-middle">{item.idx}.</td>
                    <td className="border border-black px-2.5 py-0 align-middle font-medium text-slate-800">{item.description}</td>
                    <td className="text-right border border-black px-2.5 py-0 align-middle font-bold">{item.qty}</td>
                    <td className="text-center border border-black px-2.5 py-0 align-middle text-slate-600">{item.unit}</td>
                    <td className="text-right border border-black px-2.5 py-0 align-middle">{item.rate.toFixed(2)}</td>
                    <td className="text-right border border-black px-2.5 py-0 align-middle font-semibold">{item.amount.toFixed(2)}</td>
                  </tr>
                ))}
                {Array.from({ length: emptyRowCount }).map((_, idx) => (
                  <tr key={`empty-${idx}`} style={{ height: "28px" }}>
                    <td className="border border-black px-2.5 py-0 align-middle"></td>
                    <td className="border border-black px-2.5 py-0 align-middle"></td>
                    <td className="border border-black px-2.5 py-0 align-middle"></td>
                    <td className="border border-black px-2.5 py-0 align-middle"></td>
                    <td className="border border-black px-2.5 py-0 align-middle"></td>
                    <td className="border border-black px-2.5 py-0 align-middle"></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-bold bg-[#f7f7f7] border-t border-black" style={{ height: "32px" }}>
                  <td colSpan={2} className="text-right border border-black px-4 py-0 align-middle font-bold text-[14px]">
                    Grand Total
                  </td>
                  <td className="text-right border border-black px-2.5 py-0 align-middle font-bold text-[14px]">
                    {totalQty}
                  </td>
                  <td className="text-center border border-black px-2.5 py-0 align-middle text-[14px]">
                    {itemsMapped[0]?.unit || "kg"}
                  </td>
                  <td className="border border-black px-2.5 py-0 align-middle"></td>
                  <td className="text-right border border-black px-2.5 py-0 align-middle font-bold text-[14px]">
                    ₹{grandTotal.toFixed(2)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Authorised Signatory Block */}
          <div className="mt-4 mb-3 flex justify-end px-4">
            <div className="text-right pt-2 min-w-[200px]">
              <div className="font-bold text-[14px] text-slate-900 border-t border-black pt-1 mt-10">
                Authorised Signatory
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const supplierOptions = (suppliers || []).map((s) => ({
    value: s?.id ? String(s.id) : "",
    label: s?.displayName || s?.legalName || "",
  }));

  const uomOptions = [
    { value: "", label: "-- Select UOM --" },
    ...(activeUOMs || []).map((uom: any) => ({
      value: uom.uomName,
      label: uom.uomName,
    })),
  ];

  const supplierMaterialIds = selectedSupplier?.materialPrices
    ? selectedSupplier.materialPrices.map((mp: any) => String(mp.rawMaterialId))
    : [];

  const safeRawMaterials = Array.isArray(rawMaterials) ? rawMaterials : [];
  const filteredRawMaterials = supplierMaterialIds.length > 0
    ? safeRawMaterials.filter((rm) => supplierMaterialIds.includes(String(rm.rawMaterialId)) || formData.items.some((item) => item.productId === rm.rawMaterialId))
    : safeRawMaterials;

  const productOptions = filteredRawMaterials.map((rm) => ({
    value: String(rm.rawMaterialId || ""),
    label: `${rm.rawMaterialId || ""} - ${rm.materialName || ""}`,
  }));

  // ─── Order item columns for BusyItemsTable ────────────────────
  const orderItemColumns: BusyColumn<PurchaseOrderItem>[] = useMemo(() => [
    {
      key: "productId",
      header: "Raw Material",
      width: "1fr",
      render: (_row: PurchaseOrderItem, index: number) => {
        const item = formData.items[index];
        if (!item) return null;
        const selectedInOther = new Set(
          formData.items.filter((_, i) => i !== index).map(it => String(it.productId)).filter(Boolean)
        );
        const opts = productOptions.map(o => ({
          ...o,
          disabled: selectedInOther.has(o.value),
        }));
        const rm = item.productId
          ? rawMaterials.find((r) => String(r.rawMaterialId) === String(item.productId))
          : undefined;
        const liveStockQty = item.productId
          ? (rmStockMap.get(String(item.productId)) ?? Number(rm?.onHandQty ?? 0))
          : 0;
        const stockUom = String(rm?.baseUom || item.uom || "").split(",")[0]?.trim() || "";
        return (
          <div className="flex items-center justify-between w-full gap-2 min-w-0">
            <div className="flex-1 min-w-0" data-enter-opens-autocomplete="true">
              <AutocompleteInput
                inline
                openOnFocus
                name={`items[${index}].productId`}
                value={item.productId ? String(item.productId) : ""}
                options={opts}
                placeholder="Type to search..."
                error={errors[`items.${index}.productId`]}
                onChange={(val) => {
                  handleItemProductChange(index, val);
                  setTimeout(() => {
                    const qtyCell = document.querySelector(`[data-r="${index}"][data-c="1"]`) as HTMLElement | null;
                    const qtyInput = qtyCell?.querySelector("input") as HTMLInputElement | null;
                    if (qtyInput) { qtyInput.focus(); qtyInput.select(); }
                  }, 50);
                }}
                disabled={isLocked}
              />
            </div>
            {item.productId && (
              <span
                className={`shrink-0 text-[11px] font-semibold pr-2 whitespace-nowrap ${
                  liveStockQty > 0 ? "text-emerald-400" : "text-rose-400"
                }`}
                title={formData.storeId ? "Live stock in selected store" : "Live stock"}
              >
                {Number.isInteger(liveStockQty) ? liveStockQty : liveStockQty.toFixed(2)}
                {stockUom ? ` ${stockUom}` : ""}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "quantity",
      header: "Qty & UOM",
      width: "180px",
      align: "center" as const,
      render: (_row: PurchaseOrderItem, index: number) => {
        const item = formData.items[index];
        if (!item) return null;
        const rawMaterial = rawMaterials.find(rm => String(rm.rawMaterialId) === String(item.productId));
        const baseUoms = rawMaterial?.baseUom || item.uom || "kg";
        const rawList = baseUoms.split(",").map((u: string) => u.trim()).filter(Boolean);
        const uomList = rawList.length > 0 ? rawList : [item.uom || "kg"];
        return (
          <div className="flex items-center w-full h-full gap-0">
            <input
              type="number"
              value={!item.productId && !item.quantity ? "" : item.quantity}
              onChange={(e) => handleItemChange(index, "quantity", e.target.value === "" ? 0 : Number(e.target.value))}
              placeholder={item.productId ? "0" : ""}
              step="0.01"
              disabled={isLocked}
              className="flex-1 min-w-0 bg-transparent text-[13px] text-ink outline-none border-none p-0 text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            {uomList.length > 1 ? (
              <select
                value={item.uom || uomList[0]}
                onChange={(e) => handleItemChange(index, "uom", e.target.value)}
                disabled={isLocked}
                className="bg-transparent text-[11px] font-medium text-ink-subtle border-none outline-none cursor-pointer px-0.5 w-[46px] flex-shrink-0"
              >
                {uomList.map((u: string) => <option key={u} value={u}>{u}</option>)}
              </select>
            ) : (
              <span className="text-[11px] font-medium text-ink-subtle flex-shrink-0 px-0.5">{item.uom || uomList[0]}</span>
            )}
          </div>
        );
      },
    },
    {
      key: "unitPrice",
      header: "Unit Price (₹)",
      width: "120px",
      align: "right" as const,
      render: (_row: PurchaseOrderItem, index: number) => {
        const item = formData.items[index];
        if (!item) return null;
        return (
          <input
            type="number"
            value={item.unitPrice || ""}
            onChange={(e) => handleItemChange(index, "unitPrice", Number(e.target.value))}
            placeholder="0.00"
            step="0.01"
            min={0}
            disabled={isLocked}
            className="w-full bg-transparent text-[13px] text-ink text-right outline-none border-none p-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
        );
      },
    },
    {
      key: "tax",
      header: "Tax %",
      width: "80px",
      align: "center" as const,
      render: (_row: PurchaseOrderItem, index: number) => {
        const item = formData.items[index];
        if (!item) return null;
        return (
          <input
            type="number"
            value={item.tax || ""}
            onChange={(e) => handleItemChange(index, "tax", Number(e.target.value))}
            placeholder="0"
            step="0.01"
            min={0}
            max={100}
            disabled={isLocked}
            className="w-full bg-transparent text-[13px] text-ink text-center outline-none border-none p-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
        );
      },
    },
    {
      key: "total",
      header: "Total (₹)",
      width: "110px",
      align: "right" as const,
      render: (_row: PurchaseOrderItem, index: number) => {
        const item = formData.items[index];
        if (!item) return null;
        const qty = Number(item.quantity) || 0;
        const price = Number(item.unitPrice) || 0;
        const taxPercent = Number(item.tax) || 0;
        const rawMaterial = rawMaterials.find(rm => String(rm.rawMaterialId) === String(item.productId));
        const mult = getUomMultiplier(item.uom, rawMaterial?.baseUom);
        const taxableAmount = qty * mult * price;
        const gstAmount = taxableAmount * (taxPercent / 100);
        const lineTotal = taxableAmount + gstAmount;
        return (
          <span className="text-[13px] font-bold text-ink">₹{lineTotal.toFixed(2)}</span>
        );
      },
    },
  ], [formData.items, formData.storeId, productOptions, rawMaterials, rmStockMap, errors, isLocked, handleItemChange, handleItemProductChange, isInterState]);

  return (
    <div data-escape-guarded="true" className="w-full lg:w-3/4">
      <div className="bg-card rounded-2xl shadow-sm border border-line overflow-visible">

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-line-soft">
          <h2 className="text-lg font-bold text-ink flex items-start">
            {isEdit ? (isLocked ? "View Purchase Order" : "Edit Purchase Order") : "Create Purchase Order"}
            {formData.poNumber && <span className="text-purple-400 text-sm ml-1 mt-0.5 leading-none">*{formData.poNumber}</span>}
          </h2>
          <BackButton text="Back to List" />
        </div>

        {isLocked && (
          <div className="px-5 py-1.5 bg-amber-500/15 border-b border-amber-500/30 text-amber-300 flex items-center gap-2 text-[11px] font-semibold">
            <span className="font-bold">View Only:</span>
            {formData.hasGrnInvoice || (formData.grnInvoicesCount && formData.grnInvoicesCount > 0)
              ? "This Purchase Order is linked to a GRN / Purchase Invoice and cannot be modified."
              : `This PO is in '${formData.status}' status and cannot be modified.`}
          </div>
        )}

        <form ref={formRef} onKeyDown={handleFormKeyDown} data-escape-guarded className="px-5 py-3 space-y-3" noValidate>

            {/* ── Section 1: PO Details ── */}
            <div>
              <div className="flex items-center gap-2 mb-2 pb-1.5 border-b border-line-soft">
                {/* <h3 className="text-xs font-bold text-ink uppercase tracking-wide">PO Details</h3> */}
              </div>
              <div className="grid grid-cols-3 gap-x-4 gap-y-1.5">
                <DatePickerCalendar label="PO Date" name="poDate" value={formData.poDate} onChange={(e) => handleChange(e as any)} required error={errors.poDate} disabled={isLocked} />
                <SelectInput label="Supplier" name="supplierId" value={formData.supplierId} options={[{ value: "", label: "-- Select Supplier --" }, ...supplierOptions]} onChange={handleChange} required searchable error={errors.supplierId} disabled={isLocked} />
                <SelectInput label="Store" name="storeId" value={formData.storeId || ""} options={[{ label: "-- Select Store --", value: "" }, ...(stores || []).filter((s: any) => s.isActive).map((s: any) => ({ label: s.storeName, value: s.storeId }))]} required onChange={handleChange} searchable error={errors.storeId} disabled={isLocked} />
              </div>
            </div>

            {/* ── Section 2: Billing & Shipping Address (Info Row) ── */}
            <div className="grid grid-cols-2 gap-4">
              {/* Billing Address - Company Address */}
              <div className="bg-card-2 rounded-lg border border-line-soft px-4 py-2.5">
                <h3 className="text-[11px] font-bold text-ink uppercase tracking-wide mb-1.5">Billing Address <span className="text-ink-subtle font-medium normal-case">(Company)</span></h3>
                <p className="text-xs text-ink leading-relaxed">
                  {[formData.billingAddressLine1, formData.billingCity, formData.billingState, formData.billingCountry, formData.billingPincode].filter(Boolean).join(", ") || <span className="text-ink-subtle italic">No address configured</span>}
                </p>
              </div>

              {/* Shipping Address - Store Address */}
              <div className="bg-card-2 rounded-lg border border-line-soft px-4 py-2.5">
                <h3 className="text-[11px] font-bold text-ink uppercase tracking-wide mb-1.5">Shipping Address <span className="text-ink-subtle font-medium normal-case">(Store)</span></h3>
                <p className="text-xs text-ink leading-relaxed">
                  {[formData.shippingAddressLine1, formData.shippingCity, formData.shippingState, formData.shippingCountry, formData.shippingPincode].filter(Boolean).join(", ") || <span className="text-ink-subtle italic">Select a store to see address</span>}
                </p>
              </div>
            </div>

            {/* ── Section 4: Order Items ── */}
            <div>
              <div className="flex justify-between items-center mb-2">
                <span className="text-sm font-semibold text-ink">Order Items</span>
              </div>

              {typeof errors.items === "string" && (
                <p className="text-xs text-rose-500 mb-2 font-medium">{errors.items}</p>
              )}

              <BusyItemsTable
                columns={orderItemColumns}
                rows={formData.items}
                onAdd={addItem}
                onRemove={(i) => removeItem(i)}
                emptyRow={emptyPOItem}
                editable={!isLocked}
                isRowDeletable={(_row, _index) => formData.items.length > 1}
                visibleRows={10}
                showTotals={[
                  { colKey: "total", value: `₹${formData.netAmount.toFixed(2)}` },
                ]}
                getFieldBeforeTable={() => {
                  const store = document.querySelector('select[name="storeId"], input[name="storeId"]') as HTMLElement | null;
                  if (store && !store.hasAttribute("disabled") && !(store as any).disabled) return store;
                  const supplier = document.querySelector('select[name="supplierId"], input[name="supplierId"]') as HTMLElement | null;
                  if (supplier && !supplier.hasAttribute("disabled") && !(supplier as any).disabled) return supplier;
                  return document.querySelector('input[name="poDate"]') as HTMLElement | null;
                }}
                getFieldAfterTable={() => {
                  const remarks = document.querySelector('textarea[name="remarks"]') as HTMLElement | null;
                  if (remarks && !remarks.hasAttribute("disabled") && !(remarks as any).disabled) return remarks;
                  return document.querySelector('button[type="submit"]') as HTMLElement | null;
                }}
              />
            </div>

            {/* ── Section 5: Narration + Order Summary ── */}
            <div className="grid grid-cols-3 gap-4">
              <div className="col-span-2">
                <TextArea label="Narration" name="remarks" value={formData.remarks} placeholder="Enter narration..." rows={2} onChange={handleChange} disabled={isLocked} />
              </div>
              <div className="bg-card-2 rounded-lg border border-line-soft px-3 py-2.5 shadow-xs">
                <h6 className="mb-1.5 font-extrabold text-primary text-xs">Order Summary</h6>
                <div className="flex justify-between mb-1 text-ink-subtle text-[11px] font-semibold">
                  <span>Subtotal:</span><span className="text-ink font-extrabold">₹{formData.subtotal.toFixed(2)}</span>
                </div>
                <div className="p-2 border border-line-soft rounded-lg bg-card">
                  <span className="text-[10px] font-bold text-ink uppercase tracking-wide">Shipping Address</span>
                  <p className="text-xs text-ink-subtle mt-1">
                    {[formData.shippingAddressLine1, formData.shippingCity, formData.shippingState, formData.shippingCountry, formData.shippingPincode].filter(Boolean).join(", ") || "Select a store to see address"}
                  </p>
                </div>
              </div>
            </div>

          {/* Footer Buttons */}
          <div className="flex justify-between items-center px-5 py-4 border-t border-line-soft">
            <div className="flex items-center gap-2">
              {(id || savedPoId) && (
                <CustomButton
                  variant="secondary"
                  text={(formData.hasGrnInvoice || (formData.grnInvoicesCount && formData.grnInvoicesCount > 0)) ? "Edit Invoice (F6)" : "Create Invoice (F6)"}
                  type="button"
                  onClick={handleCreateInvoiceNavigate}
                />
              )}
            </div>
            <div className="flex justify-end gap-3">
              <CustomButton
                text="Print"
                icon={FaPrint}
                variant="secondary"
                type="button"
                onClick={handleOpenPrintPreview}
              />
              {!isLocked && (
                <>
                  <CustomButton text="Clear" variant="danger" onClick={handleClear} disabled={isSubmitting || isSubmittingForApproval} />
                  <CustomButton variant="secondary" text={isSubmitting ? "Saving..." : "Save as Draft"} icon={isSubmitting ? undefined : FaSave} onClick={(e: any) => handleSubmit(e, "DRAFT", { preserveForm: true })} type="button" disabled={isSubmitting || isSubmittingForApproval} />
                  <CustomButton text={isSubmittingForApproval ? "Saving..." : "Save Order"} icon={isSubmittingForApproval ? undefined : FaPaperPlane} onClick={(e: any) => handleSubmit(e, "APPROVED", { preserveForm: true })} type="button" disabled={isSubmitting || isSubmittingForApproval} />
                </>
              )}
            </div>
          </div>
        </form>
      </div>

      {/* Purchase Order Print Preview Modal */}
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
              #print-only-po-section-create,
              #print-only-po-section-create * {
                visibility: visible !important;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
                color: #000 !important;
                border-color: #000 !important;
              }
              #print-only-po-section-create {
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
              }
              .no-print { display: none !important; }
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
                    Purchase Order Preview {formData.poNumber ? `#${formData.poNumber}` : ""}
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
                  {renderPoDocumentCard("printable-po-preview-card")}
                </div>

                {/* Footer */}
                <div className="px-6 py-4 border-t border-line-soft bg-card-2 flex items-center justify-end gap-2">
                  <CustomButton
                    data-po-print-btn="true"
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

      {/* Print-Only PO Section */}
      <div id="print-only-po-section-create" className="hidden print:block">
        {renderPoDocumentCard("printable-po-print-card")}
      </div>

      <CommonConfirmModal
        show={saveConfirmOpen}
        onHide={() => {
          setSaveConfirmOpen(false);
          if (resetRef.current) { const r = resetRef.current; proceedRef.current = null; resetRef.current = null; r(); }
          setTimeout(() => lastFocusedRef.current?.focus(), 50);
        }}
        onConfirm={() => { setSaveConfirmOpen(false); handleSaveRef.current(); }}
        onCancel={() => {
          setSaveConfirmOpen(false);
          if (proceedRef.current) { const p = proceedRef.current; proceedRef.current = null; resetRef.current = null; p(); return; }
          discardAndLeave(() => triggerSafeBack());
        }}
        title="Discard Changes?"
        message="Are you sure you want to leave? Any unsaved purchase order details will be lost."
        warningText="Save to keep your changes, or Discard to leave."
        cancelText="Discard"
        cancelVariant="danger"
        confirmText="Save"
        confirmVariant="primary"
        confirmIcon={FaCheck}
        isDangerous={false}
      />
    </div>
  );
};

export default PurchaseOrderForm;
