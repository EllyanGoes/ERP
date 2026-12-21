"use client";

// PDV › Estoque: saldo no pátio, vendido a entregar e disponível. O gerente aprova
// aqui os inventários do app do estoquista e vê as entradas do dia.
import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import Guardado from "@/components/pdv/Guardado";
import { Entradas, Inventarios, useInventarios } from "@/components/pdv/EstoqueGerente";
import { temChave } from "@/lib/nav-menu";
import { useSession } from "@/lib/session-context";
import { lerPdv } from "@/lib/pdv/leitura";
import { useTabTitle } from "@/lib/tabs-context";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { cn, formatBRL } from "@/lib/utils";

type Produto = { id: string; codigo: string; descricao: string; un: string; preco: number; minimo: number | null; total: number | null; vendido?: number; locais: Record<string, number> };
type Dados = { locais: { id: string; nome: string }[]; produtos: Produto[]; atualizadoEm: string };
const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const qtd = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const disponivel = (p: Produto) => (p.total == null ? null : Math.round((p.total - (p.vendido ?? 0)) * 1000) / 1000);
const baixo = (p: Produto) => { const v = disponivel(p); return v != null && (v <= 0 || (p.minimo != null && v < p.minimo)); };

export default function Estoque({ noPrograma = false }: { noPrograma?: boolean }) {
  useTabTitle("Estoque");
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [guardado, setGuardado] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [soBaixo, setSoBaixo] = useState(false);
  const { user } = useSession();
  const gerente = temChave(user, "pdv.gerente.editar"), gere = gerente || temChave(user, "pdv.expedicao.editar");
  const [aba, setAba] = useState<"saldo" | "inventarios" | "entradas">("saldo");
  const inv = useInventarios();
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
      {!noPrograma && <PageHeader title="Estoque" subtitle="Saldo, vendido a entregar e disponível." breadcrumbs={[{ label: "PDV" }, { label: "Estoque" }]} />}
      <div className={cn("space-y-4", noPrograma ? "p-4 sm:px-6" : "px-8")}>
        {gere && <div role="tablist" aria-label="Estoque" className="flex flex-wrap gap-1">{([["saldo", "Saldo"], ["inventarios", `Inventários${inv.pendentes ? ` (${inv.pendentes} para aprovar)` : ""}`], ["entradas", "Entradas do aplicativo"]] as const).map(([a, r]) => <button key={a} type="button" role="tab" aria-selected={aba === a} onClick={() => setAba(a)} className={cn("min-h-11 rounded-lg px-4 text-sm font-semibold", aba === a ? "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "hover:bg-muted")}>{r}</button>)}</div>}
        {aba === "inventarios" && <Inventarios lista={inv.lista} carregar={inv.carregar} gerente={gerente} />}
        {aba === "entradas" && <Entradas />}
        {aba === "saldo" && <>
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
                  <th scope="col" className="px-4 py-3 text-right font-medium">Vendido a entregar</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Disponível</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Mínimo</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Preço</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lista.map((p) => (
                  <tr key={p.id}>
                    <th scope="row" className="px-4 py-3 text-left font-semibold">{p.descricao}<span className="block font-normal text-muted-foreground">{p.codigo}</span></th>
                    {locais.map((l) => <td key={l.id} className="px-4 py-3 text-right tabular-nums">{p.locais[l.id] != null ? qtd(p.locais[l.id]) : "—"}</td>)}
                    <td className={cn("whitespace-nowrap px-4 py-3 text-right tabular-nums")}>{p.total == null ? <span className="font-normal text-muted-foreground">Sem lançamento</span> : `${qtd(p.total)} ${p.un}`}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{p.vendido ? qtd(p.vendido) : "—"}</td>
                    <td className={cn("whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums", baixo(p) && "text-danger")}>{disponivel(p) == null ? "—" : qtd(disponivel(p)!)}{(disponivel(p) ?? 0) < 0 && <span className="block text-xs font-semibold">Vendido além do saldo</span>}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{p.minimo != null ? qtd(p.minimo) : "—"}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{p.preco > 0 ? formatBRL(p.preco) : <span className="text-muted-foreground">Sem preço</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        </>}
      </div>
    </div>
  );
}
