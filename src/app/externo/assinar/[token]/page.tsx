// Página PÚBLICA de assinatura pelo celular do colaborador
// (/externo/assinar/<token>) — sem login (prefixo /externo liberado no
// middleware). O token do link (256 bits) é a chave; identidade = CPF.
import type { Metadata } from "next";
import AssinarPeloLink from "./AssinarPeloLink";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assinar recebimento de EPI", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function Page({ params }: { params: { token: string } }) {
  return <AssinarPeloLink token={params.token} />;
}
