// PDV › estoque pelo app do estoquista: saldo, entrada, correção e inventário.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { decimalToNumber as n, generateDocNumber } from "@/lib/utils";
import { assertItensPermitidosNosLocais } from "@/lib/estoque-categoria";
import { assertSaldoNaoNegativo } from "@/lib/estoque-guard";
import { recalcularSaldos } from "@/lib/estoque-saldos";
import { aplicarAjustesInventario } from "@/lib/inventario-ajuste";
import { contabilizarInventario, recontabilizarLoteMovimentacao } from "@/lib/contabilidade";
import { notificarUsuario } from "@/lib/notificacoes";
import { diaSP } from "./calculo";
import { ErroPdv, type Acesso } from "./acesso";
import { jaFeito, r3, registrarEvento, type Origem } from "./expedir";

/** Vendido e ainda não entregue, por produto: já tem dono, embora esteja no pátio. */
export async function vendidoAEntregar(empresaId: string): Promise<Map<string, number>> {
  const linhas = await db.$queryRaw<{ itemId: string; q: Prisma.Decimal }[]>`
    SELECT i."itemId", SUM(GREATEST(i.quantidade - COALESCE(s.q, 0), 0)) AS q
    FROM "PedidoVendaItem" i
    JOIN "PedidoVenda" p ON p.id = i."pedidoVendaId"
    LEFT JOIN (
      SELECT mi."pedidoVendaItemId" AS id, SUM(mi.quantidade) AS q FROM "MinutaItem" mi JOIN "Minuta" m ON m.id = mi."minutaId"
      WHERE m.status::text IN ('SAIU_PARA_ENTREGA', 'ENTREGUE') GROUP BY 1
    ) s ON s.id = i.id
    WHERE p."empresaId" = ${empresaId} AND p.status::text IN ('CONFIRMADO', 'EM_AGENDAMENTO') AND p."estoqueOrigemEmpresaId" IS NULL
    GROUP BY 1`;
  return new Map(linhas.map((l) => [l.itemId, n(l.q)]).filter((x): x is [string, number] => (x[1] as number) > 0));
}

export async function estoqueDoApp(empresaId: string) {
  const [itens, locais, saldos, vendido] = await Promise.all([
    db.item.findMany({ where: { ativo: true, tipo: { not: "SERVICO" }, OR: [{ vendavel: true }, { categoriaEstoque: { in: ["PRODUTO_ACABADO", "MERCADORIA"] } }] }, orderBy: { descricao: "asc" }, select: { id: true, codigo: true, descricao: true, unidadeMedida: true, categoriaEstoque: true, unidade: { select: { sigla: true } }, itemUnidades: { select: { fatorConversao: true, unidade: { select: { sigla: true } } } } } }),
    db.localEstoque.findMany({ where: { empresaId, ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, categoriasAceitas: true } }),
    db.estoqueItem.groupBy({ by: ["itemId", "localEstoqueId"], where: { empresaId, clienteDonoId: null, localEstoque: { ativo: true } }, _sum: { quantidadeAtual: true } }),
    vendidoAEntregar(empresaId),
  ]);
  return {
    locais: locais.map((l) => ({ id: l.id, nome: l.nome, categorias: l.categoriasAceitas as string[] })),
    produtos: itens.map((i) => {
      const meus = saldos.filter((s) => s.itemId === i.id && s.localEstoqueId && n(s._sum.quantidadeAtual) !== 0);
      const patio = r3(meus.reduce((s, x) => s + n(x._sum.quantidadeAtual), 0)), vend = r3(vendido.get(i.id) ?? 0);
      const un = i.unidade?.sigla ?? i.unidadeMedida;
      // Unidades para contar: a do estoque (fator 1) e as do cadastro com fator (PLT = peças por palete).
      const outras = i.itemUnidades.map((u) => ({ sigla: u.unidade.sigla, fator: n(u.fatorConversao) })).filter((u) => u.sigla !== un && u.fator > 0).sort((a, b) => a.fator - b.fator);
      return { id: i.id, codigo: i.codigo, descricao: i.descricao, un, unidades: [{ sigla: un, fator: 1 }, ...outras], categoria: i.categoriaEstoque as string | null, patio, vendido: vend, disponivel: r3(patio - vend), locais: Object.fromEntries(meus.map((m) => [m.localEstoqueId!, n(m._sum.quantidadeAtual)])) };
    }),
    em: new Date().toISOString(),
  };
}

