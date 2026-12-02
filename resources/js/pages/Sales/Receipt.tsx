import { Head, Link } from '@inertiajs/react';
import { ArrowLeft, Printer, ShoppingCart } from 'lucide-react';
import { Receipt80mm, type ReceiptPayload } from '@/components/pos/Receipt80mm';
import { Button } from '@/components/ui';

interface SalesReceiptProps {
    receipt: ReceiptPayload;
}

export default function SalesReceipt({ receipt }: SalesReceiptProps) {
    return (
        <>
            <Head title={`Cupom ${receipt.sale.code} — ${receipt.company.trade_name}`} />
            <div className="min-h-screen bg-slate-100 py-6 print:min-h-0 print:bg-white print:py-0">
                <div className="no-print mx-auto mb-4 flex max-w-md items-center justify-between gap-2 px-4">
                    <div className="flex items-center gap-2">
                        <Link href={`/vendas/${receipt.sale.id}`}>
                            <Button variant="outline" size="sm">
                                <ArrowLeft className="h-4 w-4" />
                                Venda
                            </Button>
                        </Link>
                        <Link href="/pdv">
                            <Button variant="ghost" size="sm">
                                <ShoppingCart className="h-4 w-4" />
                                PDV
                            </Button>
                        </Link>
                    </div>
                    <Button variant="primary" size="sm" onClick={() => window.print()}>
                        <Printer className="h-4 w-4" />
                        Imprimir 80mm
                    </Button>
                </div>

                <div className="px-4 print:px-0">
                    <Receipt80mm receipt={receipt} />
                </div>
            </div>
        </>
    );
}
