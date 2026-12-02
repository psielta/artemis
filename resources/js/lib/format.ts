import type { PaymentMethod, Role } from '@/types/erp';

const brlFormatter = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
});

const intFormatter = new Intl.NumberFormat('pt-BR', {
    maximumFractionDigits: 0,
});

const qtyFracFormatter = new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
});

const percentFormatter = new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

export function formatBRL(cents: number | null | undefined): string {
    if (cents === null || cents === undefined || Number.isNaN(cents)) {
        return brlFormatter.format(0);
    }
    return brlFormatter.format(cents / 100);
}

export function formatQty(milli: number | null | undefined, unit?: string): string {
    const value = milli ?? 0;
    const isDiscrete = unit === 'UN' || unit === 'CX';
    const formatted =
        isDiscrete && value % 1000 === 0 ? intFormatter.format(value / 1000) : qtyFracFormatter.format(value / 1000);
    return unit ? `${formatted} ${unit}` : formatted;
}

export function formatBps(bps: number | null | undefined): string {
    const value = bps ?? 0;
    return `${percentFormatter.format(value / 100)}%`;
}

export function formatDateBR(isoDate: string | null | undefined): string {
    if (!isoDate) {
        return '—';
    }
    const datePart = isoDate.slice(0, 10);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
    if (match) {
        return `${match[3]}/${match[2]}/${match[1]}`;
    }
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) {
        return isoDate;
    }
    return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    }).format(parsed);
}

export function formatDateTimeBR(isoTimestamp: string | null | undefined, timeZone = 'America/Sao_Paulo'): string {
    if (!isoTimestamp) {
        return '—';
    }
    const parsed = new Date(isoTimestamp);
    if (Number.isNaN(parsed.getTime())) {
        return isoTimestamp;
    }
    return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone,
    }).format(parsed);
}

export function formatDocument(doc: string | null | undefined): string {
    if (!doc) {
        return '—';
    }
    const digits = doc.replace(/\D/g, '');
    if (digits.length === 11) {
        return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
    }
    if (digits.length === 14) {
        return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
    }
    return doc;
}

export function parseMoneyToCents(input: string): number {
    const cleaned = input.replace(/[R$\s]/g, '').trim();
    if (!cleaned) {
        return 0;
    }

    const negative = cleaned.startsWith('-');
    const unsigned = negative ? cleaned.slice(1) : cleaned;

    let normalized = unsigned;
    if (unsigned.includes(',') && unsigned.includes('.')) {
        if (unsigned.lastIndexOf(',') > unsigned.lastIndexOf('.')) {
            normalized = unsigned.replace(/\./g, '').replace(',', '.');
        } else {
            normalized = unsigned.replace(/,/g, '');
        }
    } else if (unsigned.includes(',')) {
        normalized = unsigned.replace(',', '.');
    }

    const parts = normalized.split('.');
    const intPart = parts[0].replace(/\D/g, '') || '0';
    const fracRaw = (parts[1] ?? '').replace(/\D/g, '');
    const fracPadded = `${fracRaw}00`.slice(0, 2);

    const cents = Number.parseInt(intPart, 10) * 100 + Number.parseInt(fracPadded, 10);
    if (Number.isNaN(cents)) {
        return 0;
    }
    return negative ? -cents : cents;
}

export function parseQtyToMilli(input: string): number {
    const cleaned = input.trim();
    if (!cleaned) {
        return 0;
    }

    const negative = cleaned.startsWith('-');
    const unsigned = negative ? cleaned.slice(1) : cleaned;
    const normalized = unsigned.replace(',', '.');
    const parts = normalized.split('.');
    const intPart = parts[0].replace(/\D/g, '') || '0';
    const fracRaw = (parts[1] ?? '').replace(/\D/g, '');
    const fracPadded = `${fracRaw}000`.slice(0, 3);

    const milli = Number.parseInt(intPart, 10) * 1000 + Number.parseInt(fracPadded, 10);
    if (Number.isNaN(milli)) {
        return 0;
    }
    return negative ? -milli : milli;
}

export function roleLabel(role: Role): string {
    switch (role) {
        case 'admin':
            return 'Administrador';
        case 'gerente':
            return 'Gerente';
        case 'operador_caixa':
            return 'Operador de Caixa';
        case 'estoquista':
            return 'Estoquista';
    }
}

export function paymentMethodLabel(method: PaymentMethod): string {
    switch (method) {
        case 'dinheiro':
            return 'Dinheiro';
        case 'pix':
            return 'PIX';
        case 'cartao_debito':
            return 'Cartão de Débito';
        case 'cartao_credito':
            return 'Cartão de Crédito';
        case 'crediario':
            return 'Crediário';
        case 'boleto':
            return 'Boleto';
        case 'transferencia':
            return 'Transferência';
    }
}
