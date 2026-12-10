export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { chavePublicaPush, enviarPushColaborador } from "@/lib/push";
import { colaboradorDoTokenMinhasOS } from "@/lib/manutencao/backlog-executante";

// Push do "Minhas OS" (link pessoal do mecânico, SEM login — o token HMAC é a
// chave, como a própria página). Espelha /api/push/inscricao, mas a inscrição
// fica no colaborador. POST ?teste=1 manda uma notificação de teste.
type Ctx = { params: { token: string } };

async function colaborador(token: string) {
  const id = colaboradorDoTokenMinhasOS(token);
  if (!id) return null;
  const c = await prismaSemEscopo.colaborador.findUnique({ where: { id }, select: { id: true, ativo: true } });
  return c?.ativo ? c.id : null;
}
const invalido = () => NextResponse.json({ error: "Link inválido." }, { status: 404 });

export async function GET(_req: NextRequest, { params }: Ctx) {
  if (!(await colaborador(params.token))) return invalido();
  return NextResponse.json({ publicKey: chavePublicaPush() });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const colaboradorId = await colaborador(params.token);
  if (!colaboradorId) return invalido();
  if (req.nextUrl.searchParams.get("teste") === "1") {
    if (!chavePublicaPush()) return NextResponse.json({ error: "Notificações não configuradas no servidor." }, { status: 503 });
    const r = await enviarPushColaborador(colaboradorId, {
      titulo: "Notificações ligadas ✅", mensagem: "Você vai receber aqui as OS novas e as emergências.",
      url: `/minhas-os/${params.token}`, tag: "teste",
    });
    return NextResponse.json(r);
  }
  const b = await req.json().catch(() => ({}));
  const sub = b?.subscription;
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
  const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh : "";
  const chave = typeof sub?.keys?.auth === "string" ? sub.keys.auth : "";
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || !chave) {
    return NextResponse.json({ error: "Inscrição inválida." }, { status: 400 });
  }
  const userAgent = req.headers.get("user-agent")?.slice(0, 300) ?? null;
  await prismaSemEscopo.pushInscricao.upsert({
    where: { endpoint },
    create: { colaboradorId, endpoint, p256dh, auth: chave, userAgent },
    update: { colaboradorId, usuarioId: null, p256dh, auth: chave, userAgent },
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const colaboradorId = await colaborador(params.token);
  if (!colaboradorId) return invalido();
  const b = await req.json().catch(() => ({}));
  const endpoint = typeof b?.endpoint === "string" ? b.endpoint : "";
  if (endpoint) await prismaSemEscopo.pushInscricao.deleteMany({ where: { endpoint, colaboradorId } });
  return NextResponse.json({ ok: true });
}
