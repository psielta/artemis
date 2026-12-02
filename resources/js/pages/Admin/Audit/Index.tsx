import { router, usePage } from '@inertiajs/react';
import { Check, Code2, Copy, Eye, ScrollText, Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
    Badge,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    EmptyState,
    Input,
    Modal,
    Pagination,
    Select,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeaderCell,
    TableRow,
} from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';
import { formatDateTimeBR } from '@/lib/format';
import type { AuditLog, Paginated, SharedPageProps } from '@/types/erp';

interface AuditFilters {
    user_id?: number | null;
    action?: string | null;
    entity_type?: string | null;
    search?: string | null;
    date_from?: string | null;
    date_to?: string | null;
}

interface AuditUserOption {
    id: number;
    name: string;
    email: string;
}

interface AuditIndexProps {
    logs: Paginated<AuditLog>;
    filters: AuditFilters;
    users: AuditUserOption[];
    actions: string[];
    entity_types: string[];
}

function actionTone(action: string): 'emerald' | 'amber' | 'rose' | 'blue' | 'slate' {
    if (action.includes('cancel') || action.includes('deactivat') || action.includes('delete')) {
        return 'rose';
    }
    if (action.startsWith('sale.') || action.startsWith('user.created')) {
        return 'emerald';
    }
    if (action.startsWith('purchase.') || action.startsWith('company_settings.')) {
        return 'blue';
    }
    if (action.startsWith('cash_session.') || action.startsWith('stock.')) {
        return 'amber';
    }
    return 'slate';
}

function formatMetadataJson(raw: string | null): string {
    if (!raw) {
        return '—';
    }
    try {
        return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
        return raw;
    }
}

