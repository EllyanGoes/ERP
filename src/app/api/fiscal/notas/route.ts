export const dynamic = "force-dynamic";
export const maxDuration = 60;
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { EmissaoError, rascunhoDoPedido } from "@/lib/fiscal/emissao";

// GET — notas de saída da empresa ativa (+ operações fiscais para o "Nova NF-e").
export async function GET(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const sp = req.nextUrl.searchParams;
  // Busca de pedidos de venda para o "Nova NF-e" (o módulo Fiscal não exige acesso ao Comercial).
  if (sp.has("buscarPedidos")) {
    const t = (sp.get("buscarPedidos") ?? "").trim();
    const pedidos = await db.pedidoVenda.findMany({
      where: {
        empresaId, status: { notIn: ["ORCAMENTO", "CANCELADO"] },
        ...(t ? { OR: [{ numero: { contains: t, mode: "insensitive" } }, { cliente: { razaoSocial: { contains: t, mode: "insensitive" } } }, { cliente: { nomeFantasia: { contains: t, mode: "insensitive" } } }] } : {}),
      },
      select: { id: true, numero: true, valorTotal: true, dataEmissao: true, cliente: { select: { razaoSocial: true, nomeFantasia: true } } },
      orderBy: { createdAt: "desc" }, take: 30,
    });
    const comNota = await db.notaFiscal.findMany({ where: { pedidoVendaId: { in: pedidos.map((p) => p.id) }, status: { notIn: ["CANCELADA"] } }, select: { pedidoVendaId: true, numero: true, status: true } });
    return NextResponse.json({ data: pedidos.map((p) => ({ ...p, valorTotal: Number(p.valorTotal), notas: comNota.filter((n) => n.pedidoVendaId === p.id).map((n) => ({ numero: n.numero > 0 ? n.numero : null, status: n.status })) })) });
  }
  const where: Prisma.NotaFiscalWhereInput = { empresaId, modelo: { in: ["NFE", "NFCE", "NFSE"] } };
  if (sp.get("status")) where.status = sp.get("status") as Prisma.NotaFiscalWhereInput["status"];
  const de = sp.get("de"), ate = sp.get("ate");
  if (de || ate) where.dataEmissao = { ...(de ? { gte: new Date(`${de}T00:00:00`) } : {}), ...(ate ? { lte: new Date(`${ate}T23:59:59`) } : {}) };
  if (sp.get("etiqueta")) where.etiquetas = { has: sp.get("etiqueta")! };
  if (sp.get("origem")) where.origem = sp.get("origem")!;
  const q = (sp.get("q") ?? "").trim();
  if (q && sp.get("campo") === "conteudo") {
    const termos = q.split(/\s+/).filter(Boolean);
    where.AND = termos.map((t) => ({ OR: [
      { itens: { some: { OR: [{ descricao: { contains: t, mode: "insensitive" as const } }, { codigo: { contains: t, mode: "insensitive" as const } }, { ncm: { contains: t } }, { cfop: { contains: t } }] } } },
      { observacoes: { contains: t, mode: "insensitive" as const } }, { naturezaOperacao: { contains: t, mode: "insensitive" as const } },
    ] }));
  } else if (q) {
    const n = Number(q.replace(/\D/g, ""));
    where.OR = [
      { naturezaOperacao: { contains: q, mode: "insensitive" } },
      { destSnapshot: { path: ["nome"], string_contains: q.toUpperCase() } },
      ...(q.replace(/\D/g, "").length >= 6 ? [{ chave: { contains: q.replace(/\D/g, "") } }] : []),
      ...(n && n < 1e9 ? [{ numero: n }] : []),
    ];
  }
  const [notas, operacoes, ef] = await Promise.all([
    db.notaFiscal.findMany({ where, orderBy: [{ dataEmissao: "desc" }, { numero: "desc" }], take: 2000 }),
    db.operacaoFiscal.findMany({ where: { empresaId, ativo: true, tipoOperacao: 1 }, select: { id: true, codigo: true, descricao: true }, orderBy: { codigo: "asc" } }),
    db.empresaFiscal.findUnique({ where: { empresaId }, select: { ambiente: true, provedor: true } }),
  ]);
  const pedidos = await db.pedidoVenda.findMany({ where: { id: { in: notas.map((n) => n.pedidoVendaId).filter((x): x is string => !!x) } }, select: { id: true, numero: true } });
  const pn = new Map(pedidos.map((p) => [p.id, p.numero]));
  return NextResponse.json({
    data: notas.map((n) => ({
      id: n.id, modelo: n.modelo, serie: n.serie, numero: n.numero > 0 ? n.numero : null, status: n.status, ambiente: n.ambiente, dataEmissao: n.dataEmissao,
      dataAutorizacao: n.dataAutorizacao, chave: n.chave, naturezaOperacao: n.naturezaOperacao, destinatario: (n.destSnapshot as { nome?: string })?.nome ?? "—",
      vTotal: Number(n.vTotal), motivoRejeicao: n.motivoRejeicao, pedido: n.pedidoVendaId ? { id: n.pedidoVendaId, numero: pn.get(n.pedidoVendaId) ?? "—" } : null,
      temDanfe: !!n.danfeUrl, temXml: !!n.xmlUrl, origem: n.origem, etiquetas: n.etiquetas,
      destinatarioDoc: (n.destSnapshot as { cpfCnpj?: string })?.cpfCnpj ?? null,
    })),
    operacoes, config: ef,
    periodo: await db.notaFiscal.aggregate({ where: { ...where, status: { notIn: ["CANCELADA", "EM_DIGITACAO", "REJEITADA", "DENEGADA", "ERRO"] } }, _count: true, _sum: { vTotal: true } })
      .then((a) => ({ quantidade: a._count, valor: Number(a._sum.vTotal ?? 0) })),
  });
}

// POST { pedidoVendaId, operacaoFiscalId } — cria o rascunho a partir do pedido.
export async function POST(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  if (!b.pedidoVendaId || !b.operacaoFiscalId) return NextResponse.json({ error: "Escolha o pedido e a operação fiscal." }, { status: 400 });
  try {
    const r = await rascunhoDoPedido({ empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, pedidoVendaId: b.pedidoVendaId, operacaoFiscalId: b.operacaoFiscalId, usuario: auth.session.nome });
    return NextResponse.json({ data: r }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: e instanceof EmissaoError ? 422 : 500 });
  }
}
