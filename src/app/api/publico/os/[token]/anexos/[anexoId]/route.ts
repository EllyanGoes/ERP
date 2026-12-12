export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { streamBlob } from "@/lib/blob";
import { deleteBlobSeSolto } from "@/lib/manutencao/ss-anexos";
import { STATUS_PREENCHIVEL, dadosOSPublica, ordemPorLinkToken } from "@/lib/manutencao/os-publica";

type Ctx = { params: { token: string; anexoId: string } };

// GET — arquivo anexado à OS, servido pelo token do link (o proxy /api/arquivos exige login).
// Mesma validade do link (dadosOSPublica → null se expirado).
export async function GET(req: NextRequest, { params }: Ctx) {
  const base = await ordemPorLinkToken(params.token);
  if (!base || !(await dadosOSPublica(params.token))) return NextResponse.json({ error: "Link inválido ou expirado." }, { status: 404 });
  const a = await prismaSemEscopo.manutOrdemAnexo.findFirst({ where: { id: params.anexoId, ordemId: base.id } });
  if (!a) return NextResponse.json({ error: "Arquivo não encontrado." }, { status: 404 });
  const arq = await streamBlob(a.url);
  if (!arq) return NextResponse.json({ error: "Arquivo não encontrado." }, { status: 404 });
  const download = req.nextUrl.searchParams.get("download");
  return new NextResponse(arq.stream, {
    headers: {
      "Content-Type": arq.contentType,
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${encodeURIComponent(a.nome)}"`,
      "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// DELETE { executanteId? | nome } — o mecânico tira o arquivo que ELE enviou (OS aberta).
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const base = await ordemPorLinkToken(params.token);
  if (!base) return NextResponse.json({ error: "Link inválido ou expirado." }, { status: 404 });
  const os = await prismaSemEscopo.manutOrdem.findUnique({ where: { id: base.id }, select: { status: true } });
  if (!os || !STATUS_PREENCHIVEL.includes(os.status)) return NextResponse.json({ error: "OS encerrada — fale com o PCM." }, { status: 422 });
  const b = await req.json().catch(() => ({}));
  const a = await prismaSemEscopo.manutOrdemAnexo.findFirst({ where: { id: params.anexoId, ordemId: base.id } });
  if (!a) return NextResponse.json({ error: "Arquivo não encontrado." }, { status: 404 });
  let meu = false;
  if (b.executanteId) meu = a.colaboradorId === String(b.executanteId);
  else if (b.nome) meu = !a.colaboradorId && a.criadoPor === `${String(b.nome).trim().replace(/\s+/g, " ")} (link)`;
  if (!meu) return NextResponse.json({ error: "Só dá para tirar arquivo que você mesmo enviou." }, { status: 403 });
  await prismaSemEscopo.manutOrdemAnexo.delete({ where: { id: a.id } });
  await deleteBlobSeSolto(a.url);
  return NextResponse.json({ ok: true });
}
