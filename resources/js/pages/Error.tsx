import { Link, usePage } from '@inertiajs/react';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { Badge, Button, Card, CardContent } from '@/components/ui';
import type { SharedPageProps } from '@/types/erp';

interface Props {
    error: {
        status: number;
        message: string;
    };
}

function defaultTitle(status: number): string {
    switch (status) {
        case 403:
            return 'Acesso não autorizado';
        case 404:
            return 'Página não encontrada';
        case 419:
            return 'Sessão expirada';
        case 500:
            return 'Erro interno do servidor';
        default:
            return 'Ocorreu um problema';
    }
}

export default function Error({ error }: Props) {
    const page = usePage<SharedPageProps>();
    const isAuthenticated = Boolean(page.props?.auth?.user);

    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
            <Card className="w-full max-w-md">
                <CardContent className="p-8 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
                        <AlertTriangle className="h-6 w-6" />
                    </div>
                    <div className="mt-4">
                        <Badge tone="rose">Erro {error.status}</Badge>
                    </div>
                    <h1 className="mt-3 text-lg font-semibold text-slate-900">{defaultTitle(error.status)}</h1>
                    <p className="mt-1.5 text-sm text-slate-600">{error.message}</p>
                    <div className="mt-6 flex justify-center">
                        <Link href={isAuthenticated ? '/dashboard' : '/login'}>
                            <Button variant="primary">
                                <ArrowLeft className="h-4 w-4" />
                                {isAuthenticated ? 'Voltar ao Dashboard' : 'Ir para Login'}
                            </Button>
                        </Link>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
