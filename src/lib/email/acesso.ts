import { z } from "zod";
import { prismaSemEscopo } from "@/lib/prisma";

/**
 * O menu mostra o módulo "email" a quem tem a permissão; a caixa em si é
 * controlada por CaixaEmail.usuariosIds. Ao salvar a caixa, garante a
 * permissão do módulo aos usuários marcados (e tira de quem ficou sem caixa).
 */
export async function sincronizarPermissaoEmail(usuariosIds: string[]) {
  for (const usuarioId of usuariosIds) {
    await prismaSemEscopo.permissao.upsert({
      where: { usuarioId_modulo: { usuarioId, modulo: "email" } },
      create: { usuarioId, modulo: "email" }, update: {},
    }).catch(() => {});
  }
  const caixas = await prismaSemEscopo.caixaEmail.findMany({ where: { ativo: true }, select: { usuariosIds: true } });
  const comCaixa = new Set(caixas.flatMap((c) => c.usuariosIds));
  const perms = await prismaSemEscopo.permissao.findMany({ where: { modulo: "email" }, select: { id: true, usuarioId: true } });
  const sobrando = perms.filter((p) => !comCaixa.has(p.usuarioId)).map((p) => p.id);
  if (sobrando.length) await prismaSemEscopo.permissao.deleteMany({ where: { id: { in: sobrando } } });
}

export const caixaSchema = z.object({
  nome: z.string().trim().min(1),
  email: z.string().trim().toLowerCase().email(),
  usuario: z.string().trim().optional(),
  senha: z.string().optional(),
  imapHost: z.string().trim().optional(),
  imapPorta: z.coerce.number().int().positive().optional(),
  smtpHost: z.string().trim().optional(),
  smtpPorta: z.coerce.number().int().positive().optional(),
  assinatura: z.string().nullable().optional(),
  usuariosIds: z.array(z.string()).optional(),
  ativo: z.boolean().optional(),
});

