export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo as db } from "@/lib/prisma";
import { uploadBlob } from "@/lib/blob";
import { dadosDaChave } from "@/lib/fiscal/entrada";
import { bloqueioEdicaoNf, carregarPedidoNf, chaveNfeValida, desvincularNfDoPedido, vincularNfPapel, vincularNotaRadar } from "@/lib/fiscal/nf-compra";

// NF da compra (página da compra → "Vincular NF"), por pedido:
//  GET    — NF vinculada (pedido/DE/radar fiscal) + se pode editar.
//  POST   — JSON { notaId } (do radar fiscal) ou multipart (papel: numero,
//           serie, chave, dataEmissao, valor, arquivo opcional até 4,5 MB).
//  DELETE — desvincula (pedido, DE e nota do radar).
// Regra de edição: a do DE — entrada concluída só ADMIN.

const MAX_ANEXO = 4.5 * 1024 * 1024;
const TIPOS_ANEXO = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"];

async function pedidoDaSessao(id: string) {
  // Escopo da sessão: só pedido que o usuário enxerga.
  const p = await prisma.pedidoCompra.findUnique({ where: { id }, select: { id: true } });
  return p ? carregarPedidoNf(p.id) : null;
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("compras");
  if (!auth.ok) return auth.response;
  const p = await pedidoDaSessao(params.id);
  if (!p) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  const full = await db.pedidoCompra.findUnique({
    where: { id: p.id },
    select: {
      nfOrigem: true, nfNumero: true, nfSerie: true, nfChave: true, nfDataEmissao: true, nfValor: true,
      nfAnexoUrl: true, nfAnexoNome: true, nfRecebidaId: true, nfVinculadaEm: true, nfVinculadaPor: true,
    },
  });
  // Nota do radar ligada a este pedido (pelo vínculo desta tela, da tela fiscal ou automático).
  const radar = await db.documentoFiscalRecebido.findFirst({
    where: { empresaId: p.empresaId, tipoDocumento: { not: "CTE" }, OR: [{ pedidoCompraId: p.id }, ...(full?.nfRecebidaId ? [{ id: full.nfRecebidaId }] : []), ...(p.conferencia?.chaveNFe ? [{ chave: p.conferencia.chaveNFe }] : [])] },
    orderBy: { updatedAt: "desc" },
    select: { id: true, chave: true, emitenteNome: true, dataEmissao: true, valorTotal: true, xmlUrl: true, manifestacao: true, situacaoSefaz: true, pedidoCompraId: true },
  });
  let nf = null;
  if (full?.nfOrigem) {
    nf = {
      origem: full.nfOrigem, numero: full.nfNumero, serie: full.nfSerie, chave: full.nfChave, dataEmissao: full.nfDataEmissao,
      valor: full.nfValor != null ? Number(full.nfValor) : null, anexoUrl: full.nfAnexoUrl, anexoNome: full.nfAnexoNome,
      vinculadaEm: full.nfVinculadaEm, vinculadaPor: full.nfVinculadaPor,
    };
  } else if (radar && radar.pedidoCompraId === p.id) {
    // Vínculo feito antes (tela fiscal/automático) sem a NF gravada no pedido.
    const dc = dadosDaChave(radar.chave);
    nf = { origem: "RADAR", numero: dc?.numero ?? null, serie: dc?.serie ?? null, chave: radar.chave, dataEmissao: radar.dataEmissao, valor: radar.valorTotal != null ? Number(radar.valorTotal) : null, anexoUrl: null, anexoNome: null, vinculadaEm: null, vinculadaPor: null };
  }
  const bloqueio = bloqueioEdicaoNf(p, auth.session.perfil === "ADMIN");
  return NextResponse.json({
    data: {
      pedido: { id: p.id, numero: p.numero, empresaId: p.empresaId },
      de: p.conferencia ? { id: p.conferencia.id, numero: p.conferencia.numero, status: p.conferencia.status, numeroNF: p.conferencia.numeroNF, serie: p.conferencia.serie, chaveNFe: p.conferencia.chaveNFe, dtEmissao: p.conferencia.dtEmissao } : null,
      nf,
      radar: radar ? { id: radar.id, chave: radar.chave, temXml: !!radar.xmlUrl, manifestacao: radar.manifestacao, situacaoSefaz: radar.situacaoSefaz, vinculadaAqui: radar.pedidoCompraId === p.id } : null,
      podeEditar: !bloqueio, bloqueio,
    },
  });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("compras");
  if (!auth.ok) return auth.response;
  const p = await pedidoDaSessao(params.id);
  if (!p) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  const bloqueio = bloqueioEdicaoNf(p, auth.session.perfil === "ADMIN");
  if (bloqueio) return NextResponse.json({ error: bloqueio }, { status: 403 });
  const usuario = auth.session.nome ?? null;

  const tipo = req.headers.get("content-type") ?? "";
  if (tipo.includes("application/json")) {
    const b = await req.json().catch(() => ({}));
    if (!b.notaId) return NextResponse.json({ error: "Escolha a nota." }, { status: 400 });
    try {
      const r = await vincularNotaRadar({ empresaId: p.empresaId, notaId: String(b.notaId), pedidoId: p.id, usuario, sobrescreverDE: true });
      return NextResponse.json({ data: { ...r, temDE: !!p.conferencia } });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Falha ao vincular." }, { status: 400 });
    }
  }

  // Papel (multipart)
  const fd = await req.formData().catch(() => null);
  if (!fd) return NextResponse.json({ error: "Formulário inválido." }, { status: 400 });
  const txt = (k: string) => { const v = fd.get(k); return typeof v === "string" ? v.trim() : ""; };
  const numero = txt("numero").replace(/\D/g, "").replace(/^0+/, "");
  if (!numero) return NextResponse.json({ error: "Informe o número da NF." }, { status: 400 });
  const chave = txt("chave").replace(/\D/g, "");
  if (chave && !chaveNfeValida(chave)) return NextResponse.json({ error: "Chave de acesso inválida (44 dígitos com dígito verificador)." }, { status: 400 });
  const dc = chave ? dadosDaChave(chave) : null;
  if (dc && dc.numero !== numero) return NextResponse.json({ error: `A chave é da NF ${dc.numero}, não da ${numero}.` }, { status: 400 });
  const valorTxt = txt("valor");
  // "1.234,56" (BR) ou "1234.56"
  const valor = valorTxt ? Number(valorTxt.includes(",") ? valorTxt.replace(/\./g, "").replace(",", ".") : valorTxt) : null;
  if (valor != null && (!Number.isFinite(valor) || valor < 0)) return NextResponse.json({ error: "Valor inválido." }, { status: 400 });
  const dataTxt = txt("dataEmissao");
  const dataEmissao = dataTxt ? new Date(`${dataTxt.slice(0, 10)}T12:00:00`) : null;
  if (dataEmissao && Number.isNaN(dataEmissao.getTime())) return NextResponse.json({ error: "Data de emissão inválida." }, { status: 400 });

  const arquivo = fd.get("arquivo");
  let anexo: { url: string; nome: string } | undefined;
  if (arquivo && typeof arquivo !== "string" && arquivo.size > 0) {
    if (arquivo.size > MAX_ANEXO) return NextResponse.json({ error: "Arquivo muito grande (máx. 4,5 MB)." }, { status: 413 });
    if (arquivo.type && !TIPOS_ANEXO.includes(arquivo.type)) return NextResponse.json({ error: "Envie PDF ou foto (JPG/PNG)." }, { status: 400 });
    const nome = arquivo.name.replace(/[^\w.\-]+/g, "_");
    const salvo = await uploadBlob(`compras/nf/${p.empresaId}/${p.id}/${Date.now()}-${nome}`, arquivo, arquivo.type || undefined);
    anexo = { url: salvo.url, nome: arquivo.name };
  }
  // Sem arquivo novo, o anexo anterior fica. O arquivo substituído NÃO é apagado
  // do blob (sem lixeira para ele; o custo de guardar é desprezível).
  const r = await vincularNfPapel({
    empresaId: p.empresaId, pedidoId: p.id, usuario, anexo,
    nf: { numero, serie: txt("serie").replace(/\D/g, "").replace(/^0+(?=\d)/, "") || dc?.serie || null, chave: chave || null, dataEmissao, valor },
  });
  return NextResponse.json({ data: { ...r, temDE: !!p.conferencia } });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("compras");
  if (!auth.ok) return auth.response;
  const p = await pedidoDaSessao(params.id);
  if (!p) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  const bloqueio = bloqueioEdicaoNf(p, auth.session.perfil === "ADMIN");
  if (bloqueio) return NextResponse.json({ error: bloqueio }, { status: 403 });
  // O anexo (DANFE em papel) continua no blob — só deixa de estar ligado à compra.
  await desvincularNfDoPedido({ pedidoId: p.id, usuario: auth.session.nome ?? null });
  return NextResponse.json({ ok: true });
}
