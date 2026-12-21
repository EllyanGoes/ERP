export const dynamic = "force-dynamic";
// Extensão do Chrome no WhatsApp Web (pasta extensao-whatsapp/): ao abrir uma
// conversa, o painel lateral pergunta aqui quem é o contato. Acha o cliente
// pelo telefone (últimos 8 dígitos + DDD) ou, sem telefone, pelo nome; devolve
// o cadastro, os últimos pedidos e o que está em aberto no financeiro.
// Usa a sessão do ERP no mesmo Chrome e a empresa ativa dela.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { whereClientesDasEmpresas } from "@/lib/clientes-escopo";
import { empresaDaSessao } from "@/lib/pdv/servidor";
import { decimalToNumber } from "@/lib/utils";

const Corpo = z.object({
  telefone: z.string().max(40).optional().nullable(),
  nome: z.string().max(120).optional().nullable(),
  /** Escolhido entre os "outros" do painel. */
  clienteId: z.string().max(64).optional().nullable(),
  /** Busca digitada no painel: nome, fantasia, CPF/CNPJ ou telefone. Lista para escolher. */
  busca: z.string().max(80).optional().nullable(),
});

const soDigitos = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "");

/** DDD de um número brasileiro (com ou sem 55 na frente), ou null. */
function ddd(d: string): string | null {
  const n = d.startsWith("55") && d.length >= 12 ? d.slice(2) : d;
  return n.length >= 10 ? n.slice(0, 2) : null;
}

const selCliente = { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true, telefone: true, celular: true, cidade: true, estado: true, status: true } as const;

