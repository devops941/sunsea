import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { FaSave, FaUndo, FaCheck, FaArrowLeft, FaPrint, FaDownload, FaTimes, FaCopy } from "react-icons/fa";
import { toast } from "react-toastify";
import { returnService, type SalesReturn } from "../../../../services/returnService";
import { formatDate } from "../../../../utils/dateUtils";
import { customerService } from "../../../../services/customerService";
import { productService } from "../../../../services/productService";
import { salesProductService } from "../../../../services/salesProductService";
import { storeService } from "../../../../services/storeService";
import { useAppSelector } from "../../../../hooks/reduxHooks";
import { useFormShortcuts } from "../../../../hooks/useFormShortcuts";
import { useFormKeyboardNav } from "../../../../hooks/useFormKeyboardNav";
import AutocompleteInput, { type AutocompleteOption } from "../../../../components/form/AutocompleteInput/AutocompleteInput";
import CommonLoader from "../../../../components/ui/Loader/CommonLoader";
import CommonConfirmModal from "../../../../components/ui/CommonConfirmModal/CommonConfirmModal";
import CustomButton from "../../../../components/ui/Button/Button";
import TextArea from "../../../../components/form/TextArea/TextArea";
import TextInput from "../../../../components/form/TextInput/TextInput";
import DatePickerCalendar from "../../../../components/ui/DatePickerCalendar/DatePickerCalendar";
import BusyItemsTable, { type BusyColumn, type SundryRow, DEFAULT_SUNDRY_OPTIONS } from "../../../../components/form/OrderItemsTable/BusyItemsTable";
import DecimalCell from "../../../../components/form/DecimalCell/DecimalCell";
import { formatAmount } from "../../../../utils/pricingUtils";
import { saveStockJournalClipboard } from "../../../../utils/stockJournalClipboard";
import { triggerSafeBack } from "../../../../providers/NavigationHistoryProvider";

interface ReturnComponent {
  componentProductId: number;
  productName: string;
  perUnit: number;
  included: boolean;
  weightPerPiece: number;
}

interface ReturnLineItem {
  id: string;
  productId: string;
  productName: string;
  productCode?: string;
  productGroup?: string;
  quantity: number;
  unitPrice: number;
  weight: number;
  uom: string;
  baseUoms?: string;
  taxRate: number;
  reason?: string;
  components: ReturnComponent[];
  amount: number;
  isComponentProduct?: boolean;
}

const emptyReturnLine = (): ReturnLineItem => ({
  id: crypto.randomUUID(),
  productId: "",
  productName: "",
  productCode: "",
  productGroup: "",
  quantity: 0,
  unitPrice: 0,
  weight: 0,
  uom: "kg",
  baseUoms: "kg, g, t",
  taxRate: 0,
  reason: "Sales Return",
  components: [],
  amount: 0,
});

