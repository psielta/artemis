import { useForm, usePage } from '@inertiajs/react';
import { Building2, Receipt, Save, ShieldAlert, Sliders } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
    Badge,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
    Input,
    Select,
} from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';
import { formatBps, formatDateTimeBR } from '@/lib/format';
import type { CompanySettings, CostMethod, SharedPageProps } from '@/types/erp';

interface SettingsIndexProps {
    settings: CompanySettings;
    can_edit: boolean;
}

const BRAZIL_STATES = [
    'AC',
    'AL',
    'AP',
    'AM',
    'BA',
    'CE',
    'DF',
    'ES',
    'GO',
    'MA',
    'MT',
    'MS',
    'MG',
    'PA',
    'PB',
    'PR',
    'PE',
    'PI',
    'RJ',
    'RN',
    'RS',
    'RO',
    'RR',
    'SC',
    'SP',
    'SE',
    'TO',
].map((uf) => ({ value: uf, label: uf }));

const TIMEZONE_OPTIONS = [
    { value: 'America/Sao_Paulo', label: 'Brasília / São Paulo (America/Sao_Paulo)' },
    { value: 'America/Manaus', label: 'Amazonas (America/Manaus)' },
    { value: 'America/Cuiaba', label: 'Mato Grosso (America/Cuiaba)' },
    { value: 'America/Belem', label: 'Pará (America/Belem)' },
    { value: 'America/Fortaleza', label: 'Nordeste (America/Fortaleza)' },
    { value: 'America/Recife', label: 'Pernambuco (America/Recife)' },
    { value: 'America/Rio_Branco', label: 'Acre (America/Rio_Branco)' },
    { value: 'UTC', label: 'UTC' },
];

const COST_METHOD_OPTIONS = [
    { value: 'weighted_avg', label: 'Custo Médio Ponderado (Recomendado)' },
    { value: 'last_cost', label: 'Último Custo de Compra' },
];

function bpsToPercentInput(bps: number): string {
    const whole = Math.floor(bps / 100);
    const frac = Math.abs(bps % 100)
        .toString()
        .padStart(2, '0');
    return `${whole},${frac}`;
}

function parsePercentInputToBps(raw: string): number {
    const cleaned = raw.replace(/[%\s]/g, '').replace(',', '.');
    if (!cleaned) {
        return 0;
    }
    const parts = cleaned.split('.');
    const intPart = Number.parseInt(parts[0].replace(/\D/g, '') || '0', 10);
    const fracRaw = (parts[1] ?? '').replace(/\D/g, '');
    const fracPart = Number.parseInt(`${fracRaw}00`.slice(0, 2), 10);
    if (Number.isNaN(intPart) || Number.isNaN(fracPart)) {
        return 0;
    }
    return Math.min(10000, Math.max(0, intPart * 100 + fracPart));
}

