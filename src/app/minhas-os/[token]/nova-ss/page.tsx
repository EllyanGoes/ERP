// Abrir SS pelo "Minhas OS" (link do mecânico, sem login). ?qr=1 abre a câmera.
import type { Metadata } from "next";
import { colaboradorDoLink } from "@/lib/manutencao/minhas-os-acesso";
import NovaSSMecanico from "./NovaSSMecanico";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pedir serviço", robots: { index: false, follow: false } };

export default async function Page({ params, searchParams }: { params: { token: string }; searchParams: { qr?: string } }) {
  const c = await colaboradorDoLink(params.token);
  if (!c) {
    return <main className="flex min-h-screen items-center justify-center px-6 text-center text-muted-foreground">Este link não está mais valendo. Peça à Manutenção para enviar de novo.</main>;
  }
  return <NovaSSMecanico token={params.token} abrirQR={searchParams.qr === "1"} />;
}
