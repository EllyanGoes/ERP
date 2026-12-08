import { prismaSemEscopo } from "@/lib/prisma";
import { notificarUsuario } from "@/lib/notificacoes";

/**
 * OS encerrada pelo técnico (tela interna ou link do WhatsApp) → avisa quem valida
 * (permissão pcm.validacao ou módulo pcm inteiro). `exceto` = quem encerrou, se tiver login.
 */
export async function avisarValidadoresOS(ordemId: string, numero: string, exceto: string | null, quem?: string) {
  const usuarios = await prismaSemEscopo.usuario.findMany({
    where: {
      ativo: true,
      ...(exceto ? { id: { not: exceto } } : {}),
      OR: [{ permissoes: { some: { modulo: { in: ["pcm", "pcm.validacao", "pcm.validacao.editar"] } } } }],
    },
    select: { id: true },
  });
  const mensagem = quem ? `${quem} encerrou a OS pelo link. Confira e conclua.` : "O técnico encerrou a OS. Confira e conclua.";
  for (const u of usuarios) {
    await notificarUsuario({ usuarioId: u.id, tipo: "MANUT_OS_ENCERRADA", titulo: `${numero} encerrada`, mensagem, link: `/pcm/os/${ordemId}` });
  }
}
