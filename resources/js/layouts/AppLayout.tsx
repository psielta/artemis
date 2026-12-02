import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    ArrowDownCircle,
    ArrowUpCircle,
    BarChart3,
    Boxes,
    Building2,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    ClipboardList,
    FileSpreadsheet,
    FolderTree,
    LayoutDashboard,
    LogOut,
    Menu,
    Package,
    Receipt,
    ScrollText,
    Settings,
    ShieldCheck,
    ShoppingBag,
    ShoppingCart,
    Store,
    Tag,
    Truck,
    User as UserIcon,
    Users,
    Wallet,
    X,
    AlertCircle,
} from 'lucide-react';
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { Badge } from '@/components/ui';
import { roleLabel } from '@/lib/format';
import type { Role, SharedPageProps } from '@/types/erp';

interface NavItem {
    label: string;
    href: string;
    icon: ComponentType<{ className?: string }>;
    roles?: Role[];
}

interface NavGroup {
    label: string;
    items: NavItem[];
}

const ALL_ROLES: Role[] = ['admin', 'gerente', 'operador_caixa', 'estoquista'];
const POS_ROLES: Role[] = ['admin', 'gerente', 'operador_caixa'];
const STOCK_ROLES: Role[] = ['admin', 'gerente', 'estoquista'];
const MANAGERS: Role[] = ['admin', 'gerente'];

const NAV_GROUPS: NavGroup[] = [
    {
        label: 'Visão Geral',
        items: [{ label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, roles: ALL_ROLES }],
    },
    {
        label: 'Frente de Caixa',
        items: [
            { label: 'PDV', href: '/pdv', icon: ShoppingCart, roles: POS_ROLES },
            { label: 'Caixa', href: '/caixa', icon: Wallet, roles: POS_ROLES },
            { label: 'Vendas', href: '/vendas', icon: Receipt, roles: POS_ROLES },
        ],
    },
    {
        label: 'Catálogo & Estoque',
        items: [
            { label: 'Produtos', href: '/produtos', icon: Package, roles: ALL_ROLES },
            { label: 'Categorias', href: '/categorias', icon: FolderTree, roles: ALL_ROLES },
            { label: 'Estoque', href: '/estoque', icon: Boxes, roles: ALL_ROLES },
            { label: 'Clientes', href: '/clientes', icon: Users, roles: POS_ROLES },
            { label: 'Fornecedores', href: '/fornecedores', icon: Truck, roles: STOCK_ROLES },
        ],
    },
    {
        label: 'Suprimentos',
        items: [{ label: 'Compras', href: '/compras', icon: ShoppingBag, roles: STOCK_ROLES }],
    },
    {
        label: 'Financeiro',
        items: [
            { label: 'Contas a Pagar', href: '/financeiro/contas-pagar', icon: ArrowUpCircle, roles: MANAGERS },
            { label: 'Contas a Receber', href: '/financeiro/contas-receber', icon: ArrowDownCircle, roles: MANAGERS },
            { label: 'Categorias Fin.', href: '/financeiro/categorias', icon: Tag, roles: MANAGERS },
            { label: 'Fluxo de Caixa', href: '/financeiro/fluxo-caixa', icon: BarChart3, roles: MANAGERS },
            { label: 'DRE Gerencial', href: '/financeiro/dre', icon: FileSpreadsheet, roles: MANAGERS },
        ],
    },
    {
        label: 'Administração',
        items: [
            { label: 'Usuários', href: '/usuarios', icon: ShieldCheck, roles: MANAGERS },
            { label: 'Configurações', href: '/configuracoes', icon: Settings, roles: MANAGERS },
            { label: 'Auditoria', href: '/auditoria', icon: ScrollText, roles: MANAGERS },
        ],
    },
];

export interface AppLayoutProps {
    title: string;
    subtitle?: string;
    actions?: ReactNode;
    defaultCollapsed?: boolean;
    fullBleed?: boolean;
    children: ReactNode;
}

