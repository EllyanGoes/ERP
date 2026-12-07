export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Nova cobrança AVULSA (o "Criar cobrança" da Asaas dentro do ERP): cria o(s)
// título(s) no Contas a Receber da empresa ativa e envia cada um à Asaas com as
// escolhas (forma, juros/multa/desconto, NFS-e com serviço e texto). Parcelado
// = N títulos mensais, cada um com a sua cobrança e a sua nota.
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { requireModulo } from "@/lib/permissions";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { recontabilizarTituloReceber } from "@/lib/contabilidade";
import { generateDocNumber } from "@/lib/utils";
import { integracaoAsaas, chaveServico } from "@/lib/asaas/config";
import { enviarCobranca, type OpcoesCobranca } from "@/lib/asaas/cobranca";
import { whereClientesDoEscopo } from "@/lib/clientes-escopo";

const meioDia = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`);
function somaMeses(d: Date, n: number) {
  const ultimo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, Math.min(d.getUTCDate(), ultimo), 12));
}
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };

// GET: o que a tela precisa (serviços da NFS-e, padrões, clientes, naturezas).
export async function GET() {
  const auth = await requireModulo("financeiro");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const integ = await integracaoAsaas(empresaId, false);
  const [clientes, naturezas] = await Promise.all([
    prismaSemEscopo.cliente.findMany({ where: { AND: [{ status: "ATIVO" }, await whereClientesDoEscopo()] }, orderBy: { razaoSocial: "asc" }, select: { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true, email: true } }),
    prismaSemEscopo.naturezaFinanceira.findMany({ where: { empresaId, ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, codigo: true } }).catch(() => []),
  ]);
  return NextResponse.json({
    data: {
      empresaId,
      integracao: integ ? { ativa: integ.ativo, emitirNfse: integ.config.emitirNfse, jurosMes: integ.config.jurosMes, multa: integ.config.multa,
        servicos: integ.config.servicos.map((s) => ({ chave: chaveServico(s), nome: s.nome, iss: s.iss, padrao: s.padrao })) } : null,
      clientes, naturezas,
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireModulo("financeiro");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const b = await req.json().catch(() => ({}));
  const integ = await integracaoAsaas(empresaId);
  if (!integ) return NextResponse.json({ error: "A integração Asaas não está ativa nesta empresa." }, { status: 422 });

  const valorTotal = Math.round(num(b.valor) * 100) / 100;
  const parcelas = Math.max(1, Math.min(24, Math.round(num(b.parcelas) || 1)));
  const descricao = String(b.descricao ?? "").trim();
  if (!b.clienteId) return NextResponse.json({ error: "Escolha o cliente." }, { status: 400 });
  if (!(valorTotal > 0)) return NextResponse.json({ error: "Informe o valor." }, { status: 400 });
  if (!descricao) return NextResponse.json({ error: "Informe a descrição da cobrança." }, { status: 400 });
  if (!b.vencimento) return NextResponse.json({ error: "Informe o vencimento." }, { status: 400 });
  const venc1 = meioDia(String(b.vencimento));
  const hoje = meioDia(new Date(Date.now() - 3 * 3600_000).toISOString());
  if (venc1 < hoje) return NextResponse.json({ error: "O vencimento não pode ser no passado." }, { status: 400 });
  const cliente = await prismaSemEscopo.cliente.findUnique({ where: { id: String(b.clienteId) }, select: { id: true, email: true, cpfCnpj: true, razaoSocial: true } });
  if (!cliente) return NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 });
  if (!cliente.email) return NextResponse.json({ error: `${cliente.razaoSocial} não tem e-mail — complete o cadastro (a Asaas manda a cobrança por e-mail).` }, { status: 400 });

  const opcoes: OpcoesCobranca = {
    forma: ["UNDEFINED", "BOLETO", "PIX", "CREDIT_CARD"].includes(b.forma) ? b.forma : "UNDEFINED",
    emitirNfse: !!b.emitirNfse,
    servico: b.servico ? String(b.servico) : null,
    descricaoNfse: b.descricaoNfse ? String(b.descricaoNfse) : null,
    jurosMes: Math.max(0, num(b.jurosMes)),
    multa: Math.max(0, num(b.multa)),
    desconto: num(b.desconto?.valor) > 0 ? { valor: num(b.desconto.valor), tipo: b.desconto.tipo === "FIXED" ? "FIXED" : "PERCENTAGE", dias: Math.max(0, Math.round(num(b.desconto.dias))) } : null,
  };
  if (opcoes.emitirNfse && !integ.config.servicos.length) return NextResponse.json({ error: "Cadastre o serviço da NFS-e na configuração da Asaas antes de emitir nota." }, { status: 422 });

  // Parcelas: centavos de sobra vão na primeira.
  const base = Math.floor((valorTotal / parcelas) * 100) / 100;
  const resto = Math.round((valorTotal - base * parcelas) * 100) / 100;
  const competencia = b.competencia ? meioDia(String(b.competencia)) : null;
  const naturezaFinanceiraId = b.naturezaFinanceiraId ? String(b.naturezaFinanceiraId) : null;

  const resultado: { titulo: string; id: string; vencimento: string; erro?: string }[] = [];
  for (let i = 0; i < parcelas; i++) {
    const venc = somaMeses(venc1, i);
    const numero = generateDocNumber("CR", await proximaSequenciaDaEmpresa(empresaId, "CR"));
    const cr = await prismaSemEscopo.contaReceber.create({
      data: {
        empresaId, numero, clienteId: cliente.id,
        descricao: parcelas > 1 ? `${descricao} (${i + 1}/${parcelas})` : descricao,
        valorOriginal: i === 0 ? base + resto : base,
        dataVencimento: venc,
        dataCompetencia: competencia ? somaMeses(competencia, i) : new Date(Date.UTC(venc.getUTCFullYear(), venc.getUTCMonth(), 1, 12)),
        dataEmissao: new Date(),
        naturezaFinanceiraId,
        contaBancariaId: integ.config.contaBancariaId,
        status: "ABERTA",
        observacoes: b.observacoes ? String(b.observacoes) : null,
      },
    });
    await recontabilizarTituloReceber(cr.id).catch((e) => console.error("[asaas] contabilizar:", e));
    const envio = await enviarCobranca(cr.id, { cobranca: opcoes });
    resultado.push({ titulo: numero, id: cr.id, vencimento: venc.toISOString().slice(0, 10), ...(envio.ok ? {} : { erro: envio.erro }) });
  }
  return NextResponse.json({ data: resultado }, { status: 201 });
}
