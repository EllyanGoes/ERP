"use client";

// Consultas da tela do pedido (benchmark Horus):
//   • ConsultaProduto (Ctrl+F3): estoque por local, preço em cada tabela e as
//     últimas vendas (deste cliente e da loja).
//   • ResumoCliente / ConsultaCliente (Shift+F3): crédito, em aberto, vencido,
//     títulos e últimos pedidos.
// Estoque e preços vêm do que está salvo no aparelho; as vendas e os títulos
// vêm do ERP quando há internet (sem internet, o resumo usa o histórico local).
import { useCallback, useEffect, useState } from "react";
import DevolucaoButton from "@/components/pedidos-venda/DevolucaoButton";
import { lerPdv } from "@/lib/pdv/leitura";
import Popup from "./Popup";
import { chamar } from "@/lib/pdv/envio";
import { cn, formatBRL } from "@/lib/utils";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import type { PdvConsultaCliente, PdvConsultaProduto, PdvDados, PdvHistorico, PdvProduto, PdvVendaDoProduto } from "@/lib/pdv/tipos";

const qtd = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const data = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
const TH = "px-2 py-1.5 font-semibold";

async function consultar<T>(terminalId: string, q: Record<string, string>): Promise<T | null> {
  const qs = new URLSearchParams({ terminalId, ...q }).toString();
  const r = await chamar(`/api/pdv/consulta?${qs}`).catch(() => null);
  if (!r || !r.ok) return null;
  return ((await r.json().catch(() => null)) as { data?: T } | null)?.data ?? null;
}

