// "Eu" no app do mecânico: quem é, avisos no celular, instalar o app e ajuda.
import type { Metadata } from "next";
import { prismaSemEscopo } from "@/lib/prisma";
import { colaboradorDoLink } from "@/lib/manutencao/minhas-os-acesso";
import { RecarregarAcesso } from "../EntrarPin";
import PainelEu from "./PainelEu";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Eu", robots: { index: false, follow: false } };

export default async function Eu({ params }: { params: { token: string } }) {
  const c = await colaboradorDoLink(params.token);
  if (!c) return <RecarregarAcesso />;
  const empresas = await prismaSemEscopo.empresa.findMany({ where: { id: { in: c.empresaIds } }, select: { nomeFantasia: true, razaoSocial: true } });
  return <PainelEu token={params.token} nome={c.nome} empresas={empresas.map((e) => e.nomeFantasia || e.razaoSocial)} />;
}
