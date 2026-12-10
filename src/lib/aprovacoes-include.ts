import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Consulta das aprovações de compras (AprovacaoSC) usada pela lista
// (GET /api/aprovacoes) e pelo detalhe (GET /api/aprovacoes/[id]) — o formato
// é o tipo `Aprovacao` de src/lib/aprovacoes-compra.ts.
export const APROVACAO_INCLUDE = {
  necessidade: {
    select: {
      id: true,
      numero: true,
      numeroCompra: true,
      empresaId: true,
      status: true,
      prioridade: true,
      justificativa: true,
      motivo: true,
      solicitante: true,
      createdAt: true,
      filial: { select: { id: true, nomeFantasia: true, razaoSocial: true } },
      itens: {
        select: {
          quantidade: true,
          unidade: true,
          item: { select: { descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } },
        },
      },
    },
  },
  pedidoCompra: {
    select: {
      id: true, numero: true, numeroCompra: true, empresaId: true, status: true, valorTotal: true, createdAt: true,
      fornecedor: { select: { razaoSocial: true, nomeFantasia: true } },
      _count: { select: { itens: true } },
    },
  },
  cotacao: {
    select: {
      id: true,
      numero: true,
      numeroCompra: true,
      empresaId: true,
      nome: true,
      createdAt: true,
      necessidade: { select: { numero: true, numeroCompra: true } },
      fornecedores: {
        // A indicada vem primeiro; as demais mostram ao aprovador o que foi comparado.
        where: { OR: [{ melhorOpcao: true }, { status: "RESPONDIDA" }] },
        orderBy: [{ melhorOpcao: "desc" }, { totalCalculado: "asc" }],
        select: { status: true, totalCalculado: true, fornecedor: { select: { razaoSocial: true, nomeFantasia: true } } },
      },
    },
  },
} satisfies Prisma.AprovacaoSCInclude;

/**
 * solicitadoPor guarda só o id do usuário — resolve os nomes p/ o card
 * mostrar quem encaminhou p/ aprovação.
 */
export async function comNomeSolicitante<T extends { solicitadoPor: string | null }>(items: T[]) {
  const ids = Array.from(new Set(items.map((i) => i.solicitadoPor).filter((v): v is string => !!v)));
  const usuarios = ids.length > 0
    ? await prisma.usuario.findMany({ where: { id: { in: ids } }, select: { id: true, nome: true } })
    : [];
  const nomePorId = new Map(usuarios.map((u) => [u.id, u.nome]));
  return items.map((i) => ({ ...i, solicitadoPorNome: i.solicitadoPor ? nomePorId.get(i.solicitadoPor) ?? null : null }));
}
