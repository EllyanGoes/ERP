export const dynamic = "force-dynamic";
export const maxDuration = 60;
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { FiscalConfigError } from "@/lib/fiscal/provider";
import { TributacaoError } from "@/lib/fiscal/tributacao";
import { SerieFiscalError } from "@/lib/fiscal/numeracao";
import {
  atualizarSituacao, cancelarNota, cartaCorrecao, editarItensNota, emitirNota, EmissaoError, pendenciasDaNota, recalcularTributos, recarregarCadastros,
} from "@/lib/fiscal/emissao";

async function carregar(id: string, empresaId: string) {
  return db.notaFiscal.findFirst({ where: { id, empresaId }, include: { itens: { orderBy: { ordem: "asc" } }, eventos: { orderBy: { dataEvento: "desc" } } } });
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const n = await carregar(id, auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID);
  if (!n) return NextResponse.json({ error: "Nota não encontrada." }, { status: 404 });
  const pedido = n.pedidoVendaId ? await db.pedidoVenda.findUnique({ where: { id: n.pedidoVendaId }, select: { id: true, numero: true } }) : null;
  return NextResponse.json({
    data: {
      ...n, numero: n.numero > 0 ? n.numero : null, pedido,
      itens: n.itens.map((i) => ({ ...i, quantidade: Number(i.quantidade), vUnitario: Number(i.vUnitario), vDesconto: Number(i.vDesconto), vTotal: Number(i.vTotal), aliqIcms: i.aliqIcms != null ? Number(i.aliqIcms) : null, vIcms: i.vIcms != null ? Number(i.vIcms) : null, vPis: i.vPis != null ? Number(i.vPis) : null, vCofins: i.vCofins != null ? Number(i.vCofins) : null, vIpi: i.vIpi != null ? Number(i.vIpi) : null })),
      totais: { vProdutos: Number(n.vProdutos), vDesconto: Number(n.vDesconto), vFrete: Number(n.vFrete), vIcms: Number(n.vIcms), vIpi: Number(n.vIpi), vPis: Number(n.vPis), vCofins: Number(n.vCofins), vTotal: Number(n.vTotal) },
      pendencias: ["EM_DIGITACAO", "REJEITADA", "ERRO"].includes(n.status) ? pendenciasDaNota(n) : [],
    },
  });
}

// POST { acao: emitir | atualizar | recalcular | recarregar | cancelar | cce | itens (itens[], vFrete?), justificativa?, correcao?, observacoes? }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const n = await db.notaFiscal.findFirst({ where: { id, empresaId }, select: { id: true, status: true } });
  if (!n) return NextResponse.json({ error: "Nota não encontrada." }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  try {
    switch (b.acao) {
      case "emitir": await emitirNota(id, auth.session.nome); break;
      case "atualizar": await atualizarSituacao(id); break;
      case "recalcular": await recalcularTributos(id); break;
      case "recarregar": await recarregarCadastros(id); await recalcularTributos(id).catch(() => {}); break;
      case "cancelar": await cancelarNota(id, String(b.justificativa ?? ""), auth.session.nome); break;
      case "cce": await cartaCorrecao(id, String(b.correcao ?? ""), auth.session.nome); break;
      case "itens": {
        const itens = Array.isArray(b.itens) ? b.itens.map((i: Record<string, unknown>) => ({
          id: String(i.id ?? ""), descricao: String(i.descricao ?? ""), unidade: String(i.unidade ?? ""),
          quantidade: Number(i.quantidade), vUnitario: Number(i.vUnitario), vDesconto: Number(i.vDesconto ?? 0) || 0,
        })) : [];
        await editarItensNota(id, itens, b.vFrete != null ? Number(b.vFrete) : undefined);
        break;
      }
      case "observacoes":
        if (!["EM_DIGITACAO", "REJEITADA"].includes(n.status)) return NextResponse.json({ error: "Só em rascunho." }, { status: 422 });
        await db.notaFiscal.update({ where: { id }, data: { observacoes: String(b.observacoes ?? "").trim() || null } });
        break;
      default: return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    const conhecido = e instanceof EmissaoError || e instanceof TributacaoError || e instanceof FiscalConfigError || e instanceof SerieFiscalError;
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: conhecido ? 422 : 502 });
  }
}

// DELETE — só rascunho (nunca transmitido).
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const n = await db.notaFiscal.findFirst({ where: { id, empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID }, select: { status: true, numero: true } });
  if (!n) return NextResponse.json({ error: "Nota não encontrada." }, { status: 404 });
  if (n.status !== "EM_DIGITACAO" || n.numero > 0) return NextResponse.json({ error: "Só rascunho nunca transmitido pode ser excluído (nota numerada se cancela ou inutiliza)." }, { status: 422 });
  await db.notaFiscal.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
