import { useEffect, useState } from 'react';
import { parseQtyToMilli } from '@/lib/format';
import type { Unit } from '@/types/erp';
import { Input } from './Input';

export interface QtyInputProps {
    label?: string;
    name?: string;
    unit: Unit;
    valueMilli: number;
    onChangeMilli: (milli: number) => void;
    error?: string;
    hint?: string;
    required?: boolean;
    disabled?: boolean;
    allowNegative?: boolean;
}

function formatMilliForInput(milli: number, unit: Unit): string {
    const isDiscrete = unit === 'UN' || unit === 'CX';
    if (isDiscrete) {
        return String(Math.round(milli / 1000));
    }
    return (milli / 1000).toFixed(3).replace('.', ',');
}

export function QtyInput({
    label,
    name,
    unit,
    valueMilli,
    onChangeMilli,
    error,
    hint,
    required,
    disabled,
    allowNegative = false,
}: QtyInputProps) {
    const [text, setText] = useState(() => formatMilliForInput(valueMilli, unit));
    const [focused, setFocused] = useState(false);

    useEffect(() => {
        if (!focused) {
            setText(formatMilliForInput(valueMilli, unit));
        }
    }, [valueMilli, unit, focused]);

    function normalizeValue(raw: string): number {
        let parsed = parseQtyToMilli(raw);
        if (!allowNegative && parsed < 0) {
            parsed = Math.abs(parsed);
        }
        if (unit === 'UN' || unit === 'CX') {
            parsed = Math.round(parsed / 1000) * 1000;
        }
        return parsed;
    }

    return (
        <Input
            label={label}
            name={name}
            type="text"
            inputMode={unit === 'UN' || unit === 'CX' ? 'numeric' : 'decimal'}
            suffixAddon={unit}
            className="tabular-nums text-right"
            value={text}
            required={required}
            disabled={disabled}
            error={error}
            hint={hint}
            onFocus={() => setFocused(true)}
            onBlur={() => {
                setFocused(false);
                const normalized = normalizeValue(text);
                onChangeMilli(normalized);
                setText(formatMilliForInput(normalized, unit));
            }}
            onChange={(event) => {
                const raw = event.target.value;
                setText(raw);
                onChangeMilli(normalizeValue(raw));
            }}
        />
    );
}
