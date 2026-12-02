import { router } from '@inertiajs/react';
import { ArrowDownCircle, ArrowUpCircle, Calendar, Scale, Wallet } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { CashFlowChart, type CashFlowDayPoint } from '@/components/finance/CashFlowChart';
import {
    Badge,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Input,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeaderCell,
    TableRow,
} from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';
import { formatBRL, formatDateBR } from '@/lib/format';

interface CashFlowSummary {
    opening_balance_cents: number;
    realized_in_cents: number;
    realized_out_cents: number;
    realized_net_cents: number;
    closing_realized_balance_cents: number;
    projected_in_cents: number;
    projected_out_cents: number;
    projected_net_cents: number;
    closing_projected_balance_cents: number;
}

interface CashFlowIndexProps {
    summary: CashFlowSummary;
    days: CashFlowDayPoint[];
    from: string;
    to: string;
    today: string;
}

function addDays(isoDate: string, delta: number): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
    if (!match) {
        return isoDate;
    }
    const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + delta));
    return utc.toISOString().slice(0, 10);
}

function monthRange(isoDate: string, monthOffset = 0): { from: string; to: string } {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
    if (!match) {
        return { from: isoDate, to: isoDate };
    }
    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1 + monthOffset;
    const first = new Date(Date.UTC(year, monthIndex, 1));
    const last = new Date(Date.UTC(year, monthIndex + 1, 0));
    return {
        from: first.toISOString().slice(0, 10),
        to: last.toISOString().slice(0, 10),
    };
}

