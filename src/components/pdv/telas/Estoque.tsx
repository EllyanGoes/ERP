"use client";

// PDV › Estoque: só consulta. Entradas, ajustes e inventário são do ERP.
import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import Guardado from "@/components/pdv/Guardado";
import { lerPdv } from "@/lib/pdv/leitura";
import { useTabTitle } from "@/lib/tabs-context";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { cn, formatBRL } from "@/lib/utils";

type Produto = { id: string; codigo: string; descricao: string; un: string; preco: number; minimo: number | null; total: number | null; locais: Record<string, number> };
type Dados = { locais: { id: string; nome: string }[]; produtos: Produto[]; atualizadoEm: string };
const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const qtd = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const baixo = (p: Produto) => p.total != null && (p.total <= 0 || (p.minimo != null && p.total < p.minimo));

export default function Estoque() {
  useTabTitle("Estoque");
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [guardado, setGuardado] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [soBaixo, setSoBaixo] = useState(false);
  const carregar = useCallback(async () => {
    const r = await lerPdv<Dados>("/api/pdv/estoque");
    if (r.ok) { setD(r.data); setGuardado(r.guardado); setErro(""); } else setErro(r.erro);
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  usePollingVisivel(carregar, 60_000, true, false);
  const lista = useMemo(() => (d?.produtos ?? []).filter((p) => semAcento(`${p.descricao} ${p.codigo}`).includes(semAcento(q.trim())) && (!soBaixo || baixo(p))), [d, q, soBaixo]);
  const locais = d && d.locais.length > 1 ? d.locais : [];

  return (
    <div className="pb-10">
      <PageHeader title="Estoque" subtitle="Consulta de saldo e preço. Entradas e ajustes são feitos pelo escritório, no ERP." breadcrumbs={[{ label: "PDV" }, { label: "Estoque" }]} />
      <div className="space-y-4 px-8">
        {erro && <p role="alert" className="rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
        <Guardado quando={guardado} />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <input type="search" aria-label="Buscar produto" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome ou código do produto"
            className="h-11 w-full max-w-md rounded-lg border border-border bg-card px-3 focus:outline-none focus:ring-2 focus:ring-ring" />
          <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={soBaixo} onChange={(e) => setSoBaixo(e.target.checked)} /> Só zerado ou abaixo do mínimo</label>
        </div>
        {!d && !erro && <p className="text-muted-foreground">Carregando…</p>}
        {d && lista.length === 0 && <p className="py-8 text-muted-foreground">Nenhum produto encontrado.</p>}
        {lista.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground">
                  <th scope="col" className="px-4 py-3 font-medium">Produto</th>
                  {locais.map((l) => <th key={l.id} scope="col" className="px-4 py-3 text-right font-medium">{l.nome}</th>)}
                  <th scope="col" className="px-4 py-3 text-right font-medium">Saldo</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Mínimo</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Preço</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lista.map((p) => (
                  <tr key={p.id}>
                    <th scope="row" className="px-4 py-3 text-left font-semibold">{p.descricao}<span className="block font-normal text-muted-foreground">{p.codigo}</span></th>
                    {locais.map((l) => <td key={l.id} className="px-4 py-3 text-right tabular-nums">{p.locais[l.id] != null ? qtd(p.locais[l.id]) : "—"}</td>)}
                    <td className={cn("whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums", baixo(p) && "text-danger")}>{p.total == null ? <span className="font-normal text-muted-foreground">Sem lançamento</span> : `${qtd(p.total)} ${p.un}`}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{p.minimo != null ? qtd(p.minimo) : "—"}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{p.preco > 0 ? formatBRL(p.preco) : <span className="text-muted-foreground">Sem preço</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
