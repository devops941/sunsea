import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FaArrowLeft,
  FaCalendarAlt,
  FaEraser,
  FaExclamationTriangle,
  FaEye,
  FaEyeSlash,
  FaLock,
  FaSave,
  FaShieldAlt,
} from "react-icons/fa";
import CustomButton from "../../../components/ui/Button/Button";
import SelectInput from "../../../components/form/SelectInput/SelectInput";
import TextInput from "../../../components/form/TextInput/TextInput";
import CheckboxInput from "../../../components/form/CheckboxInput/CheckboxInput";
import DatePickerCalendar from "../../../components/ui/DatePickerCalendar/DatePickerCalendar";
import { useFormKeyboardNav } from "../../../hooks/useFormKeyboardNav";
import { useFormShortcuts } from "../../../hooks/useFormShortcuts";
import { useAppSelector } from "../../../hooks/reduxHooks";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
} from "../../../services/backupRestoreService";

interface AccountingPeriodRow {
  id: number;
  periodName: string;
  startDate: string;
  endDate: string;
  isClosed: boolean;
}

const FinancialYearCreatePage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAppSelector((state) => state.auth);
  const isSuperAdmin = Boolean(user?.isSuperAdmin || user?.userId?.startsWith("admin_"));

  const formRef = useRef<HTMLFormElement>(null);
  const handleFormKeyDown = useFormKeyboardNav(formRef);

  const [periods, setPeriods] = useState<AccountingPeriodRow[]>([]);
  const [closingPeriodId, setClosingPeriodId] = useState<string>("");
  const [nextPeriodName, setNextPeriodName] = useState("FY 2026-27");
  const [nextStartDate, setNextStartDate] = useState("2026-04-01");
  const [nextEndDate, setNextEndDate] = useState("2027-03-31");
  const [fyPassword, setFyPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [clearClosedFy, setClearClosedFy] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [rollingOver, setRollingOver] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    nextPeriodName?: string;
    nextStartDate?: string;
    nextEndDate?: string;
    adminPassword?: string;
  }>({});

  const loadPeriods = useCallback(async () => {
    try {
      const meta = await backupRestoreService.getMetaOptions();
      const list = meta.periods || [];
      setPeriods(list);
      const oldestOpen = [...list].reverse().find((p) => !p.isClosed);
      if (oldestOpen) setClosingPeriodId(String(oldestOpen.id));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    loadPeriods();
  }, [loadPeriods]);

  useEffect(() => {
    const t = setTimeout(() => {
      const first = formRef.current?.querySelector<HTMLElement>("[data-nav]:not([disabled])");
      first?.focus();
    }, 50);
    return () => clearTimeout(t);
  }, []);

  useFormShortcuts({
    onSave: () => formRef.current?.requestSubmit(),
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (document.querySelector("[data-select-portal], [role='dialog']:not([aria-hidden='true'])")) return;
        e.preventDefault();
        navigate("/backup-restore/financial-year");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const handleClear = () => {
    const firstOpen = periods.find((p) => !p.isClosed);
    setClosingPeriodId(firstOpen ? String(firstOpen.id) : "");
    setNextPeriodName("FY 2026-27");
    setNextStartDate("2026-04-01");
    setNextEndDate("2027-03-31");
    setFyPassword("");
    setClearClosedFy(false);
    setAdminPassword("");
    setFieldErrors({});
  };

  const handleFyRollover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      toast.error("Super Admin role required for Financial Year rollover.");
      return;
    }

    const nextErrors: {
      nextPeriodName?: string;
      nextStartDate?: string;
      nextEndDate?: string;
      adminPassword?: string;
    } = {};
    if (!nextPeriodName.trim()) {
      nextErrors.nextPeriodName = "New FY Period Name is required.";
    }
    if (!nextStartDate) {
      nextErrors.nextStartDate = "Start date is required.";
    }
    if (!nextEndDate) {
      nextErrors.nextEndDate = "End date is required.";
    } else if (nextStartDate && nextEndDate <= nextStartDate) {
      nextErrors.nextEndDate = "End date must be after start date.";
    }
    if (clearClosedFy && closingPeriodId && !adminPassword.trim()) {
      nextErrors.adminPassword = "Super Admin password is required to clear closed FY transactions.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }
    setFieldErrors({});

    const closingObj = periods.find((p) => String(p.id) === closingPeriodId);
    setRollingOver(true);
    try {
      const res = await backupRestoreService.rolloverFinancialYear({
        closingPeriodId: closingObj?.id,
        closingPeriodName: closingObj?.periodName,
        nextPeriodName: nextPeriodName.trim(),
        nextStartDate,
        nextEndDate,
        password: fyPassword || undefined,
        forceOnWarnings: true,
        clearClosedFyTransactions: Boolean(clearClosedFy && closingObj),
        adminPassword: clearClosedFy ? adminPassword : undefined,
      });

      if (res?.fyBackup?.id) {
        await backupRestoreService
          .downloadBackup(res.fyBackup.id, res.fyBackup.fileName)
          .catch(() => {});
      }

      const carriedCount = res?.purgeSummary?.carriedForwardLedgersCount;
      toast.success(
        carriedCount !== undefined
          ? `FY Archive ${res.fyBackup.backupCode} downloaded, ${carriedCount} ledger balances carried forward & ${nextPeriodName.trim()} opened!`
          : `FY Archive ${res.fyBackup.backupCode} locked & downloaded, and ${nextPeriodName.trim()} opened!`
      );
      triggerBackupOverviewRefresh();
      navigate("/backup-restore/financial-year");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "FY Rollover failed");
    } finally {
      setRollingOver(false);
    }
  };

  const periodOptions = [
    { value: "", label: "None (First FY Setup)" },
    ...periods.map((p) => ({
      value: String(p.id),
      label: `${p.periodName} ${p.isClosed ? "(Closed)" : "(Open)"}`,
      disabled: p.isClosed,
    })),
  ];

  const selectedClosingPeriod = periods.find((p) => String(p.id) === closingPeriodId);

  return (
    <div className="w-full max-w-[1000px] py-3 sm:py-4">
      <div className="bg-card rounded-2xl shadow-sm border border-line overflow-visible">
        <div className="flex items-center justify-between gap-2.5 sm:gap-3 px-3.5 sm:px-5 py-3 sm:py-4 border-b border-line">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center shrink-0">
              <FaCalendarAlt size={16} />
            </div>
            <div className="flex flex-col min-w-0">
              <h3 className="text-xs sm:text-sm min-[992px]:text-base font-bold text-ink truncate">
                Financial Year (FY) Archive & Rollover
              </h3>
              <p className="text-[11px] text-ink-subtle truncate">
                Downloads a locked Year-End .DAT backup before closing the period and opening the next FY.
              </p>
            </div>
          </div>
          <div className="shrink-0">
            <CustomButton
              text="Back to List"
              icon={FaArrowLeft}
              variant="secondary"
              onClick={() => navigate("/backup-restore/financial-year")}
              className="whitespace-nowrap shrink-0 text-xs sm:text-sm"
            />
          </div>
        </div>

        {!isSuperAdmin && (
          <div className="m-4 flex items-center gap-2.5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs font-semibold">
            <FaShieldAlt className="shrink-0" />
            <span>
              Only Super Admin can execute Financial Year Rollover or purge closed-year transactions.
            </span>
          </div>
        )}

        <form
          ref={formRef}
          noValidate
          onSubmit={handleFyRollover}
          onKeyDown={handleFormKeyDown}
          className="p-3.5 sm:p-5 space-y-4 sm:space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SelectInput
              label="Period to Close"
              name="closingPeriodId"
              value={closingPeriodId}
              options={periodOptions}
              onChange={(e) => {
                setClosingPeriodId(e.target.value);
                if (!e.target.value) {
                  setClearClosedFy(false);
                  setAdminPassword("");
                }
              }}
              noMargin
            />

            <TextInput
              label="New FY Period Name"
              name="nextPeriodName"
              value={nextPeriodName}
              onChange={(e) => {
                setNextPeriodName(e.target.value);
                if (fieldErrors.nextPeriodName) {
                  setFieldErrors((prev) => ({ ...prev, nextPeriodName: undefined }));
                }
              }}
              placeholder="e.g. FY 2026-27"
              error={fieldErrors.nextPeriodName}
            />

            <DatePickerCalendar
              label="New FY Start Date"
              name="nextStartDate"
              value={nextStartDate}
              onChange={(e) => {
                setNextStartDate(e.target.value);
                if (fieldErrors.nextStartDate) {
                  setFieldErrors((prev) => ({ ...prev, nextStartDate: undefined }));
                }
              }}
              error={fieldErrors.nextStartDate}
              required
            />

            <DatePickerCalendar
              label="New FY End Date"
              name="nextEndDate"
              value={nextEndDate}
              onChange={(e) => {
                setNextEndDate(e.target.value);
                if (fieldErrors.nextEndDate) {
                  setFieldErrors((prev) => ({ ...prev, nextEndDate: undefined }));
                }
              }}
              error={fieldErrors.nextEndDate}
              required
            />
          </div>

          <TextInput
            label="Archive Encryption Password (Optional)"
            name="fyPassword"
            type={showPassword ? "text" : "password"}
            value={fyPassword}
            onChange={(e) => setFyPassword(e.target.value)}
            placeholder="Lock Year-End .DAT archive with AES-256"
            icon={<FaLock className="text-amber-500 text-xs" />}
            trailingIcon={
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="text-ink-subtle hover:text-ink p-1 cursor-pointer"
              >
                {showPassword ? <FaEyeSlash className="text-sm" /> : <FaEye className="text-sm" />}
              </button>
            }
          />

          {selectedClosingPeriod && (
            <div className="rounded-xl border border-line bg-card-2/60 p-4 space-y-3">
              <CheckboxInput
                label={`Carry forward closing balances (Customers, Suppliers, Ledgers, Net P&L & Stock), keep Pending Salary Advances, and clear "${selectedClosingPeriod.periodName}" transactions (Sales/Purchase/Production Orders, Invoices, Vouchers, Sales Rep & Telecaller logs) from Live DB`}
                name="clearClosedFy"
                checked={clearClosedFy}
                onChange={(e) => {
                  setClearClosedFy(e.target.checked);
                  if (!e.target.checked) {
                    setFieldErrors((prev) => ({ ...prev, adminPassword: undefined }));
                  }
                }}
              />

              {clearClosedFy && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300">
                    <FaExclamationTriangle className="mt-0.5 shrink-0" />
                    <span>
                      Saves & auto-downloads the full `.DAT` backup first, carries forward closing balances & Net P&L into Opening Balance `JV-OP` vouchers, preserves Masters, Stock quantities & Pending Salary Advances, and clears all FY transactions (including Sales Orders, Purchase Orders, Production Orders, Sales Rep & Telecaller logs) up to{" "}
                      <strong>{new Date(selectedClosingPeriod.endDate).toLocaleDateString("en-IN")}</strong>.
                    </span>
                  </div>

                  <TextInput
                    label="Super Admin Password (Required to Purge Old FY Transactions)"
                    name="adminPassword"
                    type={showAdminPassword ? "text" : "password"}
                    value={adminPassword}
                    onChange={(e) => {
                      setAdminPassword(e.target.value);
                      if (fieldErrors.adminPassword) {
                        setFieldErrors((prev) => ({ ...prev, adminPassword: undefined }));
                      }
                    }}
                    placeholder="Verify Super Admin password"
                    error={fieldErrors.adminPassword}
                    trailingIcon={
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setShowAdminPassword((v) => !v)}
                        aria-label={showAdminPassword ? "Hide password" : "Show password"}
                        className="text-ink-subtle hover:text-ink p-1 cursor-pointer"
                      >
                        {showAdminPassword ? <FaEyeSlash className="text-sm" /> : <FaEye className="text-sm" />}
                      </button>
                    }
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-line-soft">
            <CustomButton
              type="button"
              text="Clear"
              icon={FaEraser}
              variant="secondary"
              onClick={handleClear}
              disabled={rollingOver}
            />
            <CustomButton
              type="submit"
              text={
                rollingOver
                  ? "Locking FY Archive & Rolling Over..."
                  : "Take Mandatory FY Backup & Rollover (F2)"
              }
              icon={FaSave}
              disabled={rollingOver || !isSuperAdmin}
            />
          </div>
        </form>
      </div>
    </div>
  );
};

export default FinancialYearCreatePage;
