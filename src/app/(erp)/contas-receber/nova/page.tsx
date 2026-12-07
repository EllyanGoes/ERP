import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/shared/PageHeader";
import ContaReceberForm from "@/components/financeiro/ContaReceberForm";
import { whereClientesDoEscopo } from "@/lib/clientes-escopo";

export const dynamic = "force-dynamic";

export default async function NovaContaReceberPage() {
  const escClientes = await whereClientesDoEscopo();
  const [clientes, naturezas] = await Promise.all([
    prisma.cliente.findMany({ where: { AND: [{ status: "ATIVO" }, escClientes] }, orderBy: { razaoSocial: "asc" }, select: { id: true, razaoSocial: true } }),
    prisma.naturezaFinanceira.findMany({ where: { ativo: true, tipo: "ENTRADA" }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
  ]);
  return (
    <div>
      <PageHeader
        title="Nova Conta a Receber"
        breadcrumbs={[{ label: "Contas a Receber", href: "/contas-receber" }, { label: "Nova" }]}
      />
      <div className="px-8 pb-8 max-w-2xl">
        <ContaReceberForm clientes={clientes} naturezas={naturezas} />
      </div>
    </div>
  );
}
