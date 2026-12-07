import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/shared/PageHeader";
import PedidoForm from "@/components/pedidos-venda/PedidoForm";
import { decimalToNumber } from "@/lib/utils";
import { whereClientesDoEscopo } from "@/lib/clientes-escopo";

export const dynamic = "force-dynamic";

export default async function NovoPedidoPage() {
  const escClientes = await whereClientesDoEscopo();
  const [clientes, itens, itensComodatoRaw] = await Promise.all([
    prisma.cliente.findMany({ where: { AND: [{ status: "ATIVO" }, escClientes] }, orderBy: { razaoSocial: "asc" }, select: { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true } }),
    prisma.item.findMany({
      where: { ativo: true, vendavel: true },
      orderBy: { codigo: "asc" },
      select: {
        id: true, codigo: true, descricao: true, precoVenda: true, unidadeMedida: true,
        unidade: { select: { id: true, sigla: true } },
        itemUnidades: {
          select: {
            unidadeId: true, fatorConversao: true,
            unidade: { select: { id: true, sigla: true, nome: true } },
          },
        },
      },
    }),
    prisma.item.findMany({
      where: { comodato: true, ativo: true },
      orderBy: { descricao: "asc" },
      select: { id: true, codigo: true, descricao: true, precoVenda: true },
    }),
  ]);

  const itensComodato = itensComodatoRaw.map((i) => ({
    id: i.id,
    codigo: i.codigo,
    descricao: i.descricao,
    precoVenda: decimalToNumber(i.precoVenda),
  }));

  return (
    <div>
      <PageHeader
        title="Novo Pedido de Venda"
        breadcrumbs={[{ label: "Pedidos de Venda", href: "/pedidos-venda" }, { label: "Novo" }]}
      />
      <div className="px-8 pb-8">
        <PedidoForm clientes={clientes as any} itens={itens as any} itensComodato={itensComodato} />
      </div>
    </div>
  );
}
