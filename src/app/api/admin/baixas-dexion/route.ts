export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { baixarTitulo } from "@/lib/baixa-titulo";
import { recontabilizarTituloPagar } from "@/lib/contabilidade";

// ROTA DE USO ÚNICO (30/11/2026) — baixa dos títulos do Contas a Pagar da
// Tramontin que o Dexion (contador) mostra como PAGOS: valor e fornecedor
// batem num pagamento único (PIX), sem ambiguidade. O banco de prod só é
// acessível pelo servidor. Cada título passa pela rotina normal da baixa
// (baixarTitulo + recontabilizarTituloPagar), pelo SALDO, forma Pix, na data e
// na conta do pagamento no Dexion. Idempotente: título já pago é pulado.
// Remover após a execução (o histórico fica no git).
const EMPRESA = "emp_tramontin";
const ITENS: { cp: string; valor: number; data: string; conta: string; dexion: string }[] = [
  { cp: "CP-1171", valor: 260.00, data: "2026-09-18", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "21145/0" },
  { cp: "CP-1202", valor: 149.40, data: "2026-09-18", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "21147/0" },
  { cp: "CP-1203", valor: 290.16, data: "2026-09-18", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "21146/0" },
  { cp: "CP-1204", valor: 640.95, data: "2026-09-18", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "21148/0" },
  { cp: "CP-1206", valor: 540.00, data: "2026-09-18", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "21143/0" },
  { cp: "CP-1208", valor: 139.90, data: "2026-09-21", conta: "cmqzb5ogj000cl504kspx7k3m", dexion: "21331/0" },
  { cp: "CP-1209", valor: 130.00, data: "2026-08-28", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "19785/0" },
  { cp: "CP-1211", valor: 415.00, data: "2026-09-22", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "21413/0" },
  { cp: "CP-1222", valor: 105.00, data: "2026-09-24", conta: "cmqzb5ogj000cl504kspx7k3m", dexion: "21611/0" },
  { cp: "CP-1223", valor: 110.00, data: "2026-09-24", conta: "cmqzb5ogj000cl504kspx7k3m", dexion: "21609/0" },
  { cp: "CP-1236", valor: 188.00, data: "2026-09-28", conta: "cmqzb5ogj000cl504kspx7k3m", dexion: "21780/0" },
  { cp: "CP-1238", valor: 3500.00, data: "2026-09-17", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "21157/0" },
  { cp: "CP-1245", valor: 300.00, data: "2026-09-25", conta: "cmqzb5ogj000cl504kspx7k3m", dexion: "21616/0" },
  { cp: "CP-1247", valor: 365.25, data: "2026-09-29", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "21856/0" },
  { cp: "CP-1249", valor: 285.00, data: "2026-09-29", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "21888/0" },
  { cp: "CP-1251", valor: 236.00, data: "2026-09-30", conta: "cmqzb2knu0001l804k3k5uewn", dexion: "22079/0" },
  { cp: "CP-1254", valor: 242.84, data: "2026-09-30", conta: "cmqzb5ogj000cl504kspx7k3m", dexion: "22402/0" },
  { cp: "CP-1277", valor: 1200.00, data: "2026-10-02", conta: "cmwyyrlqp0001l607f7m0v5uy", dexion: "22040/0" },
  { cp: "CP-1278", valor: 50.00, data: "2026-09-29", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "21886/0" },
  { cp: "CP-1289", valor: 85.00, data: "2026-10-06", conta: "cmqzb5ogj000cl504kspx7k3m", dexion: "22416/0" },
  { cp: "CP-1296", valor: 451.76, data: "2026-10-09", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "22572/0" },
  { cp: "CP-1301", valor: 400.00, data: "2026-10-07", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "22448/0" },
  { cp: "CP-1313", valor: 1350.00, data: "2026-09-04", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "20311/0" },
  { cp: "CP-1321", valor: 110.00, data: "2026-10-07", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "22437/0" },
  { cp: "CP-1332", valor: 89.00, data: "2026-10-14", conta: "cmqzb5ogj000cl504kspx7k3m", dexion: "23188/0" },
  { cp: "CP-1333", valor: 720.00, data: "2026-10-05", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "22172/0" },
  { cp: "CP-1334", valor: 658.53, data: "2026-10-14", conta: "cmqzb2knu0001l804k3k5uewn", dexion: "22909/0" },
  { cp: "CP-1343", valor: 200.00, data: "2026-10-15", conta: "cmqzb2knu0001l804k3k5uewn", dexion: "23023/0" },
  { cp: "CP-1352", valor: 221.00, data: "2026-10-16", conta: "cmqzb2knu0001l804k3k5uewn", dexion: "23102/0" },
  { cp: "CP-1356", valor: 230.00, data: "2026-10-20", conta: "cmwyyrlqp0001l607f7m0v5uy", dexion: "23189/0" },
  { cp: "CP-1365", valor: 289.00, data: "2026-10-23", conta: "cmwyyrlqp0001l607f7m0v5uy", dexion: "23486/0" },
  { cp: "CP-1368", valor: 70.00, data: "2026-10-23", conta: "cmqzb2knu0001l804k3k5uewn", dexion: "23492/0" },
  { cp: "CP-1369", valor: 341.66, data: "2026-10-21", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "23305/0" },
  { cp: "CP-1385", valor: 285.00, data: "2026-10-28", conta: "cmqzb2knu0001l804k3k5uewn", dexion: "23727/0" },
  { cp: "CP-1389", valor: 207.13, data: "2026-10-28", conta: "cmqzb2knu0001l804k3k5uewn", dexion: "23736/0" },
  { cp: "CP-1390", valor: 1130.95, data: "2026-10-26", conta: "cmqzb2knu0001l804k3k5uewn", dexion: "23636/0" },
  { cp: "CP-1404", valor: 156.00, data: "2026-10-26", conta: "cmwyyrlqp0001l607f7m0v5uy", dexion: "23625/0" },
  { cp: "CP-1414", valor: 70.00, data: "2026-11-10", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "24456/0" },
  { cp: "CP-1428", valor: 111.20, data: "2026-10-23", conta: "cmqzb2knu0001l804k3k5uewn", dexion: "23490/0" },
  { cp: "CP-1439", valor: 228.00, data: "2026-11-14", conta: "cmwyyrlqp0001l607f7m0v5uy", dexion: "25173/0" },
  { cp: "CP-1453", valor: 574.62, data: "2026-11-23", conta: "cmwyyrlqp0001l607f7m0v5uy", dexion: "25131/0" },
  { cp: "CP-1471", valor: 288.00, data: "2026-10-05", conta: "cmqzb2knu0001l804k3k5uewn", dexion: "22170/0" },
  { cp: "CP-1483", valor: 130.00, data: "2026-08-28", conta: "cmqzapmoe05sol804hcfe8z6t", dexion: "19785/0" },
  { cp: "CP-1512", valor: 493.90, data: "2026-11-26", conta: "cmwyyrlqp0001l607f7m0v5uy", dexion: "25306/0" },
];
const r2 = (n: number) => Math.round(n * 100) / 100;