export default function SettingsIndex({ settings, can_edit }: SettingsIndexProps) {
    const { company } = usePage<SharedPageProps>().props;
    const tz = company.timezone || 'America/Sao_Paulo';

    const [discountPctText, setDiscountPctText] = useState(() => bpsToPercentInput(settings.max_operator_discount_bps));

    const form = useForm({
        trade_name: settings.trade_name,
        legal_name: settings.legal_name,
        cnpj: settings.cnpj,
        state_registration: settings.state_registration ?? '',
        phone: settings.phone ?? '',
        email: settings.email ?? '',
        address: settings.address ?? '',
        city: settings.city ?? '',
        state: settings.state ?? '',
        zip_code: settings.zip_code ?? '',
        receipt_footer: settings.receipt_footer,
        allow_negative_stock: settings.allow_negative_stock,
        cost_method: settings.cost_method as CostMethod,
        max_operator_discount_bps: settings.max_operator_discount_bps,
        default_credit_due_days: settings.default_credit_due_days,
        timezone: settings.timezone,
    });

    function handleDiscountChange(value: string) {
        setDiscountPctText(value);
        form.setData('max_operator_discount_bps', parsePercentInputToBps(value));
    }

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        if (!can_edit) {
            return;
        }
        form.put('/configuracoes');
    }

    return (
        <AppLayout
            title="Configurações da Empresa"
            subtitle={`Parâmetros cadastrais, regras operacionais do PDV/Estoque e cupom não-fiscal`}
            actions={
                <span className="hidden text-xs text-slate-500 sm:inline">
                    Última atualização: {formatDateTimeBR(settings.updated_at, tz)}
                </span>
            }
        >
            <div className="mx-auto max-w-5xl space-y-6">
                {!can_edit && (
                    <div className="flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
                        <ShieldAlert className="h-4 w-4 shrink-0 text-blue-600" />
                        <span>
                            Modo somente leitura: gerentes podem visualizar as configurações da empresa, mas apenas
                            administradores têm permissão para salvar alterações.
                        </span>
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-6">
                    {/* Identificação & Endereço */}
                    <Card>
                        <CardHeader>
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-artemis-50 text-artemis-600">
                                    <Building2 className="h-4 w-4" />
                                </div>
                                <div>
                                    <CardTitle>Dados da Empresa</CardTitle>
                                    <CardDescription>
                                        Informações exibidas no cabeçalho do sistema, relatórios e cupom não-fiscal
                                    </CardDescription>
                                </div>
                            </div>
                            <Badge tone={can_edit ? 'emerald' : 'slate'}>
                                {can_edit ? 'Edição liberada' : 'Somente leitura'}
                            </Badge>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <Input
                                    label="Nome Fantasia"
                                    name="trade_name"
                                    required
                                    disabled={!can_edit}
                                    value={form.data.trade_name}
                                    onChange={(e) => form.setData('trade_name', e.target.value)}
                                    error={form.errors.trade_name}
                                />
                                <Input
                                    label="Razão Social"
                                    name="legal_name"
                                    required
                                    disabled={!can_edit}
                                    value={form.data.legal_name}
                                    onChange={(e) => form.setData('legal_name', e.target.value)}
                                    error={form.errors.legal_name}
                                />
                            </div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                <Input
                                    label="CNPJ"
                                    name="cnpj"
                                    required
                                    disabled={!can_edit}
                                    placeholder="00.000.000/0000-00"
                                    value={form.data.cnpj}
                                    onChange={(e) => form.setData('cnpj', e.target.value)}
                                    error={form.errors.cnpj}
                                />
                                <Input
                                    label="Inscrição Estadual (IE)"
                                    name="state_registration"
                                    disabled={!can_edit}
                                    value={form.data.state_registration}
                                    onChange={(e) => form.setData('state_registration', e.target.value)}
                                    error={form.errors.state_registration}
                                />
                                <Input
                                    label="Telefone"
                                    name="phone"
                                    disabled={!can_edit}
                                    value={form.data.phone}
                                    onChange={(e) => form.setData('phone', e.target.value)}
                                    error={form.errors.phone}
                                />
                            </div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <Input
                                    label="E-mail Comercial"
                                    name="email"
                                    type="email"
                                    disabled={!can_edit}
                                    value={form.data.email}
                                    onChange={(e) => form.setData('email', e.target.value)}
                                    error={form.errors.email}
                                />
                                <Input
                                    label="Endereço Completo"
                                    name="address"
                                    disabled={!can_edit}
                                    value={form.data.address}
                                    onChange={(e) => form.setData('address', e.target.value)}
                                    error={form.errors.address}
                                />
                            </div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                                <div className="sm:col-span-6">
                                    <Input
                                        label="Cidade"
                                        name="city"
                                        disabled={!can_edit}
                                        value={form.data.city}
                                        onChange={(e) => form.setData('city', e.target.value)}
                                        error={form.errors.city}
                                    />
                                </div>
                                <div className="sm:col-span-2">
                                    <Select
                                        label="UF"
                                        name="state"
                                        placeholder="UF"
                                        disabled={!can_edit}
                                        value={form.data.state}
                                        onChange={(e) => form.setData('state', e.target.value)}
                                        options={BRAZIL_STATES}
                                        error={form.errors.state}
                                    />
                                </div>
                                <div className="sm:col-span-4">
                                    <Input
                                        label="CEP"
                                        name="zip_code"
                                        disabled={!can_edit}
                                        placeholder="00000-000"
                                        value={form.data.zip_code}
                                        onChange={(e) => form.setData('zip_code', e.target.value)}
                                        error={form.errors.zip_code}
                                    />
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Parâmetros Operacionais */}
                    <Card>
                        <CardHeader>
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                                    <Sliders className="h-4 w-4" />
                                </div>
                                <div>
                                    <CardTitle>Regras Operacionais — PDV, Estoque e Crediário</CardTitle>
                                    <CardDescription>
                                        Políticas aplicadas automaticamente nas transações do ERP e PDV
                                    </CardDescription>
                                </div>
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-5">
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <Select
                                    label="Método de Custeio no Recebimento de Compras"
                                    name="cost_method"
                                    required
                                    disabled={!can_edit}
                                    value={form.data.cost_method}
                                    onChange={(e) => form.setData('cost_method', e.target.value as CostMethod)}
                                    options={COST_METHOD_OPTIONS}
                                    error={form.errors.cost_method}
                                    hint="Define como o custo unitário do produto é recalculado ao receber uma compra."
                                />
                                <Select
                                    label="Fuso Horário Operacional"
                                    name="timezone"
                                    required
                                    disabled={!can_edit}
                                    value={form.data.timezone}
                                    onChange={(e) => form.setData('timezone', e.target.value)}
                                    options={TIMEZONE_OPTIONS}
                                    error={form.errors.timezone}
                                    hint="Usado no fechamento diário, Dashboard e exibição de datas."
                                />
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <Input
                                    label="Desconto Máximo do Operador de Caixa (%)"
                                    name="max_operator_discount_bps"
                                    disabled={!can_edit}
                                    suffixAddon="%"
                                    className="tabular-nums"
                                    value={discountPctText}
                                    onChange={(e) => handleDiscountChange(e.target.value)}
                                    error={form.errors.max_operator_discount_bps}
                                    hint={`Valor atual salvo: ${formatBps(form.data.max_operator_discount_bps)} (${form.data.max_operator_discount_bps} bps). Gerentes e admins não sofrem este teto.`}
                                />
                                <Input
                                    label="Prazo Padrão do Crediário (dias)"
                                    name="default_credit_due_days"
                                    type="number"
                                    min={0}
                                    max={365}
                                    required
                                    disabled={!can_edit}
                                    suffixAddon="dias"
                                    className="tabular-nums"
                                    value={String(form.data.default_credit_due_days)}
                                    onChange={(e) =>
                                        form.setData(
                                            'default_credit_due_days',
                                            Number.parseInt(e.target.value || '0', 10) || 0,
                                        )
                                    }
                                    error={form.errors.default_credit_due_days}
                                    hint="Intervalo padrão de vencimento das parcelas de vendas no crediário."
                                />
                            </div>

                            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                                <label className="flex items-start gap-3 text-sm">
                                    <input
                                        type="checkbox"
                                        disabled={!can_edit}
                                        checked={form.data.allow_negative_stock}
                                        onChange={(e) => form.setData('allow_negative_stock', e.target.checked)}
                                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-artemis-600 focus:ring-artemis-500 disabled:opacity-60"
                                    />
                                    <span>
                                        <span className="block font-semibold text-slate-900">
                                            Permitir estoque negativo
                                        </span>
                                        <span className="mt-0.5 block text-xs text-slate-600">
                                            Quando desativado (padrão seguro), vendas e saídas acima do saldo disponível
                                            são bloqueadas atomicamente com erro 422.
                                        </span>
                                    </span>
                                </label>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Cupom Não-Fiscal */}
                    <Card>
                        <CardHeader>
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                                    <Receipt className="h-4 w-4" />
                                </div>
                                <div>
                                    <CardTitle>Cupom Não-Fiscal (80mm)</CardTitle>
                                    <CardDescription>
                                        Mensagem impressa no rodapé de todos os cupons emitidos no PDV
                                    </CardDescription>
                                </div>
                            </div>
                        </CardHeader>
                        <CardContent className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                            <div className="space-y-1.5 lg:col-span-7">
                                <label htmlFor="receipt_footer" className="block text-sm font-medium text-slate-700">
                                    Rodapé do Cupom <span className="text-rose-600">*</span>
                                </label>
                                <textarea
                                    id="receipt_footer"
                                    name="receipt_footer"
                                    rows={4}
                                    required
                                    disabled={!can_edit}
                                    value={form.data.receipt_footer}
                                    onChange={(e) => form.setData('receipt_footer', e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-artemis-600 focus:outline-none focus:ring-2 focus:ring-artemis-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
                                />
                                {form.errors.receipt_footer && (
                                    <p className="text-xs font-medium text-rose-600">{form.errors.receipt_footer}</p>
                                )}
                            </div>
                            <div className="lg:col-span-5">
                                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
                                    Pré-visualização do Cabeçalho &amp; Rodapé
                                </p>
                                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-700">
                                    <p className="text-center font-bold text-slate-900">
                                        {form.data.trade_name || 'Nome Fantasia'}
                                    </p>
                                    <p className="text-center text-[10px]">
                                        {form.data.legal_name} · CNPJ {form.data.cnpj}
                                    </p>
                                    <p className="text-center text-[10px] text-slate-500">
                                        {[form.data.address, form.data.city, form.data.state]
                                            .filter(Boolean)
                                            .join(' — ')}
                                    </p>
                                    <p className="my-2 border-y border-dashed border-slate-300 py-1 text-center text-[10px] text-slate-400">
                                        *** ITENS E PAGAMENTOS ***
                                    </p>
                                    <p className="text-center whitespace-pre-wrap text-slate-800">
                                        {form.data.receipt_footer}
                                    </p>
                                </div>
                            </div>
                        </CardContent>
                        {can_edit && (
                            <CardFooter>
                                <Button type="submit" loading={form.processing}>
                                    <Save className="h-4 w-4" />
                                    Salvar Configurações
                                </Button>
                            </CardFooter>
                        )}
                    </Card>
                </form>
            </div>
        </AppLayout>
    );
}
