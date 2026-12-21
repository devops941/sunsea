import React, { useState, useRef, useEffect, type KeyboardEvent } from 'react';
import PhoneInput, { isValidPhoneNumber } from 'react-phone-number-input';
import 'react-phone-number-input/style.css';
import { X, ChevronDown, Check } from 'lucide-react';

export const validatePhoneNumber = (value: string | undefined, required: boolean = true): string | null => {
    if (!value || value.trim() === '') {
        return required ? 'Mobile Number is required' : null;
    }
    const digitsOnly = value.replace('+91', '').replace(/\D/g, '');
    if (digitsOnly.length !== 10) {
        return 'Enter a valid 10-digit mobile number';
    }
    const formatted = `+91${digitsOnly}`;
    if (!isValidPhoneNumber(formatted)) {
        return 'Enter a valid Indian mobile number';
    }
    return null;
};

/** Fixed set of phone-number types available in multi mode */
export const PHONE_ENTRY_TYPES = ['Primary Mobile Number', 'Alternative Number', 'WhatsApp Number'] as const;
export type PhoneEntryType = typeof PHONE_ENTRY_TYPES[number];

/**
 * Validates a list of named phone entries (multi mode).
 * - "Primary Mobile Number" is required if required=true.
 * - Any entries present must also be valid 10-digit Indian numbers.
 */
/** Normalizes raw phone entries (objects or legacy plain strings) into safe { label, number }[] */
const normalizePhoneEntries = (
    raw: unknown
): { label: string; number: string }[] => {
    if (!Array.isArray(raw)) return [];
    return raw
        .map((item, idx) => {
            if (typeof item === 'string') {
                const digits = item.replace('+91', '').replace(/\D/g, '').slice(-10);
                return {
                    label: idx === 0 ? 'Primary Mobile Number' : 'Alternative Number',
                    number: digits ? `+91${digits}` : item,
                };
            }
            if (item && typeof item === 'object') {
                const obj = item as { label?: unknown; number?: unknown };
                return {
                    label: typeof obj.label === 'string' && obj.label.trim() ? obj.label : (idx === 0 ? 'Primary Mobile Number' : 'Alternative Number'),
                    number: typeof obj.number === 'string' ? obj.number : String(obj.number ?? ''),
                };
            }
            return null;
        })
        .filter((e): e is { label: string; number: string } => e !== null && e.number !== '');
};

export const validatePhoneEntries = (
    entries: { label: string; number: string }[] | undefined,
    required: boolean = true
): string | null => {
    const list = normalizePhoneEntries(entries);

    if (required && list.length === 0) {
        return 'Mobile Number is required';
    }

    const primary = list.find((e) => e.label === 'Primary Mobile Number');
    if (required && !primary) {
        return 'Primary Mobile Number is required';
    }

    for (const entry of list) {
        const err = validatePhoneNumber(entry.number, true);
        if (err) return `${entry.label}: ${err}`;
    }

    return null;
};

/* ---------- Single field (internal, reused by both modes) ---------- */

interface SinglePhoneFieldProps {
    name: string;
    value: string;
    placeholder?: string;
    required?: boolean;
    error?: string | null;
    onChange: (val: string) => void;
    onBlur: () => void;
    onRemove?: () => void;
    showRemove?: boolean;
}

