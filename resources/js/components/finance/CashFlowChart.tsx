import { useState } from 'react';
import { formatBRL, formatDateBR } from '@/lib/format';

export interface CashFlowDayPoint {
    date: string;
    realized_in_cents: number;
    realized_out_cents: number;
    realized_net_cents: number;
    cumulative_realized_cents: number;
    projected_in_cents: number;
    projected_out_cents: number;
    projected_net_cents: number;
    cumulative_projected_cents: number;
    has_activity: boolean;
}

export interface CashFlowChartProps {
    days: CashFlowDayPoint[];
    mode: 'realized' | 'projected' | 'combined';
}

export function CashFlowChart({ days, mode }: CashFlowChartProps) {
    const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

    const points = days.map((day) => {
        const inflow =
            mode === 'realized'
                ? day.realized_in_cents
                : mode === 'projected'
                  ? day.projected_in_cents
                  : day.realized_in_cents + day.projected_in_cents;
        const outflow =
            mode === 'realized'
                ? day.realized_out_cents
                : mode === 'projected'
                  ? day.projected_out_cents
                  : day.realized_out_cents + day.projected_out_cents;
        return {
            ...day,
            inflow,
            outflow,
            net: inflow - outflow,
        };
    });

    const maxValue = points.reduce((max, p) => Math.max(max, p.inflow, p.outflow), 0);

    if (points.length === 0 || maxValue === 0) {
        return (
            <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 text-sm text-slate-500">
                Sem movimentações no período selecionado para exibir no gráfico.
            </div>
        );
    }

    const svgWidth = Math.max(640, points.length * 24);
    const svgHeight = 230;
    const padLeft = 12;
    const padRight = 12;
    const padTop = 18;
    const padBottom = 34;
    const chartWidth = svgWidth - padLeft - padRight;
    const chartHeight = svgHeight - padTop - padBottom;
    const slotWidth = chartWidth / points.length;
    const barWidth = Math.max(4, Math.min(14, slotWidth * 0.36));

    const labelStep = Math.max(1, Math.ceil(points.length / 10));
    const hovered = hoveredIndex !== null ? points[hoveredIndex] : null;

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
                        Entradas
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" />
                        Saídas
                    </span>
                </div>
                {hovered ? (
                    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-100 px-3 py-1 font-medium tabular-nums">
                        <span className="text-slate-900">{formatDateBR(hovered.date)}</span>
                        <span className="text-emerald-700">Entradas: {formatBRL(hovered.inflow)}</span>
                        <span className="text-rose-700">Saídas: {formatBRL(hovered.outflow)}</span>
                        <span className={hovered.net >= 0 ? 'text-artemis-700' : 'text-rose-700'}>
                            Líquido: {formatBRL(hovered.net)}
                        </span>
                    </div>
                ) : (
                    <span className="text-slate-400">Passe o mouse sobre um dia para ver os detalhes</span>
                )}
            </div>

            <div className="w-full overflow-x-auto">
                <svg
                    viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                    className="h-56 w-full min-w-[600px]"
                    role="img"
                    aria-label="Gráfico de entradas e saídas diárias do fluxo de caixa"
                >
                    {[0.25, 0.5, 0.75, 1].map((ratio) => {
                        const y = padTop + chartHeight * (1 - ratio);
                        return (
                            <line
                                key={ratio}
                                x1={padLeft}
                                y1={y}
                                x2={svgWidth - padRight}
                                y2={y}
                                stroke="#e2e8f0"
                                strokeDasharray="3 3"
                            />
                        );
                    })}

                    <line
                        x1={padLeft}
                        y1={padTop + chartHeight}
                        x2={svgWidth - padRight}
                        y2={padTop + chartHeight}
                        stroke="#cbd5e1"
                    />

                    {points.map((point, index) => {
                        const slotX = padLeft + index * slotWidth;
                        const center = slotX + slotWidth / 2;
                        const inHeight = Math.round((point.inflow / maxValue) * chartHeight);
                        const outHeight = Math.round((point.outflow / maxValue) * chartHeight);
                        const isHovered = hoveredIndex === index;

                        return (
                            <g
                                key={point.date}
                                onMouseEnter={() => setHoveredIndex(index)}
                                onMouseLeave={() => setHoveredIndex(null)}
                                className="cursor-pointer"
                            >
                                <rect
                                    x={slotX}
                                    y={padTop}
                                    width={slotWidth}
                                    height={chartHeight}
                                    fill={isHovered ? '#f1f5f9' : 'transparent'}
                                    rx={4}
                                />

                                {point.inflow > 0 && (
                                    <rect
                                        x={center - barWidth - 1}
                                        y={padTop + chartHeight - Math.max(2, inHeight)}
                                        width={barWidth}
                                        height={Math.max(2, inHeight)}
                                        rx={2}
                                        fill="#10b981"
                                        opacity={isHovered ? 1 : 0.88}
                                    />
                                )}

                                {point.outflow > 0 && (
                                    <rect
                                        x={center + 1}
                                        y={padTop + chartHeight - Math.max(2, outHeight)}
                                        width={barWidth}
                                        height={Math.max(2, outHeight)}
                                        rx={2}
                                        fill="#f43f5e"
                                        opacity={isHovered ? 1 : 0.88}
                                    />
                                )}

                                {(index % labelStep === 0 || index === points.length - 1) && (
                                    <text
                                        x={center}
                                        y={svgHeight - 10}
                                        textAnchor="middle"
                                        fill="#64748b"
                                        fontSize="10"
                                    >
                                        {formatDateBR(point.date).slice(0, 5)}
                                    </text>
                                )}
                            </g>
                        );
                    })}
                </svg>
            </div>
        </div>
    );
}
