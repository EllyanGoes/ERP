export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { criarSolicitacao } from "@/lib/manutencao/solicitacao";
import { colaboradorDoLink } from "@/lib/manutencao/minhas-os-acesso";

// POST /api/publico/minhas-os/[token]/solicitacao — o mecânico abre uma SS pelo
// link pessoal (sem login). Mesmo corpo do app: { ativoId?, localTexto?, descricao,
// ativoParado?, prioridade? }. Origem MECANICO, origemId = colaborador (usado no
// limite: 20 por dia, e para ele mandar as fotos logo depois).
const LIMITE_DIA = 20;

export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const c = await colaboradorDoLink(params.token);
  if (!c) return NextResponse.json({ error: "Link inválido." }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const descricao = String(b.descricao ?? "").trim();
  const localTexto = String(b.localTexto ?? "").trim();
  if (!descricao) return NextResponse.json({ error: "Descreva o problema." }, { status: 400 });
  if (descricao.length > 2000) return NextResponse.json({ error: "A descrição passou de 2000 caracteres — resuma um pouco." }, { status: 400 });
  if (localTexto.length > 200) return NextResponse.json({ error: "Local muito longo." }, { status: 400 });
  let empresaId = c.empresaIds[0];
  if (b.ativoId) {
    const a = await prismaSemEscopo.manutAtivo.findFirst({ where: { id: String(b.ativoId), empresaId: { in: c.empresaIds } }, select: { empresaId: true } });
    if (!a) return NextResponse.json({ error: "Equipamento não encontrado." }, { status: 404 });
    empresaId = a.empresaId;
  } else if (!localTexto) {
    return NextResponse.json({ error: "Escolha o equipamento ou diga onde fica." }, { status: 400 });
  }
  const hoje = await prismaSemEscopo.manutSolicitacao.count({ where: { origem: "MECANICO", origemId: c.id, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
  if (hoje >= LIMITE_DIA) return NextResponse.json({ error: "Muitas solicitações hoje por este link. Fale direto com o PCM." }, { status: 429 });
  const ss = await criarSolicitacao({
    empresaId, ativoId: b.ativoId || null, localTexto: b.ativoId ? null : localTexto, descricao,
    ativoParado: !!b.ativoParado, paradoDesde: b.ativoParado ? new Date() : null, prioridade: b.prioridade,
    solicitanteId: null, solicitanteNome: c.nome, origem: "MECANICO", origemId: c.id,
  }, prismaSemEscopo);
  return NextResponse.json({ data: { id: ss.id, numero: ss.numero } }, { status: 201 });
}
