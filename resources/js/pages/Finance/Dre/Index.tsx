import { router } from '@inertiajs/react';
import { Calendar, ChevronDown, ChevronRight, FileSpreadsheet, Info, TrendingDown, TrendingUp } from 'lucide-react';
import { Fragment, useState, type FormEvent } from 'react';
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
import { formatBRL, formatBps, formatDateBR } from '@/lib/format';

interface DreCategoryBreakdown {
    category_id: number;
    code: string;
    name: string;
    entries_count: number;
    total_cents: number;
}

interface DreStatement {
    gross_revenue_cents: number;
    discounts_cents: number;
    cancellations_cents: number;
    net_revenue_cents: number;
    cmv_cents: number;
    gross_profit_cents: number;
    gross_margin_bps: number;
    other_revenues_cents: number;
    operating_expenses_cents: number;
    net_result_cents: number;
    net_margin_bps: number;
    excluded_cmv_purchases_cents: number;
    completed_sales_count: number;
    cancelled_sales_count: number;
    other_revenues_by_category: DreCategoryBreakdown[];
    operating_expenses_by_category: DreCategoryBreakdown[];
}

interface DreIndexProps {
    dre: DreStatement;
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

function yearRange(isoDate: string): { from: string; to: string } {
    const year = isoDate.slice(0, 4);
    return { from: `${year}-01-01`, to: `${year}-12-31` };
}

function verticalAnalysisBps(valueCents: number, netRevenueCents: number): number | null {
    if (netRevenueCents <= 0) {
        return null;
    }
    return Math.trunc((valueCents * 10_000) / netRevenueCents);
}

export default function FinanceDreIndex({ dre, from, to, today }: DreIndexProps) {
    const [fromInput, setFromInput] = useState(from);
    const [toInput, setToInput] = useState(to);
    const [expandExpenses, setExpandExpenses] = useState(true);
    const [expandOtherRevenues, setExpandOtherRevenues] = useState(true);

    function applyRange(nextFrom: string, nextTo: string) {
        setFromInput(nextFrom);
        setToInput(nextTo);
        router.get('/financeiro/dre', { from: nextFrom, to: nextTo }, { preserveState: true, replace: true });
    }

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        applyRange(fromInput, toInput);
    }

    function renderVerticalPct(valueCents: number) {
        const bps = verticalAnalysisBps(valueCents, dre.net_revenue_cents);
        if (bps === null) {
            return '—';
        }
        return formatBps(bps);
    }

    const isProfit = dre.net_result_cents >= 0;