export async function POST(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.vendas.inserir");
  if (!auth.ok) return auth.response;
  const p = Corpo.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });

  const empresaId = empresaDaSessao(auth.session);
  const empresa = await db.empresa.findUnique({ where: { id: empresaId }, select: { nomeFantasia: true, razaoSocial: true } });
  const escopo = whereClientesDasEmpresas([empresaId]);
  const tel = soDigitos(p.data.telefone);
  const nome = p.data.nome?.trim() ?? "";

  // Busca do painel: devolve os candidatos para o vendedor escolher (não escolhe sozinho).
  const busca = p.data.busca?.trim() ?? "";
  if (!p.data.clienteId && busca.length >= 2) {
    const dig = soDigitos(busca);
    const termos = busca.split(/\s+/).filter((t) => t.length >= 2).slice(0, 4);
    const ors: Prisma.ClienteWhereInput[] = [];
    if (dig.length >= 4) ors.push({ cpfCnpj: { contains: dig } }, { telefone: { contains: dig.slice(-8) } }, { celular: { contains: dig.slice(-8) } });
    if (termos.length) ors.push({ AND: termos.map((t) => ({ OR: [{ razaoSocial: { contains: t, mode: "insensitive" as const } }, { nomeFantasia: { contains: t, mode: "insensitive" as const } }] })) });
    const achados = ors.length ? await db.cliente.findMany({ where: { AND: [escopo, { OR: ors }] }, select: selCliente, orderBy: { razaoSocial: "asc" }, take: 10 }) : [];
    return NextResponse.json({
      data: {
        empresa: empresa?.nomeFantasia || empresa?.razaoSocial || empresaId, usuario: auth.session.nome,
        cliente: null, pedidos: [], aberto: { titulos: 0, valor: 0, vencidos: 0 },
        outros: achados.map((c) => ({ id: c.id, nome: c.nomeFantasia || c.razaoSocial, cidade: c.cidade })), busca: true,
      },
    });
  }

  let ids: string[] = p.data.clienteId ? [p.data.clienteId] : [];
  let porTelefone = !!p.data.clienteId;
  if (ids.length === 0 && tel.length >= 8) {
    porTelefone = true;
    // Contato do WhatsApp já ligado a um cliente (aba WhatsApp do PDV) vale primeiro.
    const wa = await db.waContato.findFirst({ where: { empresaId, telefone: tel, clienteId: { not: null } }, select: { clienteId: true } });
    if (wa?.clienteId) ids = [wa.clienteId];
    if (ids.length === 0) {
      const fim = tel.slice(-8);
      const linhas = await db.$queryRaw<{ id: string; t: string; c: string }[]>(Prisma.sql`
        SELECT id, regexp_replace(coalesce(telefone, ''), '\\D', '', 'g') AS t, regexp_replace(coalesce(celular, ''), '\\D', '', 'g') AS c
        FROM "Cliente"
        WHERE right(regexp_replace(coalesce(telefone, ''), '\\D', '', 'g'), 8) = ${fim}
           OR right(regexp_replace(coalesce(celular, ''), '\\D', '', 'g'), 8) = ${fim}
        LIMIT 20`);
      const dddTel = ddd(tel);
      // Mesmo final: confere o DDD quando os dois lados têm.
      ids = linhas.filter((l) => [l.t, l.c].some((x) => x.slice(-8) === fim && (!dddTel || !ddd(x) || ddd(x) === dddTel))).map((l) => l.id);
    }
  }

  let candidatos = ids.length
    ? await db.cliente.findMany({ where: { AND: [{ id: { in: ids } }, escopo] }, select: selCliente, take: 5 })
    : [];
  // Sem telefone (ou sem achar): procura pelo nome do contato.
  if (candidatos.length === 0 && nome.length >= 3) {
    const termos = nome.split(/\s+/).filter((t) => t.length >= 2).slice(0, 4);
    candidatos = await db.cliente.findMany({
      where: { AND: [escopo, ...termos.map((t) => ({ OR: [{ razaoSocial: { contains: t, mode: "insensitive" as const } }, { nomeFantasia: { contains: t, mode: "insensitive" as const } }] }))] },
      select: selCliente, orderBy: { razaoSocial: "asc" }, take: 5,
    });
    porTelefone = false;
  }

  const cliente = candidatos.length === 1 || (porTelefone && candidatos.length > 0) ? candidatos[0] : null;
  let pedidos: { id: string; numero: string; data: string; total: number; status: string; pdvNumero: string | null }[] = [];
  let aberto = { titulos: 0, valor: 0, vencidos: 0 };
  if (cliente) {
    const [ps, crs] = await Promise.all([
      db.pedidoVenda.findMany({
        where: { empresaId, clienteId: cliente.id }, orderBy: { dataEmissao: "desc" }, take: 5,
        select: { id: true, numero: true, pdvNumero: true, dataEmissao: true, valorTotal: true, status: true },
      }),
      db.contaReceber.findMany({
        where: { empresaId, clienteId: cliente.id, status: { in: ["ABERTA", "PARCIAL", "VENCIDA"] } },
        select: { valorOriginal: true, valorPago: true, status: true, dataVencimento: true },
      }),
    ]);
    pedidos = ps.map((x) => ({ id: x.id, numero: x.numero, pdvNumero: x.pdvNumero, data: x.dataEmissao.toISOString(), total: decimalToNumber(x.valorTotal), status: x.status }));
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    aberto = crs.reduce((s, t) => ({
      titulos: s.titulos + 1,
      valor: Math.round((s.valor + decimalToNumber(t.valorOriginal) - decimalToNumber(t.valorPago)) * 100) / 100,
      vencidos: s.vencidos + (t.status === "VENCIDA" || (t.dataVencimento && t.dataVencimento < hoje) ? 1 : 0),
    }), aberto);
  }

  const nomeDe = (c: (typeof candidatos)[number]) => c.nomeFantasia || c.razaoSocial;
  return NextResponse.json({
    data: {
      empresa: empresa?.nomeFantasia || empresa?.razaoSocial || empresaId,
      usuario: auth.session.nome,
      cliente: cliente && { id: cliente.id, nome: nomeDe(cliente), razaoSocial: cliente.razaoSocial, cpfCnpj: cliente.cpfCnpj, telefone: cliente.celular || cliente.telefone, cidade: [cliente.cidade, cliente.estado].filter(Boolean).join("/") || null, ativo: cliente.status === "ATIVO" },
      outros: candidatos.filter((c) => c.id !== cliente?.id).map((c) => ({ id: c.id, nome: nomeDe(c), cidade: c.cidade })),
      pedidos, aberto,
    },
  });
}
