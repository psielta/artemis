import { useForm } from '@inertiajs/react';
import type { FormEvent } from 'react';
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
} from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';
import { formatDateTimeBR, roleLabel } from '@/lib/format';
import type { User } from '@/types/erp';

interface ProfileProps {
    user: User;
}

export default function Profile({ user }: ProfileProps) {
    const profileForm = useForm({
        name: user.name,
        email: user.email,
    });

    const passwordForm = useForm({
        current_password: '',
        password: '',
        password_confirmation: '',
    });

    function handleProfileSubmit(event: FormEvent) {
        event.preventDefault();
        profileForm.put('/perfil');
    }

    function handlePasswordSubmit(event: FormEvent) {
        event.preventDefault();
        passwordForm.put('/perfil/senha', {
            onSuccess: () => passwordForm.reset(),
        });
    }

    return (
        <AppLayout title="Meu Perfil" subtitle="Gerencie seus dados pessoais e credenciais de acesso">
            <div className="mx-auto max-w-3xl space-y-6">
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Dados Pessoais</CardTitle>
                            <CardDescription>
                                Perfil:{' '}
                                <Badge tone="emerald" className="ml-1">
                                    {roleLabel(user.role)}
                                </Badge>
                                {user.last_login_at && (
                                    <span className="ml-3 text-xs text-slate-400">
                                        Último acesso: {formatDateTimeBR(user.last_login_at)}
                                    </span>
                                )}
                            </CardDescription>
                        </div>
                    </CardHeader>
                    <form onSubmit={handleProfileSubmit}>
                        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <Input
                                label="Nome Completo"
                                name="name"
                                required
                                value={profileForm.data.name}
                                onChange={(event) => profileForm.setData('name', event.target.value)}
                                error={profileForm.errors.name}
                            />
                            <Input
                                label="E-mail"
                                name="email"
                                type="email"
                                required
                                value={profileForm.data.email}
                                onChange={(event) => profileForm.setData('email', event.target.value)}
                                error={profileForm.errors.email}
                            />
                        </CardContent>
                        <CardFooter>
                            <Button type="submit" loading={profileForm.processing}>
                                Salvar Alterações
                            </Button>
                        </CardFooter>
                    </form>
                </Card>

                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Alterar Senha</CardTitle>
                            <CardDescription>Utilize uma senha forte com no mínimo 6 caracteres.</CardDescription>
                        </div>
                    </CardHeader>
                    <form onSubmit={handlePasswordSubmit}>
                        <CardContent className="space-y-4">
                            <Input
                                label="Senha Atual"
                                name="current_password"
                                type="password"
                                required
                                value={passwordForm.data.current_password}
                                onChange={(event) => passwordForm.setData('current_password', event.target.value)}
                                error={passwordForm.errors.current_password}
                            />
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <Input
                                    label="Nova Senha"
                                    name="password"
                                    type="password"
                                    required
                                    value={passwordForm.data.password}
                                    onChange={(event) => passwordForm.setData('password', event.target.value)}
                                    error={passwordForm.errors.password}
                                />
                                <Input
                                    label="Confirmar Nova Senha"
                                    name="password_confirmation"
                                    type="password"
                                    required
                                    value={passwordForm.data.password_confirmation}
                                    onChange={(event) =>
                                        passwordForm.setData('password_confirmation', event.target.value)
                                    }
                                    error={passwordForm.errors.password_confirmation}
                                />
                            </div>
                        </CardContent>
                        <CardFooter>
                            <Button type="submit" variant="secondary" loading={passwordForm.processing}>
                                Atualizar Senha
                            </Button>
                        </CardFooter>
                    </form>
                </Card>
            </div>
        </AppLayout>
    );
}