    return (
        <AppLayout
            title="DRE Gerencial Simplificado"
            subtitle={`Demonstração do Resultado do Exercício por competência · ${formatDateBR(from)} a ${formatDateBR(to)}`}
        >
            <div className="space-y-6">
                {/* Period Filter & Shortcuts */}
                <Card>
                    <CardContent className="p-4">
                        <form
                            onSubmit={handleSubmit}
                            className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"
                        >
                            <div className="flex flex-wrap items-end gap-3">
                                <Input
                                    label="Competência de"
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
                                    Atualizar DRE
                                </Button>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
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
                                    onClick={() => applyRange(addDays(today, -29), today)}
                                >
                                    Últimos 30 dias
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        const r = yearRange(today);
                                        applyRange(r.from, r.to);
                                    }}
                                >
                                    Ano Atual
                                </Button>
                            </div>
                        </form>
                    </CardContent>
                </Card>

                {/* Top KPI Summary */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                Receita Líquida
                            </p>
                            <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                                {formatBRL(dre.net_revenue_cents)}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                {dre.completed_sales_count} vendas concluídas
                                {dre.cancelled_sales_count > 0 ? ` · ${dre.cancelled_sales_count} estornada(s)` : ''}
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Lucro Bruto</p>
                            <p className="mt-1.5 text-2xl font-bold text-artemis-700 tabular-nums">
                                {formatBRL(dre.gross_profit_cents)}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                Margem Bruta:{' '}
                                <span className="font-semibold text-artemis-700">
                                    {formatBps(dre.gross_margin_bps)}
                                </span>
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                Despesas Operacionais
                            </p>
                            <p className="mt-1.5 text-2xl font-bold text-amber-700 tabular-nums">
                                {formatBRL(dre.operating_expenses_cents)}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                {dre.operating_expenses_by_category.length}{' '}
                                {dre.operating_expenses_by_category.length === 1 ? 'categoria' : 'categorias'} no
                                período
                            </p>
                        </CardContent>
                    </Card>

                    <Card
                        className={isProfit ? 'border-artemis-200 bg-artemis-50/30' : 'border-rose-200 bg-rose-50/30'}
                    >
                        <CardContent className="flex items-start justify-between gap-2">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-600">
                                    Resultado Líquido
                                </p>
                                <p
                                    className={`mt-1.5 text-2xl font-bold tabular-nums ${
                                        isProfit ? 'text-artemis-700' : 'text-rose-700'
                                    }`}
                                >
                                    {formatBRL(dre.net_result_cents)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                                    Margem Líquida:{' '}
                                    <span
                                        className={`font-semibold ${isProfit ? 'text-artemis-700' : 'text-rose-700'}`}
                                    >
                                        {formatBps(dre.net_margin_bps)}
                                    </span>
                                </p>
                            </div>
                            <div
                                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                                    isProfit ? 'bg-artemis-100 text-artemis-700' : 'bg-rose-100 text-rose-700'
                                }`}
                            >
                                {isProfit ? <TrendingUp className="h-5 w-5" /> : <TrendingDown className="h-5 w-5" />}
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* DRE Waterfall Table */}
                <Card>
                    <CardHeader>
                        <div className="flex items-center gap-2.5">
                            <FileSpreadsheet className="h-5 w-5 text-artemis-600" />
                            <div>
                                <CardTitle>Demonstrativo de Resultado — Competência</CardTitle>
                                <CardDescription>
                                    Análise vertical calculada sobre a Receita Líquida (100,00%).
                                </CardDescription>
                            </div>
                        </div>
                        <Badge tone="slate">
                            {formatDateBR(from)} — {formatDateBR(to)}
                        </Badge>
                    </CardHeader>

                    <Table>
                        <TableHead>
                            <TableRow>
                                <TableHeaderCell>Conta / Linha do DRE</TableHeaderCell>
                                <TableHeaderCell numeric className="w-44">
                                    Valor (R$)
                                </TableHeaderCell>
                                <TableHeaderCell numeric className="w-32">
                                    % s/ Rec. Líq.
                                </TableHeaderCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {/* Receita Bruta */}
                            <TableRow>
                                <TableCell className="font-medium text-slate-900">Receita Bruta de Vendas</TableCell>
                                <TableCell numeric className="font-semibold text-slate-900">
                                    {formatBRL(dre.gross_revenue_cents)}
                                </TableCell>
                                <TableCell numeric className="text-slate-500">
                                    {renderVerticalPct(dre.gross_revenue_cents)}
                                </TableCell>
                            </TableRow>

                            {/* Descontos */}
                            <TableRow>
                                <TableCell className="pl-8 text-slate-600">(-) Descontos Concedidos</TableCell>
                                <TableCell numeric className="text-rose-700">
                                    {dre.discounts_cents > 0 ? `- ${formatBRL(dre.discounts_cents)}` : formatBRL(0)}
                                </TableCell>
                                <TableCell numeric className="text-slate-500">
                                    {renderVerticalPct(-dre.discounts_cents)}
                                </TableCell>
                            </TableRow>

                            {/* Vendas Canceladas */}
                            <TableRow>
                                <TableCell className="pl-8 text-slate-600">(-) Vendas Canceladas / Estornos</TableCell>
                                <TableCell numeric className="text-rose-700">
                                    {dre.cancellations_cents > 0
                                        ? `- ${formatBRL(dre.cancellations_cents)}`
                                        : formatBRL(0)}
                                </TableCell>
                                <TableCell numeric className="text-slate-500">
                                    {renderVerticalPct(-dre.cancellations_cents)}
                                </TableCell>
                            </TableRow>

                            {/* Receita Líquida */}
                            <TableRow className="bg-slate-50 font-semibold">
                                <TableCell className="font-semibold text-slate-900">(=) Receita Líquida</TableCell>
                                <TableCell numeric className="font-bold text-slate-900">
                                    {formatBRL(dre.net_revenue_cents)}
                                </TableCell>
                                <TableCell numeric className="font-semibold text-slate-700">
                                    {dre.net_revenue_cents > 0 ? '100,00%' : '—'}
                                </TableCell>
                            </TableRow>

                            {/* CMV */}
                            <TableRow>
                                <TableCell className="pl-8 text-slate-600">
                                    (-) CMV (Custo das Mercadorias Vendidas)
                                </TableCell>
                                <TableCell numeric className="text-rose-700">
                                    {dre.cmv_cents > 0 ? `- ${formatBRL(dre.cmv_cents)}` : formatBRL(0)}
                                </TableCell>
                                <TableCell numeric className="text-slate-500">
                                    {renderVerticalPct(-dre.cmv_cents)}
                                </TableCell>
                            </TableRow>

                            {/* Lucro Bruto */}
                            <TableRow className="bg-artemis-50/50">
                                <TableCell className="font-semibold text-artemis-900">(=) Lucro Bruto</TableCell>
                                <TableCell numeric className="font-bold text-artemis-800">
                                    {formatBRL(dre.gross_profit_cents)}
                                </TableCell>
                                <TableCell numeric className="font-semibold text-artemis-700">
                                    {formatBps(dre.gross_margin_bps)}
                                </TableCell>
                            </TableRow>

                            {/* Outras Receitas (expandable) */}
                            <TableRow
                                className="cursor-pointer"
                                onClick={() => setExpandOtherRevenues((prev) => !prev)}
                            >
                                <TableCell className="font-medium text-slate-800">
                                    <span className="inline-flex items-center gap-1.5">
                                        {dre.other_revenues_by_category.length > 0 ? (
                                            expandOtherRevenues ? (
                                                <ChevronDown className="h-4 w-4 text-slate-400" />
                                            ) : (
                                                <ChevronRight className="h-4 w-4 text-slate-400" />
                                            )
                                        ) : (
                                            <span className="inline-block w-4" />
                                        )}
                                        (+) Outras Receitas
                                    </span>
                                </TableCell>
                                <TableCell numeric className="font-medium text-emerald-700">
                                    {dre.other_revenues_cents > 0
                                        ? `+ ${formatBRL(dre.other_revenues_cents)}`
                                        : formatBRL(0)}
                                </TableCell>
                                <TableCell numeric className="text-slate-500">
                                    {renderVerticalPct(dre.other_revenues_cents)}
                                </TableCell>
                            </TableRow>

                            {expandOtherRevenues &&
                                dre.other_revenues_by_category.map((cat) => (
                                    <Fragment key={`rev-${cat.category_id}`}>
                                        <TableRow className="bg-slate-50/40 text-xs">
                                            <TableCell className="pl-12 text-slate-600">
                                                <span className="font-mono text-slate-400">{cat.code}</span> ·{' '}
                                                {cat.name} <span className="text-slate-400">({cat.entries_count})</span>
                                            </TableCell>
                                            <TableCell numeric className="text-emerald-700">
                                                {formatBRL(cat.total_cents)}
                                            </TableCell>
                                            <TableCell numeric className="text-slate-400">
                                                {renderVerticalPct(cat.total_cents)}
                                            </TableCell>
                                        </TableRow>
                                    </Fragment>
                                ))}

                            {/* Despesas Operacionais (expandable) */}
                            <TableRow className="cursor-pointer" onClick={() => setExpandExpenses((prev) => !prev)}>
                                <TableCell className="font-medium text-slate-800">
                                    <span className="inline-flex items-center gap-1.5">
                                        {dre.operating_expenses_by_category.length > 0 ? (
                                            expandExpenses ? (
                                                <ChevronDown className="h-4 w-4 text-slate-400" />
                                            ) : (
                                                <ChevronRight className="h-4 w-4 text-slate-400" />
                                            )
                                        ) : (
                                            <span className="inline-block w-4" />
                                        )}
                                        (-) Despesas Operacionais
                                    </span>
                                </TableCell>
                                <TableCell numeric className="font-medium text-rose-700">
                                    {dre.operating_expenses_cents > 0
                                        ? `- ${formatBRL(dre.operating_expenses_cents)}`
                                        : formatBRL(0)}
                                </TableCell>
                                <TableCell numeric className="text-slate-500">
                                    {renderVerticalPct(-dre.operating_expenses_cents)}
                                </TableCell>
                            </TableRow>

                            {expandExpenses &&
                                dre.operating_expenses_by_category.map((cat) => (
                                    <Fragment key={`exp-${cat.category_id}`}>
                                        <TableRow className="bg-slate-50/40 text-xs">
                                            <TableCell className="pl-12 text-slate-600">
                                                <span className="font-mono text-slate-400">{cat.code}</span> ·{' '}
                                                {cat.name} <span className="text-slate-400">({cat.entries_count})</span>
                                            </TableCell>
                                            <TableCell numeric className="text-rose-700">
                                                - {formatBRL(cat.total_cents)}
                                            </TableCell>
                                            <TableCell numeric className="text-slate-400">
                                                {renderVerticalPct(-cat.total_cents)}
                                            </TableCell>
                                        </TableRow>
                                    </Fragment>
                                ))}

                            {/* Resultado Líquido */}
                            <TableRow className={isProfit ? 'bg-artemis-100/60' : 'bg-rose-100/60'}>
                                <TableCell
                                    className={`text-base font-bold ${isProfit ? 'text-artemis-900' : 'text-rose-900'}`}
                                >
                                    (=) Resultado Líquido do Período
                                </TableCell>
                                <TableCell
                                    numeric
                                    className={`text-base font-bold ${isProfit ? 'text-artemis-800' : 'text-rose-800'}`}
                                >
                                    {formatBRL(dre.net_result_cents)}
                                </TableCell>
                                <TableCell
                                    numeric
                                    className={`font-bold ${isProfit ? 'text-artemis-800' : 'text-rose-800'}`}
                                >
                                    {formatBps(dre.net_margin_bps)}
                                </TableCell>
                            </TableRow>
                        </TableBody>
                    </Table>
                </Card>

                {/* Accounting Footnote on cmv_estoque exclusion */}
                <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                    <div className="space-y-1">
                        <p className="font-semibold text-slate-800">Nota Contábil — Não duplicação de CMV</p>
                        <p>
                            Lançamentos classificados no grupo{' '}
                            <span className="font-mono text-slate-700">cmv_estoque</span> (como compras de mercadorias
                            para revenda) são automaticamente excluídos das <strong>Despesas Operacionais</strong>, pois
                            seu custo já é apurado na linha de <strong>CMV</strong> no momento da venda dos produtos.
                            {dre.excluded_cmv_purchases_cents > 0 && (
                                <>
                                    {' '}
                                    Compras de estoque no período (informativo):{' '}
                                    <strong className="tabular-nums text-slate-900">
                                        {formatBRL(dre.excluded_cmv_purchases_cents)}
                                    </strong>
                                    .
                                </>
                            )}
                        </p>
                    </div>
                </div>
            </div>
        </AppLayout>
    );
}
