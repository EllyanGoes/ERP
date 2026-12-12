// Aviso no celular do mecânico (push do "Minhas OS", sem login) quando uma OS
// passa a ser dele — responsável ou executante. Toque abre a OS já identificado
// (/os/<link>?eu=<colaborador>&de=<link pessoal>). Best-effort: nunca trava a
// operação de quem atribuiu (teto de 6 s, como o sino).
import { prismaSemEscopo } from "@/lib/prisma";
import { enviarPushColaborador, pushConfigurado } from "@/lib/push";
import { novoLinkToken } from "@/lib/manutencao/os-publica";
import { tokenMinhasOS } from "@/lib/manutencao/backlog-executante";

async function garantirLink(ordemId: string): Promise<string | null> {
  const o = await prismaSemEscopo.manutOrdem.findUnique({ where: { id: ordemId }, select: { linkToken: true } });
  if (o?.linkToken) return o.linkToken;
  await prismaSemEscopo.manutOrdem.updateMany({ where: { id: ordemId, linkToken: null }, data: { linkToken: novoLinkToken() } });
  return (await prismaSemEscopo.manutOrdem.findUnique({ where: { id: ordemId }, select: { linkToken: true } }))?.linkToken ?? null;
}

async function avisar(ordemId: string, colaboradorIds: string[]) {
  const ids = Array.from(new Set(colaboradorIds.filter(Boolean)));
  if (ids.length === 0 || !pushConfigurado()) return;
  const inscritos = await prismaSemEscopo.pushInscricao.findMany({ where: { colaboradorId: { in: ids } }, select: { colaboradorId: true } });
  const alvo = ids.filter((id) => inscritos.some((i) => i.colaboradorId === id));
  if (alvo.length === 0) return;
  const os = await prismaSemEscopo.manutOrdem.findUnique({
    where: { id: ordemId },
    select: { numero: true, descricao: true, prioridade: true, status: true, ativo: { select: { tag: true, nome: true } } },
  });
  if (!os || ["CONCLUIDA", "CANCELADA", "ENCERRADA"].includes(os.status)) return;
  const link = await garantirLink(ordemId);
  if (!link) return;
  const urgente = os.prioridade === "EMERGENCIA";
  const versoes = new Map((await prismaSemEscopo.colaborador.findMany({ where: { id: { in: alvo } }, select: { id: true, minhasOsLinkVersao: true } })).map((c) => [c.id, c.minhasOsLinkVersao]));
  for (const id of alvo) {
    await enviarPushColaborador(id, {
      titulo: `${urgente ? "⚠ Emergência — " : "Nova OS para você — "}${os.numero}`,
      mensagem: `${os.ativo ? `${os.ativo.tag} ${os.ativo.nome}: ` : ""}${os.descricao.slice(0, 160)}`,
      url: `/minhas-os/${tokenMinhasOS(id, versoes.get(id) ?? 0)}/os/${link}?eu=${encodeURIComponent(id)}`,
      tag: `os|${ordemId}`,
      icone: "/icons/os-192.png",
    });
  }
}

/** Avisa os colaboradores (novos na OS) — com teto de tempo, sem lançar. */
export async function avisarExecutantesOS(ordemId: string, colaboradorIds: (string | null | undefined)[]) {
  const ids = colaboradorIds.filter((x): x is string => !!x);
  if (ids.length === 0) return;
  await Promise.race([
    avisar(ordemId, ids).catch((e) => console.warn("[push] aviso ao executante falhou:", e)),
    new Promise((r) => setTimeout(r, 6000)),
  ]);
}

/** Responsável + executantes atuais da OS (para comparar antes/depois de editar). */
export async function pessoasDaOS(ordemId: string): Promise<Set<string>> {
  const o = await prismaSemEscopo.manutOrdem.findUnique({
    where: { id: ordemId },
    select: { responsavelId: true, executantes: { select: { colaboradorId: true } } },
  });
  const s = new Set<string>();
  if (o?.responsavelId) s.add(o.responsavelId);
  for (const e of o?.executantes ?? []) s.add(e.colaboradorId);
  return s;
}
