import { formatDate } from "../../../../utils/dateUtils";
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { FaSave, FaUndo, FaPrint, FaDownload, FaTimes } from "react-icons/fa";
import BusyItemsTable, { DEFAULT_SUNDRY_OPTIONS } from "../../../../components/form/OrderItemsTable/BusyItemsTable";
import type { BusyColumn, SundryRow } from "../../../../components/form/OrderItemsTable/BusyItemsTable";
import AutocompleteInput from "../../../../components/form/AutocompleteInput/AutocompleteInput";
import type { AutocompleteOption } from "../../../../components/form/AutocompleteInput/AutocompleteInput";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import { toast } from "react-toastify";

import CustomButton from "../../../../components/ui/Button/Button";
import TextInput from "../../../../components/form/TextInput/TextInput";
import BackButton from "../../../../components/ui/BackButton/BackButton";
import DatePickerCalendar from "../../../../components/ui/DatePickerCalendar/DatePickerCalendar";
import TextArea from "../../../../components/form/TextArea/TextArea";
import DecimalCell from "../../../../components/form/DecimalCell/DecimalCell";
import { formatAmountOnBlur } from "../../../../utils/pricingUtils";
import { purchaseOrderService } from "../../../../services/purchaseOrderService";
import { grnInvoiceService } from "../../../../services/grnInvoiceService";
import { supplierService } from "../../../../services/supplierService";
import type { PurchaseOrder } from "../../../../features/purchaseOrder/types";
import { useAppDispatch, useAppSelector } from "../../../../hooks/reduxHooks";
import { useSuppliers } from "../../../../hooks/useSuppliers";
import { useUOMs } from "../../../../hooks/useUOMs";
import { rawMaterialService } from "../../../../services/rawMaterialService";
import { fetchStores } from "../../../../features/stores/storeSlice";
import { useSelector } from "react-redux";
import CommonLoader from "../../../../components/ui/Loader/CommonLoader";
import FileUpload from "../../../../components/form/FileUpload/FileUpload";
import { getUomMultiplier } from "../utils/uomUtils";
import { useFormShortcuts } from "../../../../hooks/useFormShortcuts";
import { useFormKeyboardNav } from "../../../../hooks/useFormKeyboardNav";
import { triggerSafeBack } from "../../../../providers/NavigationHistoryProvider";



// ─── Types ────────────────────────────────────────────────────────────────────
interface GRNItem {
    productId: string;
    description: string;
    uom: string;
    qty: number;
    unitPrice: number;
    tax: number;
    taxableAmount: number;
    cgstRate: number;
    cgstAmount: number;
    sgstRate: number;
    sgstAmount: number;
    igstRate: number;
    igstAmount: number;
    netAmount: number;
}

const extractPhoneText = (val: any): string => {
    if (!val) return "";
    if (typeof val === "string" || typeof val === "number") return String(val);
    if (Array.isArray(val)) {
        const first = val[0];
        if (!first) return "";
        if (typeof first === "string" || typeof first === "number") return String(first);
        if (typeof first === "object") return String(first.number || first.phone || first.value || "");
        return "";
    }
    if (typeof val === "object") {
        return String(val.number || val.phone || val.value || "");
    }
    return "";
};

const emptyItem = (): GRNItem => ({
    productId: "",
    description: "",
    uom: "",
    qty: 1,
    unitPrice: 0,
    tax: 0,
    taxableAmount: 0,
    cgstRate: 0,
    cgstAmount: 0,
    sgstRate: 0,
    sgstAmount: 0,
    igstRate: 0,
    igstAmount: 0,
    netAmount: 0,
});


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

