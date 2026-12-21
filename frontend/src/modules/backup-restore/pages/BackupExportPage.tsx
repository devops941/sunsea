import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { FaArrowLeft, FaDownload, FaEraser } from "react-icons/fa";
import CustomButton from "../../../components/ui/Button/Button";
import SelectInput from "../../../components/form/SelectInput/SelectInput";
import { useFormKeyboardNav } from "../../../hooks/useFormKeyboardNav";
import { useFormShortcuts } from "../../../hooks/useFormShortcuts";
import backupRestoreService from "../../../services/backupRestoreService";

const EXPORT_MODULES = [
  { value: "LEDGERS", label: "Account Ledgers" },
  { value: "CUSTOMERS", label: "Customers" },
  { value: "SUPPLIERS", label: "Suppliers" },
  { value: "SALES_ORDERS", label: "Sales Orders" },
  { value: "SALES_INVOICES", label: "Sales Invoices" },
  { value: "PURCHASE_ORDERS", label: "Purchase Orders" },
  { value: "VOUCHERS", label: "Accounting Vouchers" },
  { value: "STOCK", label: "Finished Goods Stock" },
  { value: "EMPLOYEES", label: "Employees" },
  { value: "SALES_REPS", label: "Sales Rep Collections & Entries" },
  { value: "TELECALLERS", label: "Telecaller Call Logs & Follow-Ups" },
];

const EXPORT_FORMATS = [
  { value: "xls", label: "Excel (.xls)" },
  { value: "csv", label: "CSV (.csv)" },
  { value: "json", label: "JSON (.json)" },
];

const FY_OPTIONS = [
  { value: "", label: "All Financial Years" },
  { value: "2023-24", label: "2023-24 (Apr 2023 – Mar 2024)" },
  { value: "2024-25", label: "2024-25 (Apr 2024 – Mar 2025)" },
  { value: "2025-26", label: "2025-26 (Apr 2025 – Mar 2026)" },
  { value: "2026-27", label: "2026-27 (Apr 2026 – Mar 2027)" },
  { value: "2027-28", label: "2027-28 (Apr 2027 – Mar 2028)" },
];

const BackupExportPage: React.FC = () => {
  const navigate = useNavigate();
  const formRef = useRef<HTMLFormElement>(null);
  const handleFormKeyDown = useFormKeyboardNav(formRef);

  useFormShortcuts({
    onSave: () => formRef.current?.requestSubmit(),
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (document.querySelector("[data-select-portal], [role='dialog']:not([aria-hidden='true'])")) return;
        e.preventDefault();
        navigate("/backup-restore/backups");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const [exportModule, setExportModule] = useState("LEDGERS");
  const [exportFormat, setExportFormat] = useState<"csv" | "xls" | "json">("xls");
  const [exportFy, setExportFy] = useState("");
  const [exporting, setExporting] = useState(false);

  const handleClear = () => {
    setExportModule("LEDGERS");
    setExportFormat("xls");
    setExportFy("");
  };

  const handleExportReadable = async (e: React.FormEvent) => {
    e.preventDefault();
    setExporting(true);
    try {
      await backupRestoreService.exportReadable({
        module: exportModule,
        format: exportFormat,
        financialYear: exportFy.trim() || undefined,
      });
      toast.success("Readable export downloaded.");
    } catch (err: any) {
      let msg = err?.response?.data?.message || "Export failed";
      if (err?.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await err.response.data.text());
          if (parsed?.message) msg = parsed.message;
        } catch { /* ignore */ }
      }
      toast.error(msg);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="max-w-[1400px] xl:mr-auto">
      <div className="bg-card rounded-2xl shadow-sm border border-line overflow-visible">
        <div className="flex items-center justify-between gap-2.5 sm:gap-3 px-3.5 sm:px-5 py-3 sm:py-4 border-b border-line">
          <div className="flex flex-col min-w-0">
            <h3 className="text-xs sm:text-sm min-[992px]:text-base font-bold text-ink truncate">
              Readable Export (Excel / CSV / JSON)
            </h3>
          </div>
          <div className="shrink-0">
            <CustomButton
              text="Back to List"
              icon={FaArrowLeft}
              variant="secondary"
              onClick={() => navigate("/backup-restore/backups")}
              className="whitespace-nowrap shrink-0 text-xs sm:text-sm"
            />
          </div>
        </div>

        <form
          ref={formRef}
          id="backup-export-form"
          onSubmit={handleExportReadable}
          onKeyDown={handleFormKeyDown}
          className="p-3.5 sm:p-5 space-y-4 sm:space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <SelectInput
              label="ERP Module"
              name="exportModule"
              value={exportModule}
              options={EXPORT_MODULES}
              onChange={(e) => setExportModule(e.target.value)}
              noMargin
            />

            <SelectInput
              label="Export Format"
              name="exportFormat"
              value={exportFormat}
              options={EXPORT_FORMATS}
              onChange={(e) => setExportFormat(e.target.value as any)}
              searchable={false}
              noMargin
            />

            <SelectInput
              label="Financial Year Filter (Optional)"
              name="exportFy"
              value={exportFy}
              options={FY_OPTIONS}
              onChange={(e) => setExportFy(e.target.value)}
              searchable={false}
              noMargin
            />
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-end gap-2.5 px-3.5 sm:px-5 py-3 sm:py-4 border-t border-line">
          <CustomButton
            text="Clear"
            icon={FaEraser}
            variant="secondary"
            type="button"
            onClick={handleClear}
            disabled={exporting}
          />
          <CustomButton
            text={exporting ? "Exporting..." : "Download Readable Export"}
            icon={FaDownload}
            type="submit"
            form="backup-export-form"
            disabled={exporting}
          />
        </div>
      </div>
    </div>
  );
};

export default BackupExportPage;