export const SinglePhoneField: React.FC<SinglePhoneFieldProps> = ({
    name,
    value,
    placeholder,
    error,
    onChange,
    onBlur,
    onRemove,
    showRemove,
}) => {
    // Extract core 10 digits
    let displayValue = (value || '').replace('+91', '').replace(/\D/g, '');
    if (displayValue.startsWith('0')) {
        displayValue = displayValue.substring(1);
    }
    displayValue = displayValue.slice(0, 10);

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        let val = e.target.value.replace(/\D/g, '');
        if (val.startsWith('0')) {
            val = val.substring(1);
        }
        val = val.slice(0, 10);
        onChange(val ? `+91${val}` : '');
    };

    return (
        <div className="relative">
            <div className="flex items-center gap-2">
                <div className={`
                    relative flex-1 flex items-center gap-2
                    h-8.5 min-[992px]:h-10 px-3 min-[992px]:px-4 border rounded-[8px] min-[992px]:rounded-[10px] bg-card-2
                    transition-all duration-250
                    ${error
                        ? "border-red-500 focus-within:border-red-500 focus-within:ring-4 focus-within:ring-red-500/15"
                        : "border-line-soft hover:border-line-soft/80 focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15"
                    }
                `}>
                    {/* Country Code with Flag */}
                    <div className="flex items-center gap-1.5 shrink-0 select-none text-xs min-[992px]:text-[15px] font-semibold text-ink-subtle border-r border-line-soft pr-2">
                        {/* <span className="text-base">🇮🇳</span> */}
                        <span>+91</span>
                    </div>

                    {/* Native Text Input */}
                    <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        name={name}
                        data-nav
                        placeholder={placeholder || "98765 43210"}
                        value={displayValue}
                        onChange={handleInputChange}
                        onBlur={onBlur}
                        className="flex-1 h-full border-none outline-none bg-transparent text-xs min-[992px]:text-[15px] font-semibold text-ink placeholder:text-ink-subtle/60 p-0"
                    />
                </div>

                {showRemove && (
                    <button
                        type="button"
                        onClick={onRemove}
                        aria-label="Remove phone number"
                        className="
                            flex items-center justify-center
                            w-7.5 h-7.5 min-[992px]:w-9 min-[992px]:h-9 rounded-[8px] min-[992px]:rounded-[10px] shrink-0
                            border border-line-soft text-ink-subtle
                            hover:border-red-400 hover:text-red-500 hover:bg-red-500/10
                            transition-colors duration-200
                        "
                    >
                        <X size={14} />
                    </button>
                )}
            </div>

            {error && (
                <div className="text-red-500 text-xs font-semibold mt-1">
                    {error}
                </div>
            )}
        </div>
    );
};

/* ---------- Shared phone-input CSS override (mount once) ---------- */

const PhoneInputStyles = () => (
    <style>{`
        .PhoneInputInput, .PhoneInput input {
            border: none !important;
            outline: none !important;
            background: transparent !important;
            height: 100% !important;
            color: #1f2937 !important;
            font-weight: 500 !important;
            box-shadow: none !important;
        }
        .PhoneInputInput::placeholder, .PhoneInput input::placeholder {
            color: #9ca3af !important;
        }
        .PhoneInputInput:focus, .PhoneInput input:focus {
            border: none !important;
            box-shadow: none !important;
            outline: none !important;
        }
    `}</style>
);

/* ---------- Public props ---------- */

interface IndiaPhoneInputSingleProps {
    multi?: false;
    label?: string;
    name: string;
    value: string;
    placeholder?: string;
    required?: boolean;
    error?: string;
    /** Place label and input side by side in one row */
    horizontal?: boolean;
    onChange: (e: { target: { name: string; value: string } }) => void;
}

/** A single named phone entry used in multi mode */
export interface PhoneEntry {
    /** e.g. "Home", "Office", "Emergency Contact" */
    label: string;
    /** stored as +91XXXXXXXXXX */
    number: string;
}

interface IndiaPhoneInputMultiProps {
    multi: true;
    label?: string;
    name: string;
    /** array of named phone entries */
    value: PhoneEntry[];
    placeholder?: string;
    required?: boolean;
    /** shown below the field, e.g. from form-level validation */
    error?: string;
    /** returns updated array */
    onChange: (e: { target: { name: string; value: PhoneEntry[] } }) => void;
    maxNumbers?: number;
    /** Place label and input side by side in one row */
    horizontal?: boolean;
}

type IndiaPhoneInputProps = IndiaPhoneInputSingleProps | IndiaPhoneInputMultiProps;

/* ---------- Main component ---------- */

