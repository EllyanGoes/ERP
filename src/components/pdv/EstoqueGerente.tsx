"use client";

// PDV › Estoque: inventários do app para aprovar e entradas lançadas no dia.
import { useCallback, useEffect, useState } from "react";
import DatePicker from "@/components/shared/DatePicker";
import { diaSP } from "@/lib/pdv/calculo";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { cn, parseDecimal } from "@/lib/utils";
import type { FotoPdv } from "@/lib/pdv/tipos-expedicao";
import { Fotos } from "./DetalhePedidoErp";
import Popup from "./Popup";
import { pedir, Pilula } from "./Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const TH = "px-4 py-2 font-semibold";
export type Inventario = { id: string; numero: string; status: string; local: string; em: string; quem: string | null; decididoPor: string | null; obs?: string | null; fotos?: FotoPdv[]; itens: { id: string; descricao: string; un: string; sistema: number; contado: number; diferenca: number }[] };

export function useInventarios() {
  const [lista, setLista] = useState<Inventario[] | null>(null);
  const carregar = useCallback(async () => { const r = await pedir<Inventario[]>("/api/pdv/app/inventario"); if (r.ok) setLista(r.data); }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  usePollingVisivel(carregar, 60_000, true, false);
  return { lista, carregar, pendentes: (lista ?? []).filter((i) => i.status === "EM_ANDAMENTO").length };
}

export function Inventarios({ lista, carregar, gerente }: { lista: Inventario[] | null; carregar: () => Promise<void>; gerente: boolean }) {
  const [ver, setVer] = useState<Inventario | null>(null);
  const [indo, setIndo] = useState(false);
  const [msg, setMsg] = useState("");
  async function decidir(aprovar: boolean) { if (!ver) return; setIndo(true); const r = await pedir(`/api/pdv/app/inventario/${ver.id}`, { aprovar }); setIndo(false); setMsg(r.ok ? `${ver.numero} ${aprovar ? "aprovado: o saldo foi ajustado" : "recusado: o saldo não mudou"}.` : r.erro); setVer(null); await carregar(); }
  if (!lista) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  return (
    <div className="space-y-3">
      {msg && <p role="status" className="rounded-lg bg-muted px-4 py-3 text-sm">{msg}</p>}
      {lista.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma contagem feita pelo aplicativo.</p> : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[700px] text-left text-sm"><thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Inventário</th><th className={TH}>Local</th><th className={TH}>Contado por</th><th className={cn(TH, "text-right")}>Produtos</th><th className={cn(TH, "text-right")}>Com diferença</th><th className={TH}>Situação</th><th /></tr></thead>
          <tbody className="divide-y divide-border">{lista.map((i) => <tr key={i.id}><td className="px-4 py-2 font-semibold">{i.numero}<span className="block text-xs font-normal text-muted-foreground">{hora(i.em)}</span></td><td className="px-4 py-2">{i.local}</td><td className="px-4 py-2">{i.quem}</td><td className="px-4 py-2 text-right tabular-nums">{i.itens.length}</td><td className="px-4 py-2 text-right tabular-nums">{i.itens.filter((x) => x.diferenca !== 0).length}</td><td className="px-4 py-2"><Pilula cor={i.status === "EM_ANDAMENTO" ? "amarelo" : i.status === "CONCLUIDO" ? "verde" : "cinza"}>{i.status === "EM_ANDAMENTO" ? "Para aprovar" : i.status === "CONCLUIDO" ? "Aprovado" : "Recusado"}</Pilula>{i.decididoPor && <span className="block text-xs text-muted-foreground">{i.decididoPor}</span>}</td><td className="px-4 py-1.5 text-right"><button type="button" className={cn(SECUNDARIO, "min-h-10")} onClick={() => { setMsg(""); setVer(i); }}>Ver</button></td></tr>)}</tbody></table></div>)}
      {ver && <Popup titulo={`Inventário ${ver.numero}`} descricao={`${ver.local} · contado por ${ver.quem} em ${hora(ver.em)}`} fechar={() => setVer(null)} largura="max-w-2xl">
        <div className="max-h-[55vh] overflow-y-auto rounded-xl border border-border"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Produto</th><th className={cn(TH, "text-right")}>No sistema</th><th className={cn(TH, "text-right")}>Contado</th><th className={cn(TH, "text-right")}>Diferença</th></tr></thead>
          <tbody className="divide-y divide-border">{ver.itens.slice().sort((a, b) => Math.abs(b.diferenca) - Math.abs(a.diferenca)).map((x) => <tr key={x.id}><td className="px-4 py-2 font-semibold">{x.descricao}</td><td className="px-4 py-2 text-right tabular-nums">{num(x.sistema)} {x.un}</td><td className="px-4 py-2 text-right tabular-nums">{num(x.contado)} {x.un}</td><td className="px-4 py-2 text-right">{x.diferenca === 0 ? <Pilula cor="verde">Bateu</Pilula> : <Pilula cor="amarelo">{x.diferenca > 0 ? "+" : ""}{num(x.diferenca)}</Pilula>}</td></tr>)}</tbody></table></div>
        {!!ver.fotos?.length && <div className="mt-3"><Fotos fotos={ver.fotos} /></div>}
        {ver.obs && <p className="mt-3 text-sm">{ver.obs}</p>}
        <p className="mt-3 text-sm text-muted-foreground">Aprovar muda o saldo só pela diferença. O que entrou ou saiu depois da contagem continua valendo.</p>
        <div className="mt-4 flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={() => setVer(null)}>Fechar</button>{gerente && ver.status === "EM_ANDAMENTO" && <><button type="button" disabled={indo} className={SECUNDARIO} onClick={() => void decidir(false)}>Recusar</button><button type="button" disabled={indo} className={PRIMARIO} onClick={() => void decidir(true)}>Aprovar e ajustar</button></>}</div>
      </Popup>}
    </div>
  );
}

