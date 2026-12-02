import { Head, useForm, usePage } from '@inertiajs/react';
import { KeyRound, Lock, Mail, Store } from 'lucide-react';
import type { FormEvent } from 'react';
import { Badge, Button, Card, CardContent, Input } from '@/components/ui';
import type { SharedPageProps } from '@/types/erp';

const DEMO_ACCOUNTS = [
    {
        label: 'Administrador',
        name: 'Carlos Eduardo Mendes',
        email: 'admin@artemis.local',
        tone: 'emerald' as const,
        desc: 'Acesso completo ao ERP, PDV, Financeiro e Usuários',
    },
    {
        label: 'Gerente',
        name: 'Fernanda Lima',
        email: 'gerente@artemis.local',
        tone: 'blue' as const,
        desc: 'Operação completa, Financeiro, DRE e Estornos',
    },
    {
        label: 'Operador de Caixa',
        name: 'Mariana Costa',
        email: 'caixa@artemis.local',
        tone: 'amber' as const,
        desc: 'PDV, abertura/fechamento do próprio caixa e vendas',
    },
    {
        label: 'Estoquista',
        name: 'Rafael Oliveira',
        email: 'estoque@artemis.local',
        tone: 'slate' as const,
        desc: 'Catálogo, movimentações de estoque e compras',
    },
];

export default function Login() {
    const { company } = usePage<SharedPageProps>().props;
    const { data, setData, post, processing, errors } = useForm({
        email: '',
        password: '',
        remember: false,
    });

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        post('/login');
    }

    function fillAccount(email: string) {
        setData({
            email,
            password: 'artemis123',
            remember: false,
        });
    }

    return (
        <>
            <Head title={`Entrar — ${company.trade_name}`} />
            <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 via-white to-artemis-50 px-4 py-10">
                <div className="grid w-full max-w-4xl grid-cols-1 gap-6 lg:grid-cols-12">
                    {/* Login Form */}
                    <Card className="lg:col-span-7">
                        <CardContent className="p-7 sm:p-8">
                            <div className="mb-6 flex items-center gap-3">
                                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-artemis-600 text-white shadow-sm">
                                    <Store className="h-6 w-6" />
                                </div>
                                <div>
                                    <h1 className="text-xl font-bold tracking-tight text-slate-900">
                                        {company.trade_name}
                                    </h1>
                                    <p className="text-xs font-medium text-artemis-700">
                                        Artemis ERP &amp; Frente de Caixa (PDV)
                                    </p>
                                </div>
                            </div>

                            <div className="mb-6">
                                <h2 className="text-lg font-semibold text-slate-900">Acessar sua conta</h2>
                                <p className="mt-1 text-sm text-slate-500">
                                    Informe suas credenciais para iniciar a operação.
                                </p>
                            </div>

                            <form onSubmit={handleSubmit} className="space-y-4">
                                <Input
                                    label="E-mail"
                                    name="email"
                                    type="email"
                                    autoComplete="email"
                                    required
                                    placeholder="seu@email.com"
                                    prefixAddon={<Mail className="h-4 w-4 text-slate-400" />}
                                    value={data.email}
                                    onChange={(event) => setData('email', event.target.value)}
                                    error={errors.email}
                                />

                                <Input
                                    label="Senha"
                                    name="password"
                                    type="password"
                                    autoComplete="current-password"
                                    required
                                    placeholder="••••••••"
                                    prefixAddon={<Lock className="h-4 w-4 text-slate-400" />}
                                    value={data.password}
                                    onChange={(event) => setData('password', event.target.value)}
                                    error={errors.password}
                                />

                                <label className="flex items-center gap-2 text-sm text-slate-600">
                                    <input
                                        type="checkbox"
                                        checked={data.remember}
                                        onChange={(event) => setData('remember', event.target.checked)}
                                        className="h-4 w-4 rounded border-slate-300 text-artemis-600 focus:ring-artemis-500"
                                    />
                                    Manter sessão conectada
                                </label>

                                <Button type="submit" size="lg" loading={processing} className="w-full">
                                    Entrar no sistema
                                </Button>
                            </form>
                        </CardContent>
                    </Card>

                    {/* Demo Accounts Panel */}
                    <Card className="bg-slate-900 text-white border-slate-800 lg:col-span-5">
                        <CardContent className="flex h-full flex-col justify-between p-6">
                            <div>
                                <div className="mb-4 flex items-center gap-2 text-artemis-400">
                                    <KeyRound className="h-4 w-4" />
                                    <span className="text-xs font-semibold uppercase tracking-wider">
                                        Acesso de Demonstração
                                    </span>
                                </div>
                                <p className="mb-4 text-xs leading-relaxed text-slate-300">
                                    Clique em um perfil abaixo para preencher o formulário. Senha padrão:{' '}
                                    <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-artemis-300">
                                        artemis123
                                    </code>
                                </p>
                                <div className="space-y-2.5">
                                    {DEMO_ACCOUNTS.map((acc) => (
                                        <button
                                            key={acc.email}
                                            type="button"
                                            onClick={() => fillAccount(acc.email)}
                                            className="w-full rounded-lg border border-slate-700/80 bg-slate-800/60 p-3 text-left transition-colors hover:border-artemis-500/60 hover:bg-slate-800"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-sm font-semibold text-white">{acc.name}</span>
                                                <Badge tone={acc.tone}>{acc.label}</Badge>
                                            </div>
                                            <p className="mt-0.5 font-mono text-xs text-artemis-300">{acc.email}</p>
                                            <p className="mt-1 text-[11px] text-slate-400">{acc.desc}</p>
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <p className="mt-6 text-[11px] text-slate-400">
                                {company.legal_name} — CNPJ {company.cnpj}
                            </p>
                        </CardContent>
                    </Card>
                </div>
            </div>
        </>
    );
}