export default function FinanceCashFlowIndex({ summary, days, from, to, today }: CashFlowIndexProps) {
    const [fromInput, setFromInput] = useState(from);
    const [toInput, setToInput] = useState(to);
    const [chartMode, setChartMode] = useState<'realized' | 'projected' | 'combined'>('combined');
    const [onlyActiveDays, setOnlyActiveDays] = useState(true);

    function applyRange(nextFrom: string, nextTo: string) {
        setFromInput(nextFrom);
        setToInput(nextTo);
        router.get('/financeiro/fluxo-caixa', { from: nextFrom, to: nextTo }, { preserveState: true, replace: true });
    }

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        applyRange(fromInput, toInput);
    }

    const visibleDays = onlyActiveDays ? days.filter((d) => d.has_activity) : days;

    return (
        <AppLayout
            title="Fluxo de Caixa Consolidado"
            subtitle={`Regime de caixa (Realizado por data de baixa + Previsto por vencimento) · ${formatDateBR(from)} a ${formatDateBR(to)}`}
        >
            <div className="space-y-6">
                {/* Period Filter & Presets */}
                <Card>
                    <CardContent className="p-4">
                        <form
                            onSubmit={handleSubmit}
                            className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"
                        >
                            <div className="flex flex-wrap items-end gap-3">
                                <Input
                                    label="De"
                                    type="date"
                                    value={fromInput}
                                    onChange={(e) => setFromInput(e.target.value)}
                                />
                                <Input
                                    label="Até"
                                    type="date"
                                    value={toInput}
                                    onChange={(e) => setToInput(e.target.value)}
                                />
                                <Button type="submit">
                                    <Calendar className="h-4 w-4" />
                                    Aplicar Período
                                </Button>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => applyRange(addDays(today, -30), addDays(today, 15))}
                                >
                                    -30d / +15d
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        const r = monthRange(today, 0);
                                        applyRange(r.from, r.to);
                                    }}
                                >
                                    Mês Atual
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        const r = monthRange(today, -1);
                                        applyRange(r.from, r.to);
                                    }}
                                >
                                    Mês Anterior
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => applyRange(today, addDays(today, 30))}
                                >
                                    Próximos 30 dias
                                </Button>
                            </div>
                        </form>
                    </CardContent>
                </Card>

                {/* Summary KPI Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Card>
                        <CardContent className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Entradas Realizadas
                                </p>
                                <p className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
                                    {formatBRL(summary.realized_in_cents)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                    Previsto: +{formatBRL(summary.projected_in_cents)}
                                </p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                                <ArrowDownCircle className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Saídas Realizadas
                                </p>
                                <p className="mt-1.5 text-2xl font-bold text-rose-700 tabular-nums">
                                    {formatBRL(summary.realized_out_cents)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                    Previsto: -{formatBRL(summary.projected_out_cents)}
                                </p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                                <ArrowUpCircle className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Saldo Realizado Acumulado
                                </p>
                                <p
                                    className={`mt-1.5 text-2xl font-bold tabular-nums ${
                                        summary.closing_realized_balance_cents >= 0
                                            ? 'text-artemis-700'
                                            : 'text-rose-700'
                                    }`}
                                >
                                    {formatBRL(summary.closing_realized_balance_cents)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                    Inicial: {formatBRL(summary.opening_balance_cents)} · Período:{' '}
                                    {summary.realized_net_cents >= 0 ? '+' : ''}
                                    {formatBRL(summary.realized_net_cents)}
                                </p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-artemis-50 text-artemis-600">
                                <Wallet className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Saldo Final Projetado
                                </p>
                                <p
                                    className={`mt-1.5 text-2xl font-bold tabular-nums ${
                                        summary.closing_projected_balance_cents >= 0 ? 'text-blue-700' : 'text-rose-700'
                                    }`}
                                >
                                    {formatBRL(summary.closing_projected_balance_cents)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                    Líquido previsto: {summary.projected_net_cents >= 0 ? '+' : ''}
                                    {formatBRL(summary.projected_net_cents)}
                                </p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                                <Scale className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Chart */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Movimentação Diária (Entradas × Saídas)</CardTitle>
                            <CardDescription>
                                Alterne entre realizado, previsto ou consolidado para analisar a liquidez diária.
                            </CardDescription>
                        </div>
                        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                            {(
                                [
                                    { key: 'combined', label: 'Consolidado' },
                                    { key: 'realized', label: 'Realizado' },
                                    { key: 'projected', label: 'Previsto' },
                                ] as const
                            ).map((option) => (
                                <button
                                    key={option.key}
                                    type="button"
                                    onClick={() => setChartMode(option.key)}
                                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                                        chartMode === option.key
                                            ? 'bg-white text-slate-900 shadow-xs'
                                            : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                >
                                    {option.label}
                                </button>
                            ))}
                        </div>
                    </CardHeader>
                    <CardContent>
                        <CashFlowChart days={days} mode={chartMode} />
                    </CardContent>
                </Card>

                {/* Daily Detailed Table */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Detalhamento Diário</CardTitle>
                            <CardDescription>
                                Saldo inicial antes de {formatDateBR(from)}:{' '}
                                <strong className="tabular-nums">{formatBRL(summary.opening_balance_cents)}</strong>
                            </CardDescription>
                        </div>
                        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                            <input
                                type="checkbox"
                                checked={onlyActiveDays}
                                onChange={(e) => setOnlyActiveDays(e.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-artemis-600 focus:ring-artemis-500"
                            />
                            Mostrar apenas dias com movimento
                        </label>
                    </CardHeader>

                    <Table>
                        <TableHead>
                            <TableRow>
                                <TableHeaderCell>Data</TableHeaderCell>
                                <TableHeaderCell numeric>Entradas (Real.)</TableHeaderCell>
                                <TableHeaderCell numeric>Saídas (Real.)</TableHeaderCell>
                                <TableHeaderCell numeric>Saldo Dia (Real.)</TableHeaderCell>
                                <TableHeaderCell numeric>Acumulado Real.</TableHeaderCell>
                                <TableHeaderCell numeric>Entradas (Prev.)</TableHeaderCell>
                                <TableHeaderCell numeric>Saídas (Prev.)</TableHeaderCell>
                                <TableHeaderCell numeric>Saldo Projetado</TableHeaderCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {visibleDays.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={8} className="py-8 text-center text-sm text-slate-500">
                                        Nenhuma movimentação registrada neste período.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                visibleDays.map((day) => {
                                    const isToday = day.date === today;
                                    return (
                                        <TableRow key={day.date} className={isToday ? 'bg-artemis-50/40' : ''}>
                                            <TableCell className="whitespace-nowrap font-medium text-slate-900">
                                                <div className="flex items-center gap-2">
                                                    <span>{formatDateBR(day.date)}</span>
                                                    {isToday && <Badge tone="emerald">Hoje</Badge>}
                                                </div>
                                            </TableCell>
                                            <TableCell numeric className="text-emerald-700">
                                                {day.realized_in_cents > 0 ? formatBRL(day.realized_in_cents) : '—'}
                                            </TableCell>
                                            <TableCell numeric className="text-rose-700">
                                                {day.realized_out_cents > 0 ? formatBRL(day.realized_out_cents) : '—'}
                                            </TableCell>
                                            <TableCell
                                                numeric
                                                className={`font-medium ${
                                                    day.realized_net_cents > 0
                                                        ? 'text-emerald-700'
                                                        : day.realized_net_cents < 0
                                                          ? 'text-rose-700'
                                                          : 'text-slate-400'
                                                }`}
                                            >
                                                {day.realized_net_cents !== 0 ? formatBRL(day.realized_net_cents) : '—'}
                                            </TableCell>
                                            <TableCell
                                                numeric
                                                className={`font-semibold ${
                                                    day.cumulative_realized_cents >= 0
                                                        ? 'text-slate-900'
                                                        : 'text-rose-700'
                                                }`}
                                            >
                                                {formatBRL(day.cumulative_realized_cents)}
                                            </TableCell>
                                            <TableCell numeric className="text-blue-700">
                                                {day.projected_in_cents > 0 ? formatBRL(day.projected_in_cents) : '—'}
                                            </TableCell>
                                            <TableCell numeric className="text-amber-700">
                                                {day.projected_out_cents > 0 ? formatBRL(day.projected_out_cents) : '—'}
                                            </TableCell>
                                            <TableCell
                                                numeric
                                                className={`font-semibold ${
                                                    day.cumulative_projected_cents >= 0
                                                        ? 'text-blue-800'
                                                        : 'text-rose-700'
                                                }`}
                                            >
                                                {formatBRL(day.cumulative_projected_cents)}
                                            </TableCell>
                                        </TableRow>
                                    );
                                })
                            )}
                        </TableBody>
                    </Table>
                </Card>
            </div>
        </AppLayout>
    );
}