// ── Entradas ────────────────────────────────────────────────────────────────

export type NovaEntrada = { origem: "PRODUCAO" | "FORNECEDOR"; itemId: string; localEstoqueId: string; quantidade: number; documento?: string | null; confirmouAlerta?: boolean };

/** Quantidade muito maior que a maior entrada dos últimos 60 dias (o dobro ou mais). */
async function foraDoNormal(empresaId: string, itemId: string, q: number): Promise<string | null> {
  const r = await db.movimentacaoEstoque.aggregate({ where: { empresaId, itemId, tipo: "ENTRADA", clienteDonoId: null, createdAt: { gte: new Date(Date.now() - 60 * 86_400_000) } }, _max: { quantidade: true }, _count: true });
  const maior = n(r._max.quantidade);
  if (r._count < 3 || maior <= 0 || q < maior * 2) return null;
  return `A maior entrada deste produto nos últimos 60 dias foi ${maior.toLocaleString("pt-BR")}.`;
}

export async function darEntrada(a: Acesso, d: NovaEntrada, o: Origem) {
  if (await jaFeito(o.chave)) return;
  const [item, local] = await Promise.all([
    db.item.findFirst({ where: { id: d.itemId, ativo: true }, select: { id: true, descricao: true, categoriaEstoque: true } }),
    db.localEstoque.findFirst({ where: { id: d.localEstoqueId, empresaId: a.empresaId, ativo: true }, select: { id: true, nome: true, categoriasAceitas: true } }),
  ]);
  if (!item) throw new ErroPdv("Produto não encontrado.", 404);
  if (!local) throw new ErroPdv("Local não encontrado nesta empresa.", 404);
  if (d.origem === "PRODUCAO" && !(local.categoriasAceitas as string[]).includes("PRODUTO_ACABADO")) throw new ErroPdv("Produção só entra em local de produto acabado.");
  if (d.origem === "PRODUCAO" && item.categoriaEstoque !== "PRODUTO_ACABADO") throw new ErroPdv(`${item.descricao} não é produto acabado: escolha Fornecedor.`);
  await assertItensPermitidosNosLocais(db, [{ itemId: item.id, localEstoqueId: local.id }]);
  const alerta = await foraDoNormal(a.empresaId, item.id, d.quantidade);
  if (alerta && !d.confirmouAlerta) throw new ErroPdv(`${alerta} Confira a quantidade e confirme de novo.`, 422, "ALERTA");
  if (o.app && !(o.fotos ?? 0)) {
    const c = await db.pdvConfig.findUnique({ where: { empresaId: a.empresaId }, select: { fotoObrigatoria: true } });
    if (c?.fotoObrigatoria ?? true) throw new ErroPdv("Tire ao menos uma foto antes de confirmar.");
  }
  const numero = `MOV-${new Date().getFullYear()}-${String(await proximaSequenciaDaEmpresa(a.empresaId, "MOV")).padStart(4, "0")}`;
  const obs = [`${d.origem === "PRODUCAO" ? "Entrada de produção" : "Entrada de fornecedor"} pelo app do estoquista (${a.nome}).`, o.observacao?.trim()].filter(Boolean).join(" ");
  const r = await db.$transaction(async (tx) => {
    const lote = await tx.loteMovimentacao.create({ data: { empresaId: a.empresaId, numero, tipo: "ENTRADA", documento: d.documento?.trim() || null, observacoes: obs } });
    const onde = { empresaId: a.empresaId, itemId: item.id, localEstoqueId: local.id, clienteDonoId: null };
    const est = (await tx.estoqueItem.findFirst({ where: onde, select: { id: true } })) ?? (await tx.estoqueItem.create({ data: { ...onde, quantidadeAtual: 0, quantidadeMin: 0 }, select: { id: true } }));
    const novo = await tx.estoqueItem.update({ where: { id: est.id }, data: { quantidadeAtual: { increment: d.quantidade } }, select: { quantidadeAtual: true } });
    const depois = n(novo.quantidadeAtual);
    const mov = await tx.movimentacaoEstoque.create({ data: { empresaId: a.empresaId, itemId: item.id, localEstoqueId: local.id, loteId: lote.id, tipo: "ENTRADA", quantidade: d.quantidade, saldoAntes: r3(depois - d.quantidade), saldoDepois: depois, documento: d.documento?.trim() || null, observacoes: obs }, select: { id: true } });
    return { loteId: lote.id, movId: mov.id };
  });
  await registrarEvento(a, o, {
    tipo: "ENTRADA", detalhe: { ...r, origem: d.origem, itemId: item.id, item: item.descricao, local: local.nome, localId: local.id, quantidade: d.quantidade, documento: d.documento?.trim() || null, ...(alerta ? { alerta: `Entrada de ${d.quantidade.toLocaleString("pt-BR")} de ${item.descricao}, acima do normal. ${alerta}` } : {}) },
  });
  await recontabilizarLoteMovimentacao(r.loteId).catch(() => {});
  if (alerta) await avisarGerentes(a.empresaId, "Entrada acima do normal", `${a.nome} lançou ${d.quantidade.toLocaleString("pt-BR")} de ${item.descricao}. ${alerta}`);
}

