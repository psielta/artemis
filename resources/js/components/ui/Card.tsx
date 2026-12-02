import type { HTMLAttributes, ReactNode } from 'react';

const HAS_BG = /(?:^|\s)bg-/;
const HAS_BORDER_COLOR = /(?:^|\s)border-(?:[a-z]+-\d|white|black|transparent)/;
const HAS_TEXT_COLOR = /(?:^|\s)text-(?:[a-z]+-\d|white|black)/;
const HAS_PADDING = /(?:^|\s)p-/;

export function Card({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
    const bg = HAS_BG.test(className) ? '' : 'bg-white';
    const border = HAS_BORDER_COLOR.test(className) ? '' : 'border-slate-200';

    return (
        <div className={`rounded-xl border shadow-xs ${border} ${bg} ${className}`} {...props}>
            {children}
        </div>
    );
}

export function CardHeader({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
    const border = HAS_BORDER_COLOR.test(className) ? '' : 'border-slate-100';

    return (
        <div className={`flex items-center justify-between gap-4 border-b px-5 py-4 ${border} ${className}`} {...props}>
            {children}
        </div>
    );
}

export function CardTitle({ children, className = '' }: { children: ReactNode; className?: string }) {
    const color = HAS_TEXT_COLOR.test(className) ? '' : 'text-slate-900';

    return <h3 className={`text-base font-semibold ${color} ${className}`}>{children}</h3>;
}

export function CardDescription({ children, className = '' }: { children: ReactNode; className?: string }) {
    const color = HAS_TEXT_COLOR.test(className) ? '' : 'text-slate-500';

    return <p className={`text-sm ${color} ${className}`}>{children}</p>;
}

export function CardContent({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
    const padding = HAS_PADDING.test(className) ? '' : 'p-5';

    return (
        <div className={`${padding} ${className}`} {...props}>
            {children}
        </div>
    );
}

export function CardFooter({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
    const bg = HAS_BG.test(className) ? '' : 'bg-slate-50/60';
    const border = HAS_BORDER_COLOR.test(className) ? '' : 'border-slate-100';

    return (
        <div
            className={`flex items-center justify-end gap-2 rounded-b-xl border-t px-5 py-3.5 ${border} ${bg} ${className}`}
            {...props}
        >
            {children}
        </div>
    );
}