// ─── Component ────────────────────────────────────────────────────────────────
const InvoiceDetailPage: React.FC = () => {
    const navigate = useNavigate();
    const { id } = useParams<{ id: string }>();
    const location = useLocation();
    const preselectedPoId: string | undefined = (location.state as any)?.preselectedPoId || (location.state as any)?.preselectedOrderId;
    const isEditMode = Boolean(id);
    const dispatch = useAppDispatch();
    const { suppliers, loadSuppliers } = useSuppliers();
    const { data: stores } = useAppSelector((state: any) => state.stores);
    const { activeUOMs, loadActiveUOMs } = useUOMs();
    const { data: company } = useSelector((state: any) => state.company);
    const companyState = company?.state;

    const [saving, setSaving] = useState(false);
    const [loadingPOs, setLoadingPOs] = useState(true);
    const [loadingPO, setLoadingPO] = useState(false);
    const [approvedPOs, setApprovedPOs] = useState<PurchaseOrder[]>([]);
    const [selectedPO, setSelectedPO] = useState<any>(null);
    const [rawMaterials, setRawMaterials] = useState<any[]>([]);

    const [payments, setPayments] = useState<any[]>([]);
    const [originalInvoiceAmount, setOriginalInvoiceAmount] = useState(0);
    const [newPayment, setNewPayment] = useState({
        amount: "",
        paymentMethod: "Bank Transfer",
        referenceNumber: "",
        paymentDate: new Date().toISOString().split("T")[0],
    });


    // ── Form ─────────────────────────────────────────────────────────────────────
    const [form, setForm] = useState({
        poId: "",
        grnNumber: "GRN-" + new Date().getFullYear() + "-001",
        invoiceNo: "",
        grnDate: new Date().toISOString().split("T")[0],
        supplierId: "",
        storeId: "",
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
        receiveDate: "",
        billDueDate: "",
        challanNo: "",
        transport: "",
        eWayBill: "",
        invoiceImage: null as File | null,
        remarks: "",
        // Supplier details
        contactName: "",
        mobileNumber: "",
        email: "",
        gstNumber: "",
        supplierAddress: "",
        // Summary extras
        discountType: "flat" as "flat" | "percent",
        discountValue: 0,
        roundingAdjust: 0,
        // Payment
        paymentStatus: "Unpaid",
        paymentMethod: "",
        referenceNumber: "",
        paymentDate: "",
        updateStock: true,
    });

    const [items, setItems] = useState<GRNItem[]>(() => [emptyItem()]);
    const [sundryRows, setSundryRows] = useState<SundryRow[]>([]);
    const sundryTableRef = useRef<HTMLDivElement>(null);
    const itemsTableRef = useRef<HTMLDivElement>(null);
    const initialFocusDoneRef = useRef(false);
    const f2MovedToSundryRef = useRef(false);
    const f2SavedRef = useRef(false);
    const lastF2AtRef = useRef(0);
    const savingRef = useRef(false);
    const showPrintModalRef = useRef(false);
    const printModalDialogRef = useRef<HTMLDivElement>(null);
    const handleF2Ref = useRef<() => void>(() => {});
    const [supplierLiveBalance, setSupplierLiveBalance] = useState<{ amount: number; type: string } | null>(null);
    const isInterState = useMemo(() => {
        if (!companyState || !form.billingState) return false;
        return companyState.toLowerCase().trim() !== form.billingState.toLowerCase().trim();
    }, [companyState, form.billingState]);
    const [errors, setErrors] = useState<Record<string, string>>({});

    // ── Fetch on mount ────────────────────────────────────────────────────────────
    useEffect(() => {
        dispatch(fetchStores({ storeCategory: "RAW_MATERIAL" }));
        loadSuppliers({ limit: 1000 });
        loadActiveUOMs();
        purchaseOrderService
            .fetchAll({ status: "APPROVED,OPEN,PARTIALLY_RECEIVED", pageSize: 1000 } as any)
            .then((res) => {
                const list = Array.isArray(res) ? res : (res?.data || res?.purchaseOrders || []);
                setApprovedPOs(list);
            })
            .catch(() => toast.error("Failed to load active orders"))
            .finally(() => setLoadingPOs(false));

        if (!id) {
            grnInvoiceService.fetchNextCode()
                .then((code) => {
                    if (code) {
                        setForm((prev) => ({ ...prev, grnNumber: code }));
                    }
                })
                .catch((err) => console.error("Failed to fetch next GRN number:", err));

            if (preselectedPoId) {
                purchaseOrderService.fetchById(preselectedPoId)
                    .then((fullPo: any) => {
                        if (!fullPo) return;
                        setApprovedPOs((prev: any[]) => {
                            const exists = prev.some((o: any) => String(o.id) === String(fullPo.id));
                            return exists ? prev : [...prev, fullPo];
                        });
                        setForm((prev) => ({ ...prev, poId: String(fullPo.id) }));
                    })
                    .catch(() => { });
            }
        }
    }, [dispatch, loadSuppliers, loadActiveUOMs, id, preselectedPoId]);

    useEffect(() => {
        if (id) {
            grnInvoiceService.fetchById(id)
                .then((invoice) => {
                    const isClosed = ["CLOSED", "PAID"].includes((invoice.paymentStatus || "").toUpperCase());
                    if (isClosed) {
                        toast.error("Fully paid/Closed invoices cannot be edited");
                        navigate("/invoice");
                        return;
                    }
                    setForm((prev) => ({
                        ...prev,
                        poId: invoice.poId ? String(invoice.poId) : "",
                        grnNumber: invoice.grnNumber || "",
                        invoiceNo: invoice.invoiceNo || "",
                        grnDate: invoice.grnDate ? invoice.grnDate.split("T")[0] : "",
                        supplierId: invoice.supplierId ? String(invoice.supplierId) : "",
                        storeId: invoice.storeId || "",
                        billingAddressLine1: invoice.billingAddressLine1 || "",
                        billingCity: invoice.billingCity || "",
                        billingState: invoice.billingState || "",
                        billingPincode: invoice.billingPincode || "",
                        billingCountry: invoice.billingCountry || "India",
                        sameAsBilling: invoice.sameAsBilling ?? false,
                        shippingAddressLine1: invoice.shippingAddressLine1 || "",
                        shippingCity: invoice.shippingCity || "",
                        shippingState: invoice.shippingState || "",
                        shippingPincode: invoice.shippingPincode || "",
                        shippingCountry: invoice.shippingCountry || "India",
                        receiveDate: invoice.receiveDate ? invoice.receiveDate.split("T")[0] : "",
                        billDueDate: invoice.billDueDate ? invoice.billDueDate.split("T")[0] : "",
                        challanNo: invoice.challanNo || "",
                        transport: invoice.transport || "",
                        eWayBill: invoice.eWayBill || "",
                        remarks: (() => {
                            const raw = invoice.remarks || "";
                            try { const p = JSON.parse(raw); return p?.text || ""; } catch { return raw; }
                        })(),
                        discountType: invoice.discountType === "PERCENT" ? "percent" : "flat",
                        discountValue: Number(invoice.discountValue) || 0,
                        roundingAdjust: Number(invoice.roundingAdjust) || 0,
                        paymentStatus: invoice.paymentStatus || "Unpaid",
                        updateStock: invoice.updateStock ?? true,
                    }));

                    const mappedItems = (invoice.items || []).map((item: any) => {
                        const qty = Number(item.quantity);
                        const unitPrice = Number(item.unitPrice);
                        const tax = Number(item.tax) || 0;
                        const itemRawMaterial = (rawMaterials || []).find(
                            (rm: any) => String(rm.rawMaterialId) === String(item.productId) || String(rm.id) === String(item.productId)
                        );
                        const mult = getUomMultiplier(item.uom, itemRawMaterial?.baseUom);
                        const taxableAmount = qty * mult * unitPrice;
                        const totalGstAmount = (taxableAmount * tax) / 100;

                        let cgstRate = 0, cgstAmount = 0, sgstRate = 0, sgstAmount = 0, igstRate = 0, igstAmount = 0;
                        if (companyState && invoice.billingState && companyState.toLowerCase().trim() !== invoice.billingState.toLowerCase().trim()) {
                            igstRate = tax;
                            igstAmount = totalGstAmount;
                        } else {
                            cgstRate = tax / 2;
                            sgstRate = tax / 2;
                            cgstAmount = totalGstAmount / 2;
                            sgstAmount = totalGstAmount / 2;
                        }

                        const materialName = item.product?.materialName || item.product?.productName || item.description || item.productId || "—";

                        return {
                            productId: item.productId || "",
                            description: materialName,
                            uom: item.uom || "",
                            qty,
                            unitPrice,
                            tax,
                            taxableAmount,
                            cgstRate,
                            cgstAmount,
                            sgstRate,
                            sgstAmount,
                            igstRate,
                            igstAmount,
                            netAmount: taxableAmount + totalGstAmount,
                        };
                    });
                    setItems(mappedItems.length > 0 ? mappedItems : [emptyItem()]);

                    const parsedPayments = invoice.payments
                        ? (typeof invoice.payments === "string" ? JSON.parse(invoice.payments) : invoice.payments)
                        : [];
                    const legacyPayments = parsedPayments.map((p: any) => ({
                        ...p,
                        isPersisted: true
                    }));
                    setPayments(legacyPayments);

                    // Load bill sundry — try billSundry field first, then parse from remarks
                    let savedSundry: any[] = [];
                    if (invoice.billSundry) {
                        savedSundry = typeof invoice.billSundry === "string" ? JSON.parse(invoice.billSundry) : invoice.billSundry;
                    } else if (invoice.remarks) {
                        try {
                            const parsed = JSON.parse(invoice.remarks);
                            if (Array.isArray(parsed?.__billSundry__)) savedSundry = parsed.__billSundry__;
                        } catch { /* not JSON, plain text remarks */ }
                    }
                    let savedSundryTotal = 0;
                    if (Array.isArray(savedSundry) && savedSundry.length > 0) {
                        savedSundryTotal = savedSundry.reduce((s: number, r: any) => {
                            const a = Number(r.amount) || 0;
                            const o = DEFAULT_SUNDRY_OPTIONS.find(x => x.value === r.type);
                            return s + (o?.sign === -1 ? -a : a);
                        }, 0);
                        setSundryRows(savedSundry.map((r: any) => ({
                            id: r.id || `${Date.now()}-${Math.random()}`,
                            type: r.type || "",
                            rate: r.rate ? Number(r.rate).toFixed(2) : "",
                            amount: r.amount ? Number(r.amount).toFixed(2) : "",
                        })));
                    }
                    setOriginalInvoiceAmount(Number(invoice.netAmount ?? 0) + savedSundryTotal);
                })
                .catch((err) => {
                    console.error("Failed to load GRN Invoice:", err);
                    toast.error("Failed to load invoice details");
                    navigate("/invoice");
                });
        }
    }, [id, navigate, companyState]);

    useEffect(() => {
        const fetchRawMaterials = async () => {
            try {
                const res = await rawMaterialService.fetchAll();
                setRawMaterials(Array.isArray(res) ? res : (res?.rawMaterials ?? []));
            } catch {
                toast.error("Failed to load raw materials");
            }
        };
        fetchRawMaterials();
    }, []);

    //---- gst api--//

    useEffect(() => {
        setItems((prev) => {
            if (prev.length === 0) return prev;
            return prev.map((item) => {
                const itemRawMaterial = (rawMaterials || []).find(
                    (rm: any) => String(rm.rawMaterialId) === String(item.productId) || String(rm.id) === String(item.productId)
                );
                const mult = getUomMultiplier(item.uom, itemRawMaterial?.baseUom);
                const taxableAmount = item.qty * mult * item.unitPrice;
                const totalGstAmount = (taxableAmount * item.tax) / 100;
                let cgstRate = 0, cgstAmount = 0, sgstRate = 0, sgstAmount = 0, igstRate = 0, igstAmount = 0;
                if (isInterState) {
                    igstRate = item.tax;
                    igstAmount = totalGstAmount;
                } else {
                    cgstRate = item.tax / 2;
                    sgstRate = item.tax / 2;
                    cgstAmount = totalGstAmount / 2;
                    sgstAmount = totalGstAmount / 2;
                }
                return { ...item, taxableAmount, cgstRate, cgstAmount, sgstRate, sgstAmount, igstRate, igstAmount, netAmount: taxableAmount + totalGstAmount };
            });
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isInterState, rawMaterials]);

    // ── When PO selected → auto-fill ─────────────────────────────────────────────
    useEffect(() => {
        if (isEditMode) return;
        if (!form.poId) {
            setSelectedPO(null);
            setItems([emptyItem()]);
            setForm((prev) => ({
                ...prev,
                supplierId: "",
                storeId: "",
                billingAddressLine1: "",
                billingCity: "",
                billingState: "",
                billingPincode: "",
                sameAsBilling: false,
                shippingAddressLine1: "",
                shippingCity: "",
                shippingState: "",
                shippingPincode: "",
                contactName: "",
                mobileNumber: "",
                email: "",
                gstNumber: "",
                supplierAddress: "",
            }));
            return;
        }
        setLoadingPO(true);
        purchaseOrderService
            .fetchById(form.poId)
            .then((po: any) => {
                setSelectedPO(po);
                const sup = po.supplier;
                const fullSupplier = (suppliers || []).find((s: any) => String(s.id) === String(po.supplierId || sup?.id));
                const matchedStore = (stores || []).find((s: any) => s.location?.city?.toLowerCase() === po.billingCity?.toLowerCase());
                setForm((prev) => ({
                    ...prev,
                    supplierId: String(po.supplierId || sup?.id || ""),
                    storeId: String(po.storeId || matchedStore?.storeId || ""),
                    // Billing = Supplier address
                    billingAddressLine1: fullSupplier?.billingAddressLine1 || sup?.billingAddressLine1 || "",
                    billingCountry: fullSupplier?.billingCountry || sup?.billingCountry || "India",
                    billingCity: fullSupplier?.billingCity || sup?.billingCity || "",
                    billingState: fullSupplier?.billingState || sup?.billingState || "",
                    billingPincode: fullSupplier?.billingPincode || sup?.billingPincode || "",
                    sameAsBilling: false,
                    // Shipping = PO shipping address (your store/delivery address)
                    shippingAddressLine1: po.shippingAddressLine1 || "",
                    shippingCountry: po.shippingCountry || "India",
                    shippingCity: po.shippingCity || "",
                    shippingState: po.shippingState || "",
                    shippingPincode: po.shippingPincode || "",
                    gstNumber: fullSupplier?.gstin || "",
                    contactName: fullSupplier?.contactPerson || "",
                    mobileNumber: extractPhoneText(fullSupplier?.mobile || (fullSupplier as any)?.phone),
                    email: fullSupplier?.email || "",
                    supplierAddress: [fullSupplier?.billingAddressLine1, fullSupplier?.billingCity, fullSupplier?.billingState].filter(Boolean).join(", "),
                }));
                // Populate items from PO, setting qty to remaining unreceived quantity
                const autoPopulatedItems = (po.items || [])
                    .map((item: any) => {
                        const remainingQty = (Number(item.quantity) || 0) - (Number(item.receivedQty) || 0);
                        const qty = remainingQty > 0 ? remainingQty : 0;
                        const unitPrice = Number(item.unitPrice || 0);
                        const tax = Number(item.tax || 0);
                        const itemRawMaterial = (rawMaterials || []).find(
                            (rm: any) => String(rm.rawMaterialId) === String(item.productId) || String(rm.id) === String(item.productId)
                        );
                        const mult = getUomMultiplier(item.uom, itemRawMaterial?.baseUom);
                        const taxableAmount = qty * mult * unitPrice;
                        const totalGstAmount = (taxableAmount * tax) / 100;
                        const netAmount = taxableAmount + totalGstAmount;

                        let cgstRate = 0, cgstAmount = 0, sgstRate = 0, sgstAmount = 0, igstRate = 0, igstAmount = 0;
                        if (isInterState) {
                            igstRate = tax;
                            igstAmount = totalGstAmount;
                        } else {
                            cgstRate = tax / 2;
                            sgstRate = tax / 2;
                            cgstAmount = totalGstAmount / 2;
                            sgstAmount = totalGstAmount / 2;
                        }

                        const matchingRm = (rawMaterials || []).find(
                            (rm: any) => String(rm.rawMaterialId) === String(item.productId) || String(rm.id) === String(item.productId) || String(rm.materialCode) === String(item.productId)
                        );
                        const desc = item.product?.materialName || item.product?.productName || matchingRm?.materialName || item.description || item.productId || "";

                        return {
                            productId: item.productId || "",
                            description: desc,
                            uom: item.uom || matchingRm?.baseUom || "",
                            qty,
                            unitPrice,
                            tax,
                            taxableAmount,
                            cgstRate,
                            cgstAmount,
                            sgstRate,
                            sgstAmount,
                            igstRate,
                            igstAmount,
                            netAmount,
                        };
                    })
                    .filter((item: any) => item.qty > 0);

                setItems(autoPopulatedItems.length > 0 ? autoPopulatedItems : [emptyItem()]);
            })
            .catch(() => toast.error("Failed to load PO details"))
            .finally(() => setLoadingPO(false));
    }, [form.poId, suppliers, stores]);

    // ── When supplier selected manually → auto-fill supplier details ──────────────
    useEffect(() => {
        if (form.poId) return;
        const sup = (suppliers || []).find((s: any) => String(s.id) === String(form.supplierId));
        if (sup) {
            setForm((prev) => ({
                ...prev,
                gstNumber: (sup as any).gstin || "",
                contactName: (sup as any).contactPerson || "",
                mobileNumber: extractPhoneText((sup as any)?.mobile || (sup as any)?.phone),
                email: (sup as any).email || "",
                supplierAddress: [(sup as any).billingAddressLine1, (sup as any).billingCity, (sup as any).billingState].filter(Boolean).join(", "),
                billingAddressLine1: (sup as any).billingAddressLine1 || "",
                billingCity: (sup as any).billingCity || "",
                billingState: (sup as any).billingState || "",
                billingPincode: (sup as any).billingPincode || "",
                billingCountry: (sup as any).billingCountry || "India",
            }));
        } else {
            setForm((prev) => ({
                ...prev,
                gstNumber: "",
                contactName: "",
                mobileNumber: "",
                email: "",
                supplierAddress: "",
                billingAddressLine1: "",
                billingCity: "",
                billingState: "",
                billingPincode: "",
                billingCountry: "India",
            }));
        }
    }, [form.supplierId, form.poId, suppliers]);

    // ── Fetch live supplier balance (current balance after all transactions) ──────
    useEffect(() => {
        if (!form.supplierId) { setSupplierLiveBalance(null); return; }
        supplierService.fetchById(String(form.supplierId))
            .then((sup: any) => {
                const bal = Math.abs(Number(sup.balanceAmount ?? sup.netBalance ?? sup.openingBalance ?? 0));
                const bType = (sup.balanceType || sup.openingBalanceType || "").toString().toUpperCase();
                setSupplierLiveBalance({ amount: bal, type: bType.startsWith("D") ? "Dr" : bType.startsWith("C") ? "Cr" : "" });
            })
            .catch(() => setSupplierLiveBalance(null));
    }, [form.supplierId]);

    // ── When store selected manually → auto-fill shipping from store address ──────
    useEffect(() => {
        if (form.poId || !form.storeId) return;
        const selectedStore = (stores || []).find((s: any) => s.storeId === form.storeId);
        let addr: any = null;
        if (selectedStore?.locationDesc) {
            try { addr = JSON.parse(selectedStore.locationDesc); } catch { /* not JSON */ }
        }
        setForm((prev) => ({
            ...prev,
            shippingAddressLine1: addr?.addressLine || company?.addressLine1 || "",
            shippingCity: addr?.city || company?.city || "",
            shippingState: addr?.state || company?.state || "",
            shippingPincode: addr?.zipcode || company?.zipcode || "",
            shippingCountry: addr?.country || company?.country || "India",
        }));
    }, [form.storeId, form.poId, stores, company]);

    // ── Same as billing sync effect ──────────────────────────────────────────────
    useEffect(() => {
        if (form.sameAsBilling) {
            setForm((prev) => ({
                ...prev,
                shippingAddressLine1: prev.billingAddressLine1,
                shippingCountry: prev.billingCountry,
                shippingCity: prev.billingCity,
                shippingState: prev.billingState,
                shippingPincode: prev.billingPincode,
            }));
        }
    }, [
        form.sameAsBilling,
        form.billingAddressLine1,
        form.billingCountry,
        form.billingCity,
        form.billingState,
        form.billingPincode,
    ]);

    // ── Computed totals ───────────────────────────────────────────────────────────
    const subtotal = useMemo(() => items.reduce((sum, i) => {
        const itemRawMaterial = (rawMaterials || []).find(
            (rm: any) => String(rm.rawMaterialId) === String(i.productId) || String(rm.id) === String(i.productId)
        );
        const mult = getUomMultiplier(i.uom, itemRawMaterial?.baseUom);
        return sum + (i.qty * mult * i.unitPrice);
    }, 0), [items, rawMaterials]);

    const totalTax = useMemo(() => items.reduce((sum, i) => {
        const itemRawMaterial = (rawMaterials || []).find(
            (rm: any) => String(rm.rawMaterialId) === String(i.productId) || String(rm.id) === String(i.productId)
        );
        const mult = getUomMultiplier(i.uom, itemRawMaterial?.baseUom);
        return sum + (i.qty * mult * i.unitPrice * i.tax) / 100;
    }, 0), [items, rawMaterials]);

    const totalCgst = useMemo(() => items.reduce((sum, i) => sum + i.cgstAmount, 0), [items]);
    const totalSgst = useMemo(() => items.reduce((sum, i) => sum + i.sgstAmount, 0), [items]);
    const totalIgst = useMemo(() => items.reduce((sum, i) => sum + i.igstAmount, 0), [items]);

    const gstRateBreakdown = useMemo(() => {
        const map = new Map<number, number>();
        (items || []).forEach((item) => {
            if (!item.productId) return;
            const qty = Number(item.qty) || 0;
            const price = Number(item.unitPrice) || 0;
            const itemRawMaterial = (rawMaterials || []).find(
                (rm: any) => String(rm.rawMaterialId) === String(item.productId) || String(rm.id) === String(item.productId)
            );
            const mult = getUomMultiplier(item.uom, itemRawMaterial?.baseUom);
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
    }, [items, rawMaterials]);
    const discountAmount = useMemo(() => {
        if (form.discountType === "percent") return (subtotal * form.discountValue) / 100;
        return Number(form.discountValue) || 0;
    }, [subtotal, form.discountType, form.discountValue]);

    // grandTotal = item subtotal + totalTax; sundry (tax, discount, rounding) is added separately via sundryTotal
    const grandTotal = subtotal + totalTax;

    const calcSundryPercentAmount = useCallback((baseSubtotal: number, rateNum: number, type: string) => {
        if (type.startsWith("BILL_TAX") && !isInterState) {
            const half = Math.round(baseSubtotal * (rateNum / 2)) / 100;
            return (half * 2).toFixed(2);
        }
        return ((baseSubtotal * rateNum) / 100).toFixed(2);
    }, [isInterState]);

    // ---- Auto-recalculate sundry amounts when subtotal changes ----
    useEffect(() => {
        setSundryRows((prev) => {
            let changed = false;
            const newRows = prev.map((r) => {
                if (!r.type || !r.rate) return r;
                if (r.type.startsWith("BILL_TAX") || r.type.startsWith("DISCOUNT")) {
                    const rateNum = Number(r.rate) || 0;
                    if (rateNum > 0) {
                        const calcAmount = calcSundryPercentAmount(subtotal, rateNum, r.type);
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
    }, [subtotal, calcSundryPercentAmount]);

    const totalPaid = useMemo(() => payments.reduce((sum, p) => sum + Number(p.amount || 0), 0), [payments]);
    const balanceDue = useMemo(() => Math.max(0, grandTotal - totalPaid), [grandTotal, totalPaid]);
    const isOverpaid = useMemo(() => totalPaid > grandTotal, [grandTotal, totalPaid]);
    const computedStatus = useMemo(() => {
        if (totalPaid === 0) return "Unpaid";
        if (totalPaid >= grandTotal) return "Paid";
        return "Partial";
    }, [totalPaid, grandTotal]);

    const handleAddPayment = () => {
        const amt = Number(newPayment.amount);
        if (isNaN(amt) || amt <= 0) {
            toast.error("Payment amount must be greater than 0");
            return;
        }
        if (isEditMode && amt > balanceDue) {
            toast.error(`Payment amount cannot exceed the remaining balance due of ₹${balanceDue.toFixed(2)}`);
            return;
        }
        if (newPayment.paymentMethod.toLowerCase() !== "cash" && !newPayment.referenceNumber.trim()) {
            toast.error("Reference number is required for non-cash methods");
            return;
        }
        if (new Date(newPayment.paymentDate) > new Date()) {
            toast.error("Payment date cannot be in the future");
            return;
        }

        setPayments(prev => [...prev, {
            ...newPayment,
            amount: amt,
            id: Math.random().toString(36).substr(2, 9)
        }]);

        // Reset inputs
        setNewPayment({
            amount: "",
            paymentMethod: "Bank Transfer",
            referenceNumber: "",
            paymentDate: new Date().toISOString().split("T")[0],
        });
    };

    const handleRemovePayment = (id: string) => {
        setPayments(prev => prev.filter(p => p.id !== id));
    };

    // ── Options ───────────────────────────────────────────────────────────────────
    const poAutocompleteOptions = useMemo(() => {
        // Show all POs — optionally filter by supplier if one is selected
        const filtered = form.supplierId
            ? approvedPOs.filter((po: any) => String(po.supplierId || po.supplier?.id || "") === String(form.supplierId))
            : approvedPOs;
        return filtered.map((po: any) => {
            const supplierName = po.supplier?.supplierName || po.supplier?.displayName || po.supplier?.legalName || "";
            const dateStr = po.poDate || po.createdAt;
            const formattedDate = dateStr
                ? formatDate(dateStr)
                : "";
            const formattedAmt = po.netAmount !== undefined
                ? `₹${Number(po.netAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
                : "";
            const statusPart = po.status === "PARTIALLY_RECEIVED" ? " (Partial)" : "";
            const supplierPart = !form.supplierId && supplierName ? ` — ${supplierName}` : "";
            const label = `${po.poNumber || ""}${supplierPart}${formattedDate ? ` (${formattedDate})` : ""}${formattedAmt ? ` — ${formattedAmt}` : ""}${statusPart}`;
            return {
                value: String(po.id || po.purchaseOrderId || ""),
                label,
                info: (
                    <div className="flex items-center gap-3 text-[11px]">
                        {!form.supplierId && supplierName && <span className="text-ink-subtle">{supplierName}</span>}
                        {formattedDate && <span className="text-ink-subtle">{formattedDate}</span>}
                        {formattedAmt && <span className="font-semibold text-emerald-500">{formattedAmt}</span>}
                        {statusPart && <span className="text-amber-400">{statusPart}</span>}
                    </div>
                ),
            };
        });
    }, [approvedPOs, form.supplierId]);

    const supplierAutocompleteOptions = useMemo(() =>
        (suppliers || []).map((s: any) => {
            const name = s.displayName || s.legalName || s.supplierCode || String(s.id);
            const city = s.billingCity || "";
            // Use live balance for the selected supplier, static for others in dropdown
            const isSelected = String(s.id) === String(form.supplierId);
            const bal = isSelected && supplierLiveBalance
                ? supplierLiveBalance.amount
                : Math.abs(Number(s.balanceAmount ?? s.netBalance ?? s.openingBalance ?? 0));
            const bType = isSelected && supplierLiveBalance
                ? supplierLiveBalance.type.charAt(0).toUpperCase()
                : (s.balanceType || s.openingBalanceType || "").toString().toUpperCase();
            const isDr = bType.startsWith("D");
            const balLabel = bal ? `₹${bal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${isDr ? "Dr" : bType.startsWith("C") ? "Cr" : ""}` : "";
            return {
                value: String(s.id || ""),
                label: name,
                selectedLabel: [name, city, balLabel].filter(Boolean).join(" · "),
                info: (
                    <div className="flex items-center gap-3 text-[11px]">
                        {city && <span className="text-ink-subtle">{city}</span>}
                        {balLabel && <span className={`font-semibold ${isDr ? "text-rose-500" : "text-emerald-500"}`}>{balLabel}</span>}
                    </div>
                ),
            };
        }),
    [suppliers, form.supplierId, supplierLiveBalance]);


    const storeOptions = useMemo(() =>
        (stores || []).filter((s: any) => s.isActive).map((s: any) => ({
            value: String(s.storeId || ""),
            label: s.storeName,
        })),
    [stores]);

    // ── Item handlers ─────────────────────────────────────────────────────────────
    const addItem = () => setItems((prev) => [...prev, emptyItem()]);

    const removeItem = (index: number) =>
        setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : [emptyItem()]));

    const updateItem = (index: number, field: keyof GRNItem, value: any) => {
        setItems((prev) => {
            const updated = [...prev];
            updated[index] = { ...updated[index], [field]: value };
            const item = updated[index];

            const itemRawMaterial = (rawMaterials || []).find(
                (rm: any) => String(rm.rawMaterialId) === String(item.productId) || String(rm.id) === String(item.productId)
            );
            if (!item.uom) {
                const fallbackUoms = (activeUOMs || []).map((u: any) => u.uomName).join(",");
                const baseUoms = itemRawMaterial?.baseUom || fallbackUoms;
                const primaryUom = baseUoms.split(",")[0].trim();
                updated[index].uom = primaryUom;
            }

            const mult = getUomMultiplier(updated[index].uom || item.uom, itemRawMaterial?.baseUom);
            const qty = Number(item.qty) || 0;
            const tax = Number(item.tax) || 0;

            let unitPrice = Number(item.unitPrice) || 0;
            let taxableAmount = 0;
            let totalGstAmount = 0;
            let netAmount = 0;

            if (field === "netAmount") {
                const newTotal = Math.max(0, Number(value) || 0);
                const effectiveQty = qty * mult;
                const taxFactor = 1 + tax / 100;
                taxableAmount = taxFactor > 0 ? newTotal / taxFactor : newTotal;
                unitPrice = effectiveQty > 0 ? taxableAmount / effectiveQty : 0;
                updated[index].unitPrice = unitPrice;
                totalGstAmount = newTotal - taxableAmount;
                netAmount = newTotal;
            } else {
                const lineSubtotal = qty * mult * unitPrice;
                taxableAmount = lineSubtotal;
                totalGstAmount = (taxableAmount * tax) / 100;
                netAmount = taxableAmount + totalGstAmount;
            }

            let cgstRate = 0, cgstAmount = 0, sgstRate = 0, sgstAmount = 0, igstRate = 0, igstAmount = 0;
            if (isInterState) {
                igstRate = tax;
                igstAmount = totalGstAmount;
            } else {
                cgstRate = tax / 2;
                sgstRate = tax / 2;
                cgstAmount = totalGstAmount / 2;
                sgstAmount = totalGstAmount / 2;
            }

            updated[index].taxableAmount = taxableAmount;
            updated[index].cgstRate = cgstRate;
            updated[index].cgstAmount = cgstAmount;
            updated[index].sgstRate = sgstRate;
            updated[index].sgstAmount = sgstAmount;
            updated[index].igstRate = igstRate;
            updated[index].igstAmount = igstAmount;
            updated[index].netAmount = netAmount;
            return updated;
        });

        setErrors((prev) => {
            const next = { ...prev };
            delete next[`items.${index}.${field}`];
            if (field === "netAmount") delete next[`items.${index}.unitPrice`];
            if (field === "productId") delete next[`items.${index}.description`];
            return next;
        });
    };

    // ── Handlers ─────────────────────────────────────────────────────────────────
    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files?.[0]) setForm((prev) => ({ ...prev, invoiceImage: e.target.files![0] }));
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        const { name, value, type } = e.target;
        const val = type === "checkbox" ? (e.target as HTMLInputElement).checked : value;
        setForm((prev) => ({ ...prev, [name]: val }));
        if (errors[name]) setErrors((prev) => ({ ...prev, [name]: "" }));
    };

    const handleSubmit = async (
        e?: React.SyntheticEvent,
        options?: { preserveForm?: boolean }
    ) => {
        if (e) e.preventDefault();
        const errs: Record<string, string> = {};
        if (!form.supplierId) errs.supplierId = "Required";
        if (!form.storeId) errs.storeId = "Required";

        if (!form.billingAddressLine1) errs.billingAddressLine1 = "Required";
        if (!form.billingCity) errs.billingCity = "Required";
        if (!form.billingState) errs.billingState = "Required";
        if (!form.billingPincode) errs.billingPincode = "Required";

        if (!form.sameAsBilling) {
            if (!form.shippingAddressLine1) errs.shippingAddressLine1 = "Required";
            if (!form.shippingCity) errs.shippingCity = "Required";
            if (!form.shippingState) errs.shippingState = "Required";
            if (!form.shippingPincode) errs.shippingPincode = "Required";
        }

        const activeItems = (items || []).filter((item) => item.productId || item.description);
        if (activeItems.length === 0) {
            toast.error("Please add at least one item.");
            return;
        }

        items.forEach((item, idx) => {
            if (!item.productId && !item.description) return;
            if (!item.productId) {
                errs[`items.${idx}.productId`] = "Required";
            }
            if (item.qty === undefined || item.qty === null || Number(item.qty) <= 0) {
                errs[`items.${idx}.qty`] = "Required";
            }
            if (item.unitPrice === undefined || item.unitPrice === null || Number(item.unitPrice) <= 0) {
                errs[`items.${idx}.unitPrice`] = "Required";
            }
        });

        if (Object.keys(errs).length > 0) {
            setErrors(errs);
            toast.error("Please fill all required fields.");
            return;
        }
        setSaving(true);
        try {
            const payload = new FormData();
            if (form.poId) payload.append("poId", form.poId);
            payload.append("invoiceNo", form.invoiceNo || "");
            if (form.grnDate) payload.append("grnDate", form.grnDate);
            payload.append("supplierId", String(form.supplierId));
            payload.append("storeId", form.storeId);
            payload.append("billingAddressLine1", form.billingAddressLine1);
            payload.append("billingCountry", form.billingCountry || "India");
            payload.append("billingCity", form.billingCity);
            payload.append("billingState", form.billingState);
            payload.append("billingPincode", form.billingPincode);
            payload.append(
                "shippingAddressLine1",
                form.sameAsBilling ? form.billingAddressLine1 : form.shippingAddressLine1
            );
            payload.append(
                "shippingCountry",
                form.sameAsBilling ? (form.billingCountry || "India") : (form.shippingCountry || "India")
            );
            payload.append(
                "shippingCity",
                form.sameAsBilling ? form.billingCity : form.shippingCity
            );
            payload.append(
                "shippingState",
                form.sameAsBilling ? form.billingState : form.shippingState
            );
            payload.append(
                "shippingPincode",
                form.sameAsBilling ? form.billingPincode : form.shippingPincode
            );
            payload.append("sameAsBilling", String(form.sameAsBilling));
            payload.append("updateStock", "true");

            if (form.receiveDate) payload.append("receiveDate", form.receiveDate);
            if (form.billDueDate) payload.append("billDueDate", form.billDueDate);
            if (form.challanNo) payload.append("challanNo", form.challanNo);
            if (form.transport) payload.append("transport", form.transport);
            if (form.eWayBill) payload.append("eWayBill", form.eWayBill);
            // Store bill sundry in remarks as hidden JSON (backend doesn't have billSundry column)
            // Frontend will parse this to display sundry rows and compute correct totals
            const activeSundry = sundryRows.filter((r) => r.type && Number(r.amount) > 0);
            const remarksPayload = activeSundry.length > 0
                ? JSON.stringify({ __billSundry__: activeSundry, text: form.remarks || "" })
                : (form.remarks || "");
            if (remarksPayload) payload.append("remarks", remarksPayload);

            // Send clean values to backend — NO sundry mixed in
            // Backend computes netAmount from: items subtotal + totalTax - discountValue + roundingAdjust
            // Sundry is handled entirely on the frontend via remarks JSON
            payload.append("discountType", form.discountType.toUpperCase());
            payload.append("discountValue", String(form.discountValue));
            payload.append("roundingAdjust", String(form.roundingAdjust));
            payload.append("totalTax", String(totalTax));
            payload.append("totalCgst", String(totalCgst));
            payload.append("totalSgst", String(totalSgst));
            payload.append("totalIgst", String(totalIgst));

            payload.append("paymentStatus", computedStatus);
            const lastPayment = payments[payments.length - 1];
            if (lastPayment) {
                payload.append("paymentMethod", lastPayment.paymentMethod);
                if (lastPayment.referenceNumber) payload.append("referenceNumber", lastPayment.referenceNumber);
                if (lastPayment.paymentDate) payload.append("paymentDate", lastPayment.paymentDate);
            }
            payload.append("payments", JSON.stringify(payments));

            // Append items as JSON string
            payload.append(
                "items",
                JSON.stringify(
                    activeItems.map((item) => ({
                        productId: item.productId,
                        description: item.description,
                        uom: item.uom,
                        quantity: Number(item.qty),
                        unitPrice: Number(item.unitPrice),
                        tax: Number(item.tax || 0),
                        taxableAmount: item.taxableAmount || 0,
                        cgstRate: item.cgstRate || 0,
                        cgstAmount: item.cgstAmount || 0,
                        sgstRate: item.sgstRate || 0,
                        sgstAmount: item.sgstAmount || 0,
                        igstRate: item.igstRate || 0,
                        igstAmount: item.igstAmount || 0,
                    }))
                )
            );

            // Append file if selected
            if (form.invoiceImage) {
                payload.append("invoiceImage", form.invoiceImage);
            }

            if (isEditMode && id) {
                await grnInvoiceService.update(id, payload);
                toast.success("GRN / Invoice updated successfully!");
                if (options?.preserveForm) {
                    f2SavedRef.current = true;
                } else {
                    triggerSafeBack();
                }
            } else {
                const created = await grnInvoiceService.create(payload);
                if (options?.preserveForm) {
                    if (created?.grnNumber) {
                        setForm((prev) => ({ ...prev, grnNumber: created.grnNumber }));
                    }
                    f2SavedRef.current = true;
                    toast.success("GRN / Invoice created successfully!");
                } else {
                    handleF8();
                    await grnInvoiceService.fetchNextCode()
                        .then((code) => {
                            if (code) setForm((prev) => ({ ...prev, grnNumber: code }));
                        })
                        .catch(() => {});
                    toast.success("GRN / Invoice created successfully!");
                }
            }
        } catch (error: any) {
            const errorMsg = error.response?.data?.message || "Failed to create GRN / Invoice";
            toast.error(errorMsg);
        } finally {
            setSaving(false);
        }
    };

    const isPOSelected = !!form.poId && !!selectedPO;

    // ── Keyboard navigation ───────────────────────────────────────────────────────
    const formRef = useRef<HTMLFormElement>(null);
    const handleFormKeyDown = useFormKeyboardNav(formRef);

    const focusFirstField = useCallback(() => {
        const root = formRef.current;
        if (!root) return;
        const defaultEl = root.querySelector<HTMLElement>(
            "[data-nav-default]:not([disabled]), [autofocus]:not([disabled])"
        );
        const first =
            defaultEl ||
            Array.from(root.querySelectorAll<HTMLElement>("[data-nav]:not([disabled])")).find(
                (el) => el.offsetParent !== null && !el.closest("[data-busy-table]")
            );
        if (first) {
            first.focus();
            if (first instanceof HTMLInputElement && first.type !== "button") {
                try { first.select(); } catch {}
            }
        }
    }, []);

    useEffect(() => {
        if (loadingPOs || loadingPO || initialFocusDoneRef.current) return;
        initialFocusDoneRef.current = true;
        const timer = setTimeout(() => focusFirstField(), 150);
        return () => clearTimeout(timer);
    }, [loadingPOs, loadingPO, focusFirstField]);

    const handleF8 = useCallback(() => {
        if (isEditMode) return;
        f2MovedToSundryRef.current = false;
        f2SavedRef.current = false;
        setForm({
            poId: "",
            grnNumber: form.grnNumber,
            invoiceNo: "",
            grnDate: new Date().toISOString().split("T")[0],
            supplierId: "",
            storeId: "",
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
            receiveDate: "",
            billDueDate: "",
            challanNo: "",
            transport: "",
            eWayBill: "",
            invoiceImage: null,
            remarks: "",
            contactName: "",
            mobileNumber: "",
            email: "",
            gstNumber: "",
            supplierAddress: "",
            discountType: "flat",
            discountValue: 0,
            roundingAdjust: 0,
            paymentStatus: "Unpaid",
            paymentMethod: "",
            referenceNumber: "",
            paymentDate: "",
            updateStock: true,
        });
        setItems([emptyItem()]);
        setSundryRows([]);
        setErrors({});
        setPayments([]);
        setTimeout(() => focusFirstField(), 100);
    }, [isEditMode, form.grnNumber, focusFirstField]);

    useFormShortcuts({
        onSave: () => handleF2Ref.current(),
        onDelete: handleF8,
    });

    // ─── Order item columns for BusyItemsTable ────────────────────
    const productAutocompleteOptions = useMemo(() =>
        (rawMaterials || []).map((rm: any) => ({
            value: String(rm.rawMaterialId),
            label: rm.materialName || rm.productName || String(rm.rawMaterialId),
        })),
    [rawMaterials]);

    const orderItemColumns: BusyColumn<GRNItem>[] = useMemo(() => [
        {
            key: "productId",
            header: "Product",
            width: "1fr",
            render: (_row: GRNItem, index: number) => {
                const item = items[index];
                if (!item) return null;
                if (isPOSelected && index < (selectedPO?.items?.length || 0)) {
                    const itemRawMaterial = (rawMaterials || []).find((rm: any) =>
                        String(rm.rawMaterialId) === String(item.productId) || String(rm.id) === String(item.productId) || String(rm.materialCode) === String(item.productId)
                    );
                    const materialName = itemRawMaterial?.materialName || itemRawMaterial?.productName ||
                        (item.description && item.description !== item.productId ? item.description : "") || item.productId || "—";
                    return <span className="text-[13px] font-semibold text-ink truncate">{materialName}</span>;
                }
                const selectedInOther = new Set(
                    items.filter((_, i) => i !== index).map(it => String(it.productId)).filter(Boolean)
                );
                const opts = productAutocompleteOptions.map(o => ({
                    ...o,
                    disabled: selectedInOther.has(o.value),
                }));
                return (
                    <div style={{ display: "contents" }} data-enter-opens-autocomplete="true">
                        <AutocompleteInput
                            inline
                            name={`items[${index}].productId`}
                            value={item.productId ? String(item.productId) : ""}
                            options={opts}
                            placeholder="Type to search product..."
                            error={errors[`items.${index}.productId`]}
                            onChange={(selId) => {
                                const selectedRm = rawMaterials.find((rm: any) => String(rm.rawMaterialId) === String(selId));
                                if (selectedRm) {
                                    const matName = selectedRm.materialName || selectedRm.productName || "";
                                    const uPrice = Number(selectedRm.unitPrice) || 0;
                                    const gRate = Number(selectedRm.gstRate) || 0;
                                    const baseUomVal = selectedRm.baseUom ? selectedRm.baseUom.split(",")[0].trim() : "";
                                    const primaryUom = baseUomVal || items[index]?.uom || "kg";
                                    const mult = getUomMultiplier(primaryUom, selectedRm.baseUom);
                                    const qty = items[index]?.qty || 1;
                                    const lineSubtotal = qty * mult * uPrice;
                                    const totalGstAmount = (lineSubtotal * gRate) / 100;
                                    let cgstRate = 0, cgstAmount = 0, sgstRate = 0, sgstAmount = 0, igstRate = 0, igstAmount = 0;
                                    if (isInterState) {
                                        igstRate = gRate;
                                        igstAmount = totalGstAmount;
                                    } else {
                                        cgstRate = gRate / 2;
                                        sgstRate = gRate / 2;
                                        cgstAmount = totalGstAmount / 2;
                                        sgstAmount = totalGstAmount / 2;
                                    }
                                    setItems((prev) => {
                                        const updated = [...prev];
                                        updated[index] = {
                                            ...updated[index],
                                            productId: selId,
                                            description: matName,
                                            unitPrice: uPrice,
                                            tax: gRate,
                                            uom: primaryUom,
                                            taxableAmount: lineSubtotal,
                                            cgstRate,
                                            cgstAmount,
                                            sgstRate,
                                            sgstAmount,
                                            igstRate,
                                            igstAmount,
                                            netAmount: lineSubtotal + totalGstAmount,
                                        };
                                        return updated;
                                    });
                                } else {
                                    setItems((prev) => {
                                        const updated = [...prev];
                                        updated[index] = { ...updated[index], productId: "", description: "" };
                                        return updated;
                                    });
                                }
                                setErrors((prev) => {
                                    const next = { ...prev };
                                    delete next[`items.${index}.productId`];
                                    delete next[`items.${index}.description`];
                                    if (selectedRm && Number(selectedRm.unitPrice) > 0) {
                                        delete next[`items.${index}.unitPrice`];
                                    }
                                    return next;
                                });
                                if (selectedRm) {
                                    setTimeout(() => {
                                        const qtyCell = itemsTableRef.current?.querySelector(`[data-r="${index}"][data-c="1"]`) as HTMLElement | null;
                                        const qtyInput = qtyCell?.querySelector("input") as HTMLInputElement | null;
                                        if (qtyInput) { qtyInput.focus(); qtyInput.select(); }
                                    }, 50);
                                }
                            }}
                        />
                    </div>
                );
            },
        },
        {
            key: "qty",
            header: "Qty & UOM",
            width: "160px",
            align: "center" as const,
            render: (_row: GRNItem, index: number) => {
                const item = items[index];
                if (!item || !item.productId) return null;
                const itemRawMaterial = (rawMaterials || []).find((rm: any) =>
                    String(rm.rawMaterialId) === String(item.productId) || String(rm.id) === String(item.productId)
                );
                const fallbackUoms = (activeUOMs || []).map((u: any) => u.uomName).join(",");
                const baseUoms = itemRawMaterial?.baseUom || fallbackUoms;
                const uomList = baseUoms.split(",").map((u: string) => u.trim()).filter(Boolean);
                const uomOptions = uomList.length > 0 ? uomList : [item.uom || "kg"];
                return (
                    <div className="flex items-center w-full h-full gap-0">
                        <input
                            type="number"
                            value={item.qty || ""}
                            onChange={(e) => updateItem(index, "qty", Number(e.target.value))}
                            placeholder="0"
                            step="0.01"
                            className="flex-1 min-w-0 bg-transparent text-[13px] text-ink outline-none border-none p-0 text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        {uomOptions.length > 1 ? (
                            <select
                                value={item.uom || uomOptions[0]}
                                onChange={(e) => updateItem(index, "uom", e.target.value)}
                                className="bg-transparent text-[11px] font-medium text-ink-subtle border-none outline-none cursor-pointer px-0.5 w-[46px] flex-shrink-0"
                            >
                                {uomOptions.map((u: string) => <option key={u} value={u}>{u}</option>)}
                            </select>
                        ) : (
                            <span className="text-[11px] font-medium text-ink-subtle flex-shrink-0 px-0.5">{item.uom || uomOptions[0]}</span>
                        )}
                    </div>
                );
            },
        },
        {
            key: "unitPrice",
            header: "Unit Price (₹)",
            width: "110px",
            align: "right" as const,
            render: (_row: GRNItem, index: number) => {
                const item = items[index];
                if (!item || !item.productId) return null;
                return (
                    <DecimalCell
                        value={item.unitPrice || 0}
                        showEmpty={!item.productId}
                        onChange={(v) => updateItem(index, "unitPrice", v)}
                        placeholder="0.00"
                        className="w-full bg-transparent text-[13px] text-ink text-right outline-none border-none p-0"
                    />
                );
            },
        },
        {
            key: "tax",
            header: "Tax (%)",
            width: "80px",
            align: "center" as const,
            render: (_row: GRNItem, index: number) => {
                const item = items[index];
                if (!item || !item.productId) return null;
                return (
                    <div className="flex items-center justify-center w-full h-full">
                        <input
                            type="number"
                            value={item.tax !== undefined && item.tax !== null ? item.tax : ""}
                            onChange={(e) => updateItem(index, "tax", Number(e.target.value))}
                            placeholder="0"
                            step="0.01"
                            className="w-full bg-transparent text-[13px] text-ink outline-none border-none p-0 text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                    </div>
                );
            },
        },
        {
            key: "netAmount",
            header: "Total (₹)",
            width: "120px",
            align: "right" as const,
            render: (_row: GRNItem, index: number) => {
                const item = items[index];
                if (!item || !item.productId) return null;
                const itemRawMaterial = (rawMaterials || []).find((rm: any) =>
                    String(rm.rawMaterialId) === String(item.productId) || String(rm.id) === String(item.productId)
                );
                const mult = getUomMultiplier(item.uom, itemRawMaterial?.baseUom);
                const taxableAmount = (Number(item.qty) || 0) * mult * (Number(item.unitPrice) || 0);
                const gstAmount = (taxableAmount * (Number(item.tax) || 0)) / 100;
                const lineTotal = taxableAmount + gstAmount;
                return (
                    <DecimalCell
                        value={Number(lineTotal.toFixed(2))}
                        showEmpty={!item.productId}
                        onChange={(v) => updateItem(index, "netAmount", v)}
                        placeholder="0.00"
                        className="w-full bg-transparent text-[13px] font-bold text-ink text-right outline-none border-none p-0"
                    />
                );
            },
        },
    ], [items, productAutocompleteOptions, rawMaterials, activeUOMs, errors, isPOSelected, selectedPO, updateItem, isInterState]);

    // ─── Bill Sundry columns ────────────────────────────────────────
    const subtotalRef = useRef(0);
    subtotalRef.current = subtotal;

    const sundryColumns: BusyColumn<SundryRow>[] = useMemo(() => [
        {
            key: "type",
            header: "Bill Sundry",
            width: "1fr",
            render: (row: SundryRow, index: number, update: (patch: Partial<SundryRow>) => void) => {
                const selectedInOtherRows = new Set(
                    sundryRows.filter((_, i) => i !== index).map((r) => r.type).filter(Boolean)
                );
                const opts: AutocompleteOption[] = [
                    ...(row.type ? [{ value: "", label: "-- None / Remove --" }] : []),
                    ...DEFAULT_SUNDRY_OPTIONS
                        .filter((o) => !selectedInOtherRows.has(o.value))
                        .map((o) => ({ value: o.value, label: o.label })),
                ];

                return (
                    <div style={{ display: "contents" }} data-enter-opens-autocomplete="true">
                        <AutocompleteInput
                            inline
                            openOnFocus
                            allowClear
                            name={`sundry.${index}.type`}
                            value={row.type || ""}
                            options={opts}
                            placeholder="Select bill sundry..."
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
                                    if (input) { input.focus(); input.select?.(); }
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
                                const calcAmount = calcSundryPercentAmount(subtotalRef.current, rateNum, row.type);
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
    ], []);

    const sundryEmptyRow: SundryRow = useMemo(() => ({
        id: `${Date.now()}-${Math.random()}`, type: "", rate: "", amount: "",
    }), []);

    const sundryTotal = useMemo(() => sundryRows.reduce((s, r) => {
        const a = Number(r.amount) || 0;
        const o = DEFAULT_SUNDRY_OPTIONS.find(x => x.value === r.type);
        return s + (o?.sign === -1 ? -a : a);
    }, 0), [sundryRows]);

    const [showPrintModal, setShowPrintModal] = useState(false);
    const [generatingPdf, setGeneratingPdf] = useState(false);

    useEffect(() => { savingRef.current = saving; }, [saving]);
    useEffect(() => { showPrintModalRef.current = showPrintModal; }, [showPrintModal]);

    // Auto-focus Print button & handle Enter / Arrow / Tab / Escape inside Purchase Invoice Print Preview Modal
    useEffect(() => {
        if (!showPrintModal) return;
        const focusTimer = setTimeout(() => {
            const printBtn = printModalDialogRef.current?.querySelector<HTMLButtonElement>("[data-grn-print-btn]");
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
                    const printBtn = printModalDialogRef.current?.querySelector<HTMLButtonElement>("[data-grn-print-btn]");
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
        if (!form.supplierId) {
            toast.warning("Please select a supplier first.");
            return;
        }
        const validItems = items.filter((item) => item.productId && Number(item.qty) > 0);
        if (validItems.length === 0) {
            toast.warning("Please add at least one item with a quantity greater than 0.");
            return;
        }
        setShowPrintModal(true);
    }, [form.supplierId, items]);

    handleF2Ref.current = () => {
        const now = performance.now();
        if (now - lastF2AtRef.current < 150) return;
        lastF2AtRef.current = now;

        if (savingRef.current) return;

        // 4th F2 (inside Print Preview Modal): click Print button
        if (showPrintModalRef.current) {
            const printBtn = printModalDialogRef.current?.querySelector<HTMLButtonElement>("[data-grn-print-btn]");
            if (printBtn) {
                printBtn.click();
            } else {
                window.print();
            }
            return;
        }

        // 3rd F2: Open print preview for saved Purchase Invoice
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

        // 2nd F2 (or F2 after Bill Sundry): save without clearing form
        window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes"));
        requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("sunsea:close-autocompletes")));
        handleSubmit(undefined, { preserveForm: true });
    };

    const handleDownloadPdf = async () => {
        setGeneratingPdf(true);
        try {
            const html2canvas = (await import("html2canvas-pro")).default;
            const { jsPDF } = await import("jspdf");

            const element = document.getElementById("printable-grn-preview-card");
            if (!element) return;

            const canvas = await html2canvas(element, { scale: 3, useCORS: true });
            const imgData = canvas.toDataURL("image/png");

            const pdf = new jsPDF("p", "mm", "a4");
            const margin = 8;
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

            pdf.save(`${form.grnNumber || form.invoiceNo || "Purchase-Invoice"}.pdf`);
        } catch {
            toast.error("Failed to generate PDF");
        } finally {
            setGeneratingPdf(false);
        }
    };

    const renderPurchaseInvoiceCard = (cardId: string) => {
        const selectedSupplier = suppliers.find((s) => String(s.id) === String(form.supplierId));
        const selectedStore = (stores || []).find((s: any) => s.storeId === form.storeId);
        const validItems = items.filter((item) => item.productId && Number(item.qty) > 0);

        const itemsMapped = validItems.map((item, idx) => {
            const rm = (rawMaterials || []).find(
                (m: any) => String(m.rawMaterialId) === String(item.productId) || String(m.id) === String(item.productId)
            );
            const mult = getUomMultiplier(item.uom, rm?.baseUom);
            const lineSubtotal = Number(item.qty) * mult * Number(item.unitPrice);
            const gRate = Number(item.tax) || 0;
            const totalGstAmount = (lineSubtotal * gRate) / 100;
            const cgstRate = isInterState ? 0 : gRate / 2;
            const sgstRate = isInterState ? 0 : gRate / 2;
            const igstRate = isInterState ? gRate : 0;
            const cgstAmount = isInterState ? 0 : totalGstAmount / 2;
            const sgstAmount = isInterState ? 0 : totalGstAmount / 2;
            const igstAmount = isInterState ? totalGstAmount : 0;
            const description = rm?.materialName || item.description || item.productId || "N/A";

            return {
                idx: idx + 1,
                description,
                qty: item.qty,
                unit: item.uom || "kg",
                rate: Number(item.unitPrice),
                amount: lineSubtotal,
                cgstRate,
                sgstRate,
                igstRate,
                cgstAmount,
                sgstAmount,
                igstAmount,
                totalAmount: lineSubtotal + totalGstAmount,
            };
        });

        const totalTaxable = itemsMapped.reduce((s, i) => s + i.amount, 0);
        const hasTax = totalTax > 0;
        const displayGrandTotal = grandTotal + sundryTotal;

        const sundryList = sundryRows.filter(r => r.type && Number(r.amount) > 0).map(r => {
            const opt = DEFAULT_SUNDRY_OPTIONS.find(x => x.value === r.type);
            const isNeg = opt?.sign === -1;
            const rateNum = Number(r.rate);
            const rateText = Number.isFinite(rateNum) && rateNum > 0 ? ` (${Number(rateNum.toFixed(2))}%)` : "";
            return {
                label: `${opt?.label || r.type}${rateText}`,
                amount: Number(r.amount),
                sign: isNeg ? -1 : 1,
            };
        });

        return (
            <div
                id={cardId}
                className="font-[Arial,sans-serif] text-black bg-white border-[1.5px] border-black w-full flex flex-col box-border text-[14px] shadow-lg font-medium p-0"
            >
                {/* Top bar */}
                {hasTax && (
                    <div className="flex justify-between items-center px-4 py-2 border-b-[1.5px] border-black text-[13px] font-semibold">
                        <div>GSTIN : {company?.gstin || "-"}</div>
                        <div className="italic">Triplicate Copy</div>
                    </div>
                )}

                {/* Header */}
                <div className="text-center border-b-[1.5px] border-black px-4 py-4">
                    <div className="text-xl uppercase font-extrabold tracking-[3px]">Purchase Invoice</div>
                </div>

                {/* Invoice meta block */}
                <div className="flex border-b-[1.5px] border-black">
                    <div className="flex-1 border-r-[1.5px] border-black px-4 py-3 space-y-1.5">
                        <div className="flex text-[13px]"><span className="w-[110px] font-bold">GRN No.</span><span>: {form.grnNumber}</span></div>
                        <div className="flex text-[13px]"><span className="w-[110px] font-bold">Dated</span><span>: {form.grnDate ? formatDate(form.grnDate) : "-"}</span></div>
                        <div className="flex text-[13px]"><span className="w-[110px] font-bold">Due Date</span><span>: {form.billDueDate ? formatDate(form.billDueDate) : "-"}</span></div>
                    </div>
                    <div className="flex-1 px-4 py-3 space-y-1.5">
                        <div className="flex text-[13px]"><span className="w-[110px] font-bold">Invoice No.</span><span>: {form.invoiceNo || "—"}</span></div>
                        {selectedPO?.poNumber && (
                            <div className="flex text-[13px]"><span className="w-[110px] font-bold">Ref. PO No.</span><span>: {selectedPO.poNumber}</span></div>
                        )}
                    </div>
                </div>

                {/* Billed From / Shipped To */}
                <div className="flex border-b-[1.5px] border-black">
                    <div className="flex-1 border-r-[1.5px] border-black px-4 py-3">
                        <div className="font-bold mb-1.5 text-[14px]">Billed from (Supplier) :</div>
                        <div className="font-semibold text-[14px]">
                            {selectedSupplier?.displayName || selectedSupplier?.legalName || (selectedSupplier as any)?.supplierName || "N/A"}
                        </div>
                        <div className="font-semibold text-[13px] mt-0.5">
                            {form.billingAddressLine1}<br />
                            {form.billingCity}, {form.billingState} - {form.billingPincode}
                        </div>
                        {selectedSupplier?.gstin && (
                            <div className="mt-1.5 text-[13px]">GSTIN / UIN : {selectedSupplier.gstin}</div>
                        )}
                        {extractPhoneText((selectedSupplier as any)?.phone || selectedSupplier?.mobile) && (
                            <div className="mt-1 font-semibold text-[13px]">Phone: {extractPhoneText((selectedSupplier as any)?.phone || selectedSupplier?.mobile)}</div>
                        )}
                    </div>
                    <div className="flex-1 px-4 py-3">
                        <div className="font-bold mb-1.5 text-[14px]">Shipped to (Store) :</div>
                        <div className="font-semibold text-[14px]">
                            {selectedStore?.storeName || "N/A"}
                        </div>
                        <div className="font-semibold text-[13px] mt-0.5">
                            {form.shippingAddressLine1 || form.billingAddressLine1}<br />
                            {form.shippingCity || form.billingCity}, {form.shippingState || form.billingState} - {form.shippingPincode || form.billingPincode}
                        </div>
                    </div>
                </div>

                {/* Items Table */}
                <table className="w-full border-collapse text-[13.5px]">
                    <thead>
                        <tr>
                            <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-left" style={{ width: "35px" }}>S.N.</th>
                            <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-left">Description of Goods</th>
                            <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-right" style={{ width: "55px" }}>Qty.</th>
                            <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-left" style={{ width: "45px" }}>Unit</th>
                            <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-right" style={{ width: "60px" }}>Price</th>
                            {hasTax && (isInterState ? (
                                <>
                                    <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-left" style={{ width: "50px" }}>IGST Rate</th>
                                    <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-right" style={{ width: "65px" }}>IGST Amt</th>
                                </>
                            ) : (
                                <>
                                    <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-left" style={{ width: "50px" }}>CGST Rate</th>
                                    <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-right" style={{ width: "65px" }}>CGST Amt</th>
                                    <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-left" style={{ width: "50px" }}>SGST Rate</th>
                                    <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-right" style={{ width: "65px" }}>SGST Amt</th>
                                </>
                            ))}
                            <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-right" style={{ width: "70px" }}>Amount(Rs.)</th>
                        </tr>
                    </thead>
                    <tbody>
                        {itemsMapped.map((item, idx) => (
                            <tr key={idx}>
                                <td className="border border-black px-2 py-1 align-middle text-center">{idx + 1}.</td>
                                <td className="border border-black px-2 py-1 align-middle text-left">{item.description}</td>
                                <td className="border border-black px-2 py-1 align-middle text-right">{item.qty}</td>
                                <td className="border border-black px-2 py-1 align-middle text-center">{item.unit}</td>
                                <td className="border border-black px-2 py-1 align-middle text-right">{item.rate.toFixed(2)}</td>
                                {hasTax && (isInterState ? (
                                    <>
                                        <td className="border border-black px-2 py-1 align-middle text-center">{item.igstRate}%</td>
                                        <td className="border border-black px-2 py-1 align-middle text-right">{item.igstAmount.toFixed(2)}</td>
                                    </>
                                ) : (
                                    <>
                                        <td className="border border-black px-2 py-1 align-middle text-center">{item.cgstRate}%</td>
                                        <td className="border border-black px-2 py-1 align-middle text-right">{item.cgstAmount.toFixed(2)}</td>
                                        <td className="border border-black px-2 py-1 align-middle text-center">{item.sgstRate}%</td>
                                        <td className="border border-black px-2 py-1 align-middle text-right">{item.sgstAmount.toFixed(2)}</td>
                                    </>
                                ))}
                                <td className="border border-black px-2 py-1 align-middle text-right">{item.amount.toFixed(2)}</td>
                            </tr>
                        ))}
                    </tbody>
                    <tfoot>
                        <tr>
                            <td colSpan={!hasTax ? 5 : isInterState ? 7 : 9} className="border border-black px-2 py-1 text-right font-bold">
                                Total
                            </td>
                            <td className="border border-black px-2 py-1 text-right font-bold font-mono">
                                ₹{totalTaxable.toFixed(2)}
                            </td>
                        </tr>
                        {hasTax && (
                            <tr>
                                <td colSpan={isInterState ? 7 : 9} className="border border-black px-2 py-1 text-right text-[13px]">
                                    TAX
                                </td>
                                <td className="border border-black px-2 py-1 text-right text-[13px]">
                                    + {(totalCgst + totalSgst + totalIgst).toFixed(2)}
                                </td>
                            </tr>
                        )}
                        {sundryList.map((cr, idx) => (
                            <tr key={idx}>
                                <td colSpan={!hasTax ? 5 : isInterState ? 7 : 9} className="border border-black px-2 py-1 text-right text-[13px]">
                                    {cr.label}
                                </td>
                                <td className="border border-black px-2 py-1 text-right text-[13px]">
                                    {cr.sign === 1 ? "+" : "-"} {cr.amount.toFixed(2)}
                                </td>
                            </tr>
                        ))}
                        <tr>
                            <td colSpan={!hasTax ? 5 : isInterState ? 7 : 9} className="border border-black px-2 py-1 text-right font-bold">
                                Grand Total
                            </td>
                            <td className="border border-black px-2 py-1 text-right font-bold font-mono">
                                ₹{displayGrandTotal.toFixed(2)}
                            </td>
                        </tr>
                    </tfoot>
                </table>

                {/* Tax Summary — only shown when tax exists */}
                {hasTax && gstRateBreakdown.length > 0 && (
                    <table className="w-full border-collapse text-[13.5px] mt-1">
                        <thead>
                            <tr>
                                <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-left" style={{ width: "60px" }}>Tax Rate</th>
                                <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-right">Taxable Amt.</th>
                                {isInterState ? (
                                    <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-right">IGST Amt.</th>
                                ) : (
                                    <>
                                        <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-right">CGST Amt.</th>
                                        <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-right">SGST Amt.</th>
                                    </>
                                )}
                                <th className="border border-black px-2 py-1 font-bold bg-[#f7f7f7] text-right">Total Tax</th>
                            </tr>
                        </thead>
                        <tbody>
                            {gstRateBreakdown.map((row, i) => (
                                <tr key={i}>
                                    <td className="border border-black px-2 py-1 align-middle text-center">{row.gstRate}%</td>
                                    <td className="border border-black px-2 py-1 align-middle text-right">{(itemsMapped.filter(it => (isInterState ? it.igstRate : it.cgstRate * 2) === row.gstRate).reduce((s, it) => s + it.amount, 0)).toFixed(2)}</td>
                                    {isInterState ? (
                                        <td className="border border-black px-2 py-1 align-middle text-right">{row.igstAmount.toFixed(2)}</td>
                                    ) : (
                                        <>
                                            <td className="border border-black px-2 py-1 align-middle text-right">{row.cgstAmount.toFixed(2)}</td>
                                            <td className="border border-black px-2 py-1 align-middle text-right">{row.sgstAmount.toFixed(2)}</td>
                                        </>
                                    )}
                                    <td className="border border-black px-2 py-1 align-middle text-right">{(row.cgstAmount + row.sgstAmount + row.igstAmount).toFixed(2)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}

                {/* Amount in words */}
                <div className="px-4 py-2 border-t-[1.5px] border-black text-[13px] font-semibold">
                    Amount in Words: <span className="font-bold">{numberToWords(displayGrandTotal)}</span>
                </div>

                {/* Remarks & Signatory */}
                <div className="flex border-t-[1.5px] border-black min-h-[90px]">
                    <div className="flex-1 p-3 border-r-[1.5px] border-black text-[12px]">
                        <div className="font-bold mb-1">Remarks:</div>
                        <div className="text-slate-700">{form.remarks || "—"}</div>
                    </div>
                    <div className="w-[260px] p-3 flex flex-col justify-between text-right">
                        <div />
                        <div className="font-bold text-[13px] text-slate-900 border-t border-black pt-1">
                            Authorised Signatory
                        </div>
                    </div>
                </div>
            </div>
        );
    };

    if (loadingPOs) {
        return <CommonLoader text="Loading..." fullScreen={false} />;
    }

    return (
        <div className="w-full">
            <div className="bg-card rounded-2xl shadow-sm border border-line max-w-[1600px] overflow-visible">

                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-line">
                    <h2 className="text-lg font-bold text-ink flex items-start">
                        {isEditMode ? "Purchase Invoice" : "Purchase Invoice"}
                        {form.grnNumber && <span className="text-purple-400 text-sm ml-1 mt-0.5 leading-none">*{form.grnNumber}</span>}
                    </h2>
                    <BackButton text="Back to List" />
                </div>

                <form ref={formRef} onSubmit={handleSubmit} onKeyDown={handleFormKeyDown} noValidate>
                    <div className="px-5 py-3 space-y-3">

                        {/* ── Row 1: Supplier & PO ── */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                            <AutocompleteInput
                                horizontal
                                label="Supplier"
                                name="supplierId"
                                required
                                value={form.supplierId}
                                disabled={isEditMode || isPOSelected}
                                error={errors.supplierId}
                                options={supplierAutocompleteOptions}
                                placeholder="Type to search supplier..."
                                onChange={(val) => {
                                    setForm((prev) => ({ ...prev, supplierId: val }));
                                    if (errors.supplierId) setErrors((prev) => ({ ...prev, supplierId: "" }));
                                }}
                            />
                            <AutocompleteInput
                                horizontal
                                label="Purchase Order"
                                name="poId"
                                value={form.poId}
                                disabled={isEditMode}
                                options={poAutocompleteOptions}
                                placeholder="Type to search order..."
                                onChange={(val) => {
                                    handleChange({ target: { name: "poId", value: val, type: "text" } } as any);
                                }}
                            />
                        </div>

                        {/* ── Row 2: Invoice No, GRN Date, Store ── */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-1">
                            <TextInput label="Invoice No." name="invoiceNo" value={form.invoiceNo} onChange={handleChange} placeholder="Supplier invoice" error={errors.invoiceNo} horizontal />
                            <DatePickerCalendar
                                label="GRN Date"
                                name="grnDate"
                                value={form.grnDate}
                                onChange={(e) => setForm(p => ({ ...p, grnDate: e.target.value }))}
                                onKeyDown={(e) => {
                                    if ((e.key === "Enter" || e.key === "ArrowDown") && isPOSelected) {
                                        setTimeout(() => {
                                            const target = itemsTableRef.current?.querySelector<HTMLElement>(
                                                '[data-r="0"] input:not([disabled]), [data-r="0"] [data-nav]:not([disabled]), [data-r="0"][data-c="0"]'
                                            );
                                            if (target) {
                                                target.focus();
                                                if (target instanceof HTMLInputElement) {
                                                    try { target.select(); } catch {}
                                                }
                                            }
                                        }, 0);
                                    }
                                }}
                                error={errors.grnDate}
                                horizontal
                            />
                            <div className="lg:col-span-2">
                                <AutocompleteInput
                                    horizontal
                                    allowClear
                                    label="Store"
                                    name="storeId"
                                    required
                                    value={form.storeId}
                                    disabled={isPOSelected}
                                    error={errors.storeId}
                                    options={storeOptions}
                                    placeholder="Type to search store..."
                                    onChange={(val) => {
                                        handleChange({ target: { name: "storeId", value: val, type: "text" } } as any);
                                    }}
                                />
                            </div>
                        </div>

                        {/* ── Addresses (compact read-only cards) ── */}
                        {(form.billingAddressLine1 || form.billingCity) && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="p-2 border border-line-soft rounded-lg bg-card">
                                    <span className="text-[10px] font-bold text-ink uppercase tracking-wide">Billing Address</span>
                                    <p className="text-xs text-ink-subtle mt-1">
                                        {[form.billingAddressLine1, form.billingCity, form.billingState, form.billingCountry, form.billingPincode].filter(Boolean).join(", ") || "No address configured"}
                                    </p>
                                </div>
                                <div className="p-2 border border-line-soft rounded-lg bg-card">
                                    <span className="text-[10px] font-bold text-ink uppercase tracking-wide">Shipping Address</span>
                                    <p className="text-xs text-ink-subtle mt-1">
                                        {[form.shippingAddressLine1, form.shippingCity, form.shippingState, form.shippingCountry, form.shippingPincode].filter(Boolean).join(", ") || "Same as billing"}
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* ── Receipt Details ── */}
                        {/* <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-1">
                            <DatePickerCalendar label="Receive Date" name="receiveDate" value={form.receiveDate} onChange={(e) => setForm(p => ({ ...p, receiveDate: e.target.value }))} horizontal />
                            <DatePickerCalendar label="Bill Due Date" name="billDueDate" value={form.billDueDate} onChange={(e) => setForm(p => ({ ...p, billDueDate: e.target.value }))} horizontal />
                            <TextInput label="Transporter" name="transport" value={form.transport} onChange={handleChange} placeholder="Optional" horizontal />
                            <TextInput label="E-Way Bill" name="eWayBill" value={form.eWayBill} onChange={handleChange} placeholder="Optional" horizontal />
                        </div> */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-1">
                            <FileUpload label={form.invoiceImage ? `Invoice: ${(form.invoiceImage as File).name}` : "Upload Invoice"} name="invoiceImage" onChange={handleFileChange} />
                        </div>

                        {/* ── Invoice Items (65%) + Bill Sundry (35%) ── */}
                        <div className="flex gap-3">
                            <div ref={itemsTableRef} className="w-[65%]">
                                <div className="flex justify-between items-center mb-1">
                                    <span className="text-sm font-semibold text-ink">Invoice Items</span>
                                </div>
                                <BusyItemsTable
                                    columns={orderItemColumns}
                                    rows={items}
                                    onChange={setItems}
                                    emptyRow={emptyItem()}
                                    onAdd={addItem}
                                    onRemove={removeItem}
                                    isRowEmpty={(row) => !row.productId}
                                    isRowDeletable={() => items.length > 1}
                                    editable={true}
                                    visibleRows={10}
                                    showTotals={[
                                        { colKey: "netAmount", value: `₹${(subtotal + totalTax).toFixed(2)}` },
                                    ]}
                                    getFieldBeforeTable={() => {
                                        const storeEl = formRef.current?.querySelector('input[name="storeId"]') as HTMLElement | null;
                                        if (storeEl && !storeEl.hasAttribute("disabled") && !(storeEl as HTMLInputElement).disabled) return storeEl;
                                        const grnDateEl = formRef.current?.querySelector('input[name="grnDate"]') as HTMLElement | null;
                                        if (grnDateEl && !grnDateEl.hasAttribute("disabled") && !(grnDateEl as HTMLInputElement).disabled) return grnDateEl;
                                        const invNoEl = formRef.current?.querySelector('input[name="invoiceNo"]') as HTMLElement | null;
                                        if (invNoEl && !invNoEl.hasAttribute("disabled") && !(invNoEl as HTMLInputElement).disabled) return invNoEl;
                                        const poEl = formRef.current?.querySelector('input[name="poId"]') as HTMLElement | null;
                                        if (poEl && !poEl.hasAttribute("disabled") && !(poEl as HTMLInputElement).disabled) return poEl;
                                        return formRef.current?.querySelector('input[name="supplierId"]') as HTMLElement | null;
                                    }}
                                    getFieldAfterTable={() => {
                                        const remarks = formRef.current?.querySelector('textarea[name="remarks"]') as HTMLElement | null;
                                        if (remarks && !remarks.hasAttribute("disabled") && !(remarks as HTMLTextAreaElement).disabled) return remarks;
                                        return formRef.current?.querySelector('button[type="submit"]') as HTMLElement | null;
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
                                    onChange={setSundryRows}
                                    emptyRow={sundryEmptyRow}
                                    editable={true}
                                    visibleRows={5}
                                    showTotals={[
                                        {
                                            colKey: "amount",
                                            value: sundryTotal !== 0 ? `${sundryTotal > 0 ? "+" : "-"} ₹${Math.abs(sundryTotal).toFixed(2)}` : "0.00",
                                        },
                                    ]}
                                    getFieldBeforeTable={() => {
                                        const storeEl = formRef.current?.querySelector('input[name="storeId"]') as HTMLElement | null;
                                        if (storeEl && !storeEl.hasAttribute("disabled") && !(storeEl as HTMLInputElement).disabled) return storeEl;
                                        const grnDateEl = formRef.current?.querySelector('input[name="grnDate"]') as HTMLElement | null;
                                        if (grnDateEl && !grnDateEl.hasAttribute("disabled") && !(grnDateEl as HTMLInputElement).disabled) return grnDateEl;
                                        return formRef.current?.querySelector('input[name="supplierId"]') as HTMLElement | null;
                                    }}
                                    getFieldAfterTable={() => {
                                        const remarks = formRef.current?.querySelector('textarea[name="remarks"]') as HTMLElement | null;
                                        if (remarks && !remarks.hasAttribute("disabled") && !(remarks as HTMLTextAreaElement).disabled) return remarks;
                                        return formRef.current?.querySelector('button[type="submit"]') as HTMLElement | null;
                                    }}
                                    onNavigateLeft={(row) => {
                                        const it = itemsTableRef.current;
                                        if (!it) return false;
                                        const targetRow = Math.min(row, Math.max(0, items.length - 1));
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
                                <div className="flex justify-end mt-2 px-2 py-2 border border-line rounded-md bg-card-2">
                                    <div className="text-right">
                                        <span className="text-base font-bold text-blue-600">
                                            ₹{(grandTotal + sundryTotal).toFixed(2)}
                                        </span>
                                    </div>
                                </div>

                                {/* Supplier Balance Summary */}
                                {supplierLiveBalance && (() => {
                                    const currentBal = supplierLiveBalance.amount;
                                    const isDr = supplierLiveBalance.type === "Dr";
                                    // Full invoice total (items + sundry)
                                    const invoiceAmt = (grandTotal + sundryTotal) || 0;

                                    // In supplier accounts (payable): Cr is positive (we owe), Dr is negative (advance paid)
                                    const currentSignedBal = (isDr ? -1 : 1) * currentBal;
                                    const originalAmt = isEditMode ? originalInvoiceAmount : 0;
                                    const openSignedBal = currentSignedBal - originalAmt;

                                    const openAbs = Math.abs(openSignedBal);
                                    const openType = openSignedBal > 0 ? "Cr" : openSignedBal < 0 ? "Dr" : (isDr ? "Dr" : "Cr");

                                    // Adding a purchase invoice increases what we owe (+Cr)
                                    const closingSignedBal = openSignedBal + invoiceAmt;
                                    const closingAbs = Math.abs(closingSignedBal);
                                    const closingType = closingSignedBal > 0 ? "Cr" : closingSignedBal < 0 ? "Dr" : "";

                                    return (
                                        <div className="mt-3 border border-line-soft rounded-lg overflow-hidden text-xs">
                                            <div className="flex justify-between px-3 py-2 border-b border-line-soft bg-card-2">
                                                <span className="font-semibold text-ink-muted">Opening Balance</span>
                                                <span className={`font-bold ${openType === "Dr" ? "text-rose-500" : "text-emerald-500"}`}>
                                                    ₹{openAbs.toLocaleString("en-IN", { minimumFractionDigits: 2 })} {openType}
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
                            <TextArea label="Narration" name="remarks" value={form.remarks} placeholder="Optional notes..." rows={2} onChange={(e) => setForm(p => ({ ...p, remarks: e.target.value }))} />
                        </div>
                    </div>

                    {/* Footer */}
                    <div className="flex justify-end gap-3 px-5 py-3 border-t border-line">
                        <CustomButton
                            text="Print"
                            icon={FaPrint}
                            variant="secondary"
                            type="button"
                            onClick={handleOpenPrintPreview}
                        />
                        {!isEditMode && (
                            <CustomButton text="Clear Form" type="button" variant="secondary" icon={FaUndo} onClick={handleF8} />
                        )}
                        <CustomButton text="Cancel" type="button" variant="secondary" onClick={() => triggerSafeBack()} />
                        <CustomButton text={saving ? "Saving..." : (isEditMode ? "Update Invoice" : "Confirm Invoice")} icon={FaSave} type="submit" disabled={saving} variant="primary" />
                    </div>
                </form>
            </div>

            {/* Purchase Invoice Print Preview Modal */}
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
                            #print-only-grn-section-create,
                            #print-only-grn-section-create * {
                                visibility: visible !important;
                                -webkit-print-color-adjust: exact;
                                print-color-adjust: exact;
                                color: #000 !important;
                                border-color: #000 !important;
                            }
                            #print-only-grn-section-create {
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
                                        Purchase Invoice Preview {form.grnNumber ? `#${form.grnNumber}` : ""}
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
                                    {renderPurchaseInvoiceCard("printable-grn-preview-card")}
                                </div>

                                {/* Footer */}
                                <div className="px-6 py-4 border-t border-line-soft bg-card-2 flex items-center justify-end gap-2">
                                    <CustomButton
                                        data-grn-print-btn="true"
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

            {/* Print-Only GRN Section */}
            <div id="print-only-grn-section-create" className="hidden print:block">
                {renderPurchaseInvoiceCard("printable-grn-print-card")}
            </div>
        </div>
    );
};

export default InvoiceDetailPage;