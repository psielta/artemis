import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';

export function Table({ children, className = '' }: { children: ReactNode; className?: string }) {
    return (
        <div className={`w-full overflow-x-auto ${className}`}>
            <table className="w-full border-collapse text-left text-sm">{children}</table>
        </div>
    );
}

export function TableHead({ children, className = '' }: { children: ReactNode; className?: string }) {
    return (
        <thead
            className={`border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wide text-slate-600 ${className}`}
        >
            {children}
        </thead>
    );
}

export function TableBody({ children, className = '' }: { children: ReactNode; className?: string }) {
    return <tbody className={`divide-y divide-slate-100 bg-white ${className}`}>{children}</tbody>;
}

export function TableRow({ children, className = '', ...props }: HTMLAttributes<HTMLTableRowElement>) {
    return (
        <tr className={`transition-colors hover:bg-slate-50/80 ${className}`} {...props}>
            {children}
        </tr>
    );
}

export interface TableHeaderCellProps extends ThHTMLAttributes<HTMLTableCellElement> {
    numeric?: boolean;
}

export function TableHeaderCell({ numeric = false, className = '', children, ...props }: TableHeaderCellProps) {
    return (
        <th
            className={`px-4 py-3 font-semibold whitespace-nowrap ${numeric ? 'text-right' : 'text-left'} ${className}`}
            {...props}
        >
            {children}
        </th>
    );
}

export interface TableCellProps extends TdHTMLAttributes<HTMLTableCellElement> {
    numeric?: boolean;
}

export function TableCell({ numeric = false, className = '', children, ...props }: TableCellProps) {
    return (
        <td
            className={`px-4 py-3 text-slate-700 ${numeric ? 'text-right tabular-nums whitespace-nowrap' : 'text-left'} ${className}`}
            {...props}
        >
            {children}
        </td>
    );
}
