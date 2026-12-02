import type { ReactNode, SelectHTMLAttributes } from 'react';

export interface SelectOption {
    value: string | number;
    label: string;
    disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
    label?: string;
    error?: string;
    hint?: string;
    options?: SelectOption[];
    placeholder?: string;
    children?: ReactNode;
}

export function Select({
    label,
    error,
    hint,
    options,
    placeholder,
    id,
    className = '',
    children,
    ...props
}: SelectProps) {
    const selectId = id ?? props.name;

    return (
        <div className="space-y-1.5">
            {label && (
                <label htmlFor={selectId} className="block text-sm font-medium text-slate-700">
                    {label}
                    {props.required && <span className="ml-0.5 text-rose-600">*</span>}
                </label>
            )}
            <select
                id={selectId}
                className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 transition-colors focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 ${
                    error
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                        : 'border-slate-300 focus:border-artemis-600 focus:ring-artemis-100'
                } ${className}`}
                {...props}
            >
                {placeholder && <option value="">{placeholder}</option>}
                {options
                    ? options.map((opt) => (
                          <option key={String(opt.value)} value={opt.value} disabled={opt.disabled}>
                              {opt.label}
                          </option>
                      ))
                    : children}
            </select>
            {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
            {!error && hint && <p className="text-xs text-slate-500">{hint}</p>}
        </div>
    );
}
