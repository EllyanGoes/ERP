export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { caixaPublica, guardarSenha, cofreConfigurado } from "@/lib/email/caixa";
import { sincronizarPermissaoEmail, caixaSchema } from "@/lib/email/acesso";

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const p = caixaSchema.partial().safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: "Dados inválidos", details: p.error.flatten() }, { status: 400 });
  const { senha, ...d } = p.data;
  if (p.data.senha && !cofreConfigurado()) {
    return NextResponse.json({ error: "O cofre de senhas não está configurado no servidor (variável PROCESSOS_CRED_KEY na Vercel). Sem ele a senha não é gravada." }, { status: 503 });
  }
  const caixa = await prismaSemEscopo.caixaEmail.update({
    where: { id: params.id },
    // Senha só muda quando informada (campo vazio = mantém a atual).
    data: { ...d, ...(senha ? { senha: guardarSenha(senha) } : {}) },
  });
  if (d.usuariosIds || d.ativo !== undefined) await sincronizarPermissaoEmail(caixa.usuariosIds);
  return NextResponse.json({ data: caixaPublica(caixa) });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  // Só a configuração sai do ERP — os e-mails continuam no servidor.
  await prismaSemEscopo.caixaEmail.delete({ where: { id: params.id } });
  await sincronizarPermissaoEmail([]);
  return NextResponse.json({ ok: true });
}
