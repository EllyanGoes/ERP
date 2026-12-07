// Visibilidade de clientes por empresa. O cadastro de Cliente é ÚNICO no grupo
// (CPF/CNPJ único, venda à ordem cruza empresas), mas cada empresa só VÊ os
// clientes dela: os marcados em Cliente.empresas (cadastrados/adotados nela) e
// os que têm pedido, título, contrato ou cobrança Asaas nela. Modo grupo vê a
// união. O consumidor final genérico aparece para todas.
import type { Prisma } from "@prisma/client";
import { empresasDoEscopo, prismaSemEscopo } from "@/lib/prisma";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";

export function whereClientesDasEmpresas(empresas: string[]): Prisma.ClienteWhereInput {
  const emp = { empresaId: { in: empresas } };
  return {
    OR: [
      { id: CONSUMIDOR_FINAL_ID },
      { empresas: { hasSome: empresas } },
      { pedidosVenda: { some: emp } },
      { pedidosVendaFinal: { some: emp } },
      { contasReceber: { some: emp } },
      { contratos: { some: emp } },
      { asaas: { some: emp } },
    ],
  };
}

/** Filtro de clientes da empresa ativa (ou do grupo, no modo grupo). */
export async function whereClientesDoEscopo(): Promise<Prisma.ClienteWhereInput> {
  return whereClientesDasEmpresas(await empresasDoEscopo());
}

/** Torna o cliente visível para a empresa (ex.: cadastro com CPF/CNPJ que outra empresa já tinha). */
export async function vincularClienteEmpresa(clienteId: string, empresaId: string) {
  await prismaSemEscopo.$executeRaw`UPDATE "Cliente" SET "empresas" = array_append("empresas", ${empresaId}) WHERE id = ${clienteId} AND NOT (${empresaId} = ANY("empresas"))`;
}
