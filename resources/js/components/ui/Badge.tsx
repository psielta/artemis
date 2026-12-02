import type { ReactNode } from 'react';

export type BadgeTone = 'emerald' | 'amber' | 'rose' | 'blue' | 'slate';

const toneClasses: Record<BadgeTone, string> = {
    emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
    rose: 'bg-rose-50 text-rose-700 ring-rose-600/20',
    blue: 'bg-blue-50 text-blue-700 ring-blue-600/20',
    slate: 'bg-slate-100 text-slate-700 ring-slate-500/20',
};

export interface BadgeProps {
    tone?: BadgeTone;
    children: ReactNode;
    className?: string;
}

export function Badge({ tone = 'slate', children, className = '' }: BadgeProps) {
    return (
        <span
            className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${toneClasses[tone]} ${className}`}
        >
            {children}
        </span>
    );
}