const IndiaPhoneInput: React.FC<IndiaPhoneInputProps> = (props) => {
    const { label, name, placeholder, required = true } = props;

    // ---- local validation error state ----
    const [singleLocalError, setSingleLocalError] = useState<string | null>(null);
    const [isOpen, setIsOpen] = useState(false);
    const [draftName, setDraftName] = useState<string>(PHONE_ENTRY_TYPES[0]);
    const [draftValue, setDraftValue] = useState('');
    const [draftError, setDraftError] = useState<string | null>(null);
    const [requiredError, setRequiredError] = useState<string | null>(null);
    const wrapperRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const wasOpened = useRef(false);

    const commitDraftRef = useRef<() => boolean>(() => false);

    // close dropdown on outside click (auto-commit valid 10-digit draft)
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
                commitDraftRef.current();
                setIsOpen(false);
            }
        };
        const handleF2Capture = (e: globalThis.KeyboardEvent) => {
            if (e.key === 'F2' && isOpen) {
                commitDraftRef.current();
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        window.addEventListener('keydown', handleF2Capture, true);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            window.removeEventListener('keydown', handleF2Capture, true);
        };
    }, [isOpen]);

    // multi mode: auto-focus input when dropdown opens
    useEffect(() => {
        if (isOpen) {
            const timer = setTimeout(() => {
                inputRef.current?.focus();
            }, 50);
            return () => clearTimeout(timer);
        }
    }, [isOpen]);

    // multi mode: validate (required + 10-digit Indian number) whenever the dropdown closes
    useEffect(() => {
        if (isOpen) {
            wasOpened.current = true;
        } else if (wasOpened.current && props.multi) {
            setRequiredError(validatePhoneEntries(props.value, props.required ?? true));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    // multi mode: keep selected draft type valid as entries change
    useEffect(() => {
        if (!props.multi) return;
        const usedTypes = normalizePhoneEntries(props.value).map((e) => e.label);
        const available = PHONE_ENTRY_TYPES.filter((t) => !usedTypes.includes(t));
        if (available.length > 0 && !available.includes(draftName as PhoneEntryType)) {
            setDraftName(available[0]);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props.multi && Array.isArray(props.value) ? props.value.length : 0]);

    /* ============ MULTI MODE — dropdown multiselect pattern ============ */
    if (props.multi) {
        const { value, onChange, error, maxNumbers, horizontal: multiHorizontal = false } = props;
        const entries = normalizePhoneEntries(value);
        const atMax = !!maxNumbers && entries.length >= maxNumbers;
        const usedTypes = entries.map((e) => e.label);
        const availableTypes = PHONE_ENTRY_TYPES.filter((t) => !usedTypes.includes(t));

        const focusNextFormField = () => {
            const form = wrapperRef.current?.closest('form') || wrapperRef.current?.closest('.form-container') || document;
            if (!form) return;
            const fields = Array.from(
                form.querySelectorAll<HTMLElement>('[data-nav]')
            ).filter(
                (el) =>
                    !el.hasAttribute('disabled') &&
                    !(el as HTMLInputElement).disabled &&
                    el.offsetParent !== null
            );
            const currentIdx = fields.indexOf(triggerRef.current!);
            if (currentIdx !== -1 && currentIdx + 1 < fields.length) {
                const nextEl = fields[currentIdx + 1];
                nextEl.focus();
                if (nextEl instanceof HTMLInputElement && nextEl.type !== 'button') {
                    setTimeout(() => nextEl.select(), 0);
                }
            }
        };

        const focusPrevFormField = () => {
            const form = wrapperRef.current?.closest('form') || wrapperRef.current?.closest('.form-container') || document;
            if (!form) return;
            const fields = Array.from(
                form.querySelectorAll<HTMLElement>('[data-nav]')
            ).filter(
                (el) =>
                    !el.hasAttribute('disabled') &&
                    !(el as HTMLInputElement).disabled &&
                    el.offsetParent !== null
            );
            const currentIdx = fields.indexOf(triggerRef.current!);
            if (currentIdx > 0) {
                const prevEl = fields[currentIdx - 1];
                prevEl.focus();
                if (prevEl instanceof HTMLInputElement && prevEl.type !== 'button') {
                    setTimeout(() => prevEl.select(), 0);
                }
            }
        };

        const formatNumber = (num?: string) => {
            const safe = num || '';
            const digits = safe.replace('+91', '').replace(/\D/g, '');
            return digits.length === 10
                ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`
                : safe;
        };

        const commitDraft = (): boolean => {
            const rawName = draftName || availableTypes[0];
            const raw = draftValue.trim();

            if (!rawName) {
                setDraftError('All number types have been added');
                return false;
            }
            if (!raw) {
                setDraftError('Enter a mobile number');
                return false;
            }

            const digits = raw.replace(/\D/g, '');
            if (digits.length !== 10) {
                setDraftError('Enter a valid 10-digit mobile number');
                return false;
            }
            const formatted = `+91${digits}`;

            if (entries.some((e) => e.label === rawName)) {
                setDraftError(`${rawName} is already added`);
                return false;
            }
            if (entries.some((e) => e.number === formatted)) {
                setDraftError('This number is already added');
                return false;
            }
            if (!isValidPhoneNumber(formatted)) {
                setDraftError('Enter a valid Indian mobile number');
                return false;
            }

            const updated = [...entries, { label: rawName, number: formatted }];
            if (wasOpened.current) {
                setRequiredError(validatePhoneEntries(updated, props.required ?? true));
            }
            onChange({ target: { name, value: updated } });
            setDraftValue('');
            setDraftError(null);
            return true;
        };

        commitDraftRef.current = () => {
            const digits = draftValue.replace(/\D/g, '');
            if (digits.length !== 10) return false;
            return commitDraft();
        };

        const handleRemove = (idx: number) => {
            const updated = entries.filter((_, i) => i !== idx);
            if (wasOpened.current) {
                setRequiredError(validatePhoneEntries(updated, props.required ?? true));
            }
            onChange({ target: { name, value: updated } });
        };

        const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
                e.preventDefault();
                e.stopPropagation();
                setIsOpen(true);
            } else if (/^[0-9]$/.test(e.key)) {
                e.preventDefault();
                e.stopPropagation();
                setDraftValue(e.key);
                setIsOpen(true);
            }
        };

        const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                if (draftValue.trim()) {
                    const success = commitDraft();
                    if (success) {
                        setIsOpen(false);
                        setTimeout(() => focusNextFormField(), 50);
                    }
                } else if (entries.length > 0) {
                    setIsOpen(false);
                    setTimeout(() => focusNextFormField(), 50);
                } else {
                    commitDraft();
                }
            } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setIsOpen(false);
                triggerRef.current?.focus();
            } else if (e.key === 'ArrowUp') {
                if (availableTypes.length > 1) {
                    e.preventDefault();
                    const currentIdx = availableTypes.indexOf(draftName as PhoneEntryType);
                    const prevIdx = (currentIdx - 1 + availableTypes.length) % availableTypes.length;
                    setDraftName(availableTypes[prevIdx]);
                } else if (!draftValue.trim()) {
                    e.preventDefault();
                    setIsOpen(false);
                    focusPrevFormField();
                }
            } else if (e.key === 'ArrowDown') {
                if (availableTypes.length > 1 && !draftValue.trim()) {
                    e.preventDefault();
                    const currentIdx = availableTypes.indexOf(draftName as PhoneEntryType);
                    const nextIdx = (currentIdx + 1) % availableTypes.length;
                    setDraftName(availableTypes[nextIdx]);
                }
            }
        };

        const handleNameChange = (raw: string) => {
            setDraftName(raw);
            if (draftError) setDraftError(null);
        };

        const handleDraftChange = (raw: string) => {
            const digits = raw.replace(/\D/g, '').slice(0, 10);
            setDraftValue(digits);
            if (draftError) setDraftError(null);
        };

        const displayError = error || draftError || (isOpen ? null : requiredError);

        return (
            <div className={`group w-full ${multiHorizontal ? "flex items-center gap-3" : ""}`} ref={wrapperRef}>
                {label && (
                    <label className={`flex items-center gap-1.5 text-[11px] min-[992px]:text-xs font-extrabold uppercase tracking-[0.5px] transition-colors duration-250 ${displayError ? 'text-red-500' : 'text-ink'} group-focus-within:text-primary ${multiHorizontal ? "shrink-0 w-[140px] mb-0" : "mb-1.5 min-[992px]:mb-2"}`}>
                        <span>{label}</span>
                        {required && <span className="text-[#e53935] ml-0.5">*</span>}
                    </label>
                )}

                <div className={`relative ${multiHorizontal ? "flex-1" : ""}`}>
                    {/* ---- Closed field / trigger ---- */}
                    <button
                        ref={triggerRef}
                        type="button"
                        data-nav
                        onClick={() => setIsOpen((prev) => !prev)}
                        onKeyDown={handleTriggerKeyDown}
                        className={`
                            w-full min-h-8.5 min-[992px]:min-h-10 pl-3 min-[992px]:pl-4 pr-3 py-1 min-[992px]:py-1.5
                            flex items-center justify-between gap-2
                            border rounded-[5px] bg-card-2
                            text-xs min-[992px]:text-[15px] font-semibold text-ink text-left
                            outline-none
                            transition-all duration-250
                            ${displayError
                                ? 'border-red-500 focus:border-red-500 focus:ring-4 focus:ring-red-500/15'
                                : isOpen
                                    ? 'border-primary ring-4 ring-primary/15'
                                    : 'border-line-soft hover:border-line-soft/80 focus:border-primary focus:ring-4 focus:ring-primary/15'
                            }
                        `}
                    >
                        <div className="flex items-center gap-1.5 flex-1 text-left overflow-hidden">
                            {entries.length === 0 && (
                                <span className="text-xs min-[992px]:text-[15px] font-medium text-[#9ca3af]">
                                    {placeholder || 'Add mobile numbers'}
                                </span>
                            )}
                            {entries.length > 0 && (() => {
                                const entry = entries[0];
                                const digits = (entry.number || '').replace('+91', '').replace(/\D/g, '');
                                const shortNum = digits.length === 10 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
                                const shortLabel = (entry.label || 'Primary Mobile Number')
                                    .replace('Primary Mobile Number', 'Primary')
                                    .replace('Alternative Number', 'Alt')
                                    .replace('WhatsApp Number', 'WA');
                                return (
                                    <span className="inline-flex items-center gap-1 shrink-0 pl-2 min-[992px]:pl-2.5 pr-1 min-[992px]:pr-1.5 py-0.5 min-[992px]:py-1 rounded-full bg-primary/10 text-primary text-[11px] min-[992px]:text-[13px] font-semibold">
                                        <span className="font-bold">{shortLabel}:</span>
                                        <span>+91 {shortNum}</span>
                                        <span
                                            role="button"
                                            tabIndex={0}
                                            onClick={(e) => { e.stopPropagation(); handleRemove(0); }}
                                            aria-label={`Remove ${entry.label}`}
                                            className="flex items-center justify-center w-3.5 h-3.5 min-[992px]:w-4 min-[992px]:h-4 rounded-full shrink-0 hover:bg-primary/20 transition-colors cursor-pointer"
                                        >
                                            <X size={10} />
                                        </span>
                                    </span>
                                );
                            })()}
                            {entries.length > 1 && (
                                <span className="inline-flex items-center shrink-0 px-1.5 min-[992px]:px-2 py-0.5 min-[992px]:py-1 rounded-full bg-slate-100 text-slate-600 text-[10px] min-[992px]:text-[12px] font-semibold">
                                    +{entries.length - 1} more
                                </span>
                            )}
                        </div>
                        <ChevronDown
                            size={14}
                            className={`shrink-0 text-gray-500 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                        />
                    </button>

                    {/* ---- Dropdown panel ---- */}
                    {isOpen && (
                        <div
                            className="
                                absolute z-[100000] top-[calc(100%+4px)] left-0 right-0
                                bg-card border border-line-soft rounded-lg
                                shadow-xl overflow-hidden text-ink
                                animate-in fade-in zoom-in-95 duration-100
                            "
                        >
                            {/* add-entry row */}
                            {!atMax && availableTypes.length > 0 && (
                                <div className="p-2.5 border-b border-line-soft flex flex-col gap-2">
                                    <select
                                        value={draftName}
                                        onChange={(e) => handleNameChange(e.target.value)}
                                        className="
                                            h-9 px-3 rounded-md border border-line-soft bg-card-2
                                            text-[14px] font-medium text-ink
                                            outline-none appearance-none
                                            focus:border-primary transition-colors duration-200
                                        "
                                    >
                                        {availableTypes.map((type) => (
                                            <option key={type} value={type}>{type}</option>
                                        ))}
                                    </select>

                                    <div
                                        className={`
                                            flex items-center gap-2
                                            h-10 px-3 rounded-md border bg-card-2
                                            transition-colors duration-200
                                            ${draftError
                                                ? 'border-red-400'
                                                : 'border-line-soft focus-within:border-primary'
                                            }
                                        `}
                                    >
                                        <span className="text-[15px] font-medium text-ink-subtle select-none">+91</span>
                                        <input
                                            ref={inputRef}
                                            type="text"
                                            inputMode="numeric"
                                            autoComplete="off"
                                            value={draftValue}
                                            placeholder="Enter number & press Enter"
                                            onChange={(e) => handleDraftChange(e.target.value)}
                                            onKeyDown={handleKeyDown}
                                            className="
                                                flex-1 h-full border-none outline-none bg-transparent
                                                text-[15px] font-medium text-ink
                                                placeholder:text-ink-subtle/60
                                            "
                                        />
                                    </div>

                                    {draftError && (
                                        <div className="text-[#dc3545] text-xs font-medium">
                                            {draftError}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* selected entries list */}
                            <div className="max-h-48 overflow-y-auto py-1">
                                {entries.length === 0 ? (
                                    <div className="px-4 py-3 text-sm text-ink-subtle text-center">
                                        No numbers added yet
                                    </div>
                                ) : (
                                    entries.map((entry, idx) => (
                                        <div
                                            key={`${entry.number}-${idx}`}
                                            className="
                                                flex items-center justify-between gap-2
                                                px-4 py-2 hover:bg-card-2
                                                transition-colors duration-150
                                            "
                                        >
                                            <span className="flex items-center gap-2 min-w-0">
                                                <Check size={14} className="text-primary shrink-0 mt-0.5" />
                                                <span className="flex flex-col min-w-0">
                                                    <span className="text-[14px] font-semibold text-ink leading-tight">
                                                        {formatNumber(entry.number)}
                                                    </span>
                                                    <span className="text-[11px] font-medium text-ink-subtle leading-tight">
                                                        {entry.label}
                                                    </span>
                                                </span>
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => handleRemove(idx)}
                                                aria-label={`Remove ${entry.label}`}
                                                className="
                                                    flex items-center justify-center
                                                    w-6 h-6 rounded-full shrink-0
                                                    text-ink-subtle hover:text-red-500 hover:bg-red-500/10
                                                    transition-colors duration-150
                                                "
                                            >
                                                <X size={13} />
                                            </button>
                                        </div>
                                    ))
                                )}
                            </div>

                            {atMax && (
                                <div className="px-4 py-2 text-xs font-medium text-ink-subtle border-t border-line-soft">
                                    Maximum {maxNumbers} numbers added
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {displayError && !isOpen && (
                    <div className="text-[#dc3545] text-sm font-medium mt-1">
                        {displayError}
                    </div>
                )}
            </div>
        );
    }

    /* ============ SINGLE MODE (original behavior) ============ */
    const { value, error, onChange, horizontal: singleHorizontal = false } = props as IndiaPhoneInputSingleProps;

    const handleBlur = () => {
        setSingleLocalError(validatePhoneNumber(value, required));
    };

    const handleOnChange = (val: string) => {
        onChange({ target: { name, value: val } });
        if (singleLocalError) {
            setSingleLocalError(validatePhoneNumber(val, required));
        }
    };

    const displayError = error || singleLocalError;

    return (
        <div className={`group w-full ${singleHorizontal ? "flex items-center gap-3" : ""}`}>
            {label && (
                <label
                    htmlFor={name}
                    className={`
                        flex items-center gap-[6px]
                        text-[11px] min-[992px]:text-xs font-extrabold uppercase
                        tracking-[0.5px]
                        transition-colors duration-250
                        ${displayError ? "text-red-500" : "text-ink"}
                        group-focus-within:text-primary
                        ${singleHorizontal ? "shrink-0 w-[140px] mb-0" : "mb-1.5 min-[992px]:mb-2"}
                    `}
                >
                    <span>{label}</span>
                    {required && <span className="text-[#e53935] ml-0.5">*</span>}
                </label>
            )}

            <div className={singleHorizontal ? "flex-1" : ""}>
                <SinglePhoneField
                    name={name}
                    value={value}
                    placeholder={placeholder}
                    required={required}
                    error={displayError}
                    onChange={handleOnChange}
                    onBlur={handleBlur}
                />
            </div>

            <PhoneInputStyles />
        </div>
    );
};

export default IndiaPhoneInput;