type DetalheEntrada = { loteId: string; movId: string; origem: string; itemId: string; item: string; local: string; localId: string; quantidade: number; documento: string | null; original?: number };

export async function entradasDoDia(a: Acesso, dia?: string) {
  const d = dia ?? diaSP(new Date());
  const ini = new Date(`${d}T00:00:00-03:00`);
  const evs = await db.pdvEvento.findMany({ where: { empresaId: a.empresaId, tipo: "ENTRADA", feitoEm: { gte: ini, lt: new Date(ini.getTime() + 86_400_000) } }, orderBy: { feitoEm: "desc" } });
  const itens = await db.item.findMany({ where: { id: { in: evs.map((e) => (e.detalhe as DetalheEntrada).itemId) } }, select: { id: true, unidadeMedida: true, unidade: { select: { sigla: true } } } });
  const hoje = d === diaSP(new Date());
  return evs.map((e) => {
    const x = e.detalhe as DetalheEntrada, i = itens.find((y) => y.id === x.itemId);
    return { id: e.id, em: e.feitoEm.toISOString(), quem: e.responsavel, item: x.item, un: i?.unidade?.sigla ?? i?.unidadeMedida ?? "", local: x.local, origem: x.origem, quantidade: x.quantidade, original: x.original ?? null, podeCorrigir: a.gerente || (hoje && e.usuarioId === a.session.sub) };
  });
}

/** Corrige a quantidade de uma entrada: quem lançou, no mesmo dia; depois, o gerente. Zero apaga. */
export async function corrigirEntrada(a: Acesso, eventoId: string, quantidade: number, motivo: string, chave: string) {
  if (await jaFeito(chave)) return;
  const e = await db.pdvEvento.findFirst({ where: { id: eventoId, empresaId: a.empresaId, tipo: "ENTRADA" } });
  if (!e) throw new ErroPdv("Entrada não encontrada.", 404);
  if (!a.gerente && !(e.usuarioId === a.session.sub && diaSP(e.feitoEm) === diaSP(new Date()))) throw new ErroPdv("Só dá para corrigir a sua entrada no mesmo dia. Fale com o gerente.", 403);
  const x = e.detalhe as DetalheEntrada;
  const dif = r3(quantidade - x.quantidade);
  if (dif === 0) return;
  await db.$transaction(async (tx) => {
    const mov = await tx.movimentacaoEstoque.findUnique({ where: { id: x.movId }, select: { id: true, quantidade: true } });
    if (!mov) throw new ErroPdv("Esta entrada já foi apagada ou mudada pelo ERP.", 409);
    const est = await tx.estoqueItem.findFirstOrThrow({ where: { empresaId: a.empresaId, itemId: x.itemId, localEstoqueId: x.localId, clienteDonoId: null } });
    const depois = r3(n(est.quantidadeAtual) + dif);
    if (dif < 0) assertSaldoNaoNegativo(depois < 0 ? [{ itemId: x.itemId, descricao: x.item, saldoAtual: n(est.quantidadeAtual), saldoDepois: depois }] : []);
    await tx.estoqueItem.update({ where: { id: est.id }, data: { quantidadeAtual: { increment: dif } } });
    if (quantidade > 0) await tx.movimentacaoEstoque.update({ where: { id: mov.id }, data: { quantidade } });
    else await tx.movimentacaoEstoque.delete({ where: { id: mov.id } });
    await recalcularSaldos(tx, x.itemId, x.localId, null);
    await tx.pdvEvento.update({ where: { id: e.id }, data: { detalhe: { ...x, quantidade, original: x.original ?? x.quantidade } } });
  });
  await recontabilizarLoteMovimentacao(x.loteId).catch(() => {});
  const f = (v: number) => v.toLocaleString("pt-BR");
  await registrarEvento(a, { chave }, { tipo: "CORRECAO_ENTRADA", motivo: `${x.item}, de ${f(x.quantidade)} para ${f(quantidade)}. ${motivo}`, detalhe: { eventoId, de: x.quantidade, para: quantidade } });
}