async function exigirAdminTramontin() {
  const s = await getSession();
  if (!s || s.perfil !== "ADMIN") return { erro: NextResponse.json({ error: "Apenas administradores" }, { status: 403 }) };
  if ((s.activeEmpresaId ?? EMPRESA) !== EMPRESA) return { erro: NextResponse.json({ error: "Troque a empresa ativa para a Tramontin." }, { status: 422 }) };
  return { s };
}

async function situacao() {
  const titulos = await prismaSemEscopo.contaPagar.findMany({
    where: { empresaId: EMPRESA, numero: { in: ITENS.map((i) => i.cp) } },
    select: { id: true, numero: true, status: true, valorOriginal: true, valorPago: true, fornecedor: { select: { razaoSocial: true, nomeFantasia: true } } },
  });
  const contas = await prismaSemEscopo.contaBancaria.findMany({ where: { id: { in: ITENS.map((i) => i.conta) } }, select: { id: true, nome: true } });
  const nomeConta = new Map(contas.map((c) => [c.id, c.nome]));
  const porNumero = new Map(titulos.map((t) => [t.numero, t]));
  return ITENS.map((i) => {
    const t = porNumero.get(i.cp);
    const saldo = t ? r2(Number(t.valorOriginal) - Number(t.valorPago)) : 0;
    const motivo = !t ? "Título não encontrado"
      : t.status === "PAGA" ? "Já está pago"
      : t.status !== "ABERTA" ? `Status ${t.status}`
      : Math.abs(saldo - i.valor) > 0.01 ? `Saldo mudou (${saldo.toFixed(2)} ≠ ${i.valor.toFixed(2)})`
      : null;
    return {
      ...i, id: t?.id ?? null, saldo, motivo,
      fornecedor: t?.fornecedor ? (t.fornecedor.nomeFantasia || t.fornecedor.razaoSocial) : "—",
      contaNome: nomeConta.get(i.conta) ?? "(conta não encontrada)",
    };
  });
}

// GET — prévia (o que será baixado e o que será pulado).
export async function GET() {
  const a = await exigirAdminTramontin();
  if (a.erro) return a.erro;
  return NextResponse.json({ data: await situacao() });
}

// POST — executa.
export async function POST() {
  const a = await exigirAdminTramontin();
  if (a.erro) return a.erro;
  const lista = await situacao();
  const pagos: string[] = [];
  const ignorados: { cp: string; motivo: string }[] = [];
  for (const i of lista) {
    if (i.motivo || !i.id) { ignorados.push({ cp: i.cp, motivo: i.motivo ?? "sem id" }); continue; }
    const id = i.id;
    const r = await prisma.$transaction((tx) =>
      baixarTitulo(tx, { tipo: "PAGAR", tituloId: id, linhas: [{ forma: "Pix", contaBancariaId: i.conta, valor: i.saldo }], dataPagamento: i.data }),
    ).catch((e) => ({ erro: { msg: e instanceof Error ? e.message : "Erro ao pagar", status: 500 }, conta: null }));
    if (r.erro) { ignorados.push({ cp: i.cp, motivo: r.erro.msg }); continue; }
    pagos.push(i.cp);
    await recontabilizarTituloPagar(id).catch((e) => console.error("[admin/baixas-dexion] contabilizar:", i.cp, e));
  }
  return NextResponse.json({ data: { pagos, ignorados } });
}
