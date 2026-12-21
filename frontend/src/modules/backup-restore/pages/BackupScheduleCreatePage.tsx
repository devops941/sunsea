import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { FaArrowLeft, FaEraser, FaSave } from "react-icons/fa";
import CustomButton from "../../../components/ui/Button/Button";
import TextInput from "../../../components/form/TextInput/TextInput";
import SelectInput from "../../../components/form/SelectInput/SelectInput";
import TimePickerInput from "../../../components/form/TimePickerInput/TimePickerInput";
import { useFormKeyboardNav } from "../../../hooks/useFormKeyboardNav";
import { useFormShortcuts } from "../../../hooks/useFormShortcuts";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
} from "../../../services/backupRestoreService";

const FREQUENCY_OPTIONS = [
  { value: "DAILY", label: "Daily" },
  { value: "WEEKLY", label: "Weekly" },
  { value: "MONTHLY", label: "Monthly" },
];

const WEEK_DAYS = [
  { value: "0", label: "Sunday" },
  { value: "1", label: "Monday" },
  { value: "2", label: "Tuesday" },
  { value: "3", label: "Wednesday" },
  { value: "4", label: "Thursday" },
  { value: "5", label: "Friday" },
  { value: "6", label: "Saturday" },
];

const BackupScheduleCreatePage: React.FC = () => {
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

  const [schedName, setSchedName] = useState("Nightly Full Backup");
  const [schedFreq, setSchedFreq] = useState<"DAILY" | "WEEKLY" | "MONTHLY">("DAILY");
  const [schedTime, setSchedTime] = useState("02:00");
  const [schedDow, setSchedDow] = useState("0");
  const [schedDom, setSchedDom] = useState("1");
  const [schedRetention, setSchedRetention] = useState("30");
  const [schedStorage, setSchedStorage] = useState<"LOCAL">("LOCAL");
  const [savingSched, setSavingSched] = useState(false);

  const handleClear = () => {
    setSchedName("Nightly Full Backup");
    setSchedFreq("DAILY");
    setSchedTime("02:00");
    setSchedDow("0");
    setSchedDom("1");
    setSchedRetention("30");
    setSchedStorage("LOCAL");
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedName.trim()) {
      toast.warning("Schedule name is required.");
      return;
    }
    setSavingSched(true);
    try {
      await backupRestoreService.createSchedule({
        name: schedName.trim(),
        frequency: schedFreq,
        timeOfDay: schedTime,
        dayOfWeek: schedFreq === "WEEKLY" ? Number(schedDow) : undefined,
        dayOfMonth: schedFreq === "MONTHLY" ? Number(schedDom) : undefined,
        scope: "FULL",
        retentionDays: Number(schedRetention) || 30,
        storageTarget: schedStorage,
      });
      toast.success("Auto-backup schedule saved.");
      triggerBackupOverviewRefresh();
      navigate("/backup-restore/backups");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to save schedule");
    } finally {
      setSavingSched(false);
    }
  };

  return (
    <div className="max-w-[1400px] xl:mr-auto">
      <div className="bg-card rounded-2xl shadow-sm border border-line overflow-visible">
        <div className="flex items-center justify-between gap-2.5 sm:gap-3 px-3.5 sm:px-5 py-3 sm:py-4 border-b border-line">
          <div className="flex flex-col min-w-0">
            <h3 className="text-xs sm:text-sm min-[992px]:text-base font-bold text-ink truncate">
              Add Automated Cron Schedule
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
          id="backup-schedule-form"
          onSubmit={handleCreateSchedule}
          onKeyDown={handleFormKeyDown}
          className="p-3.5 sm:p-5 space-y-4 sm:space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <TextInput
              label="Schedule Name"
              name="schedName"
              required
              value={schedName}
              onChange={(e) => setSchedName(e.target.value)}
              placeholder="Nightly Full Backup"
            />

            <SelectInput
              label="Frequency"
              name="schedFreq"
              value={schedFreq}
              options={FREQUENCY_OPTIONS}
              onChange={(e) => setSchedFreq(e.target.value as any)}
              searchable={false}
              noMargin
            />

            <TimePickerInput
              label="Time (IST)"
              name="schedTime"
              value={schedTime}
              onChange={setSchedTime}
            />

            {schedFreq === "WEEKLY" && (
              <SelectInput
                label="Day of Week"
                name="schedDow"
                value={schedDow}
                options={WEEK_DAYS}
                onChange={(e) => setSchedDow(e.target.value)}
                searchable={false}
                noMargin
              />
            )}

            {schedFreq === "MONTHLY" && (
              <TextInput
                label="Day (1–28)"
                name="schedDom"
                type="number"
                min={1}
                max={28}
                preventNegative
                value={schedDom}
                onChange={(e) => setSchedDom(e.target.value)}
              />
            )}

            <TextInput
              label="Retention (Days)"
              name="schedRetention"
              type="number"
              min={1}
              max={365}
              preventNegative
              value={schedRetention}
              onChange={(e) => setSchedRetention(e.target.value)}
            />

            <SelectInput
              label="Storage"
              name="schedStorage"
              value={schedStorage}
              options={[{ label: "Server Archive + Download", value: "LOCAL" }]}
              onChange={(e) => setSchedStorage(e.target.value as "LOCAL")}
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
            disabled={savingSched}
          />
          <CustomButton
            text={savingSched ? "Saving..." : "Save Schedule"}
            icon={FaSave}
            type="submit"
            form="backup-schedule-form"
            disabled={savingSched}
          />
        </div>
      </div>
    </div>
  );
};

export default BackupScheduleCreatePage;
