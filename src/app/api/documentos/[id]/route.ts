export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireLeituraDocumento, requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import {
  caminhosPastas, carregarDocumentoCompleto, documentoAssinadoEletronicamente, excluirDocumentoParaLixeira, MSG_DOC_ASSINADO, faltaValidade, podeVerDocumento,
  registrarLogDocumento, statusDerivado,
} from "@/lib/documentos";

const carregar = carregarDocumentoCompleto;

// GET — detalhe (loga VISUALIZOU)
export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  // Quem tem só o módulo dono (SST/RH/Contratos…) também lê — em modo somente leitura.
  const auth = await requireLeituraDocumento(params.id);
  if (!auth.ok) return auth.response;
  const doc = await carregar(params.id);
  if (!doc || !podeVerDocumento(auth.session, doc)) {
    return NextResponse.json({ error: "Documento não encontrado" }, { status: 404 });
  }

  const ehGestor = !auth.somenteLeitura && (auth.session.perfil === "ADMIN" || doc.responsavelId === auth.session.sub || doc.criadoPor === auth.session.nome);
  const logs = ehGestor
    ? await prismaSemEscopo.documentoLog.findMany({
        where: { documentoId: doc.id },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, acao: true, createdAt: true, usuario: { select: { nome: true } } },
      })
    : [];

  const [pastas, fav] = await Promise.all([
    prismaSemEscopo.documentoCategoria.findMany({ select: { id: true, nome: true, paiId: true } }),
    prismaSemEscopo.documentoFavorito.findUnique({
      where: { usuarioId_documentoId: { usuarioId: auth.session.sub, documentoId: doc.id } },
      select: { usuarioId: true },
    }),
  ]);

  await registrarLogDocumento(doc.id, auth.session.sub, "VISUALIZOU");
  return NextResponse.json({
    data: {
      ...doc,
      status: statusDerivado(doc.status, doc.validade, doc.diasAlerta ?? doc.categoria.diasAlerta),
      faltaValidade: faltaValidade(doc, doc.categoria.exigeValidade),
      caminho: caminhosPastas(pastas).get(doc.categoriaId) ?? doc.categoria.nome,
      favorito: !!fav,
      logs,
      ehGestor,
      somenteLeitura: auth.somenteLeitura,
    },
  });
}

// PATCH — metadados / status manual / acessos
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("documentos");
  if (!auth.ok) return auth.response;
  const doc = await carregar(params.id);
  if (!doc || !podeVerDocumento(auth.session, doc)) {
    return NextResponse.json({ error: "Documento não encontrado" }, { status: 404 });
  }

  const body = await req.json();
  const data: Record<string, unknown> = {};
  const str = (v: unknown) => (v === undefined ? undefined : v ? String(v).trim() || null : null);

  if (body.titulo !== undefined) {
    const t = String(body.titulo).trim();
    if (!t) return NextResponse.json({ error: "Título não pode ficar vazio." }, { status: 400 });
    data.titulo = t;
  }
  for (const k of ["descricao", "numero", "emissor", "responsavelId", "fornecedorId", "clienteId", "colaboradorId", "imobilizadoId"] as const) {
    if (body[k] !== undefined) data[k] = str(body[k]);
  }
  if (body.categoriaId !== undefined) {
    const pasta = body.categoriaId ? await prismaSemEscopo.documentoCategoria.findUnique({ where: { id: String(body.categoriaId) }, select: { id: true, ativo: true } }) : null;
    if (!pasta) return NextResponse.json({ error: "Pasta de destino não encontrada." }, { status: 400 });
    if (!pasta.ativo) return NextResponse.json({ error: "A pasta de destino está inativa." }, { status: 400 });
    data.categoriaId = pasta.id;
  }
  if (body.emissao !== undefined) data.emissao = body.emissao ? new Date(body.emissao) : null;
  if (body.validade !== undefined) data.validade = body.validade ? new Date(body.validade) : null;
  if (body.diasAlerta !== undefined) data.diasAlerta = body.diasAlerta ? parseInt(String(body.diasAlerta)) || null : null;
  if (body.confidencial !== undefined) data.confidencial = !!body.confidencial;
  if (body.tags !== undefined && Array.isArray(body.tags)) {
    data.tags = body.tags.map((t: string) => t.trim().toLowerCase()).filter(Boolean);
  }
  if (body.status !== undefined && ["EM_RENOVACAO", "ARQUIVADO", "VIGENTE"].includes(body.status)) {
    data.status = body.status; // manuais; derivados recomputam na leitura/cron
  }

  if (Object.keys(data).length > 0) {
    await prisma.documento.update({ where: { id: params.id }, data });
  }
  if (Array.isArray(body.acessoIds)) {
    await prismaSemEscopo.documentoAcesso.deleteMany({ where: { documentoId: params.id } });
    if (body.acessoIds.length > 0) {
      await prismaSemEscopo.documentoAcesso.createMany({
        data: body.acessoIds.map((usuarioId: string) => ({ documentoId: params.id, usuarioId })),
        skipDuplicates: true,
      });
    }
  }

  await registrarLogDocumento(params.id, auth.session.sub, "EDITOU");
  return NextResponse.json({ ok: true });
}

// DELETE — snapshot na Lixeira; arquivos do Drive vão p/ _lixeira/
export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("documentos");
  if (!auth.ok) return auth.response;
  const doc = await carregar(params.id);
  if (!doc || !podeVerDocumento(auth.session, doc)) {
    return NextResponse.json({ error: "Documento não encontrado" }, { status: 404 });
  }
  if (await documentoAssinadoEletronicamente(doc.id)) return NextResponse.json({ error: MSG_DOC_ASSINADO }, { status: 409 });

  await excluirDocumentoParaLixeira(doc, auth.session);
  return NextResponse.json({ ok: true });
}