export default function AppLayout({
    title,
    subtitle,
    actions,
    defaultCollapsed = false,
    fullBleed = false,
    children,
}: AppLayoutProps) {
    const page = usePage<SharedPageProps>();
    const { auth, company, flash: propFlash } = page.props;
    const user = auth.user;

    const inertiaFlash = (page as { flash?: Record<string, unknown> }).flash;
    const rawToast =
        (typeof inertiaFlash?.toast === 'string' ? inertiaFlash.toast : null) ??
        (typeof propFlash?.toast === 'string' ? propFlash.toast : null);
    const rawError =
        (typeof inertiaFlash?.error === 'string' ? inertiaFlash.error : null) ??
        (typeof propFlash?.error === 'string' ? propFlash.error : null);

    const [collapsed, setCollapsed] = useState(defaultCollapsed);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [dismissedToast, setDismissedToast] = useState<string | null>(null);
    const [dismissedError, setDismissedError] = useState<string | null>(null);

    useEffect(() => {
        setDismissedToast(null);
        setDismissedError(null);
    }, [rawToast, rawError, page.url]);

    const visibleToast = rawToast && rawToast !== dismissedToast ? rawToast : null;
    const visibleError = rawError && rawError !== dismissedError ? rawError : null;

    const currentPath = page.url.split('?')[0];

    function isAllowed(roles?: Role[]): boolean {
        if (!user) {
            return false;
        }
        if (!roles || roles.length === 0) {
            return true;
        }
        return roles.includes(user.role);
    }

    function isActive(href: string): boolean {
        return currentPath === href || currentPath.startsWith(`${href}/`);
    }

    function handleLogout() {
        router.post('/logout');
    }

    const filteredGroups = NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => isAllowed(item.roles)),
    })).filter((group) => group.items.length > 0);

    const renderNav = (isCompact: boolean) => (
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
            {filteredGroups.map((group) => (
                <div key={group.label}>
                    {!isCompact && (
                        <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            {group.label}
                        </p>
                    )}
                    <ul className="space-y-0.5">
                        {group.items.map((item) => {
                            const Icon = item.icon;
                            const active = isActive(item.href);
                            return (
                                <li key={item.href}>
                                    <Link
                                        href={item.href}
                                        title={isCompact ? item.label : undefined}
                                        onClick={() => setMobileOpen(false)}
                                        className={`flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                                            active
                                                ? 'bg-artemis-50 text-artemis-700 ring-1 ring-inset ring-artemis-600/15'
                                                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                                        } ${isCompact ? 'justify-center px-2' : ''}`}
                                    >
                                        <Icon
                                            className={`h-4 w-4 shrink-0 ${
                                                active ? 'text-artemis-600' : 'text-slate-400'
                                            }`}
                                        />
                                        {!isCompact && <span className="truncate">{item.label}</span>}
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ))}
        </nav>
    );

    return (
        <>
            <Head title={`${title} — ${company.trade_name}`} />
            <div className="flex min-h-screen bg-slate-50 text-slate-900">
                {/* Desktop Sidebar */}
                <aside
                    className={`no-print hidden shrink-0 flex-col border-r border-slate-200 bg-white transition-all duration-200 lg:flex ${
                        collapsed ? 'w-16' : 'w-64'
                    }`}
                >
                    <div className="flex h-16 items-center justify-between border-b border-slate-100 px-3.5">
                        <Link
                            href="/dashboard"
                            className={`flex items-center gap-2.5 overflow-hidden ${collapsed ? 'justify-center' : ''}`}
                        >
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-artemis-600 text-white shadow-xs">
                                <Store className="h-5 w-5" />
                            </div>
                            {!collapsed && (
                                <div className="min-w-0">
                                    <p className="truncate text-sm font-bold tracking-tight text-slate-900">
                                        {company.trade_name}
                                    </p>
                                    <p className="truncate text-[11px] font-medium text-artemis-700">
                                        Artemis ERP &amp; PDV
                                    </p>
                                </div>
                            )}
                        </Link>
                        {!collapsed && (
                            <button
                                type="button"
                                onClick={() => setCollapsed(true)}
                                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                title="Recolher menu"
                                aria-label="Recolher menu"
                            >
                                <ChevronLeft className="h-4 w-4" />
                            </button>
                        )}
                    </div>

                    {collapsed && (
                        <div className="flex justify-center border-b border-slate-100 py-2">
                            <button
                                type="button"
                                onClick={() => setCollapsed(false)}
                                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                title="Expandir menu"
                                aria-label="Expandir menu"
                            >
                                <ChevronRight className="h-4 w-4" />
                            </button>
                        </div>
                    )}

                    {renderNav(collapsed)}

                    {user && (
                        <div className="border-t border-slate-100 p-3">
                            {collapsed ? (
                                <Link
                                    href="/perfil"
                                    title={`${user.name} — Meu Perfil`}
                                    className="flex items-center justify-center rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                                >
                                    <UserIcon className="h-4 w-4" />
                                </Link>
                            ) : (
                                <Link
                                    href="/perfil"
                                    className="flex items-center gap-2.5 rounded-lg p-2 transition-colors hover:bg-slate-50"
                                >
                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-artemis-100 text-xs font-bold text-artemis-800">
                                        {user.name.slice(0, 2).toUpperCase()}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-xs font-semibold text-slate-900">{user.name}</p>
                                        <p className="truncate text-[11px] text-slate-500">{roleLabel(user.role)}</p>
                                    </div>
                                </Link>
                            )}
                        </div>
                    )}
                </aside>

                {/* Mobile Drawer */}
                {mobileOpen && (
                    <div className="no-print fixed inset-0 z-50 flex lg:hidden">
                        <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
                        <div className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
                            <div className="flex h-16 items-center justify-between border-b border-slate-100 px-4">
                                <div className="flex items-center gap-2.5">
                                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-artemis-600 text-white">
                                        <Store className="h-4 w-4" />
                                    </div>
                                    <span className="text-sm font-bold text-slate-900">{company.trade_name}</span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setMobileOpen(false)}
                                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                                    aria-label="Fechar menu"
                                >
                                    <X className="h-5 w-5" />
                                </button>
                            </div>
                            {renderNav(false)}
                        </div>
                    </div>
                )}

                {/* Main Content */}
                <div className="flex min-w-0 flex-1 flex-col">
                    <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs lg:px-6">
                        <div className="flex min-w-0 items-center gap-3">
                            <button
                                type="button"
                                onClick={() => setMobileOpen(true)}
                                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
                                aria-label="Abrir menu"
                            >
                                <Menu className="h-5 w-5" />
                            </button>
                            <div className="min-w-0">
                                <h1 className="truncate text-lg font-semibold text-slate-900">{title}</h1>
                                {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
                            </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-3">
                            {actions}
                            {user && (
                                <div className="hidden items-center gap-2.5 border-l border-slate-200 pl-3 sm:flex">
                                    <Link href="/perfil" className="text-right hover:opacity-80">
                                        <p className="text-xs font-semibold text-slate-900">{user.name}</p>
                                        <Badge tone="emerald" className="mt-0.5">
                                            {roleLabel(user.role)}
                                        </Badge>
                                    </Link>
                                    <button
                                        type="button"
                                        onClick={handleLogout}
                                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-rose-700"
                                        title="Sair"
                                    >
                                        <LogOut className="h-3.5 w-3.5" />
                                        <span className="hidden md:inline">Sair</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    </header>

                    {/* Flash Toasts */}
                    {(visibleToast || visibleError) && (
                        <div className="no-print space-y-2 px-4 pt-4 lg:px-6">
                            {visibleToast && (
                                <div
                                    role="status"
                                    className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 shadow-xs"
                                >
                                    <div className="flex items-center gap-2.5">
                                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                                        <span className="font-medium">{visibleToast}</span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setDismissedToast(visibleToast)}
                                        className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
                                        aria-label="Dispensar"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </div>
                            )}
                            {visibleError && (
                                <div
                                    role="alert"
                                    className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 shadow-xs"
                                >
                                    <div className="flex items-center gap-2.5">
                                        <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                                        <span className="font-medium">{visibleError}</span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setDismissedError(visibleError)}
                                        className="rounded p-0.5 text-rose-700 hover:bg-rose-100"
                                        aria-label="Dispensar"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    <main className={fullBleed ? 'flex-1' : 'flex-1 p-4 lg:p-6'}>{children}</main>

                    <footer className="no-print flex items-center justify-between border-t border-slate-200/70 bg-white px-4 py-2.5 text-xs text-slate-500 lg:px-6">
                        <span className="inline-flex items-center gap-1.5">
                            <Building2 className="h-3.5 w-3.5 text-slate-400" />
                            {company.legal_name} — CNPJ {company.cnpj}
                        </span>
                        <span className="inline-flex items-center gap-1 text-slate-400">
                            <ClipboardList className="h-3.5 w-3.5" />
                            Artemis ERP + PDV
                        </span>
                    </footer>
                </div>
            </div>
        </>
    );
}