// ── Inventário ──────────────────────────────────────────────────────────────

export type Contagem = { itemId: string; contado: number; contadoEm: string };

/** Saldo do sistema na hora da contagem: o de agora, menos o que andou depois. */
async function saldoNaHora(empresaId: string, localId: string, itemId: string, quando: Date): Promise<number> {
  const [e, movs] = await Promise.all([
    db.estoqueItem.findFirst({ where: { empresaId, itemId, localEstoqueId: localId, clienteDonoId: null }, select: { quantidadeAtual: true } }),
    db.movimentacaoEstoque.findMany({ where: { empresaId, itemId, localEstoqueId: localId, clienteDonoId: null, createdAt: { gt: quando } }, select: { tipo: true, quantidade: true, saldoAntes: true, saldoDepois: true } }),
  ]);
  const depois = movs.reduce((s, m) => s + (m.tipo === "ENTRADA" ? n(m.quantidade) : m.tipo === "SAIDA" ? -n(m.quantidade) : n(m.saldoDepois) - n(m.saldoAntes)), 0);
  return r3(n(e?.quantidadeAtual) - depois);
}

export async function conferirContagem(a: Acesso, localId: string, itens: Contagem[]) {
  const nomes = await db.item.findMany({ where: { id: { in: itens.map((i) => i.itemId) } }, select: { id: true, descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } });
  return Promise.all(itens.map(async (i) => {
    const quando = new Date(Math.min(Date.parse(i.contadoEm) || Date.now(), Date.now()));
    const sistema = await saldoNaHora(a.empresaId, localId, i.itemId, quando), x = nomes.find((y) => y.id === i.itemId);
    return { itemId: i.itemId, descricao: x?.descricao ?? "", un: x?.unidade?.sigla ?? x?.unidadeMedida ?? "", contado: r3(i.contado), contadoEm: quando.toISOString(), sistema, diferenca: r3(i.contado - sistema) };
  }));
}

export async function enviarInventario(a: Acesso, d: { localEstoqueId: string; itens: Contagem[]; obs?: string | null }, chave: string) {
  const antes = await jaFeito(chave);
  if (antes) return { numero: (antes.detalhe as { numero?: string } | null)?.numero ?? "" };
  const local = await db.localEstoque.findFirst({ where: { id: d.localEstoqueId, empresaId: a.empresaId, ativo: true }, select: { id: true, nome: true } });
  if (!local) throw new ErroPdv("Local não encontrado nesta empresa.", 404);
  const linhas = await conferirContagem(a, local.id, d.itens);
  const numero = generateDocNumber("INV", await proximaSequenciaDaEmpresa(a.empresaId, "INV"));
  await db.inventarioMaterial.create({
    data: {
      empresaId: a.empresaId, numero, localEstoqueId: local.id, data: new Date(`${diaSP(new Date())}T00:00:00.000Z`), tipo: "PARCIAL", status: "EM_ANDAMENTO", criadoPor: a.nome,
      observacoes: [`Contagem pelo app do estoquista (${a.nome}). Espera a aprovação do gerente em PDV › Estoque.`, d.obs?.trim()].filter(Boolean).join(" "),
      itens: { create: linhas.map((l) => ({ itemId: l.itemId, saldoSistema: l.sistema, saldoFisico: l.contado, diferenca: l.diferenca, contadoEm: new Date(l.contadoEm) })) },
    },
  });
  await registrarEvento(a, { chave }, { tipo: "INVENTARIO", detalhe: { numero, local: local.nome } });
  const dif = linhas.filter((l) => l.diferenca !== 0).length;
  await avisarGerentes(a.empresaId, `Inventário ${numero} para aprovar`, `${a.nome} contou ${linhas.length} ${linhas.length === 1 ? "produto" : "produtos"} em ${local.nome}: ${dif ? `${dif} com diferença` : "tudo bateu"}.`);
  return { numero };
}

