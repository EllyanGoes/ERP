export const dynamic = "force-dynamic";
// Listas do formulário de abastecimento (postos, ativos, combustíveis, centros, formas e contas).
import { NextResponse } from "next/server";
import { requireModuloAny } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { localTanque } from "@/lib/abastecimento";

export async function GET() {
  const auth = await requireModuloAny(["almoxarifado", "compras", "financeiro"]);
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const [postos, ativos, itens, centros, formas, contas, veiculos, tanque] = await Promise.all([
    prismaSemEscopo.fornecedor.findMany({ where: { ativo: true }, select: { id: true, razaoSocial: true, nomeFantasia: true }, orderBy: { razaoSocial: "asc" } }),
    prismaSemEscopo.manutAtivo.findMany({ where: { empresaId, ativo: true, tipo: { in: ["VEICULO", "EQUIPAMENTO", "MAQUINA"] } }, select: { id: true, tag: true, nome: true, tipo: true, centroCustoId: true }, orderBy: { tag: "asc" } }),
    prismaSemEscopo.item.findMany({ where: { ativo: true, categoriaEstoque: "COMBUSTIVEL" }, select: { id: true, codigo: true, descricao: true } }),
    prismaSemEscopo.centroCusto.findMany({ where: { empresaId, ativo: true }, select: { id: true, codigo: true, nome: true }, orderBy: { codigo: "asc" } }),
    prismaSemEscopo.formaPagamento.findMany({ where: { ativo: true, tipo: { not: "PERMUTA" } }, select: { nome: true, tipo: true }, orderBy: { nome: "asc" } }),
    prismaSemEscopo.contaBancaria.findMany({ where: { empresaId, ativo: true, compensacao: false }, select: { id: true, nome: true, tipo: true }, orderBy: { nome: "asc" } }),
    prismaSemEscopo.abastecimentoItem.findMany({ where: { abastecimento: { empresaId }, veiculo: { not: null } }, select: { veiculo: true }, distinct: ["veiculo"], take: 300 }),
    localTanque(empresaId),
  ]);
  // Saldo do tanque por combustível (para o aviso no formulário).
  const saldos = tanque ? await prismaSemEscopo.estoqueItem.findMany({ where: { localEstoqueId: tanque.id, clienteDonoId: null }, select: { itemId: true, quantidadeAtual: true } }) : [];
  return NextResponse.json({
    postos: postos.map((p) => ({ id: p.id, nome: p.nomeFantasia || p.razaoSocial })),
    ativos, itens, centros, formas, contas, tanque,
    saldosTanque: Object.fromEntries(saldos.map((s) => [s.itemId, Number(s.quantidadeAtual)])),
    veiculos: veiculos.map((v) => v.veiculo).filter(Boolean),
  });
}
