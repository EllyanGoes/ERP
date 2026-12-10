export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getUserModulos, hasModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { salvarAnexoSS } from "@/lib/manutencao/ss-anexos";

type Ctx = { params: Promise<{ id: string }> };

// POST multipart (campo "file") — foto da SS. Quem pediu ou o PCM. Se a SS já
// foi triada (virou OS / foi anexada), a foto também entra na OS.
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const ss = await prisma.manutSolicitacao.findUnique({ where: { id }, select: { id: true, numero: true, status: true, ordemId: true, solicitanteId: true } });
  if (!ss) return NextResponse.json({ error: "Solicitação não encontrada." }, { status: 404 });
  const pcm = hasModulo(await getUserModulos(auth.session.sub), "pcm");
  if (ss.solicitanteId !== auth.session.sub && !pcm) return NextResponse.json({ error: "Só quem abriu a solicitação pode mandar foto." }, { status: 403 });
  if (ss.status === "RECUSADA") return NextResponse.json({ error: "Solicitação recusada." }, { status: 422 });
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Nenhuma foto enviada." }, { status: 400 });
  try {
    const a = await salvarAnexoSS(id, file, auth.session.nome ?? auth.session.email ?? "ERP");
    if (ss.ordemId) {
      await prismaSemEscopo.manutOrdemAnexo.create({
        data: { ordemId: ss.ordemId, nome: `${ss.numero} · ${a.nome}`.slice(0, 160), url: a.url, tamanho: a.tamanho, tipo: a.tipo, criadoPor: `${a.criadoPor} (${ss.numero})` },
      });
    }
    return NextResponse.json({ data: a }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao enviar." }, { status: 422 });
  }
}

