// Verificação PÚBLICA de documento assinado eletronicamente
// (/externo/assinatura/<código>) — sem login (prefixo /externo liberado no
// middleware). Mostra o mínimo (LGPD) e confere o PDF: o hash SHA-256 do
// arquivo é calculado NO NAVEGADOR e comparado com o registrado na assinatura.
import type { Metadata } from "next";
import VerificarAssinatura from "./VerificarAssinatura";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Verificação de assinatura eletrônica", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function Page({ params }: { params: { codigo: string } }) {
  return <VerificarAssinatura codigo={params.codigo} />;
}
