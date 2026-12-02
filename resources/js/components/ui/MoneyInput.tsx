import { useEffect, useState } from 'react';
import { parseMoneyToCents } from '@/lib/format';
import { Input } from './Input';

export interface MoneyInputProps {
    label?: string;
    name?: string;
    valueCents: number;
    onChangeCents: (cents: number) => void;
    error?: string;
    hint?: string;
    required?: boolean;
    disabled?: boolean;
    placeholder?: string;
}

function formatCentsForInput(cents: number): string {
    return (cents / 100).toFixed(2).replace('.', ',');
}

export function MoneyInput({
    label,
    name,
    valueCents,
    onChangeCents,
    error,
    hint,
    required,
    disabled,
    placeholder = '0,00',
}: MoneyInputProps) {
    const [text, setText] = useState(() => formatCentsForInput(valueCents));
    const [focused, setFocused] = useState(false);

    useEffect(() => {
        if (!focused) {
            setText(formatCentsForInput(valueCents));
        }
    }, [valueCents, focused]);

    return (
        <Input
            label={label}
            name={name}
            type="text"
            inputMode="decimal"
            prefixAddon="R$"
            className="tabular-nums text-right"
            value={text}
            placeholder={placeholder}
            required={required}
            disabled={disabled}
            error={error}
            hint={hint}
            onFocus={() => setFocused(true)}
            onBlur={() => {
                setFocused(false);
                const parsed = parseMoneyToCents(text);
                onChangeCents(parsed);
                setText(formatCentsForInput(parsed));
            }}
            onChange={(event) => {
                const raw = event.target.value;
                setText(raw);
                onChangeCents(parseMoneyToCents(raw));
            }}
        />
    );
}