export default function AuditIndex({ logs, filters, users, actions, entity_types }: AuditIndexProps) {
    const { company } = usePage<SharedPageProps>().props;
    const tz = company.timezone || 'America/Sao_Paulo';

    const [search, setSearch] = useState(filters.search ?? '');
    const [userId, setUserId] = useState(filters.user_id ? String(filters.user_id) : '');
    const [action, setAction] = useState(filters.action ?? '');
    const [entityType, setEntityType] = useState(filters.entity_type ?? '');
    const [dateFrom, setDateFrom] = useState(filters.date_from ?? '');
    const [dateTo, setDateTo] = useState(filters.date_to ?? '');

    const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);
    const [copied, setCopied] = useState(false);

    const hasActiveFilters = Boolean(
        filters.search ||
        filters.user_id ||
        filters.action ||
        filters.entity_type ||
        filters.date_from ||
        filters.date_to,
    );

    function applyFilters(event: FormEvent) {
        event.preventDefault();
        router.get(
            '/auditoria',
            {
                search: search.trim() || undefined,
                user_id: userId || undefined,
                action: action || undefined,
                entity_type: entityType || undefined,
                date_from: dateFrom || undefined,
                date_to: dateTo || undefined,
            },
            { preserveState: true, replace: true },
        );
    }

    function clearFilters() {
        setSearch('');
        setUserId('');
        setAction('');
        setEntityType('');
        setDateFrom('');
        setDateTo('');
        router.get('/auditoria', {}, { preserveState: true, replace: true });
    }

    async function handleCopyJson() {
        if (!selectedLog?.metadata_json) {
            return;
        }
        try {
            await navigator.clipboard.writeText(formatMetadataJson(selectedLog.metadata_json));
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        } catch {
            // Clipboard unavailable in non-secure contexts
        }
    }

    return (
        <AppLayout
            title="Logs de Auditoria"
            subtitle="Trilha imutável de ações críticas de autenticação, PDV, estoque, compras e administração"
        >
            <div className="space-y-6">
                {/* Filter Bar */}
                <Card>
                    <CardContent className="p-4">
                        <form onSubmit={applyFilters} className="space-y-3">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                                <div className="sm:col-span-4">
                                    <Input
                                        label="Busca Textual"
                                        name="search"
                                        placeholder="Resumo, ação, entidade, JSON ou IP..."
                                        prefixAddon={<Search className="h-4 w-4 text-slate-400" />}
                                        value={search}
                                        onChange={(e) => setSearch(e.target.value)}
                                    />
                                </div>
                                <div className="sm:col-span-3">
                                    <Select
                                        label="Usuário"
                                        name="user_id"
                                        placeholder="Todos os usuários"
                                        value={userId}
                                        onChange={(e) => setUserId(e.target.value)}
                                        options={users.map((u) => ({
                                            value: u.id,
                                            label: `${u.name} (${u.email})`,
                                        }))}
                                    />
                                </div>
                                <div className="sm:col-span-3">
                                    <Select
                                        label="Ação"
                                        name="action"
                                        placeholder="Todas as ações"
                                        value={action}
                                        onChange={(e) => setAction(e.target.value)}
                                        options={actions.map((a) => ({ value: a, label: a }))}
                                    />
                                </div>
                                <div className="sm:col-span-2">
                                    <Select
                                        label="Entidade"
                                        name="entity_type"
                                        placeholder="Todas"
                                        value={entityType}
                                        onChange={(e) => setEntityType(e.target.value)}
                                        options={entity_types.map((t) => ({ value: t, label: t }))}
                                    />
                                </div>
                            </div>
                            <div className="flex flex-wrap items-end justify-between gap-3">
                                <div className="grid grid-cols-2 gap-3 sm:w-96">
                                    <Input
                                        label="Data Inicial"
                                        name="date_from"
                                        type="date"
                                        value={dateFrom}
                                        onChange={(e) => setDateFrom(e.target.value)}
                                    />
                                    <Input
                                        label="Data Final"
                                        name="date_to"
                                        type="date"
                                        value={dateTo}
                                        onChange={(e) => setDateTo(e.target.value)}
                                    />
                                </div>
                                <div className="flex items-center gap-2">
                                    {hasActiveFilters && (
                                        <Button type="button" variant="outline" onClick={clearFilters}>
                                            Limpar Filtros
                                        </Button>
                                    )}
                                    <Button type="submit">Aplicar Filtros</Button>
                                </div>
                            </div>
                        </form>
                    </CardContent>
                </Card>

                {/* Audit Table */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Registros de Auditoria</CardTitle>
                            <CardDescription className="tabular-nums">
                                {logs.total} evento(s) registrado(s)
                            </CardDescription>
                        </div>
                    </CardHeader>
                    <CardContent className="p-0">
                        {logs.data.length === 0 ? (
                            <EmptyState
                                icon={<ScrollText className="h-6 w-6" />}
                                title="Nenhum registro encontrado"
                                description="Nenhum evento de auditoria corresponde aos filtros informados."
                            />
                        ) : (
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeaderCell>Data/Hora</TableHeaderCell>
                                        <TableHeaderCell>Usuário</TableHeaderCell>
                                        <TableHeaderCell>Ação</TableHeaderCell>
                                        <TableHeaderCell>Entidade</TableHeaderCell>
                                        <TableHeaderCell>Resumo</TableHeaderCell>
                                        <TableHeaderCell>IP</TableHeaderCell>
                                        <TableHeaderCell className="text-right">Metadados</TableHeaderCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {logs.data.map((log) => (
                                        <TableRow key={log.id}>
                                            <TableCell className="whitespace-nowrap text-xs text-slate-500 tabular-nums">
                                                {formatDateTimeBR(log.created_at, tz)}
                                            </TableCell>
                                            <TableCell>
                                                {log.user ? (
                                                    <div>
                                                        <p className="text-sm font-medium text-slate-900">
                                                            {log.user.name}
                                                        </p>
                                                        <p className="text-xs text-slate-400">{log.user.email}</p>
                                                    </div>
                                                ) : (
                                                    <span className="text-xs text-slate-400">Sistema</span>
                                                )}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                <Badge tone={actionTone(log.action)} className="font-mono">
                                                    {log.action}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap font-mono text-xs text-slate-600">
                                                {log.entity_type}
                                                {log.entity_id !== null && (
                                                    <span className="text-slate-400">#{log.entity_id}</span>
                                                )}
                                            </TableCell>
                                            <TableCell className="max-w-md">
                                                <p className="truncate text-sm text-slate-700" title={log.summary}>
                                                    {log.summary}
                                                </p>
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap font-mono text-xs text-slate-500">
                                                {log.ip_address ?? '—'}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    onClick={() => {
                                                        setCopied(false);
                                                        setSelectedLog(log);
                                                    }}
                                                >
                                                    {log.metadata_json ? (
                                                        <>
                                                            <Code2 className="h-3.5 w-3.5 text-artemis-600" />
                                                            JSON
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Eye className="h-3.5 w-3.5 text-slate-500" />
                                                            Ver
                                                        </>
                                                    )}
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                        <Pagination paginated={logs} />
                    </CardContent>
                </Card>
            </div>

            {/* Metadata Viewer Modal */}
            <Modal
                open={selectedLog !== null}
                onClose={() => setSelectedLog(null)}
                title={selectedLog ? `Evento #${selectedLog.id} — ${selectedLog.action}` : 'Detalhes da Auditoria'}
                description={selectedLog ? formatDateTimeBR(selectedLog.created_at, tz) : undefined}
                size="lg"
                footer={
                    <>
                        {selectedLog?.metadata_json && (
                            <Button variant="outline" onClick={handleCopyJson}>
                                {copied ? (
                                    <>
                                        <Check className="h-4 w-4 text-emerald-600" />
                                        Copiado!
                                    </>
                                ) : (
                                    <>
                                        <Copy className="h-4 w-4" />
                                        Copiar JSON
                                    </>
                                )}
                            </Button>
                        )}
                        <Button onClick={() => setSelectedLog(null)}>Fechar</Button>
                    </>
                }
            >
                {selectedLog && (
                    <div className="space-y-4">
                        <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-2">
                            <div>
                                <p className="font-semibold uppercase tracking-wide text-slate-400">Usuário</p>
                                <p className="mt-0.5 font-medium text-slate-900">
                                    {selectedLog.user
                                        ? `${selectedLog.user.name} (${selectedLog.user.email})`
                                        : 'Sistema'}
                                </p>
                            </div>
                            <div>
                                <p className="font-semibold uppercase tracking-wide text-slate-400">Entidade</p>
                                <p className="mt-0.5 font-mono text-slate-900">
                                    {selectedLog.entity_type}
                                    {selectedLog.entity_id !== null ? `#${selectedLog.entity_id}` : ''}
                                </p>
                            </div>
                            <div>
                                <p className="font-semibold uppercase tracking-wide text-slate-400">Endereço IP</p>
                                <p className="mt-0.5 font-mono text-slate-900">{selectedLog.ip_address ?? '—'}</p>
                            </div>
                            <div>
                                <p className="font-semibold uppercase tracking-wide text-slate-400">Ação</p>
                                <div className="mt-0.5">
                                    <Badge tone={actionTone(selectedLog.action)} className="font-mono">
                                        {selectedLog.action}
                                    </Badge>
                                </div>
                            </div>
                            <div className="sm:col-span-2">
                                <p className="font-semibold uppercase tracking-wide text-slate-400">Resumo</p>
                                <p className="mt-0.5 text-sm text-slate-800">{selectedLog.summary}</p>
                            </div>
                        </div>

                        <div>
                            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                                Payload de Metadados (JSON)
                            </p>
                            {selectedLog.metadata_json ? (
                                <pre className="max-h-80 overflow-auto rounded-lg bg-slate-900 p-4 font-mono text-xs leading-relaxed text-emerald-200">
                                    {formatMetadataJson(selectedLog.metadata_json)}
                                </pre>
                            ) : (
                                <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                                    Este evento não possui metadados JSON adicionais.
                                </p>
                            )}
                        </div>
                    </div>
                )}
            </Modal>
        </AppLayout>
    );
}
