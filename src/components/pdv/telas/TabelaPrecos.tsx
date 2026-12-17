"use client";

// PDV › Tabela de preços: consulta, sem internet, das tabelas vigentes que vêm
// no pacote do aparelho, lado a lado com o preço do cadastro. Criar e mudar
// tabela é no ERP (Comercial › Tabelas de Preço).
import { useMemo, useState } from "react";
import SelectMenu from "@/components/shared/SelectMenu";
import { usePersistedState } from "@/lib/use-persisted-state";
import type { PdvDados } from "@/lib/pdv/tipos";
import { cn, formatBRL } from "@/lib/utils";

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const TH = "px-3 py-2 font-semibold";

export default function TabelaPrecos({ dados }: { dados: PdvDados }) {
  const tabelas = useMemo(() => dados.tabelas ?? [], [dados.tabelas]);
  const [escolhida, setEscolhida] = usePersistedState("pdv.tabela.consulta", dados.tabelaPrecoId ?? tabelas[0]?.id ?? "");
  const tabela = tabelas.find((t) => t.id === escolhida) ?? null;
  const [q, setQ] = useState("");
  const [soNaTabela, setSoNaTabela] = useState(false);

  const linhas = useMemo(() => {
    const t = semAcento(q.trim());
    return dados.produtos
      .map((p) => {
        const cadastro = p.precoCadastro ?? p.preco;
        const naTabela = tabela?.precos[p.id] ?? null;
        return { p, cadastro, naTabela, un: p.unidades[0]?.sigla ?? "" };
      })
      .filter((l) => (!soNaTabela || l.naTabela) && (!t || semAcento(`${l.p.codigo} ${l.p.descricao}`).includes(t)))
      .sort((a, b) => a.p.descricao.localeCompare(b.p.descricao, "pt-BR"));
  }, [dados.produtos, tabela, q, soNaTabela]);

  return (
    <div className="space-y-4 p-4 pb-10 sm:p-6">
      <div>
        <h2 className="text-2xl font-bold">Tabela de preços</h2>
        <p className="text-muted-foreground">
          Consulta das tabelas vigentes, salvas neste aparelho. {dados.tabelaPrecoId && tabelas.some((t) => t.id === dados.tabelaPrecoId) ? `O pedido abre na ${tabelas.find((t) => t.id === dados.tabelaPrecoId)!.nome}.` : "O pedido abre no preço do cadastro."} Criar e mudar tabela é no ERP.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SelectMenu value={tabela ? tabela.id : ""} onChange={setEscolhida} className="w-64" title="Tabela"
          options={[...tabelas.map((t) => ({ value: t.id, label: t.id === dados.tabelaPrecoId ? `${t.nome} (padrão)` : t.nome })), { value: "", label: "Só o preço do cadastro" }]} />
        <input type="search" aria-label="Buscar produto" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome ou código do produto"
          className="h-10 w-full max-w-sm rounded-lg border border-border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
        {tabela && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={soNaTabela} onChange={(e) => setSoNaTabela(e.target.checked)} /> Só produtos com preço nesta tabela</label>}
      </div>
      {tabelas.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma tabela vigente nesta empresa. Os pedidos usam o preço do cadastro.</p>}
      {linhas.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum produto encontrado.</p> : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-muted text-xs text-muted-foreground">
                <th scope="col" className={TH}>Código</th>
                <th scope="col" className={TH}>Produto</th>
                <th scope="col" className={TH}>Un</th>
                <th scope="col" className={cn(TH, "text-right")}>Preço do cadastro</th>
                {tabela && <th scope="col" className={cn(TH, "text-right")}>{tabela.nome}</th>}
                {tabela && <th scope="col" className={cn(TH, "text-right")}>Diferença</th>}
                {tabela && <th scope="col" className={cn(TH, "text-right")}>Desc. máx.</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {linhas.map(({ p, cadastro, naTabela, un }) => {
                const dif = naTabela && cadastro > 0 ? ((naTabela.preco - cadastro) / cadastro) * 100 : null;
                return (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">{p.codigo}</td>
                    <td className="px-3 py-1.5">{p.descricao}</td>
                    <td className="px-3 py-1.5 text-muted-foreground">{un}</td>
                    <td className={cn("whitespace-nowrap px-3 py-1.5 text-right tabular-nums", !tabela && "font-semibold")}>{cadastro > 0 ? formatBRL(cadastro) : "–"}</td>
                    {tabela && <td className="whitespace-nowrap px-3 py-1.5 text-right font-semibold tabular-nums">{naTabela ? formatBRL(naTabela.preco) : <span className="font-normal text-muted-foreground">usa o cadastro</span>}</td>}
                    {tabela && <td className={cn("whitespace-nowrap px-3 py-1.5 text-right tabular-nums", dif != null && dif < 0 ? "text-success" : "text-muted-foreground")}>{dif != null && Math.abs(dif) >= 0.05 ? pct(dif) : "–"}</td>}
                    {tabela && <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-muted-foreground">{naTabela?.descontoPct ? `${naTabela.descontoPct.toLocaleString("pt-BR")}%` : "–"}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Salvo neste aparelho em {new Date(dados.atualizadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.</p>
    </div>
  );
}
