// Upload de anexo do SST/RH para o GED (pasta de sistema dentro de "SST" ou
// "RH", achada pelo SLUG). Usado por /api/sst/anexos, /api/rh/anexos e pelas fotos do DDS.
import { prisma, prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { garantirPastaSistema, salvarArquivoDocumento } from "@/lib/documentos";

export const MAX_MB_ANEXO_SST = 25;

export const CATEGORIAS_SST: Record<string, { nome: string; slug: string }> = {
  "termo-epi":      { nome: "Termo de EPI", slug: "sst-termo-epi" },
  "adesao-assinatura": { nome: "Adesão à assinatura eletrônica", slug: "sst-adesao-assinatura" },
  "aso":            { nome: "ASO", slug: "sst-aso" },
  "exame":          { nome: "Exames complementares", slug: "sst-exame" },
  "certificado":    { nome: "Certificados de treinamento", slug: "sst-certificado" },
  "lista-presenca": { nome: "Listas de presença", slug: "sst-lista-presenca" },
  "dds-lista":      { nome: "DDS — listas de presença", slug: "sst-dds-lista" },
  "dds-foto":       { nome: "DDS — registro fotográfico", slug: "sst-dds-fotos" },
  "outro":          { nome: "Outros", slug: "sst-outros" },
};

export type AnexoSstErro = { erro: string; status: number };

/** Pastas do RH no GED (dentro de "RH"). Documentos de admissão são confidenciais (LGPD). */
export const CATEGORIAS_RH: Record<string, { nome: string; slug: string; confidencial?: boolean }> = {
  "admissao":     { nome: "Admissão", slug: "rh-admissao", confidencial: true },
  "desligamento": { nome: "Desligamento", slug: "rh-desligamento", confidencial: true },
  "curriculo":    { nome: "Currículos", slug: "rh-curriculos", confidencial: true },
  "outro":        { nome: "Outros", slug: "rh-outros" },
};

/** Cria o Documento no GED com o arquivo (v1). Devolve o id ou o erro. */
export async function criarAnexoSst(opts: {
  file: File; tipo: string; titulo: string; empresaId?: string | null; usuarioNome: string;
  colaboradorId?: string | null; validade?: Date | null; confidencial?: boolean;
}): Promise<{ documentoId: string } | AnexoSstErro> {
  const def = CATEGORIAS_SST[opts.tipo] ?? CATEGORIAS_SST.outro;
  return criarAnexoGed({
    ...opts, categoria: def, pai: { slug: "sst", nome: "SST" }, tags: ["sst", opts.tipo],
    // ASO/exames são dado de saúde: confidencial por padrão (LGPD).
    confidencial: opts.tipo === "aso" || opts.tipo === "exame" || !!opts.confidencial,
  });
}

/** Anexo do RH (admissão/desligamento) na pasta RH do GED. */
// publico: chamada sem sessão (página /vagas) — grava direto na empresa informada.
export async function criarAnexoRh(opts: { file: File; tipo: string; titulo: string; empresaId?: string | null; usuarioNome: string; colaboradorId?: string | null; publico?: boolean }) {
  const def = CATEGORIAS_RH[opts.tipo] ?? CATEGORIAS_RH.outro;
  return criarAnexoGed({ ...opts, categoria: def, pai: { slug: "rh", nome: "RH" }, tags: ["rh", opts.tipo], confidencial: !!def.confidencial });
}

async function criarAnexoGed(opts: {
  file: File; titulo: string; empresaId?: string | null; usuarioNome: string; colaboradorId?: string | null; validade?: Date | null;
  confidencial: boolean; categoria: { nome: string; slug: string }; pai: { slug: string; nome: string }; tags: string[]; publico?: boolean;
}): Promise<{ documentoId: string } | AnexoSstErro> {
  const { file } = opts;
  if (file.size > MAX_MB_ANEXO_SST * 1024 * 1024) return { erro: `Máx. ${MAX_MB_ANEXO_SST} MB.`, status: 400 };
  const categoria = await garantirPastaSistema(
    { nome: opts.categoria.nome, slug: opts.categoria.slug, exigeValidade: false, diasAlerta: 30, ordem: 90 },
    opts.pai,
  );
  const documento = await (opts.publico ? prismaSemEscopo : prisma).documento.create({
    data: {
      empresaId: opts.empresaId ?? EMPRESA_PADRAO_ID, categoriaId: categoria.id, titulo: opts.titulo, validade: opts.validade ?? null,
      confidencial: opts.confidencial, colaboradorId: opts.colaboradorId ?? null, tags: opts.tags,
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
    console.error("[anexo] upload falhou:", e);
    return { erro: "Falha ao gravar o arquivo.", status: 502 };
  }
  return { documentoId: documento.id };
}