export function ConsultaProduto({ dados, produto, tabelaId, clienteId, clienteNome, conectado, fechar }: {
  dados: PdvDados; produto: PdvProduto; tabelaId: string; clienteId: string; clienteNome: string; conectado: boolean; fechar: () => void;
}) {
  const [vendas, setVendas] = useState<PdvConsultaProduto | null>(null);
  const [carregando, setCarregando] = useState(false);
  const comCliente = clienteId !== CONSUMIDOR_FINAL_ID;
  useEffect(() => {
    if (!conectado) return;
    let vivo = true;
    setCarregando(true);
    void consultar<{ produto: PdvConsultaProduto | null }>(dados.terminal.id, { itemId: produto.id, ...(comCliente ? { clienteId } : {}) })
      .then((d) => { if (vivo) setVendas(d?.produto ?? null); })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, [conectado, dados.terminal.id, produto.id, clienteId, comCliente]);

  const base = dados.produtos.find((p) => p.id === produto.id);
  const sigla = produto.unidades[0].sigla;
  const nomes = new Map((dados.locais ?? dados.caixa?.locais ?? []).map((l) => [l.id, l.nome]));
  const locais = Object.entries(base?.locais ?? produto.locais ?? {}).filter(([, v]) => Math.abs(v) > 0.0005).sort((a, b) => b[1] - a[1]);
  const liquido = (p: { preco: number; descontoPct: number }) => p.preco * (1 - (p.descontoPct ?? 0) / 100);
  const precos: { id: string; nome: string; preco: number | null }[] = [
    ...(dados.tabelas ?? []).map((t) => ({ id: t.id, nome: t.nome, preco: t.precos[produto.id] ? liquido(t.precos[produto.id]) : null })),
    ...(!dados.tabelaPrecoId || (dados.tabelas ?? []).some((t) => t.id === dados.tabelaPrecoId) ? [] : [{ id: dados.tabelaPrecoId, nome: dados.tabelaPreco ?? "Tabela do balcão", preco: base ? liquido(base) : null }]),
    { id: "", nome: "Preço do cadastro", preco: base?.precoCadastro ?? null },
  ];

  return (
    <Popup titulo={`${produto.codigo} — ${produto.descricao}`} descricao="Estoque e preços salvos neste aparelho; vendas direto do ERP." fechar={fechar} largura="max-w-4xl">
      <div className="grid gap-5 md:grid-cols-2">
        <section className="space-y-2">
          <h4 className="font-semibold">Estoque por local</h4>
          {locais.length === 0 ? <p className="text-sm text-muted-foreground">Sem saldo lançado.</p> : (
            <table className="w-full text-sm">
              <tbody>
                {locais.map(([id, v]) => (
                  <tr key={id} className="border-b border-border last:border-0">
                    <td className="py-1.5">{nomes.get(id) ?? "Outro local"}</td>
                    <td className={cn("py-1.5 text-right font-semibold tabular-nums", v < 0 && "text-danger")}>{qtd(v)} {sigla}</td>
                  </tr>
                ))}
                <tr><td className="pt-2 text-muted-foreground">Total</td><td className="pt-2 text-right font-bold tabular-nums">{qtd(locais.reduce((s, [, v]) => s + v, 0))} {sigla}</td></tr>
              </tbody>
            </table>
          )}
          {produto.unidades.length > 1 && <p className="text-xs text-muted-foreground">{produto.unidades.slice(1).map((u) => `1 ${u.sigla} = ${qtd(u.fator)} ${sigla}`).join(" · ")}</p>}
        </section>
        <section className="space-y-2">
          <h4 className="font-semibold">Preço por {sigla}</h4>
          <table className="w-full text-sm">
            <tbody>
              {precos.map((t) => (
                <tr key={t.id || "cadastro"} className={cn("border-b border-border last:border-0", t.id === tabelaId && "bg-blue-50 font-semibold dark:bg-blue-500/15")}>
                  <td className="px-1 py-1.5">{t.nome}{t.id === tabelaId && <span className="ml-2 text-xs font-normal text-muted-foreground">(neste pedido)</span>}</td>
                  <td className="px-1 py-1.5 text-right tabular-nums">{t.preco != null && t.preco > 0 ? formatBRL(t.preco) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        {comCliente && <Vendas titulo={`Últimas vendas para ${clienteNome}`} vendas={vendas?.doCliente} carregando={carregando} conectado={conectado} sigla={sigla} />}
        <Vendas titulo="Últimas vendas da loja" vendas={vendas?.daLoja} carregando={carregando} conectado={conectado} sigla={sigla} mostrarCliente />
      </div>
    </Popup>
  );
}

function Vendas({ titulo, vendas, carregando, conectado, sigla, mostrarCliente }: {
  titulo: string; vendas: PdvVendaDoProduto[] | undefined; carregando: boolean; conectado: boolean; sigla: string; mostrarCliente?: boolean;
}) {
  return (
    <section className="space-y-2">
      <h4 className="font-semibold">{titulo}</h4>
      {!conectado ? <p className="text-sm text-muted-foreground">Sem internet: as vendas aparecem quando o aparelho conectar.</p>
        : carregando && !vendas ? <p className="text-sm text-muted-foreground">Buscando…</p>
        : !vendas?.length ? <p className="text-sm text-muted-foreground">Nenhuma venda deste produto.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className={TH}>Data</th>{mostrarCliente && <th className={TH}>Cliente</th>}<th className={cn(TH, "text-right")}>Qtd.</th><th className={cn(TH, "text-right")}>Preço / {sigla}</th></tr></thead>
            <tbody>
              {vendas.map((v, i) => (
                <tr key={`${v.numero}-${i}`} className="border-b border-border last:border-0">
                  <td className="px-2 py-1.5 tabular-nums">{data(v.data)}<span className="block text-xs text-muted-foreground">{v.numero}</span></td>
                  {mostrarCliente && <td className="max-w-40 truncate px-2 py-1.5">{v.cliente}</td>}
                  <td className="px-2 py-1.5 text-right tabular-nums">{qtd(v.quantidade)}</td>
                  <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{formatBRL(v.liquido)}{v.liquido < v.preco - 0.004 && <span className="block text-xs font-normal text-muted-foreground">tabela {formatBRL(v.preco)}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </section>
  );
}

/** Sob o cliente, só o botão "Consultar" (Shift+F3): crédito, em aberto e últimos pedidos ficam no popup. */
export function ResumoCliente({ dados, clienteId, conectado }: { dados: PdvDados; clienteId: string; historico: PdvHistorico | null; conectado: boolean }) {
  const [consulta, setConsulta] = useState<PdvConsultaCliente | null>(null);
  const [aberto, setAberto] = useState(false);
  const consumidor = clienteId === CONSUMIDOR_FINAL_ID;
  useEffect(() => {
    setConsulta(null);
    if (consumidor || !conectado || clienteId.startsWith("novo:")) return;
    let vivo = true;
    void consultar<{ cliente: PdvConsultaCliente | null }>(dados.terminal.id, { clienteId }).then((d) => { if (vivo) setConsulta(d?.cliente ?? null); });
    return () => { vivo = false; };
  }, [clienteId, consumidor, conectado, dados.terminal.id]);
  // Shift+F3 abre a consulta (como o Horus).
  useEffect(() => {
    if (consumidor) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "F3" || !e.shiftKey || e.ctrlKey || e.altKey) return;
      if (!document.getElementById("busca")?.offsetParent) return;
      e.preventDefault(); setAberto(true);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [consumidor]);

  if (consumidor) return <p className="mt-1.5 h-5 text-xs text-muted-foreground">Consumidor final: sem consulta de crédito.</p>;
  const c = dados.clientes.find((x) => x.id === clienteId);
  const credito = dados.permiteCredito ? c?.credito ?? 0 : 0;
  return (
    <>
      <p className="mt-1.5 flex h-5 flex-wrap items-center gap-x-3 overflow-hidden text-xs">
        <button type="button" onClick={() => setAberto(true)} className="font-semibold text-primary hover:underline">Consultar <kbd className="font-normal opacity-70">Shift+F3</kbd></button>
      </p>
      {aberto && <ConsultaCliente nome={c?.nome ?? "Cliente"} credito={credito} consulta={consulta} conectado={conectado} fechar={() => setAberto(false)} />}
    </>
  );
}

function ConsultaCliente({ nome, credito, consulta, conectado, fechar }: { nome: string; credito: number; consulta: PdvConsultaCliente | null; conectado: boolean; fechar: () => void }) {
  const [aba, setAba] = useState<"titulos" | "pedidos">("titulos");
  const abas = [
    { a: "titulos" as const, rotulo: "Títulos em aberto", n: consulta?.titulos.length ?? 0 },
    { a: "pedidos" as const, rotulo: "Últimos pedidos", n: consulta?.pedidos.length ?? 0 },
  ];
  return (
    <Popup titulo={nome} descricao="Situação no financeiro e últimos pedidos desta empresa." fechar={fechar} largura="max-w-4xl">
      {!consulta ? <p className="text-muted-foreground">{conectado ? "Buscando…" : "Sem internet: a consulta aparece quando o aparelho conectar."}</p> : (
        <div className="space-y-4">
          <dl className="flex flex-wrap gap-x-8 gap-y-2 rounded-xl border border-border p-4">
            <div><dt className="text-sm text-muted-foreground">Crédito disponível</dt><dd className="text-lg font-bold tabular-nums">{formatBRL(credito)}</dd></div>
            <div><dt className="text-sm text-muted-foreground">Em aberto</dt><dd className="text-lg font-bold tabular-nums">{formatBRL(consulta.aberto)}</dd></div>
            <div><dt className="text-sm text-muted-foreground">Vencido</dt><dd className={cn("text-lg font-bold tabular-nums", consulta.vencido > 0 && "text-danger")}>{formatBRL(consulta.vencido)}</dd></div>
          </dl>
          <div role="tablist" aria-label="Consulta do cliente" className="flex gap-1 border-b border-border">
            {abas.map((x) => (
              <button key={x.a} type="button" role="tab" id={`cc-aba-${x.a}`} aria-selected={aba === x.a} aria-controls={`cc-painel-${x.a}`} onClick={() => setAba(x.a)}
                className={cn("-mb-px border-b-2 px-4 py-2 text-sm font-semibold", aba === x.a ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
                {x.rotulo} <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-foreground">{x.n}</span>
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`cc-painel-${aba}`} aria-labelledby={`cc-aba-${aba}`} className="max-h-[55vh] overflow-y-auto rounded-xl border border-border">
            {aba === "titulos" && (consulta.titulos.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nenhum título em aberto.</p> : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted"><tr className="text-left text-xs text-muted-foreground"><th className={TH}>Título</th><th className={TH}>Pedido</th><th className={TH}>Vencimento</th><th className={cn(TH, "text-right")}>Saldo</th></tr></thead>
                <tbody>
                  {consulta.titulos.map((t) => (
                    <tr key={t.numero} className="border-b border-border last:border-0">
                      <td className="px-2 py-1.5">{t.numero}</td>
                      <td className="px-2 py-1.5 text-muted-foreground">{t.pedido ?? "—"}</td>
                      <td className={cn("px-2 py-1.5 tabular-nums", t.vencido && "font-semibold text-danger")}>{t.vencimento ? data(t.vencimento) : "Sem data"}{t.vencido && " · vencido"}</td>
                      <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{formatBRL(t.saldo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
            {aba === "pedidos" && (consulta.pedidos.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nenhum pedido ainda.</p> : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted"><tr className="text-left text-xs text-muted-foreground"><th className={TH}>Pedido</th><th className={TH}>Data</th><th className={TH}>Pagamento</th><th className={cn(TH, "text-right")}>Itens</th><th className={cn(TH, "text-right")}>Total</th></tr></thead>
                <tbody>
                  {consulta.pedidos.map((p) => (
                    <tr key={p.numero} className="border-b border-border last:border-0">
                      <td className="px-2 py-1.5 font-semibold">{p.numero}</td>
                      <td className="px-2 py-1.5 tabular-nums">{data(p.data)}</td>
                      <td className="px-2 py-1.5 text-muted-foreground">{p.forma ?? "—"}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{p.itens}</td>
                      <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{formatBRL(p.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        </div>
      )}
    </Popup>
  );
}

/**
 * Operação "Devolução de cliente" no pedido: as vendas do cliente que já foram
 * pagas e entregues, cada uma com a troca/devolução do ERP (o material volta ao
 * estoque e o valor vira crédito do cliente, usado na próxima venda).
 */
export function DevolucaoDoCliente({ dados, clienteId, conectado }: { dados: PdvDados; clienteId: string; conectado: boolean }) {
  const [vendas, setVendas] = useState<{ id: string; numero: string; dataEmissao: string; valorTotal: number }[] | null>(null);
  const [erro, setErro] = useState("");
  const [feito, setFeito] = useState("");
  const consumidor = clienteId === CONSUMIDOR_FINAL_ID;
  const carregar = useCallback(async () => {
    if (consumidor) return;
    setVendas(null); setErro("");
    const r = await lerPdv<{ vendas: { id: string; numero: string; dataEmissao: string; valorTotal: number }[] }>(`/api/pdv/creditos?clienteId=${encodeURIComponent(clienteId)}`);
    if (r.ok) setVendas(r.data.vendas); else setErro(r.erro);
  }, [clienteId, consumidor]);
  useEffect(() => { void carregar(); }, [carregar]);
  const nome = dados.clientes.find((c) => c.id === clienteId)?.nome ?? "o cliente";

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div>
        <h3 className="font-bold">Devolução de cliente</h3>
        <p className="text-sm text-muted-foreground">Escolha a venda que volta. O material retorna ao estoque e o valor vira crédito de {consumidor ? "o cliente" : nome}, abatido na próxima compra.</p>
      </div>
      {consumidor ? <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">Escolha o cliente da venda (F9). Devolução não vale para consumidor final.</p>
        : !conectado ? <p className="text-sm text-muted-foreground">A devolução precisa de internet.</p>
        : erro ? <p role="alert" className="text-sm text-danger">{erro}</p>
        : !vendas ? <p className="text-sm text-muted-foreground">Carregando…</p>
        : vendas.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma venda paga e entregue deste cliente para devolver.</p>
        : (
          <ul className="divide-y divide-border border-y border-border">
            {vendas.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-4 py-2 text-sm">
                <span className="font-mono font-bold">{v.numero}</span>
                <span className="text-muted-foreground">{new Date(v.dataEmissao).toLocaleDateString("pt-BR", { timeZone: "UTC" })}</span>
                <span className="flex-1 tabular-nums">{formatBRL(v.valorTotal)}</span>
                <DevolucaoButton pedidoVendaId={v.id} pedidoNumero={v.numero} soCredito onDone={() => { setFeito(`Devolução da venda ${v.numero} registrada. O crédito já aparece no cliente.`); void carregar(); }} />
              </li>
            ))}
          </ul>
        )}
      {feito && <p role="status" className="rounded-lg bg-green-100 p-3 text-sm text-green-800 dark:bg-green-500/20 dark:text-green-200">{feito}</p>}
    </section>
  );
}
