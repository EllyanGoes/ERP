export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { EPI_ENTREGA_SELECT, FICHA_INCLUDE, TIPOS_ENTREGA, entregaDentroDoPrazo, fichaHistoricoAberta, proximoNumeroFicha, registrarEntregaEpi, type TipoEntrega } from "@/lib/sst-epi";
import { camposFaltandoCautela } from "@/lib/sst-cadastro";

// GET /api/sst/entregas/fichas?colaboradorId=&pendentes=1 — fichas (mais recentes primeiro)
export async function GET(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const sp = new URL(req.url).searchParams;
  const colaboradorId = sp.get("colaboradorId");
  const pendentes = sp.get("pendentes") === "1";
  const data = await prisma.sstEpiFicha.findMany({
    // Pendente = sem papel assinado arquivado (inclui a ficha de histórico aberta).
    where: { ...(colaboradorId ? { colaboradorId } : {}), ...(pendentes ? { documentoId: null } : {}) },
    orderBy: { numero: "desc" },
    take: 300,
    include: { ...FICHA_INCLUDE, itens: { ...FICHA_INCLUDE.itens, include: { ...FICHA_INCLUDE.itens.include, assinatura: { select: { id: true, codigo: true, assinadoEm: true, canal: true } } } } },
  });
  // Links de assinatura enviados ao celular e ainda não assinados (por linha).
  const ids = data.flatMap((f) => f.itens.map((i) => i.id));
  const links = ids.length ? await prismaSemEscopo.assinaturaEletronica.findMany({
    where: { documentoTipo: "EPI_ENTREGA", canal: "LINK", status: "PENDENTE", linkExpiraEm: { gt: new Date() }, colaboradorId: { in: Array.from(new Set(data.map((f) => f.colaboradorId))) } },
    select: { createdAt: true, linkExpiraEm: true, conteudo: true },
  }) : [];
  const linkPorLinha = new Map<string, { enviadoEm: Date; validoAte: Date | null }>();
  for (const l of links) for (const i of (l.conteudo as { itens?: { id: string }[] }).itens ?? []) linkPorLinha.set(i.id, { enviadoEm: l.createdAt, validoAte: l.linkExpiraEm });
  return NextResponse.json({ data: data.map((f) => ({ ...f, itens: f.itens.map((i) => ({ ...i, link: linkPorLinha.get(i.id) ?? null })) })) });
}

// POST /api/sst/entregas/fichas — entrega de vários EPIs p/ UM colaborador.
// { colaboradorId, data, observacoes?, avulsa?, itens: [{ epiId, quantidade, tipo, motivo?, localEstoqueId?, tamanho?, itemId? }] }
// Padrão: as linhas entram na ficha de HISTÓRICO aberta do colaborador (assinadas
// à mão linha a linha; a ficha abre sozinha se não houver). avulsa=true gera a
// cautela/termo avulso dessa entrega, como antes. Resposta: { data: ficha, nova, criadas }
// (criadas = ids das linhas desta entrega — é o que a assinatura na tela cobre).
// Item retirado antes do fim da vida útil sem motivo → 422 { precisaMotivo: [{ epiId, ate }] }.
export async function POST(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  if (!b.colaboradorId) return NextResponse.json({ error: "Informe o colaborador." }, { status: 400 });
  const itensIn: { epiId: string; quantidade?: number; tipo?: string; motivo?: string; localEstoqueId?: string | null; tamanho?: string | null; itemId?: string | null }[] = Array.isArray(b.itens) ? b.itens : [];
  if (itensIn.length === 0) return NextResponse.json({ error: "Selecione ao menos um EPI." }, { status: 400 });
  // A cautela imprime esses dados: sem eles a ficha não é registrada.
  const colab = await prismaSemEscopo.colaborador.findUnique({ where: { id: b.colaboradorId }, select: { cpf: true, rg: true, matricula: true, cargo: true, dataAdmissao: true, setorId: true, tipoColaborador: true, sstFuncoes: { where: { fim: null }, take: 1, select: { id: true } } } });
  if (!colab) return NextResponse.json({ error: "Colaborador não encontrado." }, { status: 404 });
  const faltando = camposFaltandoCautela({ ...colab, setor: colab.setorId, temFuncao: colab.sstFuncoes.length > 0, prestador: colab.tipoColaborador === "PRESTADOR" });
  if (faltando.length > 0) return NextResponse.json({ error: `Complete o cadastro do colaborador antes da entrega (falta: ${faltando.join(", ")}).`, faltando }, { status: 422 });
  const data = b.data ? new Date(b.data) : new Date();
  const epis = await prisma.sstEpi.findMany({ where: { id: { in: itensIn.map((i) => i.epiId) } }, select: EPI_ENTREGA_SELECT });
  const porId = new Map(epis.map((e) => [e.id, e]));
  if (epis.length !== new Set(itensIn.map((i) => i.epiId)).size) return NextResponse.json({ error: "EPI não encontrado." }, { status: 404 });

  try {
    const ficha = await prismaSemEscopo.$transaction(async (tx) => {
      const precisaMotivo: { epiId: string; ate: Date }[] = [];
      for (const i of itensIn) {
        const tipo = (TIPOS_ENTREGA as readonly string[]).includes(i.tipo ?? "") ? (i.tipo as TipoEntrega) : "ENTREGA";
        if (tipo === "DEVOLUCAO" || i.motivo?.trim()) continue;
        const seg = await entregaDentroDoPrazo(tx, b.colaboradorId, i.epiId, data);
        if (seg) precisaMotivo.push({ epiId: i.epiId, ate: seg.vencimentoUso! });
      }
      if (precisaMotivo.length > 0) throw Object.assign(new Error("PRAZO"), { precisaMotivo });

      let f: { id: string; nova: boolean };
      if (b.avulsa) {
        const numero = await proximoNumeroFicha(tx, empresaId);
        const c = await tx.sstEpiFicha.create({
          data: { empresaId, numero, colaboradorId: b.colaboradorId, data, observacoes: b.observacoes?.trim() || null, criadoPor: auth.session.nome },
          select: { id: true },
        });
        f = { id: c.id, nova: true };
      } else {
        f = await fichaHistoricoAberta(tx, { empresaId, colaboradorId: b.colaboradorId, data, criadoPor: auth.session.nome });
      }
      const criadas: string[] = [];
      for (const i of itensIn) {
        const tipo = (TIPOS_ENTREGA as readonly string[]).includes(i.tipo ?? "") ? (i.tipo as TipoEntrega) : "ENTREGA";
        const ent = await registrarEntregaEpi(tx, {
          empresaId, colaboradorId: b.colaboradorId, epi: porId.get(i.epiId)!, tipo, quantidade: Number(i.quantidade) || 1, data,
          motivo: i.motivo?.trim() || null, localEstoqueId: i.localEstoqueId || null, documentoId: null, fichaId: f.id, criadoPor: auth.session.nome,
          tamanho: i.tamanho ?? null, itemId: i.itemId ?? null,
        });
        criadas.push(ent.id);
      }
      return { ficha: await tx.sstEpiFicha.findUnique({ where: { id: f.id }, include: FICHA_INCLUDE }), nova: f.nova, criadas };
    });
    return NextResponse.json({ data: ficha.ficha, nova: ficha.nova, criadas: ficha.criadas }, { status: 201 });
  } catch (e) {
    const pm = (e as { precisaMotivo?: unknown }).precisaMotivo;
    if (pm) return NextResponse.json({ error: "Há EPI retirado antes do fim da vida útil: informe o motivo.", precisaMotivo: pm }, { status: 422 });
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao registrar a ficha" }, { status: 400 });
  }
}
