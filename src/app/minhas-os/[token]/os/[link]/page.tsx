// A OS dentro do app do mecânico (/minhas-os/<link pessoal>/os/<link da OS>):
// a mesma página pública da OS (/os/<link>), mas na casca do app — barra de abas,
// escopo do service worker (abre sem internet com o último carregado) e já
// identificado (?eu=<colaborador>, que o preenchimento lê da URL).
import type { Metadata } from "next";
import { cache } from "react";
import { redirect } from "next/navigation";
import { dadosOSPublica } from "@/lib/manutencao/os-publica";
import { colaboradorDoLink } from "@/lib/manutencao/minhas-os-acesso";
import { RecarregarAcesso } from "../../EntrarPin";
import OSPublica, { LinkInvalido } from "@/app/os/[token]/OSPublica";

export const dynamic = "force-dynamic";

const carregar = cache((link: string) => dadosOSPublica(link));

export async function generateMetadata({ params }: { params: { link: string } }): Promise<Metadata> {
  const d = await carregar(params.link);
  return { title: d ? `${d.numero}${d.ativo ? ` — ${d.ativo.tag}` : ""}` : "OS não encontrada", robots: { index: false, follow: false } };
}

export default async function OSNoApp({ params, searchParams }: { params: { token: string; link: string }; searchParams: { eu?: string } }) {
  const c = await colaboradorDoLink(params.token);
  if (!c) return <RecarregarAcesso />;
  const colaboradorId = c.id;
  const base = `/minhas-os/${params.token}`;
  if (searchParams.eu !== colaboradorId) redirect(`${base}/os/${params.link}?eu=${encodeURIComponent(colaboradorId)}`);
  const d = await carregar(params.link);
  if (!d) return <LinkInvalido />;
  return <OSPublica token={params.link} dados={d} voltar={base} aqui={`${base}/os/${params.link}?eu=${encodeURIComponent(colaboradorId)}`} />;
}
