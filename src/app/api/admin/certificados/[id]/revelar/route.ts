export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, verifyPassword } from "@/lib/auth";
import { prismaSemEscopo } from "@/lib/prisma";
import { registrarAcessoCertificado, revelarCertificado } from "@/lib/assinatura/certificado";
import { ipDaRequisicao } from "@/lib/assinatura/core";

// POST { senhaUsuario, o: "senha" | "arquivo" } — ADMIN reconfirma a PRÓPRIA
// senha do ERP para ver a senha do certificado ou baixar o .pfx. Tudo (inclusive
// a tentativa errada) vai p/ o log de acessos.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const o = b.o === "arquivo" ? "arquivo" : "senha";
  const ip = ipDaRequisicao(req.headers);
  const existe = await prismaSemEscopo.certificadoDigital.findUnique({ where: { id: params.id }, select: { id: true } });
  if (!existe) return NextResponse.json({ error: "Certificado não encontrado" }, { status: 404 });
  const u = await prismaSemEscopo.usuario.findUnique({ where: { id: auth.session.sub }, select: { senha: true } });
  if (!u?.senha || !b.senhaUsuario || !(await verifyPassword(String(b.senhaUsuario), u.senha))) {
    await registrarAcessoCertificado({ certificadoId: existe.id, usuarioId: auth.session.sub, usuarioNome: auth.session.nome, acao: "SENHA_ERRADA", ip });
    return NextResponse.json({ error: "Senha do ERP incorreta." }, { status: 403 });
  }
  const c = await revelarCertificado(existe.id);
  if (!c) return NextResponse.json({ error: "Não foi possível ler o certificado (cofre)." }, { status: 500 });
  await registrarAcessoCertificado({ certificadoId: existe.id, usuarioId: auth.session.sub, usuarioNome: auth.session.nome, acao: o === "arquivo" ? "BAIXOU" : "VIU_SENHA", ip });
  const resp = o === "arquivo"
    ? NextResponse.json({ arquivo: c.pfx.toString("base64"), nome: `${c.titular.replace(/[^\w\- ]+/g, "").trim() || "certificado"} - vence ${c.validoAte.toISOString().slice(0, 10)}.pfx` })
    : NextResponse.json({ senha: c.senha });
  resp.headers.set("Cache-Control", "no-store");
  return resp;
}
