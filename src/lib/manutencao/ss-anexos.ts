// Fotos da Solicitação de Serviço — tiradas no celular de quem pediu (o app
// comprime antes de subir). Blob privado em manutencao/ss/<id>/…, servido pelo
// proxy /api/arquivos. Na triagem as fotos viram anexos da OS com a MESMA URL,
// por isso apagar o anexo da OS só remove o blob quando nada mais o usa.
import { uploadBlob, deleteBlob } from "@/lib/blob";
import { prismaSemEscopo } from "@/lib/prisma";

export const ANEXO_SS_MAX_BYTES = 4 * 1024 * 1024;
export const ANEXO_SS_MAX_QTD = 5;

export async function salvarAnexoSS(solicitacaoId: string, file: File, criadoPor: string) {
  if (file.size > ANEXO_SS_MAX_BYTES) throw new Error("Foto muito grande (máx. 4 MB).");
  const tipo = file.type || "application/octet-stream";
  if (!tipo.startsWith("image/")) throw new Error("Envie uma foto.");
  const qtd = await prismaSemEscopo.manutSolicitacaoAnexo.count({ where: { solicitacaoId } });
  if (qtd >= ANEXO_SS_MAX_QTD) throw new Error(`No máximo ${ANEXO_SS_MAX_QTD} fotos por solicitação.`);
  const nome = (file.name || "foto.jpg").replace(/[\\/]/g, "_").slice(0, 120);
  const blob = await uploadBlob(`manutencao/ss/${solicitacaoId}/${Date.now()}-${nome}`, file, tipo);
  return prismaSemEscopo.manutSolicitacaoAnexo.create({
    data: { solicitacaoId, nome, url: blob.url, tamanho: file.size, tipo, criadoPor },
  });
}

/** Copia as fotos da SS para a OS (convertida ou anexada) — mesma URL do blob. */
export async function copiarAnexosSSParaOS(solicitacaoId: string, ordemId: string, numeroSS: string) {
  const anexos = await prismaSemEscopo.manutSolicitacaoAnexo.findMany({ where: { solicitacaoId }, orderBy: { createdAt: "asc" } });
  if (anexos.length === 0) return 0;
  await prismaSemEscopo.manutOrdemAnexo.createMany({
    data: anexos.map((a) => ({ ordemId, nome: `${numeroSS} · ${a.nome}`.slice(0, 160), url: a.url, tamanho: a.tamanho, tipo: a.tipo, criadoPor: a.criadoPor ? `${a.criadoPor} (${numeroSS})` : numeroSS })),
  });
  return anexos.length;
}

/** Apaga o blob só se nenhum outro anexo (da SS ou de outra OS) aponta para ele. */
export async function deleteBlobSeSolto(url: string) {
  const [ss, os] = await Promise.all([
    prismaSemEscopo.manutSolicitacaoAnexo.count({ where: { url } }),
    prismaSemEscopo.manutOrdemAnexo.count({ where: { url } }),
  ]);
  if (ss + os === 0) await deleteBlob(url);
}
