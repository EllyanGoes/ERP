// Casca do app do mecânico ("Minhas OS", link pessoal sem login): valida o link
// uma vez para todas as telas, deixa o app instalável (manifest do link) e põe a
// barra de abas embaixo — OS · Pedir · Minhas SS · Eu. As telas ficam dentro do
// escopo /minhas-os/ do service worker (avisos e funcionamento sem internet).
import type { Metadata, Viewport } from "next";
import { ClipboardList } from "lucide-react";
import { prismaSemEscopo } from "@/lib/prisma";
import { colaboradorDoLink } from "@/lib/manutencao/minhas-os-acesso";
import { whereOSDoExecutante } from "@/lib/manutencao/backlog-executante";
import { STATUS_PREENCHIVEL } from "@/lib/manutencao/os-publica";
import BarraMecanico from "./BarraMecanico";

export const dynamic = "force-dynamic";

export const viewport: Viewport = { themeColor: "#c2410c", viewportFit: "cover" };

export async function generateMetadata({ params }: { params: { token: string } }): Promise<Metadata> {
  const c = await colaboradorDoLink(params.token);
  if (!c) return { title: "Link inválido", robots: { index: false, follow: false } };
  return {
    title: "Minhas OS",
    robots: { index: false, follow: false },
    manifest: `/minhas-os/${params.token}/manifest.webmanifest`,
    appleWebApp: { capable: true, title: "Minhas OS", statusBarStyle: "default" },
    icons: { apple: "/icons/os-apple-touch.png", icon: "/icons/os-192.png" },
  };
}

export default async function LayoutMecanico({ params, children }: { params: { token: string }; children: React.ReactNode }) {
  const c = await colaboradorDoLink(params.token);
  if (!c) {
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
  const [aFazer, emergencias] = await Promise.all([
    prismaSemEscopo.manutOrdem.count({ where: { AND: [whereOSDoExecutante(c.id), { status: { in: STATUS_PREENCHIVEL } }] } }),
    prismaSemEscopo.manutOrdem.count({ where: { AND: [whereOSDoExecutante(c.id), { status: { in: STATUS_PREENCHIVEL }, prioridade: "EMERGENCIA" }] } }),
  ]);
  return (
    <div className="min-h-[100dvh] bg-background pb-[calc(4.5rem+env(safe-area-inset-bottom))]">
      {children}
      <BarraMecanico token={params.token} aFazer={aFazer} emergencia={emergencias > 0} />
    </div>
  );
}
