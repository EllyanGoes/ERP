export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { OTP_MAX_TENTATIVAS, ipDaRequisicao, otpConfere, registrarEvento } from "@/lib/assinatura/core";

// POST { codigo } — confere o código de uso único (5 tentativas, 10 min).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const codigo = String(b.codigo ?? "").replace(/\D/g, "");
  const a = await prismaSemEscopo.assinaturaEletronica.findUnique({ where: { id: params.id } });
  if (!a || (auth.session.activeEmpresaId && a.empresaId !== auth.session.activeEmpresaId)) return NextResponse.json({ error: "Assinatura não encontrada" }, { status: 404 });
  if (a.status !== "PENDENTE") return NextResponse.json({ error: "Esta assinatura não está mais pendente." }, { status: 409 });
  if (!a.otpHash || !a.otpExpiraEm) return NextResponse.json({ error: "Envie o código primeiro." }, { status: 400 });
  if (a.otpExpiraEm.getTime() < Date.now()) return NextResponse.json({ error: "Código expirado. Envie outro." }, { status: 410 });
  if (a.otpTentativas >= OTP_MAX_TENTATIVAS) return NextResponse.json({ error: "Muitas tentativas. Envie outro código." }, { status: 429 });
  const ip = ipDaRequisicao(req.headers);
  if (codigo.length !== 6 || !otpConfere(a.id, codigo, a.otpHash)) {
    await prismaSemEscopo.$transaction(async (tx) => {
      await tx.assinaturaEletronica.update({ where: { id: a.id }, data: { otpTentativas: { increment: 1 } } });
      await registrarEvento(tx, a.id, "CODIGO_ERRADO", { tentativa: a.otpTentativas + 1 }, ip);
    });
    const resta = OTP_MAX_TENTATIVAS - a.otpTentativas - 1;
    return NextResponse.json({ error: resta > 0 ? `Código incorreto. ${resta} tentativa(s) restante(s).` : "Código incorreto. Envie outro código." }, { status: 400 });
  }
  await prismaSemEscopo.$transaction(async (tx) => {
    // Código consumido: não serve de novo.
    await tx.assinaturaEletronica.update({ where: { id: a.id }, data: { otpValidadoEm: new Date(), otpHash: null } });
    await registrarEvento(tx, a.id, "CODIGO_VALIDADO", { canal: "WHATSAPP" }, ip);
  });
  return NextResponse.json({ ok: true });
}
