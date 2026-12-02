import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
    label?: string;
    error?: string;
    hint?: string;
    prefixAddon?: ReactNode;
    suffixAddon?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
    { label, error, hint, prefixAddon, suffixAddon, id, className = '', ...props },
    ref,
) {
    const inputId = id ?? props.name;

    return (
        <div className="space-y-1.5">
            {label && (
                <label htmlFor={inputId} className="block text-sm font-medium text-slate-700">
                    {label}
                    {props.required && <span className="ml-0.5 text-rose-600">*</span>}
                </label>
            )}
            <div
                className={`flex items-center rounded-lg border bg-white transition-colors focus-within:ring-2 focus-within:ring-offset-0 ${
                    error
                        ? 'border-rose-400 focus-within:border-rose-500 focus-within:ring-rose-200'
                        : 'border-slate-300 focus-within:border-artemis-600 focus-within:ring-artemis-100'
                }`}
            >
                {prefixAddon && <span className="select-none pl-3 text-sm text-slate-500">{prefixAddon}</span>}
                <input
                    ref={ref}
                    id={inputId}
                    className={`w-full rounded-lg bg-transparent px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 ${className}`}
                    {...props}
                />
                {suffixAddon && <span className="select-none pr-3 text-sm text-slate-500">{suffixAddon}</span>}
            </div>
            {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
            {!error && hint && <p className="text-xs text-slate-500">{hint}</p>}
        </div>
    );
});
