"use client";

// PDV › Tabela de preços: matriz, sem internet. Uma linha por produto e uma
// coluna por tabela vigente (mais o preço do cadastro), com a data da última
// atualização de cada tabela. Criar e mudar tabela é no ERP.
import { useMemo, useState } from "react";
import type { PdvDados } from "@/lib/pdv/tipos";
import { cn, formatBRL } from "@/lib/utils";

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const dia = (iso?: string) => iso ? new Date(iso).toLocaleDateString("pt-BR") : "";
const TH = "px-3 py-2 font-semibold";

export default function TabelaPrecos({ dados }: { dados: PdvDados }) {
  const tabelas = useMemo(() => dados.tabelas ?? [], [dados.tabelas]);
  const [q, setQ] = useState("");

  const linhas = useMemo(() => {
    const t = semAcento(q.trim());
    return dados.produtos
      .filter((p) => !t || semAcento(`${p.codigo} ${p.descricao}`).includes(t))
      .sort((a, b) => a.descricao.localeCompare(b.descricao, "pt-BR"));
  }, [dados.produtos, q]);

  return (
    <div className="space-y-4 p-4 pb-10 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-2xl font-bold">Tabela de preços</h2>
        <input type="search" aria-label="Buscar produto" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome ou código do produto"
          className="h-10 w-full max-w-sm rounded-lg border border-border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
      </div>
      {linhas.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum produto encontrado.</p> : (
        <div className="max-h-[calc(100vh-14rem)] overflow-auto rounded-xl border border-border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-border bg-muted text-xs text-muted-foreground">
                <th scope="col" className={TH}>Código</th>
                <th scope="col" className={TH}>Produto</th>
                <th scope="col" className={TH}>Un</th>
                <th scope="col" className={cn(TH, "text-right")}>Cadastro</th>
                {tabelas.map((tb) => (
                  <th key={tb.id} scope="col" className={cn(TH, "whitespace-nowrap text-right")}>
                    {tb.nome}
                    {tb.atualizadaEm && <span className="block font-normal">atualizada em {dia(tb.atualizadaEm)}</span>}
                  </th>
                ))}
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
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{cadastro > 0 ? formatBRL(cadastro) : "–"}</td>
                    {tabelas.map((tb) => {
                      const v = tb.precos[p.id]?.preco;
                      return <td key={tb.id} className="whitespace-nowrap px-3 py-1.5 text-right font-semibold tabular-nums">{v ? formatBRL(v) : <span className="font-normal text-muted-foreground">–</span>}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Preços salvos neste aparelho em {new Date(dados.atualizadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}. Sem preço na tabela (–), o pedido usa o do cadastro.</p>
    </div>
  );
}
