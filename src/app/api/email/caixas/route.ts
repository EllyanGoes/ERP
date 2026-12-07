export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { requireSession, requireAdmin } from "@/lib/auth";
import { caixaPublica, guardarSenha, cofreConfigurado } from "@/lib/email/caixa";
import { sincronizarPermissaoEmail, caixaSchema } from "@/lib/email/acesso";

// Lista as caixas que o usuário lê (ADMIN vê todas, p/ configurar).
export async function GET() {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const admin = auth.session.perfil === "ADMIN";
  const caixas = await prismaSemEscopo.caixaEmail.findMany({
    where: admin ? {} : { ativo: true, usuariosIds: { has: auth.session.sub } },
    orderBy: { nome: "asc" },
  });
  return NextResponse.json({
    data: caixas.map((c) => ({ ...caixaPublica(c), acesso: c.ativo && c.usuariosIds.includes(auth.session.sub) })),
    admin, cofre: cofreConfigurado(),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const p = caixaSchema.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: "Dados inválidos", details: p.error.flatten() }, { status: 400 });
  const d = p.data;
  if (p.data.senha && !cofreConfigurado()) {
    return NextResponse.json({ error: "O cofre de senhas não está configurado no servidor (variável PROCESSOS_CRED_KEY na Vercel). Sem ele a senha não é gravada." }, { status: 503 });
  }
  const dominio = d.email.split("@")[1];
  const usuariosIds = Array.from(new Set([...(d.usuariosIds ?? []), auth.session.sub]));
  try {
    const caixa = await prismaSemEscopo.caixaEmail.create({
      data: {
        nome: d.nome, email: d.email, usuario: d.usuario || d.email,
        senha: d.senha ? guardarSenha(d.senha) : null,
        imapHost: d.imapHost || `mail.${dominio}`, imapPorta: d.imapPorta ?? 993,
        smtpHost: d.smtpHost || `mail.${dominio}`, smtpPorta: d.smtpPorta ?? 465,
        assinatura: d.assinatura ?? null, usuariosIds, criadoPorId: auth.session.sub,
      },
    });
    await sincronizarPermissaoEmail(usuariosIds);
    return NextResponse.json({ data: caixaPublica(caixa) }, { status: 201 });
  } catch (e: any) {
    if (e?.code === "P2002") return NextResponse.json({ error: "Essa caixa já está cadastrada." }, { status: 409 });
    throw e;
  }
}
