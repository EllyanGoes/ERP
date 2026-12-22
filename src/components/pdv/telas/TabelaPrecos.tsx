"use client";

// PDV › Tabelas de preço: as tabelas vigentes à esquerda e os preços da escolhida
// à direita, por UN e já convertidos para PLT e MI pelo cadastro de unidades do
// produto. Avisa preço fora do normal (ex.: preço do milheiro lançado por unidade).
// Visão "Todas as tabelas": matriz com um produto por linha e uma coluna por
// tabela. As duas visões baixam em PDF. Funciona sem internet. Mudar preço é no
// ERP (Comercial › Tabelas de preço).
import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import type { PdvDados, PdvProduto } from "@/lib/pdv/tipos";
import { cn, formatBRL } from "@/lib/utils";

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const dia = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");
const TH = "px-3 py-2 font-semibold";
const CADASTRO = "__cadastro";
const fator = (p: PdvProduto, sigla: RegExp) => p.unidades.find((u) => sigla.test(u.sigla))?.fator ?? null;
const CHAVE_VISAO = "pdv.tabelas.visao";
type Visao = "tabela" | "todas";
const brl = (v: number) => (v > 0 ? formatBRL(v) : "–");

export default function TabelaPrecos({ dados }: { dados: PdvDados }) {
  const tabelas = useMemo(() => dados.tabelas ?? [], [dados.tabelas]);
  const [sel, setSel] = useState(tabelas[0]?.id ?? CADASTRO);
  const [q, setQ] = useState("");
  const [visao, setVisao] = useState<Visao>("tabela");
  const [gerando, setGerando] = useState(false);
  useEffect(() => { try { if (localStorage.getItem(CHAVE_VISAO) === "todas") setVisao("todas"); } catch { /* sem armazenamento */ } }, []);
  const mudarVisao = (v: Visao) => { setVisao(v); try { localStorage.setItem(CHAVE_VISAO, v); } catch { /* sem armazenamento */ } };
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
  const nomeSel = tabela?.nome ?? "Preço do cadastro";
  async function baixarPdf() {
    setGerando(true);
    try {
      const { default: jsPDF } = await import("jspdf");
      const { default: autoTable } = await import("jspdf-autotable");
      const todas = visao === "todas";
      const doc = new jsPDF({ orientation: todas && tabelas.length > 2 ? "landscape" : "portrait", unit: "mm", format: "a4" });
      const titulo = todas ? "Tabelas de preço" : nomeSel;
      const agora = new Date().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
      doc.setFontSize(14); doc.text(titulo, 14, 15);
      doc.setFontSize(9); doc.setTextColor(100);
      doc.text([dados.empresa ? dados.empresa.nomeFantasia || dados.empresa.razaoSocial : "", `Gerado em ${agora}`, !todas && tabela?.atualizadaEm ? `Tabela atualizada em ${dia(tabela.atualizadaEm)}` : "", q.trim() ? `Filtro: ${q.trim()}` : ""].filter(Boolean).join("  |  "), 14, 21);
      doc.setTextColor(0);
      const head = todas
        ? [["Código", "Produto", "Un", "Cadastro", ...tabelas.map((t) => t.nome)]]
        : [["Código", "Produto", "Por UN", "Por PLT", "Por MI", "Desc."]];
      const body = linhas.map((p) => {
        if (todas) return [p.codigo, p.descricao, p.unidades[0]?.sigla ?? "", brl(p.precoCadastro ?? p.preco), ...tabelas.map((t) => brl(t.precos[p.id]?.preco ?? 0))];
        const v = precoDe(p, sel), plt = fator(p, /^PLT$/i), mi = fator(p, /^MI$/i), desc = tabela?.precos[p.id]?.descontoPct ?? 0;
        return [p.codigo, p.descricao, brl(v), v > 0 && plt ? formatBRL(v * plt) : "–", v > 0 && mi ? formatBRL(v * mi) : "–", desc ? `${desc.toLocaleString("pt-BR")}%` : "–"];
      });
      const direita = Object.fromEntries(Array.from({ length: head[0].length - 2 }, (_, i) => [i + (todas ? 3 : 2), { halign: "right" as const }]));
      autoTable(doc, { head, body, startY: 25, styles: { fontSize: 8, cellPadding: 1.5 }, headStyles: { fillColor: [30, 64, 175] }, columnStyles: { 0: { cellWidth: 20 }, ...direita },
        didParseCell: (c) => { if (c.section === "head" && c.column.index >= (todas ? 3 : 2)) c.cell.styles.halign = "right"; if (c.cell.raw === "–") c.cell.text = ["-"]; }, margin: { left: 14, right: 14 } });
      const slug = semAcento(titulo).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      doc.save(`${slug || "tabela-de-preco"}-${new Date().toISOString().slice(0, 10)}.pdf`);
    } finally { setGerando(false); }
  }
  const barra = (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Visão" className="flex rounded-lg border border-border bg-card p-0.5">
        {([["tabela", "Por tabela"], ["todas", "Todas as tabelas"]] as const).map(([v, r]) => <button key={v} type="button" aria-pressed={visao === v} onClick={() => mudarVisao(v)} className={cn("min-h-9 rounded-md px-3 text-sm font-semibold", visao === v ? "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "text-muted-foreground hover:bg-muted")}>{r}</button>)}
      </div>
      <button type="button" onClick={() => void baixarPdf()} disabled={gerando || linhas.length === 0} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-muted disabled:opacity-50"><Download className="h-4 w-4" />{gerando ? "Gerando…" : "Baixar PDF"}</button>
      <input type="search" aria-label="Buscar produto" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome ou código do produto" className="h-10 w-full max-w-sm rounded-lg border border-border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
    </div>
  );
  const rodape = <p className="text-xs text-muted-foreground">Preços salvos neste aparelho em {new Date(dados.atualizadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}. {visao === "todas" ? "Sem preço na tabela (–), o pedido usa o do cadastro." : "PLT e MI saem do cadastro de unidades do produto."} Mudar a tabela não muda pedidos já confirmados.</p>;

  if (visao === "todas") return (
    <div className="space-y-4 p-4 pb-10 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-2xl font-bold">Tabelas de preço</h2><a href="/comercial/tabelas-preco" target="_blank" rel="noopener" className="text-sm font-semibold text-blue-700 dark:text-blue-300">Editar tabelas no ERP</a></div>
        {barra}
      </div>
      {linhas.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum produto encontrado.</p> : (
        <div className="max-h-[calc(100vh-14rem)] overflow-auto rounded-xl border border-border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-border bg-muted text-xs text-muted-foreground">
                <th scope="col" className={TH}>Código</th><th scope="col" className={TH}>Produto</th><th scope="col" className={TH}>Un</th>
                <th scope="col" className={cn(TH, "text-right")}>Cadastro</th>
                {tabelas.map((tb) => <th key={tb.id} scope="col" className={cn(TH, "whitespace-nowrap text-right")}>{tb.nome}{tb.atualizadaEm && <span className="block font-normal">atualizada em {dia(tb.atualizadaEm)}</span>}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {linhas.map((p) => {
                const cadastro = p.precoCadastro ?? p.preco;
                return (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">{p.codigo}</td>
                    <td className="px-3 py-1.5">{p.descricao}</td>
                    <td className="px-3 py-1.5 text-muted-foreground">{p.unidades[0]?.sigla ?? ""}</td>
                    <td className={cn("whitespace-nowrap px-3 py-1.5 text-right tabular-nums", estranho(p, cadastro) && "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200")}>{brl(cadastro)}</td>
                    {tabelas.map((tb) => { const v = tb.precos[p.id]?.preco ?? 0; return <td key={tb.id} className={cn("whitespace-nowrap px-3 py-1.5 text-right font-semibold tabular-nums", estranho(p, v) && "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200")}>{v > 0 ? formatBRL(v) : <span className="font-normal text-muted-foreground">–</span>}</td>; })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rodape}
    </div>
  );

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
          <div><h2 className="text-xl font-bold">{nomeSel}</h2>{tabela?.atualizadaEm && <p className="text-sm text-muted-foreground">Atualizada em {dia(tabela.atualizadaEm)}</p>}</div>
          {barra}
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
        {rodape}
      </main>
    </div>
  );
}
