import { Badge } from '@/components/ui';
import type { DreGroup, FinancialEntryStatus, FinancialKind, PurchaseStatus } from '@/types/erp';

export function PurchaseStatusBadge({ status }: { status: PurchaseStatus }) {
    switch (status) {
        case 'draft':
            return <Badge tone="slate">Rascunho</Badge>;
        case 'ordered':
            return <Badge tone="blue">Pedido Enviado</Badge>;
        case 'received':
            return <Badge tone="emerald">Recebido</Badge>;
        case 'cancelled':
            return <Badge tone="rose">Cancelado</Badge>;
    }
}

export function FinancialEntryStatusBadge({
    status,
    dueDate,
    today,
}: {
    status: FinancialEntryStatus;
    dueDate: string;
    today: string;
}) {
    if (status === 'paid') {
        return <Badge tone="emerald">Liquidado</Badge>;
    }
    if (status === 'cancelled') {
        return <Badge tone="slate">Cancelado</Badge>;
    }
    if (dueDate.slice(0, 10) < today.slice(0, 10)) {
        return <Badge tone="rose">Vencido</Badge>;
    }
    return <Badge tone="amber">Em Aberto</Badge>;
}

export function FinancialKindBadge({ kind }: { kind: FinancialKind }) {
    return kind === 'receita' ? <Badge tone="emerald">Receita</Badge> : <Badge tone="rose">Despesa</Badge>;
}

export function dreGroupLabel(group: DreGroup): string {
    switch (group) {
        case 'receita_vendas':
            return 'Receita de Vendas';
        case 'estorno':
            return 'Estornos / Devoluções';
        case 'outras_receitas':
            return 'Outras Receitas';
        case 'cmv_estoque':
            return 'CMV / Compra de Estoque';
        case 'despesa_operacional':
            return 'Despesa Operacional';
    }
}

export function DreGroupBadge({ group }: { group: DreGroup }) {
    switch (group) {
        case 'receita_vendas':
            return <Badge tone="emerald">{dreGroupLabel(group)}</Badge>;
        case 'outras_receitas':
            return <Badge tone="blue">{dreGroupLabel(group)}</Badge>;
        case 'estorno':
            return <Badge tone="rose">{dreGroupLabel(group)}</Badge>;
        case 'cmv_estoque':
            return <Badge tone="slate">{dreGroupLabel(group)}</Badge>;
        case 'despesa_operacional':
            return <Badge tone="amber">{dreGroupLabel(group)}</Badge>;
    }
}
