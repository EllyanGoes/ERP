export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { chavePublicaPush, enviarPushColaborador } from "@/lib/push";
import { colaboradorDoLink } from "@/lib/manutencao/minhas-os-acesso";

// Push do "Minhas OS" (app do mecânico, sem login do ERP: link + celular
// conectado com PIN). Espelha /api/push/inscricao, mas a inscrição fica no
// colaborador e no celular (desconectar o celular apaga a inscrição).
// POST ?teste=1 manda uma notificação de teste.
type Ctx = { params: { token: string } };

const invalido = () => NextResponse.json({ error: "Entre no app com seu PIN." }, { status: 401 });

export async function GET(_req: NextRequest, { params }: Ctx) {
  if (!(await colaboradorDoLink(params.token))) return invalido();
  return NextResponse.json({ publicKey: chavePublicaPush() });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const c = await colaboradorDoLink(params.token);
  if (!c) return invalido();
  const colaboradorId = c.id;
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
    create: { colaboradorId, aparelhoId: c.aparelhoId, endpoint, p256dh, auth: chave, userAgent },
    update: { colaboradorId, aparelhoId: c.aparelhoId, usuarioId: null, p256dh, auth: chave, userAgent },
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const c = await colaboradorDoLink(params.token);
  if (!c) return invalido();
  const colaboradorId = c.id;
  const b = await req.json().catch(() => ({}));
  const endpoint = typeof b?.endpoint === "string" ? b.endpoint : "";
  if (endpoint) await prismaSemEscopo.pushInscricao.deleteMany({ where: { endpoint, colaboradorId } });
  return NextResponse.json({ ok: true });
}
