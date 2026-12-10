// Acesso pelo link pessoal "Minhas OS" (sem login): o token HMAC identifica o
// colaborador; as empresas dele limitam o que pode ver/pedir (equipamentos).
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { colaboradorDoTokenMinhasOS } from "@/lib/manutencao/backlog-executante";

export type ColaboradorDoLink = { id: string; nome: string; empresaIds: string[] };

export async function colaboradorDoLink(token: string): Promise<ColaboradorDoLink | null> {
  const id = colaboradorDoTokenMinhasOS(token);
  if (!id) return null;
  const c = await prismaSemEscopo.colaborador.findUnique({
    where: { id },
    select: { id: true, nome: true, ativo: true, empresas: { select: { id: true } } },
  });
  if (!c?.ativo) return null;
  const empresaIds = c.empresas.map((e) => e.id);
  return { id: c.id, nome: c.nome, empresaIds: empresaIds.length ? empresaIds : [EMPRESA_PADRAO_ID] };
}
