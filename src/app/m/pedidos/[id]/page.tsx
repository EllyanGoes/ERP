import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ChevronRight, Truck } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { Campo, Pill, Secao, SemAcesso, Vazio } from "@/components/mobile/Consulta";
import { prisma } from "@/lib/prisma";
import { ACESSO_CONSULTA, STATUS_ENTREGA, STATUS_FIN_PEDIDO, STATUS_MINUTA, STATUS_PEDIDO, acessoApp, fmtQtd, hojeUTC, num } from "@/lib/mobile-consulta";
import { formatBRL, formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Pedido de venda no app (leitura): situação nas três dimensões (pedido,
// entrega, financeiro), itens, entregas (minutas) e títulos. Mesmo módulo do
// desktop (comercial).

export default async function PedidoMobile({ params }: { params: { id: string } }) {
  const acesso = await acessoApp();
  if (!acesso) redirect(`/login?next=/m/pedidos/${params.id}`);
  if (!acesso.podeAlgum(ACESSO_CONSULTA.pedido)) {
    return (<><MobileHeader title="Pedido" back /><SemAcesso texto="Você não tem acesso ao comercial." /></>);
  }

  const p = await prisma.pedidoVenda.findFirst({
    where: { id: params.id },
    select: {
      id: true, numero: true, numeroOrcamento: true, status: true, statusEntrega: true, statusFinanceiro: true,
      dataEmissao: true, dataEntrega: true, necessidadeEntrega: true, condicaoPagamento: true, formaPagamento: true,
      valorProdutos: true, valorDesconto: true, valorFrete: true, valorTotal: true, observacoes: true,
      cliente: { select: { id: true, razaoSocial: true, nomeFantasia: true } },
      clienteFinal: { select: { id: true, razaoSocial: true, nomeFantasia: true } },
      vendedor: { select: { nome: true } },
      itens: {
        select: { id: true, quantidade: true, precoUnitario: true, valorTotal: true, item: { select: { id: true, codigo: true, descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } } },
      },
      minutas: {
        orderBy: { dataEmissao: "desc" },
        select: { id: true, numero: true, numeroFisico: true, status: true, dataEmissao: true, dataEntrega: true },
      },
      contasReceber: {
        orderBy: { dataVencimento: "asc" },
        where: { status: { not: "CANCELADA" } },
        select: { id: true, numero: true, status: true, valorOriginal: true, valorPago: true, dataVencimento: true, parcelaNumero: true, parcelaTotal: true },
      },
    },
  });
  if (!p) notFound();

  const hoje = hojeUTC();
  const st = STATUS_PEDIDO[p.status];
  const se = STATUS_ENTREGA[p.statusEntrega];
  const sf = STATUS_FIN_PEDIDO[p.statusFinanceiro];
  const nomeCli = p.cliente.nomeFantasia || p.cliente.razaoSocial;
  const desconto = num(p.valorDesconto);
  const frete = num(p.valorFrete);

  return (
    <>
      <MobileHeader title={p.numero} subtitle="Pedido de venda" back />
      <div className="space-y-5 p-4">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">{formatDate(p.dataEmissao)}{p.vendedor?.nome ? ` · ${p.vendedor.nome}` : ""}</p>
              <p className="mt-0.5 text-2xl font-semibold tabular-nums">{formatBRL(num(p.valorTotal))}</p>
            </div>
            {st && <Pill tom={st.tom}>{st.label}</Pill>}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {se && p.status !== "ORCAMENTO" && p.status !== "CANCELADO" && <Pill tom={se.tom}>{p.necessidadeEntrega === "RETIRADA" ? se.label.replace("Entrega", "Retirada").replace("Entregue", "Retirado") : se.label}</Pill>}
            {sf && p.status !== "ORCAMENTO" && p.status !== "CANCELADO" && <Pill tom={sf.tom}>{sf.label}</Pill>}
          </div>
          <Link href={`/m/clientes/${p.cliente.id}`} className="-mx-1 mt-3 flex items-center gap-2 rounded-xl px-1 py-2 active:bg-muted">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">Cliente</p>
              <p className="truncate text-sm font-medium">{nomeCli}</p>
              {p.clienteFinal && <p className="truncate text-xs text-muted-foreground">Entrega para {p.clienteFinal.nomeFantasia || p.clienteFinal.razaoSocial}</p>}
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </Link>
        </div>

        <Secao titulo={`Itens (${p.itens.length})`}>
          {p.itens.length === 0 ? <Vazio>Sem itens.</Vazio> : p.itens.map((i) => {
            const un = i.item.unidade?.sigla ?? i.item.unidadeMedida;
            return (
              <Link key={i.id} href={`/m/produtos/${i.item.id}`} className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0 active:bg-muted">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{i.item.descricao}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">{fmtQtd(num(i.quantidade))} {un} × {formatBRL(num(i.precoUnitario))}</p>
                </div>
                <span className="text-sm font-medium tabular-nums">{formatBRL(num(i.valorTotal))}</span>
              </Link>
            );
          })}
          {(desconto > 0 || frete > 0) && (
            <div className="space-y-1 bg-muted/40 px-4 py-2.5 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Produtos</span><span className="tabular-nums">{formatBRL(num(p.valorProdutos))}</span></div>
              {desconto > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Desconto</span><span className="tabular-nums">− {formatBRL(desconto)}</span></div>}
              {frete > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Frete</span><span className="tabular-nums">{formatBRL(frete)}</span></div>}
              <div className="flex justify-between font-semibold"><span>Total</span><span className="tabular-nums">{formatBRL(num(p.valorTotal))}</span></div>
            </div>
          )}
        </Secao>

        {p.minutas.length > 0 && (
          <Secao titulo="Entregas">
            {p.minutas.map((m) => {
              const sm = STATUS_MINUTA[m.status];
              return (
                <div key={m.id} className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0">
                  <Truck className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{m.numeroFisico ? `Minuta ${m.numeroFisico}` : m.numero}</p>
                    <p className="text-xs text-muted-foreground">{m.dataEntrega ? `entregue ${formatDate(m.dataEntrega)}` : `emitida ${formatDate(m.dataEmissao)}`}</p>
                  </div>
                  {sm && <Pill tom={sm.tom}>{sm.label}</Pill>}
                </div>
              );
            })}
          </Secao>
        )}

        {p.contasReceber.length > 0 && (
          <Secao titulo="Recebimento">
            {p.contasReceber.map((t) => {
              const pago = t.status === "PAGA";
              const saldo = Math.max(0, num(t.valorOriginal) - num(t.valorPago));
              const vencido = !pago && !!t.dataVencimento && t.dataVencimento < hoje;
              return (
                <div key={t.id} className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{t.parcelaTotal && t.parcelaTotal > 1 ? `Parcela ${t.parcelaNumero}/${t.parcelaTotal}` : t.numero}</p>
                    <p className={`text-xs ${vencido ? "font-medium text-danger" : "text-muted-foreground"}`}>
                      {pago ? "pago" : t.dataVencimento ? `${vencido ? "venceu" : "vence"} ${formatDate(t.dataVencimento)}` : "sem vencimento"}
                    </p>
                  </div>
                  <span className={`text-sm font-medium tabular-nums ${pago ? "text-success" : ""}`}>{formatBRL(pago ? num(t.valorOriginal) : saldo)}</span>
                </div>
              );
            })}
          </Secao>
        )}

        <Secao titulo="Detalhes">
          {p.numeroOrcamento && <Campo rotulo="Orçamento">{p.numeroOrcamento}</Campo>}
          <Campo rotulo="Entrega">{p.necessidadeEntrega === "RETIRADA" ? "Retira na hora" : "Entrega agendada"}</Campo>
          {p.dataEntrega && <Campo rotulo="Previsão de entrega">{formatDate(p.dataEntrega)}</Campo>}
          {p.condicaoPagamento && <Campo rotulo="Condição">{p.condicaoPagamento}</Campo>}
          {p.formaPagamento && <Campo rotulo="Forma de pagamento">{p.formaPagamento}</Campo>}
        </Secao>

        {p.observacoes && (
          <Secao titulo="Observações"><p className="whitespace-pre-line px-4 py-3 text-sm">{p.observacoes}</p></Secao>
        )}

        <a href={`/pedidos-venda/${p.id}`} className="block py-2 text-center text-sm text-muted-foreground underline-offset-4 active:underline">
          Abrir na versão completa
        </a>
      </div>
    </>
  );
}
