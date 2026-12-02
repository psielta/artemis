import { usePage } from '@inertiajs/react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';
import type { SharedPageProps } from '@/types/erp';

export default function DashboardIndex() {
    const { auth, company } = usePage<SharedPageProps>().props;

    return (
        <AppLayout title="Dashboard" subtitle={`Visão operacional de ${company.trade_name}`}>
            <Card>
                <CardHeader>
                    <div>
                        <CardTitle>Bem-vindo, {auth.user?.name ?? 'Operador'}</CardTitle>
                        <CardDescription>
                            Painel gerencial Artemis ERP &amp; PDV inicializado com sucesso.
                        </CardDescription>
                    </div>
                </CardHeader>
                <CardContent>
                    <p className="text-sm text-slate-600">
                        Utilize o menu lateral para acessar os módulos de PDV, Estoque, Compras e Financeiro.
                    </p>
                </CardContent>
            </Card>
        </AppLayout>
    );
}