type Entrada = { id: string; em: string; quem: string; item: string; un: string; local: string; origem: string; quantidade: number; original: number | null; podeCorrigir: boolean };
export function Entradas() {
  const [dia, setDia] = useState(() => diaSP(new Date()));
  const [lista, setLista] = useState<Entrada[] | null>(null);
  const [sel, setSel] = useState<Entrada | null>(null);
  const [f, setF] = useState({ q: "", motivo: "", chave: "" });
  const [erro, setErro] = useState("");
  const carregar = useCallback(async () => { const r = await pedir<Entrada[]>(`/api/pdv/app/entradas?dia=${dia}`); if (r.ok) setLista(r.data); else setErro(r.erro); }, [dia]);
  useEffect(() => { void carregar(); }, [carregar]);
  async function salvar() { setErro(""); const r = await pedir("/api/pdv/app/entradas", { id: sel!.id, quantidade: parseDecimal(f.q) || 0, motivo: f.motivo, chave: f.chave }, "PATCH"); if (r.ok) { setSel(null); void carregar(); } else setErro(r.erro); }
  return (
    <div className="space-y-3">
      <DatePicker value={dia} onChange={(v) => v && setDia(v)} allowClear={false} className="w-44" />
      {erro && !sel && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {lista?.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma entrada pelo aplicativo neste dia.</p> : lista && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[700px] text-left text-sm"><thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Hora</th><th className={TH}>Produto</th><th className={TH}>Origem</th><th className={TH}>Local</th><th className={TH}>Quem</th><th className={cn(TH, "text-right")}>Quantidade</th><th /></tr></thead>
          <tbody className="divide-y divide-border">{lista.map((e) => <tr key={e.id}><td className="px-4 py-2 tabular-nums">{hora(e.em).slice(-5)}</td><td className="px-4 py-2 font-semibold">{e.item}</td><td className="px-4 py-2">{e.origem === "PRODUCAO" ? "Produção" : "Fornecedor"}</td><td className="px-4 py-2">{e.local}</td><td className="px-4 py-2">{e.quem}</td><td className="px-4 py-2 text-right font-semibold tabular-nums">{num(e.quantidade)} {e.un}{e.original != null && <span className="block text-xs font-normal text-muted-foreground">era {num(e.original)}</span>}</td><td className="px-4 py-1.5 text-right">{e.podeCorrigir && e.quantidade > 0 && <button type="button" className={cn(SECUNDARIO, "min-h-9")} onClick={() => { setErro(""); setF({ q: String(e.quantidade).replace(".", ","), motivo: "", chave: crypto.randomUUID() }); setSel(e); }}>Corrigir</button>}</td></tr>)}</tbody></table></div>)}
      {sel && <Popup titulo="Corrigir entrada" descricao={`${sel.item}, ${sel.local}. Lançado: ${num(sel.quantidade)} ${sel.un}.`} fechar={() => setSel(null)}>
        <div className="space-y-4"><label className="block space-y-1 text-sm font-semibold">Quantidade certa<input autoFocus inputMode="decimal" value={f.q} onFocus={(e) => e.target.select()} onChange={(e) => setF({ ...f, q: e.target.value.replace(/[^0-9.,]/g, "") })} className={cn(CAMPO, "h-12 text-right text-lg")} /><span className="block font-normal text-muted-foreground">Zero apaga a entrada.</span></label>
          <label className="block space-y-1 text-sm font-semibold">Motivo *<input value={f.motivo} maxLength={200} onChange={(e) => setF({ ...f, motivo: e.target.value })} className={cn(CAMPO, "h-11 font-normal")} /></label>
          {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
          <div className="flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={() => setSel(null)}>Cancelar</button><button type="button" disabled={f.motivo.trim().length < 3 || f.q.trim() === ""} className={PRIMARIO} onClick={() => void salvar()}>Salvar</button></div></div></Popup>}
    </div>
  );
}
