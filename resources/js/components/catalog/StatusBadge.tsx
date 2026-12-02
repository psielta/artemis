import { Badge, type BadgeTone } from '@/components/ui';
import type { StockMovementType, Unit } from '@/types/erp';

export function ActiveBadge({ active }: { active: boolean }) {
    return <Badge tone={active ? 'emerald' : 'slate'}>{active ? 'Ativo' : 'Inativo'}</Badge>;
}

export function StockAlertBadge({ stockMilli, minStockMilli }: { stockMilli: number; minStockMilli: number }) {
    if (stockMilli < 0) {
        return <Badge tone="rose">Negativo</Badge>;
    }
    if (stockMilli === 0) {
        return <Badge tone="rose">Zerado</Badge>;
    }
    if (minStockMilli > 0 && stockMilli <= minStockMilli) {
        return <Badge tone="amber">Estoque Baixo</Badge>;
    }
    return <Badge tone="emerald">Normal</Badge>;
}

export function movementTypeLabel(type: StockMovementType): string {
    switch (type) {
        case 'entrada':
            return 'Entrada';
        case 'saida':
            return 'Saída';
        case 'ajuste':
            return 'Ajuste';
        case 'venda':
            return 'Venda';
        case 'estorno_venda':
            return 'Estorno Venda';
        case 'compra':
            return 'Compra';
    }
}

export function movementTypeTone(type: StockMovementType): BadgeTone {
    switch (type) {
        case 'entrada':
        case 'estorno_venda':
            return 'emerald';
        case 'saida':
            return 'rose';
        case 'ajuste':
            return 'amber';
        case 'venda':
        case 'compra':
            return 'blue';
    }
}

export function MovementTypeBadge({ type }: { type: StockMovementType }) {
    return <Badge tone={movementTypeTone(type)}>{movementTypeLabel(type)}</Badge>;
}

export function unitLabel(unit: Unit): string {
    switch (unit) {
        case 'UN':
            return 'UN — Unidade';
        case 'KG':
            return 'KG — Quilograma';
        case 'CX':
            return 'CX — Caixa';
        case 'LT':
            return 'LT — Litro';
    }
}

export function calculateMarginBps(costCents: number, saleCents: number): number {
    if (saleCents <= 0) {
        return 0;
    }
    return Math.trunc(((saleCents - costCents) * 10000) / saleCents);
}
