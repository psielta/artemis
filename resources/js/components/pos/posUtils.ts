import { parseQtyToMilli } from '@/lib/format';
import type { Unit } from '@/types/erp';

export const QTY_SCALE = 1000;
export const BPS_SCALE = 10000;

export function computeLineGrossCents(quantityMilli: number, unitPriceCents: number): number {
    if (quantityMilli <= 0 || unitPriceCents <= 0) {
        return 0;
    }
    const prod = BigInt(quantityMilli) * BigInt(unitPriceCents);
    return Number((prod + 500n) / 1000n);
}

export function exceedsDiscountBps(discountCents: number, subtotalCents: number, maxBps: number): boolean {
    if (discountCents <= 0) {
        return false;
    }
    if (subtotalCents <= 0) {
        return true;
    }
    return BigInt(discountCents) * BigInt(BPS_SCALE) > BigInt(subtotalCents) * BigInt(maxBps);
}

export function discountPercentBps(discountCents: number, subtotalCents: number): number {
    if (discountCents <= 0 || subtotalCents <= 0) {
        return 0;
    }
    return Number((BigInt(discountCents) * BigInt(BPS_SCALE)) / BigInt(subtotalCents));
}

export function isDiscreteUnit(unit: Unit): boolean {
    return unit === 'UN' || unit === 'CX';
}

export function isValidQuantityForUnit(unit: Unit, qtyMilli: number): boolean {
    if (qtyMilli <= 0) {
        return false;
    }
    if (isDiscreteUnit(unit) && qtyMilli % QTY_SCALE !== 0) {
        return false;
    }
    return true;
}

export interface ParsedOmnibox {
    qtyMilli: number;
    query: string;
    hasExplicitQty: boolean;
}

export function parseOmniboxInput(raw: string): ParsedOmnibox {
    const trimmed = raw.trim();
    const match = /^(\d+(?:[.,]\d{1,3})?)\s*\*\s*(.+)$/.exec(trimmed);
    if (match) {
        const qtyMilli = parseQtyToMilli(match[1]);
        return {
            qtyMilli,
            query: match[2].trim(),
            hasExplicitQty: true,
        };
    }

    return {
        qtyMilli: QTY_SCALE,
        query: trimmed,
        hasExplicitQty: false,
    };
}

export function readXsrfToken(): string {
    if (typeof document === 'undefined') {
        return '';
    }
    const cookies = document.cookie.split(';');
    for (const part of cookies) {
        const [rawKey, ...rest] = part.trim().split('=');
        if (rawKey === 'XSRF-TOKEN') {
            return decodeURIComponent(rest.join('='));
        }
    }
    return '';
}

export async function posFetchJson<T>(
    url: string,
    init?: RequestInit,
): Promise<{ ok: boolean; status: number; data: T }> {
    const token = readXsrfToken();
    const headers: Record<string, string> = {
        Accept: 'application/json',
    };
    if (init?.body) {
        headers['Content-Type'] = 'application/json';
    }
    if (token) {
        headers['X-XSRF-TOKEN'] = token;
    }

    const response = await fetch(url, {
        credentials: 'same-origin',
        ...init,
        headers: {
            ...headers,
            ...(init?.headers as Record<string, string> | undefined),
        },
    });

    const data = (await response.json().catch(() => ({}))) as T;
    return { ok: response.ok, status: response.status, data };
}
