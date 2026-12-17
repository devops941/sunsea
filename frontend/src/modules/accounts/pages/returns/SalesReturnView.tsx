import { formatDate } from "../../../../utils/dateUtils";
import React, { useEffect, useState, useMemo, useCallback } from "react";
import { FaArrowLeft, FaPrint, FaDownload, FaCircleNotch, FaCopy } from "react-icons/fa";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import { toast } from "react-toastify";
import { useSelector, useDispatch } from "react-redux";
import { returnService, type SalesReturn } from "../../../../services/returnService";
import { useSocketSync } from "../../../../hooks/useSocketSync";
import SearchInput from "../../../../components/ui/SearchInput/SearchInput";
import CustomButton from "../../../../components/ui/Button/Button";
import { fetchCompany } from "../../../../features/company/companySlice";
import { copySavedSalesReturnToStockJournal } from "../../../../utils/stockJournalClipboard";
import { triggerSafeBack } from "../../../../providers/NavigationHistoryProvider";

// ─── Formatting helpers ─────────────────────────────────────────────────────
const formatMoney = (val: number | null | undefined) => {
    const n = Number(val ?? 0);
    return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const formatAddr = (addr: any) => {
    if (!addr) return "";
    const parts = [
        addr.addressLine1 || addr.line1 || "",
        addr.addressLine2 || addr.line2 || "",
        addr.city || "",
        addr.state || "",
        addr.pincode || "",
    ].filter(Boolean);
    return parts.join(", ");
};

const getCustomerAddress = (cust: any) => {
    if (!cust) return null;
    if (Array.isArray(cust.addresses) && cust.addresses.length > 0) {
        const entry = cust.addresses.find((a: any) => a.is_default) || cust.addresses[0];
        const addr = entry?.address;
        if (addr && typeof addr === "object") return addr;
    }
    return null;
};

const getMobileFromCustomer = (cust: any) => {
    if (!cust) return "";
    const m = cust.mobile;
    if (Array.isArray(m) && m.length > 0) return m[0].number || m[0].value || "";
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

// ─── Component ──────────────────────────────────────────────────────────────
const SalesReturnView: React.FC = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const dispatch = useDispatch<any>();
    const { id: idParam } = useParams<{ id: string }>();

    const [salesReturn, setSalesReturn] = useState<SalesReturn | null>((location.state as any) || null);
    const [loading, setLoading] = useState(!location.state);
    const [returnsList, setReturnsList] = useState<SalesReturn[]>([]);
    const [loadingList, setLoadingList] = useState(true);
    const [searchTerm, setSearchTerm] = useState("");

    const { data: company } = useSelector((state: any) => state.company);

    useEffect(() => {
        dispatch(fetchCompany());
    }, [dispatch]);

    const fetchList = useCallback(async () => {
        try {
            const list = await returnService.fetchSalesReturns();
            setReturnsList(list || []);
        } catch {
            console.error("Failed to load returns list");
        } finally {
            setLoadingList(false);
        }
    }, []);

    useEffect(() => {
        fetchList();
    }, [fetchList]);

    const loadDetail = useCallback(async (idToLoad: string) => {
        if (!idToLoad) return;
        setLoading(true);
        try {
            const data = await returnService.fetchSalesReturnById(idToLoad);
            setSalesReturn(data);
        } catch (error: any) {
            const status = error?.response?.status;
            if (status === 404) {
                toast.error("Sales return not found");
                navigate("/sales-returns");
            } else {
                toast.error("Failed to load sales return details");
            }
        } finally {
            setLoading(false);
        }
    }, [navigate]);

    useEffect(() => {
        const id = idParam || (location.state as any)?.id;
        if (!id) return;
        loadDetail(id.toString());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [idParam]);

    useEffect(() => {
        const id = idParam || (location.state as any)?.id;
        if (!id && !loadingList && returnsList.length > 0) {
            navigate(`/sales-returns/details/${returnsList[0].id}`);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [returnsList, loadingList]);

    const filteredReturns = useMemo(() => {
        const term = searchTerm.toLowerCase();
        return returnsList.filter((r) => {
            const retNo = r.returnNo?.toLowerCase() ?? "";
            const custName = (r.customer?.firmName || "").toLowerCase();
            return retNo.includes(term) || custName.includes(term);
        });
    }, [returnsList, searchTerm]);

    // Keyboard shortcuts
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement;
            const inField = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
            if (e.key === "Escape") {
                if (document.querySelector("[data-select-portal], [data-dropdown-open='true'], [role='dialog']:not([aria-hidden='true'])")) return;
                e.preventDefault();
                e.stopPropagation();
                triggerSafeBack();
                return;
            }
            if (e.key === "F10") { e.preventDefault(); window.print(); return; }
            if (!inField && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                if (filteredReturns.length === 0) return;
                const currentIdx = filteredReturns.findIndex((r) => String(r.id) === String(idParam || salesReturn?.id));
                if (e.key === "ArrowDown") {
                    const nextIdx = Math.min((currentIdx >= 0 ? currentIdx : -1) + 1, filteredReturns.length - 1);
                    if (nextIdx !== currentIdx && filteredReturns[nextIdx]) {
                        e.preventDefault();
                        navigate(`/sales-returns/details/${filteredReturns[nextIdx].id}`, { replace: true });
                    }
                } else {
                    const prevIdx = Math.max((currentIdx >= 0 ? currentIdx : 1) - 1, 0);
                    if (prevIdx !== currentIdx && filteredReturns[prevIdx]) {
                        e.preventDefault();
                        navigate(`/sales-returns/details/${filteredReturns[prevIdx].id}`, { replace: true });
                    }
                }
            }
        };
        window.addEventListener("keydown", handleKeyDown, { capture: true });
        return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
    }, [filteredReturns, idParam, salesReturn, navigate]);

    const handleSocketUpdate = useCallback(() => {
        fetchList();
        if (idParam) loadDetail(idParam);
    }, [fetchList, idParam, loadDetail]);

    useSocketSync("salesReturn", undefined, handleSocketUpdate);

    // ─── Credit Note computed values ────────────────────────────────────────
    const items = salesReturn?.items || [];
    const totalQty = items.reduce((s, i) => s + Number(i.quantity || 0), 0);
    const totalWeight = items.reduce((s, i) => s + Number(i.weight || 0), 0);
    const subTotal = items.reduce((s, i) => s + Number((i as any).lineTotal || Number(i.quantity) * Number(i.unitPrice)), 0);
    const grandTotal = Number(salesReturn?.grandTotal ?? 0);
    const amountInWords = numberToWords(grandTotal);

    const sundryRows: any[] = Array.isArray((salesReturn as any)?.billSundry) ? (salesReturn as any).billSundry : [];
    const sundryRowsFiltered = sundryRows.filter((r) => r.type && Number(r.amount) > 0);

    const retDate = salesReturn?.returnDate ? new Date(salesReturn.returnDate) : new Date();
    const fy = retDate.getMonth() >= 3
        ? `${retDate.getFullYear()}-${String(retDate.getFullYear() + 1).slice(2)}`
        : `${retDate.getFullYear() - 1}-${String(retDate.getFullYear()).slice(2)}`;

    const custAddr = getCustomerAddress(salesReturn?.customer);
    const custMobile = getMobileFromCustomer(salesReturn?.customer);
    const custGstin = (salesReturn?.customer as any)?.gstin || "";

    // ─── PDF download ───────────────────────────────────────────────────────
    const handleDownloadPdf = async () => {
        try {
            const html2canvas = (await import("html2canvas-pro")).default;
            const { jsPDF } = await import("jspdf");
            const element = document.getElementById("printable-credit-note");
            if (!element) return;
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
            pdf.save(`CreditNote-${salesReturn?.returnNo || "return"}.pdf`);
        } catch (err) {
            console.error(err);
            toast.error("Failed to generate PDF");
        }
    };

    return (
        <div className="flex bg-page overflow-hidden h-[calc(100vh-115px)] print:block print:h-auto print:overflow-visible print:bg-white">

            {/* ── Left Sidebar ── */}
            <div className="hidden md:flex w-72 md:w-80 flex-shrink-0 bg-card border-r border-line flex-col h-full no-print">
                <div className="p-4 border-b border-line flex flex-col gap-3">
                    <button
                        onClick={() => triggerSafeBack()}
                        className="flex items-center gap-2 text-ink hover:text-primary font-bold text-lg transition-colors"
                    >
                        <FaArrowLeft className="text-sm" /> Sales Returns
                    </button>
                    <SearchInput
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Search return no or customer..."
                        fullWidthOnMobileOnly={false}
                    />
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-line-soft">
                    {loadingList ? (
                        <div className="flex items-center justify-center py-8">
                            <FaCircleNotch className="animate-spin text-ink-subtle text-xl" />
                        </div>
                    ) : filteredReturns.map((r) => {
                        const isSelected = String(r.id) === String(idParam || salesReturn?.id);
                        return (
                            <div
                                key={r.id}
                                onClick={() => navigate(`/sales-returns/details/${r.id}`, { replace: true })}
                                className={`p-4 cursor-pointer hover:bg-card-2 transition-colors ${isSelected ? "bg-primary/10 border-l-4 border-primary" : ""}`}
                            >
                                <div className="flex justify-between items-start mb-1">
                                    <span className="font-bold text-ink">{r.returnNo}</span>
                                    <span className={`px-2 py-0.5 rounded text-xs font-semibold ${r.status?.toUpperCase() === "COMPLETED"
                                        ? "bg-green-100 text-green-800"
                                        : "bg-yellow-100 text-yellow-800"
                                    }`}>
                                        {r.status || "Approved"}
                                    </span>
                                </div>
                                <div className="text-sm text-ink-muted mb-2">
                                    {r.customer?.firmName || "N/A"}
                                </div>
                                <div className="flex justify-between items-center text-xs text-ink-subtle">
                                    <span>{formatDate(r.returnDate)}</span>
                                    <span className="font-bold text-ink">₹{formatMoney(r.grandTotal)}</span>
                                </div>
                            </div>
                        );
                    })}
                    {!loadingList && filteredReturns.length === 0 && (
                        <div className="p-8 text-center text-ink-muted text-sm">No returns found.</div>
                    )}
                </div>
            </div>

            {/* ── Right Content ── */}
            <div className="flex-1 overflow-y-auto p-6 lg:p-8 print:overflow-visible print:h-auto print:p-0 print:block">
                {loading || !salesReturn ? (
                    <div className="flex flex-col items-center justify-center h-full min-h-[400px]">
                        <FaCircleNotch className="animate-spin text-primary text-4xl mb-4" />
                        <p className="text-ink-muted font-medium">Loading credit note details...</p>
                    </div>
                ) : (
                    <div className="max-w-4xl mx-auto">
                        {/* Action buttons */}
                        <div className="flex items-center justify-between gap-4 mb-6 no-print">
                            <h2 className="text-xl font-bold text-ink m-0">
                                Credit Note #{salesReturn.returnNo}
                            </h2>
                            <div className="flex items-center gap-3">
                                <CustomButton
                                    text="Copy for Stock Journal"
                                    icon={FaCopy}
                                    variant="secondary"
                                    onClick={() => {
                                        const count = copySavedSalesReturnToStockJournal(salesReturn as any);
                                        if (count === 0) {
                                            toast.warning("No valid items found in this Sales Return to copy.");
                                            return;
                                        }
                                        toast.success(`Copied ${count} item(s) from ${salesReturn.returnNo} — paste in Stock Journal!`);
                                    }}
                                />
                                <CustomButton text="Print (F10)" icon={FaPrint} variant="primary" onClick={() => window.print()} />
                                <CustomButton text="Download PDF" icon={FaDownload} variant="secondary" onClick={handleDownloadPdf} />
                            </div>
                        </div>

                        {/* Print styles */}
                        <style>{`
                            #printable-credit-note,
                            #printable-credit-note * {
                                color: #000 !important;
                                border-color: #000 !important;
                            }
                            #printable-credit-note { background: #fff !important; }
                            @media print {
                                @page { size: A4 portrait; margin: 10mm; }
                                html, body {
                                    background: #fff !important;
                                    height: auto;
                                    overflow: visible !important;
                                    margin: 0 !important;
                                    padding: 0 !important;
                                }
                                body * { visibility: hidden !important; }
                                #printable-credit-note,
                                #printable-credit-note * {
                                    visibility: visible !important;
                                    -webkit-print-color-adjust: exact;
                                    print-color-adjust: exact;
                                }
                                #printable-credit-note {
                                    position: absolute;
                                    left: 0; top: 0;
                                    width: 100%;
                                    box-shadow: none !important;
                                    margin: 0 !important;
                                    padding: 4mm !important;
                                    font-size: 12px !important;
                                    border-width: 1.5px !important;
                                }
                                #printable-credit-note table {
                                    font-size: 11px !important;
                                }
                                #printable-credit-note td,
                                #printable-credit-note th {
                                    padding: 2px 4px !important;
                                }
                                .no-print { display: none !important; visibility: hidden !important; }
                            }
                        `}</style>

                        {/* Credit Note Card */}
                        <div
                            id="printable-credit-note"
                            className="font-[Arial,sans-serif] border-[2px] border-black w-full flex flex-col box-border text-[13px] shadow-lg bg-white"
                        >
                            {/* Header */}
                            <div className="text-center border-b-[2px] border-black pb-2 pt-3 px-4">
                                <div className="text-[11px] italic text-gray-500">Credit Note</div>
                                <div className="relative flex items-center justify-center mt-1">
                                    <div className="text-[22px] font-bold tracking-[2px]">ESTIMATE</div>
                                    <div className="absolute right-0 text-[18px] font-bold">{fy}</div>
                                </div>
                            </div>

                            {/* Party + Credit Note fields */}
                            <div className="flex border-b border-black">
                                <div className="flex-[1.2] border-r border-black p-3">
                                    <div className="font-bold text-[11px] mb-1 uppercase tracking-wide">Party Details :</div>
                                    <div className="font-bold text-[13px]">{salesReturn.customer?.firmName || "—"}</div>
                                    {custAddr && <div className="text-[11px] mt-1">{formatAddr(custAddr)}</div>}
                                    {custMobile && <div className="text-[11px] mt-0.5">Mobile: {custMobile}</div>}
                                    {custGstin && <div className="text-[11px] mt-0.5">GSTIN: {custGstin}</div>}
                                </div>
                                <div className="flex-1 p-3">
                                    <table className="w-full text-[12px]">
                                        <tbody>
                                            <CrRow label="Cr. Note No." value={salesReturn.returnNo || "—"} />
                                            <CrRow label="Cr. Note Date" value={formatDate(salesReturn.returnDate)} />
                                            <CrRow label="Org. Inv. No." value={(salesReturn as any).orgInvNo || (salesReturn as any).salesInvoice?.invoiceNo || ""} />
                                            <CrRow label="Org. Inv. Date" value={(salesReturn as any).orgInvDate ? formatDate((salesReturn as any).orgInvDate) : ""} />
                                            <CrRow label="GR/RR No." value={(salesReturn as any).grRrNo || ""} />
                                            <CrRow label="Transport" value={(salesReturn as any).transport || ""} />
                                            <CrRow label="Vehicle No." value={(salesReturn as any).vehicleNo || ""} />
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            {/* Items Table */}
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
                                    {items.map((item, idx) => {
                                        const qty = Number(item.quantity || 0);
                                        const price = Number(item.unitPrice || 0);
                                        const amount = Number((item as any).lineTotal || qty * price);
                                        const unit = (item.product as any)?.uom?.uomName || item.uom || "Pcs.";
                                        const name = item.product?.productName || item.description || `Item #${idx + 1}`;
                                        return (
                                            <tr key={(item as any).id || idx} style={{ height: "28px" }}>
                                                <td className="border border-black px-2 py-1 text-center">{idx + 1}.</td>
                                                <td className="border border-black px-2 py-1">{name}</td>
                                                <td className="border border-black px-2 py-1 text-center whitespace-nowrap">{qty}</td>
                                                <td className="border border-black px-2 py-1 text-center whitespace-nowrap">{unit}</td>
                                                <td className="border border-black px-2 py-1 text-right whitespace-nowrap">{formatMoney(price)}</td>
                                                <td className="border border-black px-2 py-1 text-right whitespace-nowrap">{formatMoney(amount)}</td>
                                            </tr>
                                        );
                                    })}
                                    {Array.from({ length: Math.max(0, 10 - items.length) }).map((_, idx) => (
                                        <tr key={`empty-${idx}`} style={{ height: "26px" }}>
                                            <td className="border border-black"></td>
                                            <td className="border border-black"></td>
                                            <td className="border border-black"></td>
                                            <td className="border border-black"></td>
                                            <td className="border border-black"></td>
                                            <td className="border border-black"></td>
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr className="font-bold">
                                        <td colSpan={2} className="border border-black px-2 py-1 text-right">Total</td>
                                        <td className="border border-black px-2 py-1 text-center whitespace-nowrap">{totalQty} Uts</td>
                                        <td className="border border-black px-2 py-1 text-center whitespace-nowrap">{totalWeight.toFixed(2)} KG</td>
                                        <td className="border border-black px-2 py-1"></td>
                                        <td className="border border-black px-2 py-1 text-right whitespace-nowrap">{formatMoney(subTotal)}</td>
                                    </tr>
                                    {sundryRowsFiltered.map((r: any, idx: number) => {
                                        const isNeg = r.type?.includes("MINUS");
                                        const label = r.type.replace(/_/g, " ").replace(/\b(MINUS|PLUS)\b/gi, "").trim()
                                            .replace(/\b\w/g, (c: string) => c.toUpperCase());
                                        const rateStr = r.rate ? `@${r.rate}%` : "";
                                        return (
                                            <tr key={idx}>
                                                <td colSpan={3} className="border border-black px-2 py-1 text-right text-[12px]">
                                                    Less &nbsp;:&nbsp; {label} {isNeg ? "(-)" : "(+)"}
                                                </td>
                                                <td className="border border-black px-2 py-1 text-center text-[12px] whitespace-nowrap">{rateStr}</td>
                                                <td colSpan={2} className="border border-black px-2 py-1 text-right text-[12px] whitespace-nowrap">
                                                    {isNeg ? "-" : "+"} {formatMoney(Number(r.amount))}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                    <tr className="font-bold bg-gray-50">
                                        <td colSpan={2} className="border border-black px-2 py-1 text-right text-[13px]">Grand Total</td>
                                        <td className="border border-black px-2 py-1 text-center whitespace-nowrap">{totalQty} Uts</td>
                                        <td className="border border-black px-2 py-1"></td>
                                        <td className="border border-black px-2 py-1"></td>
                                        <td className="border border-black px-2 py-1 text-right whitespace-nowrap text-[14px]">₹ {formatMoney(grandTotal)}</td>
                                    </tr>
                                </tfoot>
                            </table>

                            {/* Amount in Words */}
                            <div className="border-t border-black px-3 py-2 text-[12px]">
                                <span className="font-bold">Rupees </span>{amountInWords}
                            </div>

                            {/* Footer */}
                            <div className="flex border-t border-black">
                                <div className="flex-1 border-r border-black p-3">
                                    <div className="font-bold text-[11px] mb-1">Terms &amp; Conditions</div>
                                    <div className="text-[11px]">E. &amp; O.E.</div>
                                    <div className="mt-8 font-bold text-[11px]">Receiver's Signature :</div>
                                    <div className="mt-8"></div>
                                </div>
                                <div className="flex-1 p-3 flex flex-col justify-between">
                                    <div></div>
                                    <div className="text-right">
                                        <div className="text-[11px]">For <strong>ESTIMATE</strong></div>
                                        <div className="mt-8 font-bold">{fy}</div>
                                        <div className="mt-2 font-bold text-[11px]">Authorised Signatory</div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>

        </div>
    );
};

// ─── Small helpers ──────────────────────────────────────────────────────────
const CrRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
    <tr>
        <td className="font-bold pr-1 py-0.5 whitespace-nowrap" style={{ width: "110px" }}>{label}</td>
        <td className="py-0.5">: {value}</td>
    </tr>
);

export default SalesReturnView;
