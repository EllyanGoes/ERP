// Upload de anexo do SST para o GED (pasta de sistema dentro de "SST", achada
// pelo SLUG). Usado por /api/sst/anexos e pelas fotos do DDS.
import { prisma, prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { garantirPastaSistema, salvarArquivoDocumento } from "@/lib/documentos";

export const MAX_MB_ANEXO_SST = 25;

export const CATEGORIAS_SST: Record<string, { nome: string; slug: string }> = {
  "termo-epi":      { nome: "Termo de EPI", slug: "sst-termo-epi" },
  "aso":            { nome: "ASO", slug: "sst-aso" },
  "exame":          { nome: "Exames complementares", slug: "sst-exame" },
  "certificado":    { nome: "Certificados de treinamento", slug: "sst-certificado" },
  "lista-presenca": { nome: "Listas de presença", slug: "sst-lista-presenca" },
  "dds-lista":      { nome: "DDS — listas de presença", slug: "sst-dds-lista" },
  "dds-foto":       { nome: "DDS — registro fotográfico", slug: "sst-dds-fotos" },
  "outro":          { nome: "Outros", slug: "sst-outros" },
};

export type AnexoSstErro = { erro: string; status: number };

/** Cria o Documento no GED com o arquivo (v1). Devolve o id ou o erro. */
export async function criarAnexoSst(opts: {
  file: File; tipo: string; titulo: string; empresaId?: string | null; usuarioNome: string;
  colaboradorId?: string | null; validade?: Date | null; confidencial?: boolean;
}): Promise<{ documentoId: string } | AnexoSstErro> {
  const { file, tipo } = opts;
  if (file.size > MAX_MB_ANEXO_SST * 1024 * 1024) return { erro: `Máx. ${MAX_MB_ANEXO_SST} MB.`, status: 400 };
  const def = CATEGORIAS_SST[tipo] ?? CATEGORIAS_SST.outro;
  const categoria = await garantirPastaSistema(
    { nome: def.nome, slug: def.slug, exigeValidade: false, diasAlerta: 30, ordem: 90 },
    { slug: "sst", nome: "SST" },
  );
  const documento = await prisma.documento.create({
    data: {
      empresaId: opts.empresaId ?? EMPRESA_PADRAO_ID, categoriaId: categoria.id, titulo: opts.titulo, validade: opts.validade ?? null,
      // ASO/exames são dado de saúde: confidencial por padrão (LGPD).
      confidencial: tipo === "aso" || tipo === "exame" || !!opts.confidencial,
      colaboradorId: opts.colaboradorId ?? null, tags: ["sst", tipo],
    },
    select: { id: true, empresaId: true },
  });
  try {
    const arquivo = await salvarArquivoDocumento({
      empresaId: documento.empresaId, categoriaSlug: categoria.slug, categoriaNome: categoria.nome,
      nomeArquivo: `${opts.titulo} — v1${file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : ""}`,
      mime: file.type, conteudo: Buffer.from(await file.arrayBuffer()),
    });
    const versao = await prismaSemEscopo.documentoVersao.create({
      data: { documentoId: documento.id, versao: 1, provider: arquivo.provider, driveFileId: arquivo.driveFileId, url: arquivo.url, nome: file.name, mime: file.type || "application/octet-stream", tamanho: file.size, criadoPor: opts.usuarioNome },
    });
    await prismaSemEscopo.documento.update({ where: { id: documento.id }, data: { versaoVigenteId: versao.id } });
  } catch (e) {
    await prismaSemEscopo.documento.delete({ where: { id: documento.id } }).catch(() => {});
    console.error("[sst/anexo] upload falhou:", e);
    return { erro: "Falha ao gravar o arquivo.", status: 502 };
  }
  return { documentoId: documento.id };
}
