export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
import { NextRequest, NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { streamBlob } from "@/lib/blob";
import { baixarArquivo } from "@/lib/drive";
import {
  carregarDocumentoCompleto, excluirDocumentoParaLixeira, podeVerDocumento, registrarLogDocumento,
  salvarArquivoDocumento, type DocumentoCompleto,
} from "@/lib/documentos";
import { tituloSemParte } from "@/lib/documentos-titulo";

const MAX_PARTES = 20;

// Vínculos que não podem se perder ao excluir uma parte.
const VINCULOS = [
  ["fornecedorId", "fornecedor"], ["clienteId", "cliente"], ["colaboradorId", "colaborador"],
  ["imobilizadoId", "bem do imobilizado"], ["contratoId", "contrato"], ["processoId", "processo"],
] as const;

function ehPdf(v: { mime: string; nome: string } | null | undefined): boolean {
  if (!v) return false;
  return v.mime === "application/pdf" || /\.pdf$/i.test(v.nome);
}

async function lerArquivo(doc: DocumentoCompleto): Promise<Buffer> {
  const v = doc.versaoVigente!;
  if (v.provider === "DRIVE" && v.driveFileId) {
    const res = await baixarArquivo(v.driveFileId);
    return Buffer.from(await res.arrayBuffer());
  }
  if (!v.url) throw new Error(`"${doc.titulo}" não tem arquivo registrado.`);
  const arq = await streamBlob(v.url);
  if (!arq) throw new Error(`Arquivo de "${doc.titulo}" não encontrado no armazenamento.`);
  return Buffer.from(await new Response(arq.stream).arrayBuffer());
}

// POST /api/documentos/unificar { ids (na ordem), titulo?, excluirPartes? = true }
// Junta os PDFs vigentes numa NOVA VERSÃO do primeiro documento (mantém tags,
// pasta, vínculos e histórico). As demais partes vão para a Lixeira (restauráveis),
// exceto as que têm vínculo diferente do primeiro — essas ficam, com aviso.
export async function POST(req: NextRequest) {
  const auth = await requireModulo("documentos");
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => null);
  const ids: string[] = Array.isArray(body?.ids) ? Array.from(new Set(body.ids.map((x: unknown) => String(x)))) : [];
  const excluirPartes = body?.excluirPartes !== false;
  if (ids.length < 2) return NextResponse.json({ error: "Selecione ao menos 2 documentos PDF." }, { status: 400 });
  if (ids.length > MAX_PARTES) return NextResponse.json({ error: `No máximo ${MAX_PARTES} documentos por vez.` }, { status: 400 });

  // Carrega e valida tudo antes de mexer em qualquer coisa.
  const docs: DocumentoCompleto[] = [];
  for (const id of ids) {
    const d = await carregarDocumentoCompleto(id);
    if (!d || !podeVerDocumento(auth.session, d)) return NextResponse.json({ error: "Documento não encontrado." }, { status: 404 });
    docs.push(d);
  }
  const empresaSessao = auth.session.activeEmpresaId;
  const empresaPrimeiro = docs[0].empresaId;
  if (docs.some((d) => d.empresaId !== empresaPrimeiro || (empresaSessao && d.empresaId !== empresaSessao))) {
    return NextResponse.json({ error: "Todos os documentos precisam ser da empresa ativa." }, { status: 400 });
  }
  const naoPdf = docs.filter((d) => !ehPdf(d.versaoVigente));
  if (naoPdf.length) {
    return NextResponse.json({ error: `Só dá para unificar PDFs. Não é PDF: ${naoPdf.map((d) => d.titulo).join(", ")}.` }, { status: 400 });
  }

  // Junta as páginas.
  const saida = await PDFDocument.create();
  for (const d of docs) {
    let buf: Buffer;
    try {
      buf = await lerArquivo(d);
    } catch (e) {
      console.error("[documentos/unificar] leitura falhou:", d.id, e);
      return NextResponse.json({ error: e instanceof Error && e.message.includes('"') ? e.message : `Não foi possível ler o arquivo de "${d.titulo}".` }, { status: 502 });
    }
    let src: PDFDocument;
    try {
      src = await PDFDocument.load(buf, { ignoreEncryption: true });
    } catch {
      return NextResponse.json({ error: `"${d.titulo}" não é um PDF válido ou está corrompido.` }, { status: 400 });
    }
    if (src.isEncrypted) {
      return NextResponse.json({ error: `"${d.titulo}" está protegido por senha/criptografia — remova a proteção antes de unificar.` }, { status: 400 });
    }
    const paginas = await saida.copyPages(src, src.getPageIndices());
    for (const p of paginas) saida.addPage(p);
  }
  const bytes = Buffer.from(await saida.save({ useObjectStreams: true }));
  const nPaginas = saida.getPageCount();

  const primeiro = docs[0];
  const partes = docs.slice(1);
  const avisos: string[] = [];
  const titulo = (typeof body?.titulo === "string" && body.titulo.trim()) || tituloSemParte(primeiro.titulo);
  const vAtual = primeiro.versaoVigente!;
  const base = vAtual.nome.replace(/\.pdf$/i, "").replace(/-unificado$/i, "");
  const nomeArquivo = `${base}-unificado.pdf`;
  const numeroVersao = (primeiro.versoes[0]?.versao ?? 0) + 1;

  const arquivo = await salvarArquivoDocumento({
    empresaId: primeiro.empresaId,
    categoriaSlug: primeiro.categoria.slug,
    categoriaNome: primeiro.categoria.nome,
    nomeArquivo: `${primeiro.numero ? `[${primeiro.numero}] ` : ""}${titulo} — v${numeroVersao}.pdf`,
    mime: "application/pdf",
    conteudo: bytes,
  }).catch((e) => {
    console.error("[documentos/unificar] upload falhou:", e);
    return null;
  });
  if (!arquivo) return NextResponse.json({ error: "Falha ao gravar o PDF unificado. Tente novamente." }, { status: 502 });

  // Partes que podem sair: vínculo igual ao do primeiro (ou sem vínculo).
  const podeExcluir = (d: DocumentoCompleto) => {
    const dif = VINCULOS.filter(([k]) => d[k] && d[k] !== primeiro[k]).map(([, rot]) => rot);
    if (dif.length) avisos.push(`"${d.titulo}" foi mantido: tem ${dif.join(", ")} diferente do documento principal.`);
    return dif.length === 0;
  };
  const aExcluir = excluirPartes ? partes.filter(podeExcluir) : [];

  // Confidencialidade: se alguma parte é confidencial, o resultado também fica (com os acessos somados).
  const algumaConfidencial = partes.some((d) => d.confidencial);
  const ficarConfidencial = algumaConfidencial && !primeiro.confidencial;
  if (ficarConfidencial) avisos.push("O documento unificado ficou confidencial porque uma das partes era.");
  const acessosExtras = ficarConfidencial || primeiro.confidencial
    ? Array.from(new Set(partes.filter((d) => d.confidencial).flatMap((d) => d.acessos.map((a) => a.usuarioId))))
    : [];

  const tags = Array.from(new Set([...primeiro.tags, ...partes.flatMap((d) => d.tags)]));
  let descricao = primeiro.descricao;
  if (descricao && /dividid[oa]s?\s+em\s+\d+\s+partes/i.test(descricao)) {
    descricao = descricao.replace(/[^.\n]*dividid[oa]s?\s+em\s+\d+\s+partes[^.\n]*\.?\s*/gi, "").trim() || null;
  }

  await prismaSemEscopo.$transaction(async (tx) => {
    const versao = await tx.documentoVersao.create({
      data: {
        documentoId: primeiro.id,
        versao: numeroVersao,
        provider: arquivo.provider,
        driveFileId: arquivo.driveFileId,
        url: arquivo.url,
        nome: nomeArquivo,
        mime: "application/pdf",
        tamanho: bytes.length,
        observacao: `Unificado de: ${docs.map((d) => d.titulo).join(" + ")}`.slice(0, 1000),
        criadoPor: auth.session.nome,
      },
    });
    await tx.documento.update({
      where: { id: primeiro.id },
      data: {
        versaoVigenteId: versao.id,
        titulo,
        tags,
        descricao,
        arquivoOk: true,
        ...(ficarConfidencial ? { confidencial: true } : {}),
      },
    });
    if (acessosExtras.length) {
      await tx.documentoAcesso.createMany({
        data: acessosExtras.map((usuarioId) => ({ documentoId: primeiro.id, usuarioId })),
        skipDuplicates: true,
      });
    }
  });
  await registrarLogDocumento(primeiro.id, auth.session.sub, "UNIFICOU");

  const excluidos: { id: string; titulo: string }[] = [];
  for (const d of aExcluir) {
    try {
      await excluirDocumentoParaLixeira(d, auth.session);
      excluidos.push({ id: d.id, titulo: d.titulo });
    } catch (e) {
      console.error("[documentos/unificar] exclusão da parte falhou:", d.id, e);
      avisos.push(`Não foi possível mover "${d.titulo}" para a lixeira — exclua manualmente.`);
    }
  }

  return NextResponse.json({
    data: { id: primeiro.id, titulo, paginas: nPaginas, tamanho: bytes.length, excluidos, avisos },
  });
}