export async function inventariosDoApp(empresaId: string) {
  const invs = await db.inventarioMaterial.findMany({
    where: { empresaId, itens: { some: { contadoEm: { not: null } } }, OR: [{ status: "EM_ANDAMENTO" }, { updatedAt: { gte: new Date(Date.now() - 60 * 86_400_000) } }] }, orderBy: { createdAt: "desc" }, take: 50,
    include: { localEstoque: { select: { nome: true } }, itens: { include: { item: { select: { descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } } } } },
  });
  const evs = await db.pdvEvento.findMany({ where: { empresaId, tipo: "INVENTARIO", feitoEm: { gte: invs.at(-1)?.createdAt ?? new Date() } }, select: { chave: true, detalhe: true } });
  const fotos = await db.pdvFoto.findMany({ where: { eventoChave: { in: evs.map((e) => e.chave) } }, orderBy: { tiradaEm: "asc" }, select: { id: true, eventoChave: true, tipo: true, tiradaEm: true, autor: true } });
  const chaveDe = new Map(evs.map((e) => [(e.detalhe as { numero?: string } | null)?.numero, e.chave]));
  return invs.map((i) => ({
    fotos: fotos.filter((f) => f.eventoChave === chaveDe.get(i.numero)).map((f) => ({ id: f.id, tipo: f.tipo, tiradaEm: f.tiradaEm.toISOString(), autor: f.autor })), obs: i.observacoes,
    id: i.id, numero: i.numero, status: i.status as string, local: i.localEstoque.nome, em: i.createdAt.toISOString(), quem: i.criadoPor, decididoPor: i.status === "EM_ANDAMENTO" ? null : i.atualizadoPor,
    itens: i.itens.map((x) => ({ id: x.id, descricao: x.item.descricao, un: x.item.unidade?.sigla ?? x.item.unidadeMedida, sistema: n(x.saldoSistema), contado: n(x.saldoFisico), diferenca: n(x.diferenca) })),
  }));
}

/** Gerente aprova: o saldo anda só a diferença encontrada, sem apagar o que entrou ou saiu depois da contagem. */
export async function decidirInventario(a: Acesso, id: string, aprovar: boolean) {
  const inv = await db.inventarioMaterial.findFirst({ where: { id, empresaId: a.empresaId }, include: { itens: true } });
  if (!inv) throw new ErroPdv("Inventário não encontrado.", 404);
  await db.$transaction(async (tx) => {
    const ok = await tx.inventarioMaterial.updateMany({ where: { id, status: "EM_ANDAMENTO" }, data: { status: aprovar ? "CONCLUIDO" : "CANCELADO", atualizadoPor: a.nome } });
    if (ok.count === 0) throw new ErroPdv("Este inventário já foi decidido.", 409);
    if (!aprovar) return;
    const itens = [];
    for (const i of inv.itens) {
      if (n(i.diferenca) === 0) continue;
      const e = await tx.estoqueItem.findFirst({ where: { empresaId: a.empresaId, itemId: i.itemId, localEstoqueId: inv.localEstoqueId, clienteDonoId: null }, select: { quantidadeAtual: true } });
      itens.push({ itemId: i.itemId, saldoFisico: r3(n(e?.quantidadeAtual) + n(i.diferenca)) });
    }
    await aplicarAjustesInventario(tx, inv, itens);
  }, { timeout: 30_000 });
  if (aprovar) await contabilizarInventario(id).catch(() => {});
}

export async function avisarGerentes(empresaId: string, titulo: string, mensagem: string) {
  const us = await db.usuario.findMany({ where: { ativo: true, OR: [{ perfil: "ADMIN" }, { permissoes: { some: { modulo: { in: ["pdv", "pdv.gerente", "pdv.gerente.editar"] } } }, empresas: { some: { empresaId } } }] }, select: { id: true } });
  for (const u of us) await notificarUsuario({ usuarioId: u.id, tipo: "pdv", titulo, mensagem, link: "/pdv/estoque" }).catch(() => {});
}
