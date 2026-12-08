export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { ipDaRequisicao } from "@/lib/assinatura/core";
import { assinaturaPorToken, identificarSignatario } from "@/lib/assinatura/epi";

// POST { cpf } — o colaborador confirma a identidade digitando o CPF (5 tentativas).
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const a = await assinaturaPorToken(params.token);
  if (!a) return NextResponse.json({ error: "Link inválido." }, { status: 404 });
  if (!a.linkExpiraEm || a.linkExpiraEm.getTime() < Date.now()) return NextResponse.json({ error: "O link expirou. Peça um novo a quem fez a entrega." }, { status: 410 });
  const b = await req.json().catch(() => ({}));
  const erro = await identificarSignatario(a.id, String(b.cpf ?? ""), ipDaRequisicao(req.headers));
  return erro ? NextResponse.json({ error: erro }, { status: 400 }) : NextResponse.json({ ok: true });
}
