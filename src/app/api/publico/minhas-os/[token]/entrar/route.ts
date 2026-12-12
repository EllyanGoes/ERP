export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { cookieAparelho, entrarComPin, linkDoMecanico, nomeDoAparelho, sairDoAparelho } from "@/lib/manutencao/minhas-os-acesso";

// POST /api/publico/minhas-os/<token>/entrar  { pin }
//   Primeiro acesso (sem PIN): cria o PIN e conecta o celular. Depois: confere o PIN.
// DELETE: "Sair deste celular" (desconecta só este aparelho).
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const link = await linkDoMecanico(params.token);
  if (!link) return NextResponse.json({ error: "Link inválido ou substituído. Peça o link novo ao PCM." }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
  const r = await entrarComPin(link, pin, nomeDoAparelho(req.headers.get("user-agent")));
  if (!r.ok) return NextResponse.json({ error: r.erro, restantes: r.restantes, bloqueadoAte: r.bloqueadoAte }, { status: r.status });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(r.cookie.nome, r.cookie.valor, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: r.cookie.maxAge,
  });
  return res;
}

export async function DELETE(_: NextRequest, { params }: { params: { token: string } }) {
  const link = await linkDoMecanico(params.token);
  if (!link) return NextResponse.json({ error: "Link inválido." }, { status: 404 });
  await sairDoAparelho(link.id);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(cookieAparelho(link.id), "", { path: "/", maxAge: 0 });
  return res;
}
