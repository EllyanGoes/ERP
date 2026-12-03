// Regra do comprovante da entrada (Documento de Entrada):
//  • com XML da NF-e (chave de 44 dígitos gravada pela importação/correção do
//    XML) → dispensa: o XML é o documento fiscal, com itens e valores;
//  • sem XML (cupom, NF em papel, orçamento, recibo) → precisa de foto/scan
//    anexado na entrada (AnexoConferencia) ou na NF da compra (PedidoCompra.nfAnexoUrl).
import { prisma } from "@/lib/prisma";

export function temXmlNfe(chave: string | null | undefined): boolean {
  return (chave ?? "").replace(/\D/g, "").length === 44;
}

/** Mensagem de bloqueio, ou null quando a entrada pode concluir. */
export async function comprovanteFaltando(conferenciaId: string): Promise<string | null> {
  const de = await prisma.conferenciaCompra.findUnique({
    where: { id: conferenciaId },
    select: { chaveNFe: true, _count: { select: { anexos: true } }, pedido: { select: { nfAnexoUrl: true, nfChave: true, nfOrigem: true } } },
  });
  if (!de) return null;
  // NF da compra digitada como PAPEL não conta como XML (só a chave do radar fiscal).
  if (temXmlNfe(de.chaveNFe) || (de.pedido?.nfOrigem !== "PAPEL" && temXmlNfe(de.pedido?.nfChave))) return null;
  if (de._count.anexos > 0 || de.pedido?.nfAnexoUrl) return null;
  return "Anexe a foto ou o scan do comprovante (cupom, nota em papel, orçamento ou recibo) antes de concluir. Entradas com XML da NF-e dispensam o anexo.";
}
