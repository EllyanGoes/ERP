"use client";

// PDV › Tabelas de preço: as tabelas vigentes à esquerda e os preços da escolhida
// à direita, por UN e já convertidos para PLT e MI pelo cadastro de unidades do
// produto. Avisa preço fora do normal (ex.: preço do milheiro lançado por unidade).
// Funciona sem internet. Mudar preço é no ERP (Comercial › Tabelas de preço).
import { useMemo, useState } from "react";
import type { PdvDados, PdvProduto } from "@/lib/pdv/tipos";
import { cn, formatBRL } from "@/lib/utils";

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const dia = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");
const TH = "px-3 py-2 font-semibold";
const CADASTRO = "__cadastro";
const fator = (p: PdvProduto, sigla: RegExp) => p.unidades.find((u) => sigla.test(u.sigla))?.fator ?? null;

export default function TabelaPrecos({ dados }: { dados: PdvDados }) {
  const tabelas = useMemo(() => dados.tabelas ?? [], [dados.tabelas]);
  const [sel, setSel] = useState(tabelas[0]?.id ?? CADASTRO);
  const [q, setQ] = useState("");
  const tabela = tabelas.find((t) => t.id === sel);
  const precoDe = (p: PdvProduto, id: string) => (id === CADASTRO ? p.precoCadastro ?? p.preco : tabelas.find((t) => t.id === id)?.precos[p.id]?.preco) ?? 0;
  // Fora do normal: mais de 5× (ou menos de 1/5) da mediana dos preços do mesmo produto.
  const estranho = (p: PdvProduto, v: number) => {
    const vs = [p.precoCadastro ?? p.preco, ...tabelas.map((t) => t.precos[p.id]?.preco ?? 0)].filter((x) => x > 0).sort((a, b) => a - b);
    if (vs.length < 2 || !(v > 0)) return false;
    const m = vs[Math.floor(vs.length / 2)];
    return v > m * 5 || v < m / 5;
  };
  const linhas = useMemo(() => {
    const t = semAcento(q.trim());
    return dados.produtos.filter((p) => !t || semAcento(`${p.codigo} ${p.descricao}`).includes(t)).sort((a, b) => a.descricao.localeCompare(b.descricao, "pt-BR"));
  }, [dados.produtos, q]);
  const alertas = linhas.filter((p) => estranho(p, precoDe(p, sel)));
  const clientesDe = (id: string) => dados.clientes.filter((c) => (c as { tabelaPrecoId?: string | null }).tabelaPrecoId === id).length;
  const botao = (id: string, nome: string, sub: string) => (
    <button key={id} type="button" aria-pressed={sel === id} onClick={() => setSel(id)} className={cn("w-full rounded-xl px-3 py-2 text-left", sel === id ? "border-2 border-blue-700 bg-blue-50 dark:bg-blue-500/15" : "border border-border bg-card hover:bg-muted")}>
      <b className="block text-sm font-semibold">{nome}</b><span className="text-xs text-muted-foreground">{sub}</span>
    </button>
  );
  return (
    <div className="flex flex-wrap items-start gap-4 p-4 pb-10 sm:p-6">
      <aside aria-label="Tabelas" className="w-full max-w-xs flex-[1_1_240px] space-y-2 rounded-xl border border-border bg-card p-3">
        <h2 className="px-1 pb-1 text-lg font-bold">Tabelas de preço</h2>
        {tabelas.map((t) => { const n = clientesDe(t.id); return botao(t.id, t.nome, [`${Object.keys(t.precos).length} produtos`, n ? `${n} clientes` : "", t.atualizadaEm ? `atualizada em ${dia(t.atualizadaEm)}` : ""].filter(Boolean).join(" · ")); })}
        {botao(CADASTRO, "Preço do cadastro", "usado quando a tabela não tem o produto")}
        <a href="/comercial/tabelas-preco" target="_blank" rel="noopener" className="block min-h-10 rounded-xl border border-dashed border-slate-400 px-3 py-2.5 text-center text-sm font-semibold text-blue-700 dark:text-blue-300">Editar tabelas no ERP</a>
      </aside>
      <main className="min-w-0 flex-[999_1_560px] space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h2 className="text-xl font-bold">{tabela?.nome ?? "Preço do cadastro"}</h2>{tabela?.atualizadaEm && <p className="text-sm text-muted-foreground">Atualizada em {dia(tabela.atualizadaEm)}</p>}</div>
          <input type="search" aria-label="Buscar produto" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome ou código do produto" className="h-10 w-full max-w-sm rounded-lg border border-border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
        </div>
        {alertas.length > 0 && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100"><b className="font-semibold">Preço fora do normal:</b> {alertas.map((p) => `${p.descricao} a ${formatBRL(precoDe(p, sel))} por ${p.unidades[0]?.sigla ?? "UN"}`).join("; ")}. Pode ser o preço do milheiro ou do palete lançado por unidade.</p>}
        {linhas.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum produto encontrado.</p> : (
          <div className="max-h-[calc(100vh-16rem)] overflow-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="sticky top-0 z-10"><tr className="border-b border-border bg-muted text-xs text-muted-foreground"><th scope="col" className={TH}>Produto</th><th scope="col" className={cn(TH, "text-right")}>Por UN</th><th scope="col" className={cn(TH, "text-right")}>Por PLT</th><th scope="col" className={cn(TH, "text-right")}>Por MI</th><th scope="col" className={cn(TH, "text-right")}>Desc. da tabela</th></tr></thead>
              <tbody className="divide-y divide-border">{linhas.map((p) => {
                const v = precoDe(p, sel), plt = fator(p, /^PLT$/i), mi = fator(p, /^MI$/i), ruim = estranho(p, v);
                const desc = tabela?.precos[p.id]?.descontoPct ?? 0;
                return (
                  <tr key={p.id} className={cn(ruim && "bg-amber-50 dark:bg-amber-500/10")}>
                    <th scope="row" className="px-3 py-2 font-semibold">{p.descricao}<span className="block text-xs font-normal text-muted-foreground">{p.codigo}{plt ? ` · PLT = ${plt.toLocaleString("pt-BR")} ${p.unidades[0]?.sigla ?? "UN"}` : ""}</span></th>
                    <td className={cn("whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums", ruim && "text-amber-800 dark:text-amber-200")}>{v > 0 ? formatBRL(v) : <span className="font-normal text-muted-foreground">–</span>}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">{v > 0 && plt ? formatBRL(v * plt) : "–"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">{v > 0 && mi ? formatBRL(v * mi) : "–"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{desc ? `${desc.toLocaleString("pt-BR")}%` : "–"}</td>
                  </tr>);
              })}</tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-muted-foreground">Preços salvos neste aparelho em {new Date(dados.atualizadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}. PLT e MI saem do cadastro de unidades do produto. Mudar a tabela não muda pedidos já confirmados.</p>
      </main>
    </div>
  );
}
