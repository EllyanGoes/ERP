// Impressão da OS pelo link público (/os/<token>/imprimir) — a mesma folha A4 do
// ERP (FolhaOS), sempre sem custos. Sem login (liberada no middleware via /os).
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import FolhaOS from "@/components/manutencao/FolhaOS";
import PrintButton from "@/components/shared/PrintButton";
import { folhaOSPublica } from "@/lib/manutencao/os-publica";
import { LinkInvalido } from "../OSPublica";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: { token: string } }): Promise<Metadata> {
  const d = await folhaOSPublica(params.token);
  return { title: d ? `Imprimir ${d.os.numero}` : "Link inválido ou expirado", robots: { index: false, follow: false } };
}

export default async function ImprimirOSPublicaPage({ params }: { params: { token: string } }) {
  const d = await folhaOSPublica(params.token);
  if (!d) return <LinkInvalido />;
  return (
    <main className="min-h-screen bg-muted/40 px-3 py-4 sm:px-8 sm:py-6">
      <div className="no-print mx-auto mb-4 flex items-center justify-between gap-3" style={{ maxWidth: "190mm" }}>
        <a href={`/os/${params.token}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Voltar para a OS</a>
        <PrintButton className="bg-card" />
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[190mm]">
          <FolhaOS os={d.os} empresaNome={d.empresa} comCustos={false} linhasMO />
        </div>
      </div>
    </main>
  );
}