export const SalesReturnCreatePage: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id?: string }>();
  const isEditMode = Boolean(id);

  const formRef = useRef<HTMLFormElement>(null);
  const itemsTableRef = useRef<HTMLDivElement>(null);
  const sundryTableRef = useRef<HTMLDivElement>(null);
  const subTotalRef = useRef(0);
  const handleFormKeyDown = useFormKeyboardNav(formRef);

  const { data: company } = useAppSelector((state) => state.company);
  const [expandedLineId, setExpandedLineId] = useState<string | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [saveConfirmOpen, setSaveConfirmOpen] = useState<boolean>(false);
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);
  const [generatingPdf, setGeneratingPdf] = useState<boolean>(false);
  const [f2Saved, setF2Saved] = useState<boolean>(false);
  const [savedReturn, setSavedReturn] = useState<SalesReturn | null>(null);

  const f2MovedToSundryRef = useRef(false);
  const f2SavedRef = useRef(false);
  const lastF2AtRef = useRef(0);
  const submittingRef = useRef(false);
  const showPrintModalRef = useRef(false);
  const printModalDialogRef = useRef<HTMLDivElement>(null);
  const saveConfirmOpenRef = useRef(false);
  const handleF2Ref = useRef<() => void>(() => {});

  useEffect(() => { submittingRef.current = submitting; }, [submitting]);
  useEffect(() => { showPrintModalRef.current = showPrintModal; }, [showPrintModal]);
  useEffect(() => { saveConfirmOpenRef.current = saveConfirmOpen; }, [saveConfirmOpen]);

  // Auto-focus Print button & handle Enter / Arrow / Tab inside Sales Return Print Preview Modal
  useEffect(() => {
    if (!showPrintModal) return;
    const focusTimer = setTimeout(() => {
      const printBtn = printModalDialogRef.current?.querySelector<HTMLButtonElement>("[data-return-print-btn]");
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
          const printBtn = printModalDialogRef.current?.querySelector<HTMLButtonElement>("[data-return-print-btn]");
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

  // Form states
  const [customerId, setCustomerId] = useState<string>("");
  const [customers, setCustomers] = useState<any[]>([]);
  const [storeId, setStoreId] = useState<string>("");
  const [stores, setStores] = useState<any[]>([]);
  const [allProducts, setAllProducts] = useState<any[]>([]);
  const [salesProductsList, setSalesProductsList] = useState<any[]>([]);
  const [narration, setNarration] = useState<string>("");
  const [lines, setLines] = useState<ReturnLineItem[]>([emptyReturnLine()]);
  const [originalReturnNo, setOriginalReturnNo] = useState<string>("");
  const [crNoteDate, setCrNoteDate] = useState<string>(new Date().toISOString().split("T")[0]);
  const [orgInvNo, setOrgInvNo] = useState<string>("");
  const [orgInvDate, setOrgInvDate] = useState<string>("");
  const [grRrNo, setGrRrNo] = useState<string>("");
  const [transport, setTransport] = useState<string>("");
  const [vehicleNo, setVehicleNo] = useState<string>("");
  const [sundryRows, setSundryRows] = useState<SundryRow[]>([]);

  // Preview Cr. Note No. for create mode (server will generate the final one)
  const [previewReturnNo, setPreviewReturnNo] = useState<string>(() => {
    const ts = Date.now().toString().slice(-6);
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `SRT-${ts}-${rand}`;
  });

  // Validation errors
  const [errors, setErrors] = useState<Record<string, string>>({});

  const focusFirstField = useCallback(() => {
    setTimeout(() => {
      const firstEl = formRef.current?.querySelector<HTMLElement>(
        "[data-nav]:not([disabled])"
      );
      firstEl?.focus();
    }, 100);
  }, []);

  const loadFormData = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, pList, spList, stRes] = await Promise.all([
        customerService.fetchAll({ page: 1, limit: 500 }),
        productService.fetchAll(),
        salesProductService.fetchAll(),
        storeService.fetchAll({ isActive: true, limit: 100 }).catch(() => []),
      ]);
      const cList = Array.isArray(cRes) ? cRes : cRes?.customers || [];
      setCustomers(cList);
      setAllProducts(pList || []);
      setSalesProductsList(Array.isArray(spList) ? spList : []);
      const sList = Array.isArray(stRes) ? stRes : stRes?.stores || [];
      setStores(sList);
      if (!id && sList.length > 0) {
        const defaultFg =
          sList.find((s: any) => s.storeId === "STR-FG" || s.storeCategory === "FINISHED_GOODS") || sList[0];
        if (defaultFg?.storeId) setStoreId(defaultFg.storeId);
      }

      // If edit mode, fetch the existing return
      if (id) {
        const ret = await returnService.fetchSalesReturnById(id);
        if (ret) {
          setCustomerId(ret.customerId);
          if (ret.storeId) setStoreId(ret.storeId);
          setNarration(ret.narration || "");
          setOriginalReturnNo(ret.returnNo || "");
          if (ret.returnDate) setCrNoteDate(ret.returnDate.split("T")[0]);
          setOrgInvNo(ret.orgInvNo || "");
          if (ret.orgInvDate) setOrgInvDate(ret.orgInvDate.split("T")[0]);
          setGrRrNo(ret.grRrNo || "");
          setTransport(ret.transport || "");
          setVehicleNo(ret.vehicleNo || "");
          if (Array.isArray(ret.billSundry) && ret.billSundry.length > 0) {
            setSundryRows(ret.billSundry as SundryRow[]);
          }

          if (ret.items && ret.items.length > 0) {
            const loadedLines: ReturnLineItem[] = [];
            const processedItemKeys = new Set<string>();
            const getItemKey = (it: any, idx: number) => String(it.id ?? `${it.productId}_${idx}`);
            const indexedItems = ret.items.map((it: any, idx: number) => ({ it, key: getItemKey(it, idx) }));

            // First, try to group component items back into their parent SalesProduct
            // so Edit mode shows the same SalesProduct row + expandable component checklist as Create mode.
            (spList || []).forEach((sp: any) => {
              const spComps: any[] = sp?.components || [];
              if (spComps.length === 0) return;

              const matching = indexedItems.filter(
                ({ it, key }) =>
                  !processedItemKeys.has(key) &&
                  spComps.some((c: any) => Number(c.componentProductId) === Number(it.productId))
              );
              if (matching.length === 0) return;

              matching.forEach(({ key }) => processedItemKeys.add(key));

              const firstIt = matching[0].it;
              const firstComp = spComps.find(
                (c: any) => Number(c.componentProductId) === Number(firstIt.productId)
              );
              const perUnit = Number(firstComp?.quantity || 1);
              const qty = perUnit > 0 ? Math.round((Number(firstIt.quantity || 0) / perUnit) * 1000) / 1000 : Number(firstIt.quantity || 0);

              const totalPrice = matching.reduce(
                (sum: number, { it }: any) => sum + Number(it.unitPrice || 0) * Number(it.quantity || 0),
                0
              );
              const unitPrice = qty > 0 ? Math.round((totalPrice / qty) * 100) / 100 : 0;
              const totalWeight = Math.round(
                matching.reduce((sum: number, { it }: any) => sum + Number(it.weight || 0), 0) * 1000
              ) / 1000;

              let uomCode = String(firstIt.uom || "kg").toLowerCase();
              if (uomCode === "ton" || uomCode === "tonne" || uomCode === "tons") uomCode = "t";

              const mappedComps: ReturnComponent[] = spComps.map((comp: any) => {
                const prod =
                  comp.componentProduct ||
                  pList?.find((p: any) => Number(p.id) === Number(comp.componentProductId));
                const rawWeight = Number(prod?.weightPerPiece || 0);
                const wUom = String(prod?.weightUom || "kg").toLowerCase().trim();
                const weightInKg = wUom === "g" ? rawWeight / 1000 : rawWeight;
                const isIncluded = matching.some(
                  ({ it }: any) => Number(it.productId) === Number(comp.componentProductId)
                );
                return {
                  componentProductId: Number(comp.componentProductId),
                  productName: prod?.productName || `Product #${comp.componentProductId}`,
                  perUnit: Number(comp.quantity || 1),
                  included: isIncluded,
                  weightPerPiece: weightInKg,
                };
              });

              loadedLines.push({
                id: crypto.randomUUID(),
                productId: String(sp.id),
                productName: sp.salesProductName || sp.salesProductCode || `Sales Product #${sp.id}`,
                productCode: sp.salesProductCode || "",
                productGroup: "Sales Group",
                quantity: qty,
                weight: totalWeight,
                uom: uomCode,
                baseUoms: "kg, g, t",
                unitPrice,
                taxRate: Number(firstIt.taxRate ?? sp.gstRate ?? 0),
                reason: firstIt.reason || "Sales Return",
                components: mappedComps,
                amount: Math.round(qty * unitPrice * 100) / 100,
              });
            });

            // Fallback for any standalone/unmatched component items
            indexedItems.forEach(({ it: item, key }) => {
              if (processedItemKeys.has(key)) return;
              let uomCode = String(item.uom || "kg").toLowerCase();
              if (uomCode === "ton" || uomCode === "tonne" || uomCode === "tons") uomCode = "t";

              const prodObj = pList?.find((p: any) => Number(p.id) === Number(item.productId));
              const groupName = (prodObj as any)?.category?.name || (prodObj as any)?.category?.categoryName || "Sales Group";
              const rawBaseUom = (prodObj as any)?.baseUom || (prodObj as any)?.uom?.baseUom || (prodObj as any)?.weightUom || "kg, g, t";
              const q = Number(item.quantity || 0);
              const up = Number(item.unitPrice || 0);

              loadedLines.push({
                id: crypto.randomUUID(),
                productId: String(item.productId),
                productName: item.product?.productName || prodObj?.productName || `Product #${item.productId}`,
                productCode: prodObj?.productCode || "",
                productGroup: groupName,
                quantity: q,
                weight: Number(item.weight || 0),
                uom: uomCode,
                baseUoms: rawBaseUom,
                unitPrice: up,
                taxRate: Number(item.taxRate || 0),
                reason: item.reason || "Sales Return",
                components: [],
                amount: q * up,
                isComponentProduct: true,
              });
            });

            setLines(loadedLines);
          }
        }
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to load master data for Sales Return");
    } finally {
      setLoading(false);
      focusFirstField();
    }
  }, [id, focusFirstField]);

  useEffect(() => {
    loadFormData();
  }, [loadFormData]);

  // Selected customer object and header info
  const selectedCustomer = useMemo(() => {
    return customers.find((c: any) => String(c.id) === String(customerId));
  }, [customers, customerId]);

  const customerHeaderInfo = useMemo(() => {
    if (!selectedCustomer) return null;
    const name = selectedCustomer.displayName || selectedCustomer.firmName || "";
    const group = selectedCustomer.customerType?.name || selectedCustomer.billingCity || selectedCustomer.city || "";
    const rawGrade = selectedCustomer.customerGrade?.name || selectedCustomer.grade || "";
    const grade = rawGrade ? rawGrade.replace(/grade\s*/i, "").trim() : "";
    const bal = Number(selectedCustomer.balanceAmount ?? selectedCustomer.netBalance ?? selectedCustomer.openingBalance ?? 0);
    const bType = (selectedCustomer.balanceType || selectedCustomer.openingBalanceType || "").toString().toUpperCase();
    const isDr = bType.startsWith("D");
    const balLabel = bal ? `₹${formatAmount(bal)} ${isDr ? "Dr" : "Cr"}` : "";

    return { name, group, grade: grade ? `${grade} Grade` : "", balLabel, isDr };
  }, [selectedCustomer]);

  const getGradeName = useCallback(() => {
    return selectedCustomer?.customerGrade?.name || selectedCustomer?.grade;
  }, [selectedCustomer]);

  // Sales Products list with grade-based pricing from component products
  const availableSalesProducts = useMemo(() => {
    const gradeName = getGradeName();

    return salesProductsList
      .filter((sp: any) => sp.isActive !== false)
      .map((sp: any) => {
        let totalPrice = 0;
        let defaultWeight = 0;
        const comps = sp.components || [];

        comps.forEach((comp: any) => {
          const prod = comp.componentProduct || allProducts.find((p: any) => String(p.id) === String(comp.componentProductId));
          if (prod) {
            let price = Number(prod.rate || 0);
            if (gradeName && prod.gradeRates && typeof prod.gradeRates === "object") {
              const gradePrice = prod.gradeRates[gradeName];
              if (gradePrice !== undefined && gradePrice !== null && !isNaN(Number(gradePrice))) {
                price = Number(gradePrice);
              }
            }
            totalPrice += price * Number(comp.quantity || 1);
          }
        });

        comps.forEach((comp: any) => {
          const prod = comp.componentProduct || allProducts.find((p: any) => String(p.id) === String(comp.componentProductId));
          if (prod) {
            const rawWeight = Number(prod.weightPerPiece || 0);
            const wUom = (prod.weightUom || "kg").toLowerCase().trim();
            const weightInKg = wUom === "g" ? rawWeight / 1000 : rawWeight;
            defaultWeight += weightInKg * Number(comp.quantity || 1);
          }
        });

        return {
          productId: Number(sp.id),
          productCode: sp.salesProductCode || "",
          productGroup: "",
          description: sp.salesProductName || sp.salesProductCode || `SP #${sp.id}`,
          baseUoms: "kg, g, t",
          weight: defaultWeight,
          uom: "kg",
          unitPrice: totalPrice,
          taxRate: 0,
          components: comps,
        };
      });
  }, [getGradeName, allProducts, salesProductsList]);

  // Customer Autocomplete options
  const customerAutocompleteOptions: AutocompleteOption[] = useMemo(() => {
    return customers.map((c: any) => {
      const name = c.displayName || c.firmName || String(c.id);
      const group = c.customerType?.name || c.billingCity || c.city || "—";
      const rawGrade = c.customerGrade?.name || c.grade || "—";
      const grade = rawGrade ? rawGrade.replace(/grade\s*/i, "").trim() : "—";
      const bal = Number(c.balanceAmount ?? c.netBalance ?? c.openingBalance ?? 0);
      const bType = (c.balanceType || c.openingBalanceType || "").toString().toUpperCase();
      const isDr = bType.startsWith("D");
      const balLabel = bal ? `₹${formatAmount(bal)} ${isDr ? "Dr" : "Cr"}` : "";

      return {
        value: String(c.id),
        label: name,
        selectedLabel: `${name}${grade !== "—" ? ` · ${grade}` : ""}${balLabel ? ` · ${balLabel}` : ""}`,
        info: (
          <div className="flex items-center gap-3 text-[13px]">
            {group !== "—" && <span className="text-ink-subtle">{group}</span>}
            {grade !== "—" && <span className="text-ink-subtle">{grade}</span>}
            {balLabel && (
              <span className={`font-semibold ${isDr ? "text-rose-500" : "text-emerald-500"}`}>{balLabel}</span>
            )}
          </div>
        ),
      };
    });
  }, [customers]);

  // Product Autocomplete options for inline table
  const productAutocompleteOptions: AutocompleteOption[] = useMemo(() => {
    return availableSalesProducts.map((p) => ({
      value: String(p.productId),
      label: p.description,
      info: (
        <span className="text-[13px] text-ink-subtle font-mono">
          ₹{Number(p.unitPrice).toFixed(2)}
        </span>
      ),
    }));
  }, [availableSalesProducts]);

  const buildComponents = useCallback((sp: any): ReturnComponent[] => {
    const comps = sp?.components || [];
    return comps.map((comp: any) => {
      const prod = comp.componentProduct || allProducts.find((p: any) => String(p.id) === String(comp.componentProductId));
      const rawWeight = Number(prod?.weightPerPiece || 0);
      const wUom = (prod?.weightUom || "kg").toLowerCase().trim();
      const weightInKg = wUom === "g" ? rawWeight / 1000 : rawWeight;
      return {
        componentProductId: Number(comp.componentProductId),
        productName: prod?.productName || `Product #${comp.componentProductId}`,
        perUnit: Number(comp.quantity || 1),
        included: true,
        weightPerPiece: weightInKg,
      };
    });
  }, [allProducts]);

  const recalcWeightAndPrice = useCallback((comps: ReturnComponent[], qty: number, gradeName?: string) => {
    const included = comps.filter((c) => c.included);
    let totalWeight = 0;
    let totalPrice = 0;

    included.forEach((comp) => {
      totalWeight += comp.weightPerPiece * comp.perUnit;
      const prod = allProducts.find((p: any) => Number(p.id) === comp.componentProductId);
      let price = Number(prod?.rate || 0);
      if (gradeName && prod?.gradeRates && typeof prod.gradeRates === "object") {
        const gradePrice = (prod.gradeRates as any)[gradeName];
        if (gradePrice !== undefined && gradePrice !== null && !isNaN(Number(gradePrice))) {
          price = Number(gradePrice);
        }
      }
      totalPrice += price * comp.perUnit;
    });

    return {
      weight: totalWeight * qty,
      unitPrice: totalPrice,
    };
  }, [allProducts]);

  // Update line helper
  const updateLine = useCallback((id: string, patch: Partial<ReturnLineItem>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l;
        const updated = { ...l, ...patch };
        if (patch.quantity !== undefined || patch.unitPrice !== undefined) {
          updated.amount = (Number(updated.quantity) || 0) * (Number(updated.unitPrice) || 0);
        }
        return updated;
      })
    );
  }, []);

  // When Customer changes on CREATE mode, re-price items or initialize rows
  useEffect(() => {
    if (isEditMode) return;
    if (!customerId) {
      setLines([]);
      return;
    }
    if (lines.length === 0) {
      setLines([emptyReturnLine()]);
    } else if (!isEditMode) {
      const gradeName = getGradeName();
      setLines((prev) =>
        prev.map((l) => {
          if (!l.productId || l.isComponentProduct) return l;
          const found = availableSalesProducts.find((p) => String(p.productId) === l.productId);
          if (found && l.components.length > 0) {
            const { weight, unitPrice } = recalcWeightAndPrice(l.components, l.quantity, gradeName);
            return {
              ...l,
              unitPrice,
              weight,
              amount: l.quantity * unitPrice,
            };
          }
          return l;
        })
      );
    }
  }, [customerId, isEditMode, availableSalesProducts, getGradeName, recalcWeightAndPrice]);

  const handleReset = useCallback(() => {
    f2MovedToSundryRef.current = false;
    f2SavedRef.current = false;
    setF2Saved(false);
    setSavedReturn(null);
    setShowPrintModal(false);
    setCustomerId("");
    setLines([emptyReturnLine()]);
    setNarration("");
    setCrNoteDate(new Date().toISOString().split("T")[0]);
    setOrgInvNo("");
    setOrgInvDate("");
    setGrRrNo("");
    setTransport("");
    setVehicleNo("");
    setSundryRows([]);
    setErrors({});
    focusFirstField();
  }, [focusFirstField]);

  // ── Global F-Keys / Shortcuts Integration (F2 3-step / F8 Clear / F5 Refresh) ──
  useFormShortcuts({
    onSave: () => handleF2Ref.current(),
    onDelete: () => {
      if (!isEditMode) {
        handleReset();
      }
    },
  });

  // F5 Data Refresh
  useEffect(() => {
    const handleRefresh = async () => {
      if (isEditMode && id) {
        await loadFormData();
        toast.info("Sales return refreshed");
      } else if (!isEditMode) {
        handleReset();
        toast.info("Form reset");
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F5") {
        e.preventDefault();
        handleRefresh();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isEditMode, id, loadFormData, handleReset]);

  // Discard changes confirmation modal logic on Esc or Back
  const isFormDirty = !f2Saved && Boolean(
    customerId ||
    lines.some((r) => r.productId && r.quantity > 0) ||
    narration
  );

  const handleBack = useCallback(() => {
    if (isFormDirty) {
      setSaveConfirmOpen(true);
    } else {
      triggerSafeBack();
    }
  }, [isFormDirty, navigate]);

  // Local Esc handler (form has data-escape-guarded so global handler bails out)
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector("[data-select-portal]")) return;
      e.preventDefault();
      if (showPrintModalRef.current) {
        setShowPrintModal(false);
        return;
      }
      handleBack();
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [handleBack]);

  const handleDiscard = useCallback(() => {
    setSaveConfirmOpen(false);
    triggerSafeBack();
  }, [navigate]);

  const handleSaveFromModal = useCallback(() => {
    setSaveConfirmOpen(false);
    setTimeout(() => {
      handleSubmit();
    }, 150);
  }, []);

  const handleResume = useCallback(() => {
    setSaveConfirmOpen(false);
    focusFirstField();
  }, [focusFirstField]);

  // ── Return Columns for BusyItemsTable ──
  const returnColumns: BusyColumn<ReturnLineItem>[] = useMemo(() => {
    return [
      {
        key: "productId",
        header: "Product",
        width: "1fr",
        render: (row: ReturnLineItem, index: number) => {
          if (
            row.isComponentProduct ||
            (isEditMode && row.productName && !availableSalesProducts.some((p) => String(p.productId) === row.productId))
          ) {
            return (
              <div tabIndex={0} className="flex items-center w-full px-2 text-[13px] text-ink font-medium">
                {row.productName}
              </div>
            );
          }
          return (
            <AutocompleteInput
              inline
              name={`item-${row.id}`}
              value={row.productId}
              options={productAutocompleteOptions}
              placeholder="Type to search product..."
              onChange={(val) => {
                const found = availableSalesProducts.find((p) => String(p.productId) === String(val));
                if (found) {
                  const comps = buildComponents(found);
                  const gradeName = getGradeName();
                  const qty = row.quantity > 0 ? row.quantity : 0;
                  const { weight, unitPrice } = recalcWeightAndPrice(comps, qty, gradeName);

                  updateLine(row.id, {
                    productId: String(found.productId),
                    productName: found.description,
                    productCode: found.productCode,
                    unitPrice,
                    weight,
                    uom: found.uom || "kg",
                    baseUoms: found.baseUoms || "kg, g, t",
                    taxRate: found.taxRate || 0,
                    components: comps,
                    quantity: qty,
                    amount: qty * unitPrice,
                  });
                } else {
                  updateLine(row.id, {
                    productId: "",
                    productName: "",
                    productCode: "",
                    quantity: 0,
                    unitPrice: 0,
                    weight: 0,
                    components: [],
                    amount: 0,
                  });
                }

                if (errors.lines) {
                  setErrors((prev) => {
                    const next = { ...prev };
                    delete next.lines;
                    return next;
                  });
                }

                // Auto-focus next cell (Qty) immediately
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
          );
        },
      },
      {
        key: "quantity",
        header: "Qty",
        width: "80px",
        align: "center" as const,
        render: (row: ReturnLineItem) => (
          <div className="flex items-center justify-center w-full h-full relative">
            <input
              type="text"
              inputMode="numeric"
              value={row.quantity === 0 && !row.productId ? "" : row.quantity}
              onChange={(e) => {
                const val = e.target.value.replace(/[^0-9]/g, "");
                const q = val === "" ? 0 : Number(val);
                const gradeName = getGradeName();
                let w = row.weight;
                if (row.components && row.components.length > 0) {
                  const calc = recalcWeightAndPrice(row.components, q, gradeName);
                  w = calc.weight;
                }
                updateLine(row.id, {
                  quantity: q,
                  weight: w,
                  amount: q * row.unitPrice,
                });
              }}
              className="w-full bg-transparent text-[13px] text-ink text-center outline-none border-none p-0 h-full"
              placeholder="0"
            />
          </div>
        ),
      },
      {
        key: "unitPrice",
        header: "Unit Price",
        width: "110px",
        align: "right" as const,
        render: (row: ReturnLineItem) => (
          <DecimalCell
            value={row.unitPrice}
            showEmpty={!row.productId}
            onChange={(p) => updateLine(row.id, { unitPrice: p, amount: row.quantity * p })}
            className="w-full bg-transparent text-[13px] text-ink text-right outline-none border-none p-0 h-full"
            placeholder="0.00"
          />
        ),
      },
      {
        key: "weight",
        header: "Weight (KG)",
        width: "100px",
        align: "center" as const,
        render: (row: ReturnLineItem) => (
          <input
            type="text"
            inputMode="decimal"
            value={row.weight === 0 && !row.productId ? "" : row.weight}
            onChange={(e) => {
              const val = e.target.value.replace(/[^0-9.]/g, "");
              const w = val === "" ? 0 : Number(val);
              updateLine(row.id, { weight: w });
            }}
            className="w-full bg-transparent text-[13px] text-ink text-center outline-none border-none p-0 h-full"
            placeholder="0"
          />
        ),
      },
      {
        key: "amount",
        header: "Total",
        width: "120px",
        align: "right" as const,
        render: (row: ReturnLineItem) => (
          <DecimalCell
            value={row.amount}
            showEmpty={!row.productId && row.amount <= 0}
            onChange={(newTotal) => {
              const newUnitPrice = row.quantity > 0 ? Math.round((newTotal / row.quantity) * 100) / 100 : 0;
              updateLine(row.id, { amount: newTotal, unitPrice: newUnitPrice });
            }}
            className="w-full bg-transparent text-[13px] text-emerald-500 font-bold text-right outline-none border-none p-0 h-full"
            placeholder="0.00"
          />
        ),
      },
    ];
  }, [availableSalesProducts, isEditMode, productAutocompleteOptions, buildComponents, getGradeName, recalcWeightAndPrice, updateLine, errors.lines]);

  // ── Expanded Component rows inside BusyItemsTable ──
  const renderExpandedComponents = useCallback(
    (row: ReturnLineItem, _index: number) => {
      if (!row.components || row.components.length === 0) return null;
      const gradeName = getGradeName();

      return (
        <div className="px-4 py-2">
          <div className="ml-6 rounded-md border border-line-soft overflow-hidden">
            <div className="grid grid-cols-[auto_1fr_auto_80px] gap-2 px-3 py-1.5 bg-card-2 border-b border-line-soft">
              <div className="w-4" />
              <span className="text-[13px] font-bold text-ink-subtle uppercase tracking-wider">Component</span>
              <span className="text-[13px] font-bold text-ink-subtle uppercase tracking-wider text-center w-12">Per Unit</span>
              <span className="text-[13px] font-bold text-ink-subtle uppercase tracking-wider text-center">Qty</span>
            </div>
            {row.components.map((comp, compIdx) => (
              <div
                key={comp.componentProductId}
                className={`grid grid-cols-[auto_1fr_auto_80px] gap-2 items-center px-3 py-1.5 border-b border-line-soft last:border-b-0 ${comp.included ? "bg-card" : "bg-card-2 opacity-60"}`}
              >
                <input
                  type="checkbox"
                  checked={comp.included}
                  onChange={() => {
                    const comps = [...row.components];
                    comps[compIdx] = { ...comps[compIdx], included: !comps[compIdx].included };
                    const { weight, unitPrice } = recalcWeightAndPrice(comps, row.quantity, gradeName);
                    updateLine(row.id, {
                      components: comps,
                      weight,
                      unitPrice,
                      amount: row.quantity * unitPrice,
                    });
                  }}
                  className="w-3.5 h-3.5 rounded accent-blue-600 cursor-pointer"
                />
                <span className={`text-xs ${comp.included ? "text-ink font-medium" : "line-through text-ink-subtle"}`}>
                  {comp.productName}
                </span>
                <span className="text-[13px] text-ink-subtle text-center w-12">x{comp.perUnit}</span>
                <span className="text-xs text-ink font-medium text-center">
                  {comp.included ? comp.perUnit * row.quantity : 0}
                </span>
              </div>
            ))}
          </div>
        </div>
      );
    },
    [getGradeName, recalcWeightAndPrice, updateLine]
  );

  // ── Bill Sundry columns ──
  const sundryColumns: BusyColumn<SundryRow>[] = useMemo(() => {
    return [
      {
        key: "type",
        header: "Bill Sundry",
        width: "1fr",
        render: (row: SundryRow, _index: number, update: (patch: Partial<SundryRow>) => void) => {
          const selectedInOtherRows = new Set(
            sundryRows.filter((_, i) => i !== _index).map((r) => r.type).filter(Boolean)
          );
          const opts = [
            ...(row.type ? [{ value: "", label: "-- None / Remove --" }] : []),
            ...DEFAULT_SUNDRY_OPTIONS
              .filter((o) => !selectedInOtherRows.has(o.value))
              .map((o) => ({ value: o.value, label: o.label })),
          ];
          return (
            <AutocompleteInput
              inline
              name={`sundry.${_index}.type`}
              value={row.type}
              options={opts}
              placeholder="Select..."
              onChange={(val) => {
                update({ type: val, rate: "", amount: "" });
              }}
            />
          );
        },
      },
      {
        key: "rate",
        header: "@",
        width: "80px",
        align: "right" as const,
        render: (row: SundryRow, _index: number, update: (patch: Partial<SundryRow>) => void) => {
          const hasRate = Boolean(row.type && (row.type.startsWith("BILL_TAX") || row.type.startsWith("DISCOUNT")));
          if (!hasRate) return null;
          return (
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
              className="w-full bg-transparent text-[13px] text-ink text-right outline-none border-none p-0 h-full"
              placeholder="%"
            />
          );
        },
      },
      {
        key: "amount",
        header: "Amount (₹)",
        width: "110px",
        align: "right" as const,
        render: (row: SundryRow, _index: number, update: (patch: Partial<SundryRow>) => void) => {
          const isNeg = DEFAULT_SUNDRY_OPTIONS.find((o) => o.value === row.type)?.sign === -1;
          return (
            <input
              type="text"
              inputMode="decimal"
              value={row.amount}
              onChange={(e) => {
                const amount = e.target.value.replace(/[^0-9.]/g, "");
                update({ amount, rate: "" });
              }}
              className={`w-full bg-transparent text-[13px] text-right outline-none border-none p-0 h-full font-medium ${isNeg ? "text-rose-400" : "text-emerald-400"}`}
              placeholder="0.00"
            />
          );
        },
      },
    ];
  }, [sundryRows]);

  const sundryEmptyRow: SundryRow = useMemo(() => ({
    id: `${Date.now()}-${Math.random()}`,
    type: "",
    rate: "",
    amount: "",
  }), []);

  // ── Line totals (computed here so useEffect and sundry calc can reference them) ──
  const totalQty = lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  const totalAmount = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  subTotalRef.current = totalAmount;

  // ── Sundry total + Grand total ──
  const sundryTotal = useMemo(() => {
    return sundryRows.reduce((s, r) => {
      if (!r.type) return s;
      const a = Number(r.amount) || 0;
      const opt = DEFAULT_SUNDRY_OPTIONS.find((o) => o.value === r.type);
      return s + (opt?.sign === -1 ? -a : a);
    }, 0);
  }, [sundryRows]);

  // Auto-recalculate percentage-based sundry amounts when subtotal changes
  useEffect(() => {
    setSundryRows((prev) => {
      let changed = false;
      const newRows = prev.map((r) => {
        if (!r.type || !r.rate) return r;
        if (r.type.startsWith("BILL_TAX") || r.type.startsWith("DISCOUNT")) {
          const rateNum = Number(r.rate) || 0;
          if (rateNum > 0) {
            const calcAmount = ((totalAmount * rateNum) / 100).toFixed(2);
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
  }, [totalAmount]);

  const expandedLineIndex = useMemo(() => {
    if (!expandedLineId) return null;
    const idx = lines.findIndex((l) => l.id === expandedLineId);
    return idx >= 0 ? idx : null;
  }, [expandedLineId, lines]);

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!customerId) {
      newErrors.customerId = "Please select a customer";
    }

    const activeItems = lines.filter((l) => l.productId && Number(l.quantity) > 0);
    if (activeItems.length === 0) {
      newErrors.lines = "At least one return line item with quantity > 0 is required";
    }

    setErrors(newErrors);

    if (Object.keys(newErrors).length > 0) {
      toast.error("Please fill all required fields correctly");
      return false;
    }

    return true;
  };

  const handleSubmit = async (options?: { preserveForm?: boolean }) => {
    if (!validateForm()) {
      return;
    }

    if (!company?.id) {
      toast.error("Company context is required");
      return;
    }

    const activeReturnItems = lines.filter((l) => l.productId && Number(l.quantity) > 0);

    setSubmitting(true);

    // Expand sales products into included component production products for backend
    const gradeName = getGradeName();
    const expandedItems: { productId: number; quantity: number; weight: number; uom: string; unitPrice: number; taxRate: number; reason: string }[] = [];

    activeReturnItems.forEach((r) => {
      const includedComps = (r.components || []).filter((c) => c.included);

      if (includedComps.length > 0) {
        // Distribute user's entered unitPrice proportionally across components
        const autoTotal = includedComps.reduce((sum, comp) => {
          const prod = allProducts.find((p: any) => Number(p.id) === comp.componentProductId);
          let price = Number(prod?.rate || 0);
          if (gradeName && prod?.gradeRates && typeof prod.gradeRates === "object") {
            const gp = (prod.gradeRates as any)[gradeName];
            if (gp !== undefined && gp !== null && !isNaN(Number(gp))) price = Number(gp);
          }
          return sum + price * comp.perUnit;
        }, 0);

        includedComps.forEach((comp) => {
          const prod = allProducts.find((p: any) => Number(p.id) === comp.componentProductId);
          let basePrice = Number(prod?.rate || 0);
          if (gradeName && prod?.gradeRates && typeof prod.gradeRates === "object") {
            const gp = (prod.gradeRates as any)[gradeName];
            if (gp !== undefined && gp !== null && !isNaN(Number(gp))) basePrice = Number(gp);
          }

          // Proportional share of the user's entered price
          const share = autoTotal > 0 ? (basePrice * comp.perUnit) / autoTotal : 1 / includedComps.length;
          const compUnitPrice = (r.unitPrice * share) / comp.perUnit;

          expandedItems.push({
            productId: comp.componentProductId,
            quantity: r.quantity * comp.perUnit,
            weight: comp.weightPerPiece * comp.perUnit * r.quantity,
            uom: r.uom || "kg",
            unitPrice: Math.round(compUnitPrice * 100) / 100,
            taxRate: r.taxRate || 0,
            reason: r.reason || "Sales Return",
          });
        });
      } else {
        // No components — use as-is
        expandedItems.push({
          productId: Number(r.productId),
          quantity: r.quantity,
          weight: r.weight,
          uom: r.uom || "kg",
          unitPrice: r.unitPrice,
          taxRate: r.taxRate || 0,
          reason: r.reason || "Sales Return",
        });
      }
    });

    const payload = {
      customerId,
      storeId: storeId || undefined,
      returnDate: crNoteDate,
      orgInvNo: orgInvNo || undefined,
      orgInvDate: orgInvDate || undefined,
      grRrNo: grRrNo || undefined,
      transport: transport || undefined,
      vehicleNo: vehicleNo || undefined,
      billSundry: sundryRows.filter((r) => r.type && Number(r.amount) > 0),
      reason: "Sales Return",
      narration,
      companyId: company.id,
      items: expandedItems,
    };

    try {
      if (isEditMode && id) {
        const updated = await returnService.updateSalesReturn(id, payload);
        toast.success("Sales Return updated successfully!");
        if (options?.preserveForm) {
          const full = await returnService.fetchSalesReturnById(id).catch(() => updated);
          setSavedReturn(full);
          f2SavedRef.current = true;
          setF2Saved(true);
        } else {
          triggerSafeBack();
        }
      } else {
        const created = await returnService.createSalesReturn(payload);
        toast.success("Sales Return confirmed & auto-posted to inventory and accounts!");
        if (options?.preserveForm) {
          if (created?.returnNo) setPreviewReturnNo(created.returnNo);
          const full = created?.id
            ? await returnService.fetchSalesReturnById(String(created.id)).catch(() => created)
            : created;
          setSavedReturn(full);
          f2SavedRef.current = true;
          setF2Saved(true);
        } else {
          handleReset();
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || "Failed to save Sales Return");
    } finally {
      setSubmitting(false);
    }
  };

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
  }, [sundryRows.length, sundryEmptyRow]);

  const handleOpenPrintPreview = useCallback(() => {
    if (!customerId) {
      toast.warning("Please select a Customer first.");
      return;
    }
    const validItems = lines.filter((l) => l.productId && Number(l.quantity) > 0);
    if (validItems.length === 0) {
      toast.warning("Please add at least one return item with quantity > 0.");
      return;
    }
    setShowPrintModal(true);
  }, [customerId, lines]);

  handleF2Ref.current = () => {
    const now = performance.now();
    if (now - lastF2AtRef.current < 150) return;
    lastF2AtRef.current = now;

    if (submittingRef.current || saveConfirmOpenRef.current) return;

    // 4th F2 (inside Print Preview Modal): click Print button
    if (showPrintModalRef.current) {
      const printBtn = printModalDialogRef.current?.querySelector<HTMLButtonElement>("[data-return-print-btn]");
      if (printBtn) {
        printBtn.click();
      } else {
        window.print();
      }
      return;
    }

    // 3rd F2 (after save): Open print preview for saved Sales Return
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

    // 2nd F2 (or F2 from Bill Sundry): save without clearing form
    window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes"));
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes")));
    handleSubmit({ preserveForm: true });
  };

  const printReturnData = useMemo(() => {
    if (savedReturn) return savedReturn;
    const selectedCust = customers.find((c) => String(c.id) === String(customerId));
    return {
      returnNo: isEditMode && originalReturnNo ? originalReturnNo : previewReturnNo,
      returnDate: crNoteDate,
      orgInvNo,
      orgInvDate,
      grRrNo,
      transport,
      vehicleNo,
      customer: selectedCust || null,
      billSundry: sundryRows,
      grandTotal: totalAmount + sundryTotal,
      items: lines
        .filter((l) => l.productId && Number(l.quantity) > 0)
        .map((l) => ({
          id: l.id,
          quantity: l.quantity,
          weight: l.weight,
          unitPrice: l.unitPrice,
          lineTotal: l.amount,
          uom: l.uom,
          product: { productName: l.productName, uom: { uomName: l.uom } },
        })),
    };
  }, [
    savedReturn,
    customers,
    customerId,
    isEditMode,
    originalReturnNo,
    previewReturnNo,
    crNoteDate,
    orgInvNo,
    orgInvDate,
    grRrNo,
    transport,
    vehicleNo,
    sundryRows,
    totalAmount,
    sundryTotal,
    lines,
  ]);

  const handleDownloadPdf = async () => {
    setGeneratingPdf(true);
    try {
      const html2canvas = (await import("html2canvas-pro")).default;
      const { jsPDF } = await import("jspdf");
      const element = document.getElementById("printable-credit-note-create");
      if (!element) {
        toast.error("Sales return print element not found");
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
      pdf.save(`CreditNote-${printReturnData?.returnNo || "return"}.pdf`);
      toast.success("PDF downloaded successfully!");
    } catch (err) {
      console.error(err);
      toast.error("Failed to generate PDF");
    } finally {
      setGeneratingPdf(false);
    }
  };

  const renderCreditNoteCard = (elementId: string) => {
    const sr: any = printReturnData;
    const printItems: any[] = sr?.items || [];
    const cardQty = printItems.reduce((s, i) => s + Number(i.quantity || 0), 0);
    const cardWeight = printItems.reduce((s, i) => s + Number(i.weight || 0), 0);
    const cardSubTotal = printItems.reduce(
      (s, i) => s + Number(i.lineTotal || Number(i.quantity) * Number(i.unitPrice)),
      0
    );
    const cardGrandTotal = Number(sr?.grandTotal ?? cardSubTotal);
    const fmtMoney = (v: number | null | undefined) =>
      Number(v ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const toWords = (num: number): string => {
      const a = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
        "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
      const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
      const w = (n: number): string => {
        if (n < 20) return a[n];
        if (n < 100) return b[Math.floor(n / 10)] + (n % 10 ? " " + a[n % 10] : "");
        if (n < 1000) return a[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " + w(n % 100) : "");
        if (n < 100000) return w(Math.floor(n / 1000)) + " Thousand" + (n % 1000 ? " " + w(n % 1000) : "");
        if (n < 10000000) return w(Math.floor(n / 100000)) + " Lakh" + (n % 100000 ? " " + w(n % 100000) : "");
        return w(Math.floor(n / 10000000)) + " Crore" + (n % 10000000 ? " " + w(n % 10000000) : "");
      };
      const r = Math.round(num);
      return r === 0 ? "Zero Only" : w(r) + " Only";
    };

    const cust: any = sr?.customer || {};
    const addrEntry = Array.isArray(cust.addresses) && cust.addresses.length > 0
      ? (cust.addresses.find((a: any) => a.is_default) || cust.addresses[0])
      : null;
    const addrObj = addrEntry?.address || addrEntry || (cust.billingAddressLine1 || cust.billingCity
      ? { addressLine1: cust.billingAddressLine1, addressLine2: cust.billingAddressLine2, city: cust.billingCity, state: cust.billingState, pincode: cust.billingPincode }
      : null);
    const custAddrStr = addrObj
      ? [addrObj.addressLine1 || addrObj.line1, addrObj.addressLine2 || addrObj.line2, addrObj.city, addrObj.state, addrObj.pincode].filter(Boolean).join(", ")
      : "";
    const custMob = Array.isArray(cust.mobile) && cust.mobile.length > 0
      ? (cust.mobile[0].number || cust.mobile[0].value || "")
      : (typeof cust.mobile === "string" ? cust.mobile : "");
    const sundryFiltered = (Array.isArray(sr?.billSundry) ? sr.billSundry : []).filter((r: any) => r.type && Number(r.amount) > 0);
    const rDate = sr?.returnDate ? new Date(sr.returnDate) : new Date();
    const fy = rDate.getMonth() >= 3
      ? `${rDate.getFullYear()}-${String(rDate.getFullYear() + 1).slice(2)}`
      : `${rDate.getFullYear() - 1}-${String(rDate.getFullYear()).slice(2)}`;

    return (
      <div
        id={elementId}
        className="font-[Arial,sans-serif] border-[2px] border-black w-full flex flex-col box-border text-[13px] shadow-lg bg-white text-black"
        style={{ color: "#000", background: "#fff" }}
      >
        <div className="text-center border-b-[2px] border-black pb-2 pt-3 px-4">
          <div className="text-[11px] italic text-gray-500">Credit Note</div>
          <div className="relative flex items-center justify-center mt-1">
            <div className="text-[22px] font-bold tracking-[2px]">ESTIMATE</div>
            <div className="absolute right-0 text-[18px] font-bold">{fy}</div>
          </div>
        </div>
        <div className="flex border-b border-black">
          <div className="flex-[1.2] border-r border-black p-3">
            <div className="font-bold text-[11px] mb-1 uppercase tracking-wide">Party Details :</div>
            <div className="font-bold text-[13px]">{cust.firmName || cust.displayName || "—"}</div>
            {custAddrStr && <div className="text-[11px] mt-1">{custAddrStr}</div>}
            {custMob && <div className="text-[11px] mt-0.5">Mobile: {custMob}</div>}
            {cust.gstin && <div className="text-[11px] mt-0.5">GSTIN: {cust.gstin}</div>}
          </div>
          <div className="flex-1 p-3">
            <table className="w-full text-[12px]">
              <tbody>
                {[
                  ["Cr. Note No.", sr?.returnNo || "—"],
                  ["Cr. Note Date", formatDate(sr?.returnDate)],
                  ["Org. Inv. No.", sr?.orgInvNo || sr?.salesInvoice?.invoiceNo || ""],
                  ["Org. Inv. Date", sr?.orgInvDate ? formatDate(sr.orgInvDate) : ""],
                  ["GR/RR No.", sr?.grRrNo || ""],
                  ["Transport", sr?.transport || ""],
                  ["Vehicle No.", sr?.vehicleNo || ""],
                ].map(([lbl, val]) => (
                  <tr key={lbl}>
                    <td className="font-bold pr-1 py-0.5 whitespace-nowrap" style={{ width: "110px" }}>{lbl}</td>
                    <td className="py-0.5">: {val}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-black px-2 py-1 text-center text-[11px]" style={{ width: "35px" }}>S.N</th>
              <th className="border border-black px-2 py-1 text-left text-[11px]">Description of Goods</th>
              <th className="border border-black px-2 py-1 text-center text-[11px]" style={{ width: "60px" }}>Qty.</th>
              <th className="border border-black px-2 py-1 text-center text-[11px]" style={{ width: "55px" }}>Unit</th>
              <th className="border border-black px-2 py-1 text-right text-[11px]" style={{ width: "80px" }}>Price</th>
              <th className="border border-black px-2 py-1 text-right text-[11px]" style={{ width: "95px" }}>Amount(₹)</th>
            </tr>
          </thead>
          <tbody>
            {printItems.map((item, idx) => {
              const q = Number(item.quantity || 0);
              const pr = Number(item.unitPrice || 0);
              const amt = Number(item.lineTotal || q * pr);
              const u = item.product?.uom?.uomName || item.uom || "Pcs.";
              const nm = item.product?.productName || item.description || `Item #${idx + 1}`;
              return (
                <tr key={item.id || idx} style={{ height: "28px" }}>
                  <td className="border border-black px-2 py-1 text-center">{idx + 1}.</td>
                  <td className="border border-black px-2 py-1">{nm}</td>
                  <td className="border border-black px-2 py-1 text-center whitespace-nowrap">{q}</td>
                  <td className="border border-black px-2 py-1 text-center whitespace-nowrap">{u}</td>
                  <td className="border border-black px-2 py-1 text-right whitespace-nowrap">{fmtMoney(pr)}</td>
                  <td className="border border-black px-2 py-1 text-right whitespace-nowrap">{fmtMoney(amt)}</td>
                </tr>
              );
            })}
            {Array.from({ length: Math.max(0, 10 - printItems.length) }).map((_, idx) => (
              <tr key={`empty-${idx}`} style={{ height: "26px" }}>
                <td className="border border-black" /><td className="border border-black" />
                <td className="border border-black" /><td className="border border-black" />
                <td className="border border-black" /><td className="border border-black" />
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-bold">
              <td colSpan={2} className="border border-black px-2 py-1 text-right">Total</td>
              <td className="border border-black px-2 py-1 text-center whitespace-nowrap">{cardQty} Uts</td>
              <td className="border border-black px-2 py-1 text-center whitespace-nowrap">{cardWeight.toFixed(2)} KG</td>
              <td className="border border-black px-2 py-1" />
              <td className="border border-black px-2 py-1 text-right whitespace-nowrap">{fmtMoney(cardSubTotal)}</td>
            </tr>
            {sundryFiltered.map((r: any, idx: number) => {
              const isNeg = r.type?.includes("MINUS");
              const lbl = r.type.replace(/_/g, " ").replace(/\b(MINUS|PLUS)\b/gi, "").trim().replace(/\b\w/g, (c: string) => c.toUpperCase());
              return (
                <tr key={idx}>
                  <td colSpan={3} className="border border-black px-2 py-1 text-right text-[12px]">Less &nbsp;:&nbsp; {lbl} {isNeg ? "(-)" : "(+)"}</td>
                  <td className="border border-black px-2 py-1 text-center text-[12px] whitespace-nowrap">{r.rate ? `@${r.rate}%` : ""}</td>
                  <td colSpan={2} className="border border-black px-2 py-1 text-right text-[12px] whitespace-nowrap">{isNeg ? "-" : "+"} {fmtMoney(Number(r.amount))}</td>
                </tr>
              );
            })}
            <tr className="font-bold bg-gray-50">
              <td colSpan={2} className="border border-black px-2 py-1 text-right text-[13px]">Grand Total</td>
              <td className="border border-black px-2 py-1 text-center whitespace-nowrap">{cardQty} Uts</td>
              <td className="border border-black px-2 py-1" /><td className="border border-black px-2 py-1" />
              <td className="border border-black px-2 py-1 text-right whitespace-nowrap text-[14px]">₹ {fmtMoney(cardGrandTotal)}</td>
            </tr>
          </tfoot>
        </table>
        <div className="border-t border-black px-3 py-2 text-[12px]">
          <span className="font-bold">Rupees </span>{toWords(cardGrandTotal)}
        </div>
        <div className="flex border-t border-black">
          <div className="flex-1 border-r border-black p-3">
            <div className="font-bold text-[11px] mb-1">Terms &amp; Conditions</div>
            <div className="text-[11px]">E. &amp; O.E.</div>
            <div className="mt-8 font-bold text-[11px]">Receiver's Signature :</div>
            <div className="mt-8" />
          </div>
          <div className="flex-1 p-3 flex flex-col justify-between">
            <div />
            <div className="text-right">
              <div className="text-[11px]">For <strong>ESTIMATE</strong></div>
              <div className="mt-8 font-bold">{fy}</div>
              <div className="mt-2 font-bold text-[11px]">Authorised Signatory</div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <CommonLoader text={isEditMode ? "Loading Sales Return Details..." : "Loading Sales Return Form..."} />
      </div>
    );
  }

  return (
    <div className="w-full xl:mr-auto">
      <div className="bg-card rounded-2xl shadow-sm border border-line overflow-visible">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-line">
          <h3 className="text-lg font-bold text-ink">
            {isEditMode ? `Edit Sales Return` : "New Sales Return (Credit Note)"}
            {isEditMode && originalReturnNo && (
              <span className="text-purple-400 text-sm ml-1">*{originalReturnNo}</span>
            )}
          </h3>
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
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmit();
          }}
          noValidate
        >
          <div className="p-6 space-y-4">
            {/* Row 1: Customer */}
            <div className="grid grid-cols-1 gap-4">
              <div className="w-full">
                <AutocompleteInput
                  label="Customer"
                  name="customerId"
                  required
                  value={customerId}
                  error={errors.customerId}
                  options={customerAutocompleteOptions}
                  placeholder="Type to search customer..."
                  onChange={(val) => {
                    setCustomerId(val);
                    if (errors.customerId) {
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.customerId;
                        return next;
                      });
                    }
                  }}
                />
              </div>
            </div>

            {/* Row 2: Cr. Note No. | Cr. Note Date | Return To Store | Org. Inv. No. | Org. Inv. Date */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
              {/* Cr. Note No. — read-only display */}
              <div className="flex flex-col">
                <span className="text-[11px] font-extrabold uppercase tracking-[0.5px] text-ink-muted mb-2">
                  Cr. Note No.
                </span>
                <div className="h-10 px-4 flex items-center border border-line-soft rounded-[5px] bg-card-2/60 text-sm font-bold">
                  {isEditMode && originalReturnNo
                    ? <span className="text-purple-400">{originalReturnNo}</span>
                    : <span className="text-purple-400">*{previewReturnNo}</span>
                  }
                </div>
              </div>

              <DatePickerCalendar
                label="Cr. Note Date"
                name="crNoteDate"
                value={crNoteDate}
                required
                onChange={(e) => setCrNoteDate(e.target.value)}
              />

              <AutocompleteInput
                label="Return To Store"
                name="storeId"
                value={storeId}
                required
                placeholder="Select store..."
                options={stores.map((s: any): AutocompleteOption => ({
                  value: s.storeId,
                  label: `${s.storeName} (${s.storeId})`,
                }))}
                onChange={(val) => setStoreId(val)}
              />

              <TextInput
                label="Org. Inv. No."
                name="orgInvNo"
                value={orgInvNo}
                placeholder="Original invoice no."
                onChange={(e) => setOrgInvNo(e.target.value)}
              />

              <DatePickerCalendar
                label="Org. Inv. Date"
                name="orgInvDate"
                value={orgInvDate}
                placeholder="Select date"
                onChange={(e) => setOrgInvDate(e.target.value)}
              />
            </div>

            {/* Row 3: GR/RR No. | Transport | Vehicle No. */}
            {/* <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              <TextInput
                label="GR/RR No."
                name="grRrNo"
                value={grRrNo}
                placeholder="Enter GR/RR no."
                onChange={(e) => setGrRrNo(e.target.value)}
              />

              <TextInput
                label="Transport"
                name="transport"
                value={transport}
                placeholder="Enter transport"
                onChange={(e) => setTransport(e.target.value)}
              />

              <TextInput
                label="Vehicle No."
                name="vehicleNo"
                value={vehicleNo}
                placeholder="Enter vehicle no."
                onChange={(e) => setVehicleNo(e.target.value)}
              />
            </div> */}

            {/* Error message for line items */}
            {errors.lines && (
              <div className="text-red-500 text-xs mb-2 bg-red-500/10 p-2 rounded-md border border-red-500/20">
                {errors.lines}
              </div>
            )}

            {/* Invoice Items (65%) + Bill Sundry (35%) */}
            <div className="flex gap-3">
              {/* Invoice Items */}
              <div ref={itemsTableRef} className="w-[65%] space-y-1.5">
                <div className="flex items-center gap-3 mb-1">
                  <span className="text-sm font-semibold text-ink">Invoice Items</span>
                  {customerHeaderInfo && (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="px-2 py-0.5 rounded bg-card-2 border border-line-soft font-semibold text-ink">
                        {customerHeaderInfo.name}
                      </span>
                      {customerHeaderInfo.group && (
                        <span className="text-ink-subtle text-[13px]">{customerHeaderInfo.group}</span>
                      )}
                      {customerHeaderInfo.grade && (
                        <span className="text-ink-subtle text-[13px]">{customerHeaderInfo.grade}</span>
                      )}
                      {customerHeaderInfo.balLabel && (
                        <span className={`text-[13px] font-semibold ${customerHeaderInfo.isDr ? "text-rose-500" : "text-emerald-500"}`}>
                          {customerHeaderInfo.balLabel}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <BusyItemsTable
                  columns={returnColumns}
                  rows={lines}
                  onAdd={() => setLines((prev) => [...prev, emptyReturnLine()])}
                  onRemove={(i) => setLines((prev) => (prev.length > 1 ? prev.filter((_, j) => j !== i) : prev))}
                  isRowDeletable={(_row, _index) => lines.length > 1}
                  editable={!isEditMode}
                  expandable
                  canExpand={(row) => Boolean(row.components && row.components.length > 0)}
                  expandedIndex={expandedLineIndex}
                  onExpandToggle={(i) => {
                    const lineId = lines[i]?.id;
                    setExpandedLineId(expandedLineId === lineId ? null : lineId);
                  }}
                  renderExpandedRow={renderExpandedComponents}
                  showTotals={[
                    { colKey: "quantity", value: totalQty },
                    { colKey: "amount", value: `₹${totalAmount.toFixed(2)}` },
                  ]}
                  visibleRows={10}
                  getFieldBeforeTable={() =>
                    document.querySelector('input[name="customerId"]') as HTMLElement | null
                  }
                  getFieldAfterTable={() => {
                    const st = sundryTableRef.current?.querySelector('input') as HTMLElement | null;
                    if (st) return st;
                    const notes = document.querySelector('textarea[name="narration"]') as HTMLElement | null;
                    if (notes && !notes.hasAttribute("disabled")) return notes;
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

              {/* Bill Sundry */}
              <div ref={sundryTableRef} className="w-[35%]">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-sm font-semibold text-ink">Bill Sundry</span>
                </div>
                <BusyItemsTable
                  columns={sundryColumns}
                  rows={sundryRows}
                  onChange={setSundryRows}
                  emptyRow={sundryEmptyRow}
                  editable={true}
                  visibleRows={5}
                  showTotals={[
                    {
                      colKey: "amount",
                      value: sundryTotal !== 0
                        ? `${sundryTotal > 0 ? "+" : "-"} ₹${Math.abs(sundryTotal).toFixed(2)}`
                        : "0.00",
                    },
                  ]}
                  getFieldBeforeTable={() => {
                    const it = itemsTableRef.current;
                    if (!it) return null;
                    const cell = it.querySelector(`[data-r="0"][data-c="3"]`) as HTMLElement | null;
                    return cell?.querySelector("input") as HTMLElement | null;
                  }}
                  getFieldAfterTable={() => {
                    const notes = document.querySelector('textarea[name="narration"]') as HTMLElement | null;
                    if (notes && !notes.hasAttribute("disabled")) return notes;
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
                {/* Grand Total */}
                <div className="flex justify-end mt-2 px-3 py-2 border border-line rounded-md bg-card-2">
                  <span className="text-base font-bold text-blue-500">
                    ₹{(totalAmount + sundryTotal).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>

            {/* Narration */}
            <div className="w-full sm:w-1/2 mt-3">
              <TextArea
                label="Narration"
                name="narration"
                value={narration}
                placeholder="Enter narration..."
                rows={2}
                onChange={(e: any) => setNarration(e.target.value)}
              />
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap justify-end gap-3 px-6 py-4 border-t border-line">
            <CustomButton
              text="Copy for Stock Journal"
              icon={FaCopy}
              variant="secondary"
              type="button"
              onClick={() => {
                const validLines = lines.filter((l) => l.productId && Number(l.quantity) > 0);
                if (validLines.length === 0) {
                  toast.warning("Please add at least one item with quantity > 0 before copying.");
                  return;
                }
                const refNo = isEditMode && originalReturnNo ? originalReturnNo : previewReturnNo;
                const gradeName = getGradeName();
                const copiedItems: {
                  itemType: "RAW_MATERIAL" | "FINISHED_GOOD" | "SALES_PRODUCT";
                  itemId: string;
                  quantity: string;
                  uom: string;
                  rate: string;
                  remarks: string;
                }[] = [];

                validLines.forEach((l) => {
                  const includedComps = (l.components || []).filter((c) => c.included);
                  if (includedComps.length > 0) {
                    const autoTotal = includedComps.reduce((sum, comp) => {
                      const prod = allProducts.find((p: any) => Number(p.id) === comp.componentProductId);
                      let price = Number(prod?.rate || 0);
                      if (gradeName && prod?.gradeRates && typeof prod.gradeRates === "object") {
                        const gp = (prod.gradeRates as any)[gradeName];
                        if (gp !== undefined && gp !== null && !isNaN(Number(gp))) price = Number(gp);
                      }
                      return sum + price * comp.perUnit;
                    }, 0);

                    includedComps.forEach((comp) => {
                      const prod = allProducts.find((p: any) => Number(p.id) === comp.componentProductId);
                      let basePrice = Number(prod?.rate || 0);
                      if (gradeName && prod?.gradeRates && typeof prod.gradeRates === "object") {
                        const gp = (prod.gradeRates as any)[gradeName];
                        if (gp !== undefined && gp !== null && !isNaN(Number(gp))) basePrice = Number(gp);
                      }
                      const share = autoTotal > 0 ? (basePrice * comp.perUnit) / autoTotal : 1 / includedComps.length;
                      const compUnitPrice = comp.perUnit > 0 ? (Number(l.unitPrice || 0) * share) / comp.perUnit : 0;

                      copiedItems.push({
                        itemType: "FINISHED_GOOD",
                        itemId: String(comp.componentProductId),
                        quantity: String(Number(l.quantity) * comp.perUnit),
                        uom: l.uom || "",
                        rate: String(Math.round(compUnitPrice * 100) / 100),
                        remarks: l.reason || (refNo ? `Return ${refNo}` : "Sales Return"),
                      });
                    });
                  } else {
                    const isSalesProd = salesProductsList.some(
                      (sp: any) => String(sp.id) === String(l.productId)
                    );
                    copiedItems.push({
                      itemType: isSalesProd ? "SALES_PRODUCT" : "FINISHED_GOOD",
                      itemId: String(l.productId),
                      quantity: String(l.quantity),
                      uom: l.uom || "",
                      rate: String(l.unitPrice || 0),
                      remarks: l.reason || (refNo ? `Return ${refNo}` : "Sales Return"),
                    });
                  }
                });

                saveStockJournalClipboard({
                  source: "SALES_RETURN",
                  copiedAt: new Date().toISOString(),
                  refNo,
                  storeId: storeId || "",
                  narration: narration.trim() || (refNo ? `From Sales Return ${refNo}` : "From Sales Return"),
                  items: copiedItems,
                });
                toast.success(`Copied ${copiedItems.length} item(s) — open Stock Journal and click Paste!`);
              }}
            />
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
                onClick={handleReset}
                disabled={submitting}
              />
            )}
            <CustomButton
              text="Cancel"
              type="button"
              variant="secondary"
              onClick={handleBack}
              disabled={submitting}
            />
            <CustomButton
              text={submitting ? "Saving..." : isEditMode ? "Update Return" : "Confirm Return"}
              icon={FaSave}
              type="submit"
              disabled={submitting}
              variant="primary"
            />
          </div>
        </form>
      </div>

      {/* Sales Return Print Preview Modal */}
      {showPrintModal && (
        <>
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
                <div className="px-6 py-4 border-b border-line-soft flex items-center justify-between">
                  <h3 className="text-lg font-bold text-ink">
                    Credit Note Preview {printReturnData?.returnNo ? `#${printReturnData.returnNo}` : ""}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowPrintModal(false)}
                    className="rounded-lg p-1 text-ink-subtle hover:bg-card-2 hover:text-ink-muted transition-colors"
                  >
                    <FaTimes size={18} />
                  </button>
                </div>

                <div className="p-6 bg-card-2 min-h-[400px] max-h-[calc(100vh-200px)] overflow-y-auto">
                  {renderCreditNoteCard("printable-credit-note-create")}
                </div>

                <div className="px-6 py-4 border-t border-line-soft bg-card-2 flex items-center justify-end gap-2">
                  <CustomButton
                    data-return-print-btn="true"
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

      {/* Print-Only Credit Note Section */}
      {customerId && (
        <>
          <style>{`
            @media print {
              @page { size: A4 portrait; margin: 10mm; }
              html, body {
                background: #fff !important;
                height: auto !important;
                overflow: visible !important;
                margin: 0 !important;
                padding: 0 !important;
              }
              body * { visibility: hidden !important; }
              #print-only-credit-note-create,
              #print-only-credit-note-create * {
                visibility: visible !important;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
                color: #000 !important;
                border-color: #000 !important;
              }
              #print-only-credit-note-create {
                position: absolute !important;
                left: 0 !important;
                top: 0 !important;
                width: 100% !important;
                margin: 0 !important;
                padding: 4mm !important;
                box-shadow: none !important;
                display: block !important;
                background: #fff !important;
                font-size: 12px !important;
              }
              #print-only-credit-note-create table {
                font-size: 11px !important;
              }
              #print-only-credit-note-create td,
              #print-only-credit-note-create th {
                padding: 2px 4px !important;
              }
              .no-print { display: none !important; visibility: hidden !important; }
            }
          `}</style>
          <div id="print-only-credit-note-create" className="hidden print:block">
            {renderCreditNoteCard("printable-credit-note-print")}
          </div>
        </>
      )}

      {/* Discard / Save Confirmation Modal on Esc or Back */}
      <CommonConfirmModal
        isOpen={saveConfirmOpen}
        onClose={handleResume}
        onCancel={handleDiscard}
        onConfirm={handleSaveFromModal}
        title="Discard Changes?"
        message="Are you sure you want to leave? Any unsaved sales return details will be lost."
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

export default SalesReturnCreatePage;

