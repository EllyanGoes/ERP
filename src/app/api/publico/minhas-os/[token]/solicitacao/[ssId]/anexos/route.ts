export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { salvarAnexoSS } from "@/lib/manutencao/ss-anexos";
import { colaboradorDoLink } from "@/lib/manutencao/minhas-os-acesso";

// POST multipart (campo "file") — foto da SS que o próprio mecânico abriu pelo
// link, nas 2 horas seguintes à abertura (depois disso, só pelo ERP).
export async function POST(req: NextRequest, { params }: { params: { token: string; ssId: string } }) {
  const c = await colaboradorDoLink(params.token);
  if (!c) return NextResponse.json({ error: "Link inválido." }, { status: 404 });
  const ss = await prismaSemEscopo.manutSolicitacao.findFirst({
    where: { id: params.ssId, origem: "MECANICO", origemId: c.id, createdAt: { gte: new Date(Date.now() - 2 * 3_600_000) } },
    select: { id: true, status: true },
  });
  if (!ss) return NextResponse.json({ error: "Solicitação não encontrada." }, { status: 404 });
  if (ss.status !== "ABERTA") return NextResponse.json({ error: "A solicitação já foi triada." }, { status: 422 });
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Nenhuma foto enviada." }, { status: 400 });
  try {
    const a = await salvarAnexoSS(ss.id, file, `${c.nome} (link)`);
    return NextResponse.json({ data: { id: a.id } }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao enviar." }, { status: 422 });
  }
}
