"use client";

// Gerar OS preventivas em 3 passos:
//  1. Planos — escolhe quais planos entram e o horizonte ("o que vence até");
//  2. Simulação — as OS que seriam criadas (data programada, prazo, motivo) em
//     LISTA ou CALENDÁRIO, com as que ficam de fora e o porquê; dá para tirar
//     OS uma a uma;
//  3. Confirmar — cria só as marcadas, no mesmo horizonte, e mostra os números.
// A simulação é o próprio gerador em modo prévia (nada é gravado até o OK).
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import DatePicker from "@/components/shared/DatePicker";
import { cn } from "@/lib/utils";
import { CalendarDays, Check, ChevronLeft, ChevronRight, List, Loader2, Search } from "lucide-react";
import { api, fmtData } from "./comum";

type Plano = {
  id: string; codigo: string; nome: string; ativo: boolean; rota?: string | null;
  tipo: { sigla: string; nome: string } | null;
  ativos: { id: string; ativo: boolean; proximoVencimento: string | null; ativoRef: { tag: string; nome: string; ativo: boolean }; osAberta: { numero: string } | null }[];
};
type Item = {
  planoAtivoId: string; plano: string; planoCodigo: string; ativo: string; gatilho: string; vencimento: string | null;
  medida: { alvo: number; atual: number; unidade: string } | null; atrasada: boolean; motivo: string; checklist: number; kit: number;
  rota: string | null; bloqueio: string | null; osAberta: { id: string; numero: string } | null; programadaPara: string; prazo: string;
};
type Passo = "planos" | "simulacao" | "resultado";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const somaDias = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const HORIZONTES = [
  { dias: 0, label: "Vencendo agora" }, { dias: 7, label: "7 dias" }, { dias: 15, label: "15 dias" }, { dias: 30, label: "30 dias" }, { dias: 60, label: "60 dias" },
];
const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export default function GerarPreventivasDialog({ open, onOpenChange, onGeradas, onAbrirOS }: {
  open: boolean; onOpenChange: (v: boolean) => void; onGeradas: () => void; onAbrirOS?: (id: string) => void;
}) {
  const [passo, setPasso] = useState<Passo>("planos");
  const [planos, setPlanos] = useState<Plano[] | null>(null);
  const [selPlanos, setSelPlanos] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState("");
  const [ate, setAte] = useState(iso(new Date()));
  const [itens, setItens] = useState<Item[] | null>(null);
  const [selItens, setSelItens] = useState<Set<string>>(new Set());
  const [visao, setVisao] = useState<"lista" | "calendario">("lista");
  const [mes, setMes] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const [geradas, setGeradas] = useState<{ numero: string; plano: string; ativo: string }[]>([]);

  // Abriu: volta ao passo 1 e carrega os planos ativos (todos marcados).
  useEffect(() => {
    if (!open) return;
    setPasso("planos"); setItens(null); setErro(""); setGeradas([]); setBusca(""); setAte(iso(new Date()));
    fetch("/api/pcm/planos-cadastro").then((r) => r.json()).then((j) => {
      const ativos: Plano[] = (j.data ?? []).filter((p: Plano) => p.ativo && p.ativos.some((a) => a.ativo && a.ativoRef.ativo));
      setPlanos(ativos); setSelPlanos(new Set(ativos.map((p) => p.id)));
    }).catch(() => setErro("Não foi possível carregar os planos."));
  }, [open]);

  const planosVisiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (planos ?? []).filter((p) => !q || `${p.codigo} ${p.nome} ${p.ativos.map((a) => `${a.ativoRef.tag} ${a.ativoRef.nome}`).join(" ")}`.toLowerCase().includes(q));
  }, [planos, busca]);

  async function simular() {
    setCarregando(true); setErro("");
    const qs = new URLSearchParams({ ate, planos: Array.from(selPlanos).join(",") });
    const r = await api<Item[]>(`/api/pcm/preventivas?${qs}`, "GET");
    setCarregando(false);
    if (!r.ok) { setErro(r.error!); return; }
    const lista = r.data!.sort((a, b) => a.programadaPara.localeCompare(b.programadaPara));
    setItens(lista);
    setSelItens(new Set(lista.filter((i) => !i.bloqueio).map((i) => i.planoAtivoId)));
    const primeira = lista.find((i) => !i.bloqueio) ?? lista[0];
    if (primeira) { const d = new Date(primeira.programadaPara); setMes(new Date(d.getFullYear(), d.getMonth(), 1)); }
    setPasso("simulacao");
  }

  async function criar() {
    setCarregando(true); setErro("");
    const r = await api<{ geradas: { numero: string; plano: string; ativo: string }[] }>("/api/pcm/preventivas", "POST", { planoAtivoIds: Array.from(selItens), ate });
    setCarregando(false);
    if (!r.ok) { setErro(r.error!); return; }
    setGeradas(r.data!.geradas);
    setPasso("resultado");
    onGeradas();
  }

  const [buscaSim, setBuscaSim] = useState("");
  const casaBusca = (i: Item) => { const q = buscaSim.trim().toLowerCase(); return !q || `${i.ativo} ${i.planoCodigo} ${i.plano} ${i.motivo}`.toLowerCase().includes(q); };
  const itensVisiveis = (itens ?? []).filter(casaBusca);
  const geraveis = (itens ?? []).filter((i) => !i.bloqueio);
  const fora = (itens ?? []).filter((i) => i.bloqueio);
  const toggleItem = (id: string, on: boolean) => { const n = new Set(selItens); if (on) n.add(id); else n.delete(id); setSelItens(n); };

  // Calendário do mês: OS marcadas pelo dia programado.
  const diasDoMes = useMemo(() => {
    const ini = new Date(mes); const inicioGrade = new Date(ini); inicioGrade.setDate(1 - ini.getDay());
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(inicioGrade); d.setDate(inicioGrade.getDate() + i); return d; });
  }, [mes]);
  const porDia = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const i of geraveis.filter(casaBusca)) { const k = iso(new Date(i.programadaPara)); m.set(k, [...(m.get(k) ?? []), i]); }
    return m;
  }, [geraveis, buscaSim]); // eslint-disable-line react-hooks/exhaustive-deps

  const titulo = passo === "planos" ? "Gerar OS preventivas — 1. Planos" : passo === "simulacao" ? "Gerar OS preventivas — 2. Simulação" : "OS geradas";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[min(96vw,1400px)] w-[96vw] h-[90vh] max-h-[90vh] flex flex-col gap-4 p-6">
        <DialogHeader><DialogTitle>{titulo}</DialogTitle></DialogHeader>

        {passo === "planos" && (
          <div className="flex-1 min-h-0 flex flex-col gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <p className="text-xs text-muted-foreground mb-1">Gerar o que vence até</p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {HORIZONTES.map((h) => (
                    <button key={h.dias} type="button" onClick={() => setAte(somaDias(h.dias))}
                      className={cn("text-xs px-2.5 py-1 rounded-full border", ate === somaDias(h.dias) ? "border-info bg-info/10 text-info" : "border-border text-muted-foreground hover:bg-muted")}>{h.label}</button>
                  ))}
                  <div className="w-40"><DatePicker value={ate} onChange={(v) => v && setAte(v)} /></div>
                </div>
              </div>
              <div className="relative flex-1 min-w-[18rem] max-w-xl ml-auto">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar plano ou ativo…" className="h-9 w-full pl-8 pr-2 text-sm border border-border rounded-lg bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-info/50" />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">A antecedência de cada plano continua valendo: “vencendo agora” traz o que já entrou na janela do plano; um horizonte maior antecipa as OS dos próximos dias.</p>
            {!planos ? <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div> : (
              <div className="flex-1 min-h-0 overflow-y-auto border border-border rounded-lg">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-xs text-muted-foreground sticky top-0"><tr>
                    <th className="w-8 px-3 py-1.5 text-left"><input type="checkbox" className="rounded" checked={planosVisiveis.length > 0 && planosVisiveis.every((p) => selPlanos.has(p.id))}
                      onChange={(e) => { const n = new Set(selPlanos); planosVisiveis.forEach((p) => (e.target.checked ? n.add(p.id) : n.delete(p.id))); setSelPlanos(n); }} /></th>
                    <th className="text-left py-2 px-3">Plano</th><th className="text-left py-2 px-3 w-20">Tipo</th><th className="text-left py-2 px-3">Ativos</th><th className="text-left py-2 px-3 w-40">Próximo vencimento</th>
                  </tr></thead>
                  <tbody>{planosVisiveis.map((p) => {
                    const aps = p.ativos.filter((a) => a.ativo && a.ativoRef.ativo);
                    const prox = aps.map((a) => a.proximoVencimento).filter((x): x is string => !!x).sort()[0];
                    const abertas = aps.filter((a) => a.osAberta).length;
                    return (
                      <tr key={p.id} className="border-t border-border/60 cursor-pointer hover:bg-muted/40" onClick={() => { const n = new Set(selPlanos); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); setSelPlanos(n); }}>
                        <td className="px-3 py-1.5"><input type="checkbox" className="rounded" checked={selPlanos.has(p.id)} readOnly /></td>
                        <td className="py-1.5 px-3"><span className="font-mono text-xs text-muted-foreground mr-1.5">{p.codigo}</span><span className="text-foreground">{p.nome}</span>{p.rota && <span className="ml-1.5 text-[11px] text-info">rota {p.rota}</span>}</td>
                        <td className="py-1.5 px-3 text-xs text-muted-foreground">{p.tipo?.sigla ?? "—"}</td>
                        <td className="py-1.5 px-3 text-xs text-muted-foreground" title={aps.map((a) => `${a.ativoRef.tag} ${a.ativoRef.nome}`).join("\n")}>{aps.length === 1 ? `${aps[0].ativoRef.tag} ${aps[0].ativoRef.nome}` : `${aps.length} ativos`}{abertas > 0 && <span className="text-warning"> · {abertas} com OS aberta</span>}</td>
                        <td className={cn("py-1.5 px-3 text-xs whitespace-nowrap", prox && prox.slice(0, 10) < iso(new Date()) ? "text-danger" : "text-muted-foreground")}>{prox ? fmtData(prox) : "—"}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {passo === "simulacao" && itens && (
          <div className="flex-1 min-h-0 flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm flex-1">
                <b className="text-foreground">{selItens.size}</b> de {geraveis.length} OS a criar
                <span className="text-muted-foreground"> · até {fmtData(ate)}{fora.length ? ` · ${fora.length} fora (já têm OS)` : ""}</span>
              </p>
              <div className="relative w-72">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input value={buscaSim} onChange={(e) => setBuscaSim(e.target.value)} placeholder="Buscar ativo ou plano…" className="h-9 w-full pl-8 pr-2 text-sm border border-border rounded-lg bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-info/50" />
              </div>
              <div className="flex rounded-lg border border-border overflow-hidden text-sm">
                <button onClick={() => setVisao("lista")} className={cn("px-3 py-1.5 inline-flex items-center gap-1.5", visao === "lista" ? "bg-info/10 text-info font-medium" : "text-muted-foreground hover:bg-muted")}><List className="w-4 h-4" /> Lista</button>
                <button onClick={() => setVisao("calendario")} className={cn("px-3 py-1.5 inline-flex items-center gap-1.5", visao === "calendario" ? "bg-info/10 text-info font-medium" : "text-muted-foreground hover:bg-muted")}><CalendarDays className="w-4 h-4" /> Calendário</button>
              </div>
            </div>
            {itens.length === 0 ? <p className="text-sm text-muted-foreground py-8 text-center">Nenhuma preventiva vencendo até {fmtData(ate)} nos planos escolhidos. Aumente o horizonte ou inclua outros planos.</p>
            : visao === "lista" ? (
              <div className="flex-1 min-h-0 overflow-y-auto border border-border rounded-lg">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-xs text-muted-foreground sticky top-0"><tr>
                    <th className="w-8 px-3 py-1.5 text-left"><input type="checkbox" className="rounded" checked={geraveis.length > 0 && geraveis.every((i) => selItens.has(i.planoAtivoId))} onChange={(e) => setSelItens(e.target.checked ? new Set(geraveis.map((i) => i.planoAtivoId)) : new Set())} /></th>
                    <th className="text-left py-2 w-28">Programada</th><th className="text-left py-2 px-3">Ativo</th><th className="text-left py-2 px-3">Plano</th><th className="text-left py-2 px-3 w-56">Motivo</th><th className="text-left py-2 px-3">Inclui</th>
                  </tr></thead>
                  <tbody>{itensVisiveis.map((i) => (
                    <tr key={i.planoAtivoId} className={cn("border-t border-border/60 align-top", i.bloqueio && "opacity-50")}>
                      <td className="px-3 py-1.5"><input type="checkbox" className="rounded" disabled={!!i.bloqueio} checked={selItens.has(i.planoAtivoId)} onChange={(e) => toggleItem(i.planoAtivoId, e.target.checked)} /></td>
                      <td className="py-1.5 text-xs whitespace-nowrap">{fmtData(i.programadaPara)}<span className="block text-muted-foreground">prazo {fmtData(i.prazo)}</span></td>
                      <td className="py-1.5 px-3">{i.ativo}</td>
                      <td className="py-1.5 px-3 text-xs"><span className="text-muted-foreground">{i.planoCodigo}</span> {i.plano}{i.rota && <span className="block text-info">rota {i.rota}</span>}</td>
                      <td className={cn("py-1.5 px-3 text-xs", i.atrasada ? "text-danger font-medium" : "text-muted-foreground")}>{i.motivo}</td>
                      <td className="py-1.5 px-3 text-xs text-muted-foreground">
                        {i.bloqueio ? <>{i.bloqueio}{i.osAberta && <> — {onAbrirOS ? <button type="button" onClick={() => { onOpenChange(false); onAbrirOS(i.osAberta!.id); }} className="text-info hover:underline">{i.osAberta.numero}</button> : i.osAberta.numero}</>}</>
                          : `${i.checklist} itens de checklist${i.kit ? ` · kit ${i.kit}` : ""}`}
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto">
                <div className="flex items-center justify-between mb-2">
                  <button onClick={() => setMes(new Date(mes.getFullYear(), mes.getMonth() - 1, 1))} className="p-1 rounded hover:bg-muted"><ChevronLeft className="w-4 h-4" /></button>
                  <span className="text-sm font-semibold capitalize">{mes.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</span>
                  <button onClick={() => setMes(new Date(mes.getFullYear(), mes.getMonth() + 1, 1))} className="p-1 rounded hover:bg-muted"><ChevronRight className="w-4 h-4" /></button>
                </div>
                <div className="grid grid-cols-7 border-l border-t border-border text-xs">
                  {DIAS_SEMANA.map((d) => <div key={d} className="border-r border-b border-border bg-muted px-1.5 py-1 font-medium text-muted-foreground">{d}</div>)}
                  {diasDoMes.map((d) => {
                    const k = iso(d); const lista = porDia.get(k) ?? []; const doMes = d.getMonth() === mes.getMonth(); const hoje = k === iso(new Date());
                    return (
                      <div key={k} className={cn("border-r border-b border-border min-h-[7rem] p-1 space-y-0.5", !doMes && "bg-muted/30")}>
                        <div className={cn("text-[11px] text-right", hoje ? "text-info font-bold" : doMes ? "text-muted-foreground" : "text-muted-foreground/40")}>{d.getDate()}</div>
                        {lista.map((i) => (
                          <button key={i.planoAtivoId} type="button" onClick={() => toggleItem(i.planoAtivoId, !selItens.has(i.planoAtivoId))} title={`${i.planoCodigo} ${i.plano}\n${i.ativo}\n${i.motivo}`}
                            className={cn("w-full text-left truncate rounded px-1 py-0.5 border text-[11px]", selItens.has(i.planoAtivoId) ? (i.atrasada ? "bg-danger/10 border-danger/30 text-danger" : "bg-info/10 border-info/30 text-info") : "border-border text-muted-foreground line-through")}>
                            {i.ativo}
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-muted-foreground">Clique numa OS para tirar/colocar da criação. Vermelho = atrasada.</p>
              </div>
            )}
          </div>
        )}

        {passo === "resultado" && (
          <div className="flex-1 min-h-0 overflow-y-auto">
            {geradas.length === 0 ? <p className="text-sm text-muted-foreground py-6">Nenhuma OS foi criada (as escolhidas já tinham OS ou deixaram de vencer).</p> : (
              <>
                <p className="text-sm text-foreground mb-2 inline-flex items-center gap-1.5"><Check className="w-4 h-4 text-success" /> {geradas.length} OS criada(s).</p>
                <ul className="divide-y divide-border border border-border rounded-lg">
                  {geradas.map((g) => <li key={g.numero} className="px-3 py-1.5 text-sm flex gap-3"><span className="font-mono font-semibold text-info">{g.numero}</span><span className="flex-1">{g.ativo}</span><span className="text-xs text-muted-foreground">{g.plano}</span></li>)}
                </ul>
              </>
            )}
          </div>
        )}

        {erro && <p className="text-sm text-danger">{erro}</p>}
        <DialogFooter>
          {passo === "planos" && <>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button onClick={simular} disabled={carregando || selPlanos.size === 0}>{carregando ? "Simulando…" : `Simular ${selPlanos.size} plano(s)`}</Button>
          </>}
          {passo === "simulacao" && <>
            <Button variant="outline" onClick={() => setPasso("planos")}>Voltar</Button>
            <Button onClick={criar} disabled={carregando || selItens.size === 0}>{carregando ? "Criando…" : `OK, criar ${selItens.size} OS`}</Button>
          </>}
          {passo === "resultado" && <Button onClick={() => onOpenChange(false)}>Concluir</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
