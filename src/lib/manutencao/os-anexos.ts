// Anexos da OS (documentos/registros: fotos, laudos, PDFs) — enviados pelo ERP
// ou pelo link do mecânico. Blob privado em manutencao/os/<ordemId>/…; no ERP a
// URL do proxy (/api/arquivos) serve com sessão; no link, a rota pública do token
// faz o stream (/api/publico/os/<token>/anexos/<id>).
import { uploadBlob } from "@/lib/blob";
import { prismaSemEscopo } from "@/lib/prisma";

/** Limite da função na Vercel é ~4,5 MB por requisição; fotos o celular comprime antes. */
export const ANEXO_OS_MAX_BYTES = 4 * 1024 * 1024;
const TIPOS_OK = /^(image\/|application\/pdf$|text\/plain$|application\/(msword|vnd\.openxmlformats|vnd\.ms-excel))/;

export async function salvarAnexoOS(ordemId: string, file: File, autor: { criadoPor: string; colaboradorId?: string | null }) {
  if (file.size > ANEXO_OS_MAX_BYTES) throw new Error("Arquivo muito grande (máx. 4 MB).");
  const tipo = file.type || "application/octet-stream";
  if (!TIPOS_OK.test(tipo)) throw new Error("Tipo de arquivo não aceito — envie foto, PDF, Word/Excel ou texto.");
  const nome = (file.name || "arquivo").replace(/[\\/]/g, "_").slice(0, 120);
  const blob = await uploadBlob(`manutencao/os/${ordemId}/${nome}`, file, tipo);
  return prismaSemEscopo.manutOrdemAnexo.create({
    data: { ordemId, nome, url: blob.url, tamanho: file.size, tipo, criadoPor: autor.criadoPor, colaboradorId: autor.colaboradorId ?? null },
  });
}
