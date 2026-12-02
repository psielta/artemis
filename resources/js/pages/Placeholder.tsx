import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';

interface PlaceholderProps {
    title: string;
    description?: string;
}

export default function Placeholder({ title, description }: PlaceholderProps) {
    return (
        <AppLayout title={title}>
            <Card>
                <CardHeader>
                    <div>
                        <CardTitle>{title}</CardTitle>
                        {description && <CardDescription>{description}</CardDescription>}
                    </div>
                </CardHeader>
                <CardContent>
                    <p className="text-sm text-slate-600">Este módulo será implementado na próxima etapa do projeto.</p>
                </CardContent>
            </Card>
        </AppLayout>
    );
}
