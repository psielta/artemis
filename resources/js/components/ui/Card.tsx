import type { HTMLAttributes, ReactNode } from 'react';

export function Card({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
    return (
        <div className={`rounded-xl border border-slate-200 bg-white shadow-xs ${className}`} {...props}>
            {children}
        </div>
    );
}

export function CardHeader({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
    return (
        <div
            className={`flex items-center justify-between gap-4 border-b border-slate-100 px-5 py-4 ${className}`}
            {...props}
        >
            {children}
        </div>
    );
}

export function CardTitle({ children, className = '' }: { children: ReactNode; className?: string }) {
    return <h3 className={`text-base font-semibold text-slate-900 ${className}`}>{children}</h3>;
}

export function CardDescription({ children, className = '' }: { children: ReactNode; className?: string }) {
    return <p className={`text-sm text-slate-500 ${className}`}>{children}</p>;
}

export function CardContent({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
    return (
        <div className={`p-5 ${className}`} {...props}>
            {children}
        </div>
    );
}

export function CardFooter({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
    return (
        <div
            className={`flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3.5 rounded-b-xl ${className}`}
            {...props}
        >
            {children}
        </div>
    );
}
