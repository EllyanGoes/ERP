// Página PÚBLICA da OS (/os/<linkToken>) — o link que vai por WhatsApp para os
// mecânicos. Fora do grupo (erp): sem sidebar/abas e sem login (liberada no
// middleware). Renderiza no servidor, direto da lib; o preenchimento (cliente)
// grava pela rota POST /api/publico/os/[token] e dá router.refresh().
import type { Metadata } from "next";
import { cache } from "react";
import { dadosOSPublica } from "@/lib/manutencao/os-publica";
import { colaboradorDoTokenMinhasOS } from "@/lib/manutencao/backlog-executante";
import OSPublica, { LinkInvalido } from "./OSPublica";

export const dynamic = "force-dynamic";

// metadata + página na mesma requisição → uma consulta só.
const carregar = cache((token: string) => dadosOSPublica(token));

export async function generateMetadata({ params }: { params: { token: string } }): Promise<Metadata> {
  const d = await carregar(params.token);
  return {
    title: d ? `${d.numero} — ${d.ativo ? `${d.ativo.tag} ${d.ativo.nome}` : d.tipoNome}` : "Link inválido ou expirado",
    description: d ? `Ordem de serviço · ${d.empresa}` : undefined,
    robots: { index: false, follow: false },
  };
}

export default async function OSPublicaPage({ params, searchParams }: { params: { token: string }; searchParams: { de?: string; eu?: string } }) {
  const d = await carregar(params.token);
  if (!d) return <LinkInvalido />;
  // Veio do link pessoal "Minhas OS" (?de=<token assinado>): botão de voltar para a lista.
  const de = typeof searchParams.de === "string" && colaboradorDoTokenMinhasOS(searchParams.de) ? searchParams.de : null;
  const q = new URLSearchParams();
  if (typeof searchParams.eu === "string") q.set("eu", searchParams.eu);
  if (de) q.set("de", de);
  const qs = q.toString();
  const aqui = `/os/${params.token}${qs ? `?${qs}` : ""}`;
  return <OSPublica token={params.token} dados={d} voltar={de ? `/minhas-os/${de}` : null} aqui={aqui} />;
}
