// "Minhas OS" (/minhas-os/<token>) — app do mecânico, enviado por WhatsApp a
// partir de Manutenção › Relatórios › Backlog por executante. Sem login do ERP
// (liberada no middleware): link (colaboradorId + versão + HMAC) + celular
// conectado com PIN (o layout pede o PIN). Cada OS abre já identificado (?eu=).
import type { Metadata } from "next";
import { cache } from "react";
import { minhasOS } from "@/lib/manutencao/backlog-executante";
import { colaboradorDoLink } from "@/lib/manutencao/minhas-os-acesso";
import { RecarregarAcesso } from "./EntrarPin";
import MinhasOS from "./MinhasOS";

export const dynamic = "force-dynamic";

// Só com o celular conectado (o layout não re-renderiza na troca de aba).
const carregar = cache(async (token: string) => ((await colaboradorDoLink(token)) ? minhasOS(token) : null));

export async function generateMetadata({ params }: { params: { token: string } }): Promise<Metadata> {
  const d = await carregar(params.token);
  return { title: d ? `Minhas OS — ${d.nome}` : "Minhas OS", robots: { index: false, follow: false } };
}

export default async function MinhasOSPage({ params }: { params: { token: string } }) {
  const d = await carregar(params.token);
  if (!d) return <RecarregarAcesso />;
  return <MinhasOS token={params.token} colaboradorId={params.token.split(".")[0]} dados={d} />;
}
