export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { STATUS_PREENCHIVEL, executantesDaOrdem, ordemPorLinkToken } from "@/lib/manutencao/os-publica";
import { salvarAnexoOS } from "@/lib/manutencao/os-anexos";

// POST multipart { file, executanteId? | nome } — o mecânico anexa foto/documento
// pelo link (sem login). Só com a OS aberta; autor "<Nome> (link)".
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const base = await ordemPorLinkToken(params.token);
  if (!base) return NextResponse.json({ error: "Link inválido ou expirado." }, { status: 404 });
  const os = await prismaSemEscopo.manutOrdem.findUnique({ where: { id: base.id }, select: { id: true, status: true } });
  if (!os || !STATUS_PREENCHIVEL.includes(os.status)) {
    return NextResponse.json({ error: "Esta OS já foi encerrada — não dá mais para anexar pelo link." }, { status: 422 });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Nenhum arquivo enviado." }, { status: 400 });
  const executanteId = String(form?.get("executanteId") ?? "");
  let nome = String(form?.get("nome") ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  let colaboradorId: string | null = null;
  if (executanteId) {
    const e = (await executantesDaOrdem(os.id)).find((p) => p.id === executanteId);
    if (!e) return NextResponse.json({ error: "Escolha seu nome na lista." }, { status: 400 });
    const c = await prismaSemEscopo.colaborador.findUnique({ where: { id: executanteId }, select: { nome: true } });
    nome = c?.nome ?? e.nome;
    colaboradorId = executanteId;
  }
  if (!nome) return NextResponse.json({ error: "Diga quem você é antes de anexar." }, { status: 400 });
  try {
    await salvarAnexoOS(os.id, file, { criadoPor: `${nome} (link)`, colaboradorId });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao enviar." }, { status: 422 });
  }
  return NextResponse.json({ ok: true }, { status: 201 });
}
