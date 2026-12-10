// Página PÚBLICA "Minhas OS" (/minhas-os/<token>) — link pessoal do mecânico,
// enviado por WhatsApp a partir de Manutenção › Relatórios › Backlog por
// executante. Sem login (liberada no middleware); token = colaboradorId + HMAC.
// Cada OS abre a página pública da OS já identificado (?eu=).
import type { Metadata, Viewport } from "next";
import { cache } from "react";
import { ClipboardList } from "lucide-react";
import { minhasOS } from "@/lib/manutencao/backlog-executante";
import MinhasOS from "./MinhasOS";

export const dynamic = "force-dynamic";

const carregar = cache((token: string) => minhasOS(token));

export const viewport: Viewport = { themeColor: "#c2410c", viewportFit: "cover" };

export async function generateMetadata({ params }: { params: { token: string } }): Promise<Metadata> {
  const d = await carregar(params.token);
  return {
    title: d ? `Minhas OS — ${d.nome}` : "Link inválido",
    robots: { index: false, follow: false },
    // Instalável como app próprio do mecânico (Tela de Início / Instalar app).
    ...(d ? {
      manifest: `/minhas-os/${params.token}/manifest.webmanifest`,
      appleWebApp: { capable: true, title: "Minhas OS", statusBarStyle: "default" as const },
      icons: { apple: "/icons/os-apple-touch.png", icon: "/icons/os-192.png" },
    } : {}),
  };
}

export default async function MinhasOSPage({ params }: { params: { token: string } }) {
  const d = await carregar(params.token);
  if (!d) {
    return (
      <main className="min-h-screen bg-background flex items-center justify-center px-6">
        <div className="max-w-sm text-center">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-muted flex items-center justify-center mb-5">
            <ClipboardList className="w-7 h-7 text-muted-foreground" />
          </div>
          <h1 className="text-xl font-semibold text-foreground">Link inválido</h1>
          <p className="text-sm text-muted-foreground mt-2 leading-relaxed">Este link não está mais valendo. Peça à equipe de Manutenção para enviar de novo.</p>
        </div>
      </main>
    );
  }
  return <MinhasOS token={params.token} colaboradorId={params.token.split(".")[0]} dados={d} />;
}
