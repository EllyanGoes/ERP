import { listarContasPagarTela } from "@/lib/contas-pagar-lista";
import ContasPagarTable from "@/components/financeiro/ContasPagarTable";
import { decimalToNumber, isVencida } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function ContasPagarPage() {
  const contas = await listarContasPagarTela({ status: { notIn: ["CANCELADA"] } });

  const emAberto = contas
    .filter((c) => c.status === "ABERTA" || c.status === "PARCIAL")
    .reduce((s, c) => s + decimalToNumber(c.valorOriginal) - decimalToNumber(c.valorPago), 0);

  const vencido = contas
    .filter((c) => (c.status === "ABERTA" || c.status === "PARCIAL") && c.dataVencimento != null && isVencida(c.dataVencimento))
    .reduce((s, c) => s + decimalToNumber(c.valorOriginal) - decimalToNumber(c.valorPago), 0);

  const now = new Date();
  const pagoMes = contas
    .filter((c) => c.dataPagamento && new Date(c.dataPagamento).getMonth() === now.getMonth() && new Date(c.dataPagamento).getFullYear() === now.getFullYear())
    .reduce((s, c) => s + decimalToNumber(c.valorPago), 0);

  // Sem PageHeader (título/cards): a tabela ganha a tela inteira — o resumo e o
  // botão de novo lançamento moram na barra de filtros (padrão do board de OPs).
  return (
    <div className="px-8 pt-4 pb-8 space-y-4">
      <ContasPagarTable contas={contas as any} resumo={{ emAberto, vencido, pagoMes }} />
    </div>
  );
}
