export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { ORIGENS_CANDIDATO } from "@/lib/rh-recrutamento-const";
import { acharCandidato, salvarCandidato, situacaoExColaborador } from "@/lib/rh-recrutamento";

// GET ?q=&origem=&situacao=DISPONIVEL|EM_PROCESSO|CONTRATADO|ANONIMIZADO
//     ?dedup=1&cpf=&email=&telefone= → candidato já cadastrado (+ selo ex-colaborador)
// Banco de talentos do GRUPO: RH de qualquer empresa enxerga todos.
export async function GET(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const sp = new URL(req.url).searchParams;
  if (sp.get("dedup")) {
    const c = await acharCandidato({ cpf: sp.get("cpf"), email: sp.get("email"), telefone: sp.get("telefone") });
    const ex = await situacaoExColaborador({ cpf: c?.cpf ?? sp.get("cpf"), colaboradorId: c?.colaboradorId ?? null });
    return NextResponse.json({ data: { existente: c ? { id: c.id, nome: c.nome, telefone: c.telefone, email: c.email, cidade: c.cidade } : null, exColaborador: ex } });
  }
  const q = (sp.get("q") ?? "").trim();
  const origem = sp.get("origem");
  const sit = sp.get("situacao") ?? "DISPONIVEL";
  const digitos = q.replace(/\D/g, "");
  const where = {
    ...(sit === "ANONIMIZADO" ? { anonimizadoEm: { not: null } } : { anonimizadoEm: null }),
    ...(origem ? { origem } : {}),
    ...(sit === "EM_PROCESSO" ? { candidaturas: { some: { situacao: "EM_ANDAMENTO" } } } : {}),
    ...(sit === "DISPONIVEL" ? { colaboradorId: null, candidaturas: { none: { situacao: "EM_ANDAMENTO" } } } : {}),
    ...(sit === "CONTRATADO" ? { candidaturas: { some: { situacao: "CONTRATADO" } } } : {}),
    ...(q ? { OR: [
      { nome: { contains: q, mode: "insensitive" as const } }, { cidade: { contains: q, mode: "insensitive" as const } },
      { bairro: { contains: q, mode: "insensitive" as const } }, { cargoInteresse: { contains: q, mode: "insensitive" as const } },
      { email: { contains: q.toLowerCase() } }, ...(digitos.length >= 4 ? [{ telefone: { contains: digitos } }, { cpf: { contains: digitos } }] : []),
    ] } : {}),
  };
  const data = await prismaSemEscopo.rhCandidato.findMany({
    where, orderBy: { updatedAt: "desc" }, take: 500,
    select: {
      id: true, nome: true, cidade: true, bairro: true, telefone: true, email: true, origem: true, cargoInteresse: true, retencaoAte: true, updatedAt: true,
      curriculoDocumentoId: true, colaboradorId: true, pretensaoSalarial: true,
      candidaturas: { orderBy: { createdAt: "desc" }, select: { id: true, situacao: true, etapa: true, motivoReprovacao: true, vaga: { select: { id: true, numero: true, titulo: true, empresaId: true } } } },
    },
  });
  return NextResponse.json({ data });
}

// POST { nome, cpf?, email?, telefone?, cidade?, bairro?, dataNascimento?, origem, indicadoPorId?, cargoInteresse?, pretensaoSalarial?, observacoes?, curriculoDocumentoId?, consentimento }
export async function POST(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const nome = String(b.nome ?? "").trim();
  if (!nome) return NextResponse.json({ error: "Informe o nome." }, { status: 400 });
  if (!b.telefone && !b.email) return NextResponse.json({ error: "Informe telefone ou e-mail." }, { status: 400 });
  const c = await salvarCandidato({
    ...b, nome, origem: ORIGENS_CANDIDATO[b.origem] ? b.origem : "OUTRO", dataNascimento: b.dataNascimento ? new Date(b.dataNascimento) : null,
    pretensaoSalarial: b.pretensaoSalarial ? Number(b.pretensaoSalarial) : null, consentimento: !!b.consentimento,
  }, auth.session.nome);
  return NextResponse.json({ data: { id: c.id } }, { status: 201 });
}
