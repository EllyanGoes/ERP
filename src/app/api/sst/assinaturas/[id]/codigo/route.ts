export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { sendWAText } from "@/lib/whatsapp";
import { OTP_INTERVALO_REENVIO_S, OTP_MAX_ENVIOS, OTP_VALIDADE_MIN, celularBr, hashOtp, ipDaRequisicao, mascararCelular, novoOtp, registrarEvento } from "@/lib/assinatura/core";

// POST { telefone } — envia o código de uso único por WhatsApp ao celular do
// colaborador. Celular vazio no cadastro é gravado nele; troca fica na trilha.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const tel = celularBr(b.telefone);
  if (!tel) return NextResponse.json({ error: "Informe um celular válido com DDD (11 dígitos)." }, { status: 400 });
  const a = await prismaSemEscopo.assinaturaEletronica.findUnique({ where: { id: params.id } });
  if (!a || (auth.session.activeEmpresaId && a.empresaId !== auth.session.activeEmpresaId)) return NextResponse.json({ error: "Assinatura não encontrada" }, { status: 404 });
  if (a.status !== "PENDENTE") return NextResponse.json({ error: "Esta assinatura não está mais pendente." }, { status: 409 });
  if (a.otpEnvios >= OTP_MAX_ENVIOS) return NextResponse.json({ error: "Limite de envios atingido. Cancele e comece de novo." }, { status: 429 });
  if (a.otpEnviadoEm && Date.now() - a.otpEnviadoEm.getTime() < OTP_INTERVALO_REENVIO_S * 1000) {
    return NextResponse.json({ error: `Aguarde ${OTP_INTERVALO_REENVIO_S}s para reenviar.` }, { status: 429 });
  }
  const ip = ipDaRequisicao(req.headers);
  const codigo = novoOtp();
  const nome = a.signatarioNome.split(" ")[0];
  try {
    await sendWAText(tel, `Olá, ${nome}! Seu código para assinar o recebimento de EPI é *${codigo}*.\n\nVale por ${OTP_VALIDADE_MIN} minutos. Não passe este código para ninguém — ele é a sua assinatura.`);
  } catch (e) {
    console.error("[assinatura] whatsapp", e);
    return NextResponse.json({ error: "Não foi possível enviar o WhatsApp. Confira o número ou a integração (Configurações → Integrações → WhatsApp)." }, { status: 502 });
  }
  const agora = new Date();
  await prismaSemEscopo.$transaction(async (tx) => {
    if (a.colaboradorId) {
      const c = await tx.colaborador.findUnique({ where: { id: a.colaboradorId }, select: { telefone: true } });
      const atual = celularBr(c?.telefone);
      if (atual !== tel) {
        await tx.colaborador.update({ where: { id: a.colaboradorId }, data: { telefone: tel.slice(2) } });
        await registrarEvento(tx, a.id, "TELEFONE_CADASTRADO", { anterior: atual ? mascararCelular(atual) : null, novo: mascararCelular(tel), por: auth.session.nome }, ip);
      }
    }
    await tx.assinaturaEletronica.update({
      where: { id: a.id },
      data: { telefone: tel, otpHash: hashOtp(a.id, codigo), otpEnviadoEm: agora, otpExpiraEm: new Date(agora.getTime() + OTP_VALIDADE_MIN * 60_000), otpTentativas: 0, otpEnvios: { increment: 1 }, otpValidadoEm: null },
    });
    await registrarEvento(tx, a.id, "CODIGO_ENVIADO", { canal: "WHATSAPP", celular: mascararCelular(tel) }, ip);
  });
  return NextResponse.json({ ok: true, celular: mascararCelular(tel), reenviarEm: OTP_INTERVALO_REENVIO_S });
}
