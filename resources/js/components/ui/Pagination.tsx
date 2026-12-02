import { Link } from '@inertiajs/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Paginated } from '@/types/erp';

export interface PaginationProps<T> {
    paginated: Paginated<T>;
}

function normalizeLabel(label: string): string {
    if (label.includes('Previous')) {
        return 'Anterior';
    }
    if (label.includes('Next')) {
        return 'Próxima';
    }
    return label.replace(/&laquo;|&raquo;/g, '').trim();
}

export function Pagination<T>({ paginated }: PaginationProps<T>) {
    if (paginated.last_page <= 1 && paginated.total <= paginated.per_page) {
        return null;
    }

    return (
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5 text-sm sm:flex-row">
            <p className="text-slate-600 tabular-nums">
                Mostrando <span className="font-semibold text-slate-900">{paginated.from ?? 0}</span> a{' '}
                <span className="font-semibold text-slate-900">{paginated.to ?? 0}</span> de{' '}
                <span className="font-semibold text-slate-900">{paginated.total}</span> registros
            </p>
            <nav className="flex items-center gap-1" aria-label="Paginação">
                {paginated.links.map((link, index) => {
                    const isPrev = link.label.includes('Previous');
                    const isNext = link.label.includes('Next');
                    const content = isPrev ? (
                        <span className="inline-flex items-center gap-1">
                            <ChevronLeft className="h-3.5 w-3.5" />
                            Anterior
                        </span>
                    ) : isNext ? (
                        <span className="inline-flex items-center gap-1">
                            Próxima
                            <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                    ) : (
                        normalizeLabel(link.label)
                    );

                    if (!link.url) {
                        return (
                            <span
                                key={`${link.label}-${index}`}
                                className="inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2.5 text-xs font-medium text-slate-400"
                            >
                                {content}
                            </span>
                        );
                    }

                    return (
                        <Link
                            key={`${link.label}-${index}`}
                            href={link.url}
                            preserveScroll
                            className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2.5 text-xs font-medium transition-colors tabular-nums ${
                                link.active
                                    ? 'bg-artemis-600 text-white shadow-xs'
                                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                        >
                            {content}
                        </Link>
                    );
                })}
            </nav>
        </div>
    );
}
