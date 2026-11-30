"use client";

// Gerar OS preventivas em 3 passos:
//  1. Planos — escolhe quais planos entram e o horizonte ("o que vence até");
//  2. Simulação — TODAS as ocorrências até o horizonte (uma OS por data; rota =
//     uma OS por rota × data), cada uma com o CÓDIGO que vai receber, em LISTA
//     ou CALENDÁRIO; as que já têm OS aparecem como "já criada" e não entram;
//  3. Confirmar — cria só as marcadas com exatamente esses códigos (se outra OS
//     foi criada no meio tempo, o servidor recusa e pede nova simulação).
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import DatePicker from "@/components/shared/DatePicker";
import { cn } from "@/lib/utils";
import { CalendarDays, Check, ChevronLeft, ChevronRight, List, Loader2, Search } from "lucide-react";
import { api, fmtData, useManutLookups } from "./comum";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";

type Plano = {
  id: string; codigo: string; nome: string; ativo: boolean; rota?: string | null;
  tipo: { sigla: string; nome: string } | null;
  ativos: { id: string; ativo: boolean; proximoVencimento: string | null; ativoRef: { tag: string; nome: string; ativo: boolean }; osAberta: { numero: string } | null }[];
};
type Item = {
  chave: string; ref: string; planoAtivoIds: string[]; ativo: string; plano: string; planoCodigo: string; rota: string | null;
  programadaPara: string; prazo: string; atrasada: boolean; motivo: string; checklist: number; kit: number; revisao: string | null;
  situacao: "NOVA" | "JA_CRIADA"; osExistente: { id: string; numero: string } | null;
};
type Simulacao = { ate: string; proximoNumero: number; itens: Item[]; avisos: { planoAtivoId: string; ativo: string; plano: string; aviso: string }[] };
const fmtNumOS = (n: number) => `OS-${String(n).padStart(4, "0")}`;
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
  const lk = useManutLookups();
  // Executante principal: um para todas (vazio = automático do plano) e troca por OS.
  const [executante, setExecutante] = useState("");
  const [executantePorOS, setExecutantePorOS] = useState<Record<string, string>>({});
  const [planos, setPlanos] = useState<Plano[] | null>(null);
  const [selPlanos, setSelPlanos] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState("");
  const [ate, setAte] = useState(iso(new Date()));
  const [sim, setSim] = useState<Simulacao | null>(null);
  const itens = sim?.itens ?? null;
  const [selItens, setSelItens] = useState<Set<string>>(new Set());
  const [visao, setVisao] = useState<"lista" | "calendario">("lista");
  const [mes, setMes] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const [geradas, setGeradas] = useState<{ numero: string; plano: string; ativo: string; data?: string }[]>([]);

  // Abriu: volta ao passo 1 e carrega os planos ativos (todos marcados).
  useEffect(() => {
    if (!open) return;
    setPasso("planos"); setSim(null); setExecutante(""); setExecutantePorOS({}); setErro(""); setGeradas([]); setBusca(""); setAte(iso(new Date()));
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
    const r = await api<Simulacao>(`/api/pcm/preventivas?${qs}`, "GET");
    setCarregando(false);
    if (!r.ok) { setErro(r.error!); return; }
    setSim(r.data!);
    setSelItens(new Set(r.data!.itens.filter((i) => i.situacao === "NOVA").map((i) => i.chave)));
    const primeira = r.data!.itens.find((i) => i.situacao === "NOVA") ?? r.data!.itens[0];
    if (primeira) { const d = new Date(primeira.programadaPara); setMes(new Date(d.getFullYear(), d.getMonth(), 1)); }
    setPasso("simulacao");
  }

  async function criar() {
    if (!sim) return;
    setCarregando(true); setErro("");
    const payload = sim.itens.filter((i) => codigos.has(i.chave)).map((i) => ({ chave: i.chave, numero: codigos.get(i.chave)!, responsavelId: executantePorOS[i.chave] || executante || null }));
    const r = await api<{ geradas: { numero: string; plano: string; ativo: string; data?: string }[] }>("/api/pcm/preventivas", "POST", { ate, planoIds: Array.from(selPlanos), itens: payload });
    setCarregando(false);
    if (!r.ok) { setErro(r.error!); return; }
    setGeradas(r.data!.geradas);
    setPasso("resultado");
    onGeradas();
  }

  const [buscaSim, setBuscaSim] = useState("");
  const casaBusca = (i: Item) => { const q = buscaSim.trim().toLowerCase(); return !q || `${i.ativo} ${i.planoCodigo} ${i.plano} ${i.motivo}`.toLowerCase().includes(q); };
  const itensVisiveis = (itens ?? []).filter(casaBusca);
  const geraveis = (itens ?? []).filter((i) => i.situacao === "NOVA");
  const fora = (itens ?? []).filter((i) => i.situacao === "JA_CRIADA");
  // Código de cada OS a criar: sequência a partir do próximo número, na ordem da
  // simulação (data), só entre as marcadas — é o número que ela vai receber.
  const codigos = useMemo(() => {
    const m = new Map<string, string>();
    let n = sim?.proximoNumero ?? 1;
    for (const i of sim?.itens ?? []) if (i.situacao === "NOVA" && selItens.has(i.chave)) m.set(i.chave, fmtNumOS(n++));
    return m;
  }, [sim, selItens]);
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
                <span className="text-muted-foreground"> · até {fmtData(ate)}</span>
                {codigos.size > 0 && <span className="text-muted-foreground"> · códigos {Array.from(codigos.values())[0]} a {Array.from(codigos.values())[codigos.size - 1]}</span>}
                {fora.length > 0 && <span className="block text-xs text-warning">{fora.length} ocorrência(s) deste período já têm OS — ficam de fora para não duplicar.</span>}
              </p>
              <div className="w-64" title="Executante principal de todas as OS desta geração (dá para trocar por OS na lista)">
                <ComboboxWithCreate value={executante} onChange={setExecutante} allowNone noneLabel="Executante: automático (do plano)"
                  options={lk.colaboradores.map((c) => ({ value: c.id, label: c.nome }))} placeholder="Executante principal (todas)" />
              </div>
              <div className="relative w-72">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input value={buscaSim} onChange={(e) => setBuscaSim(e.target.value)} placeholder="Buscar ativo ou plano…" className="h-9 w-full pl-8 pr-2 text-sm border border-border rounded-lg bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-info/50" />
              </div>
              <div className="flex rounded-lg border border-border overflow-hidden text-sm">
                <button onClick={() => setVisao("lista")} className={cn("px-3 py-1.5 inline-flex items-center gap-1.5", visao === "lista" ? "bg-info/10 text-info font-medium" : "text-muted-foreground hover:bg-muted")}><List className="w-4 h-4" /> Lista</button>
                <button onClick={() => setVisao("calendario")} className={cn("px-3 py-1.5 inline-flex items-center gap-1.5", visao === "calendario" ? "bg-info/10 text-info font-medium" : "text-muted-foreground hover:bg-muted")}><CalendarDays className="w-4 h-4" /> Calendário</button>
              </div>
            </div>
            {sim && sim.avisos.length > 0 && (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer select-none">{sim.avisos.length} plano(s) geram só a próxima OS (medidor ou contagem a partir da conclusão)</summary>
                <ul className="mt-1 ml-4 list-disc space-y-0.5">{sim.avisos.map((a) => <li key={a.planoAtivoId}><span className="text-foreground">{a.ativo}</span> · {a.plano} — {a.aviso}</li>)}</ul>
              </details>
            )}
            {itens.length === 0 ? <p className="text-sm text-muted-foreground py-8 text-center">Nenhuma preventiva vencendo até {fmtData(ate)} nos planos escolhidos. Aumente o horizonte ou inclua outros planos.</p>
            : visao === "lista" ? (
              <div className="flex-1 min-h-0 overflow-y-auto border border-border rounded-lg">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-xs text-muted-foreground sticky top-0"><tr>
                    <th className="w-8 px-3 py-1.5 text-left"><input type="checkbox" className="rounded" checked={geraveis.length > 0 && geraveis.every((i) => selItens.has(i.chave))} onChange={(e) => setSelItens(e.target.checked ? new Set(geraveis.map((i) => i.chave)) : new Set())} /></th>
                    <th className="text-left py-2 w-24">Código</th><th className="text-left py-2 w-28">Programada</th><th className="text-left py-2 px-3">Ativo</th><th className="text-left py-2 px-3">Plano</th><th className="text-left py-2 px-3 w-56">Motivo</th><th className="text-left py-2 px-3 w-52">Executante principal</th><th className="text-left py-2 px-3">Inclui</th>
                  </tr></thead>
                  <tbody>{itensVisiveis.map((i) => (
                    <tr key={i.chave} className={cn("border-t border-border/60 align-top", i.situacao !== "NOVA" && "opacity-60")}>
                      <td className="px-3 py-1.5"><input type="checkbox" className="rounded" disabled={i.situacao !== "NOVA"} checked={selItens.has(i.chave)} onChange={(e) => toggleItem(i.chave, e.target.checked)} /></td>
                      <td className="py-1.5 font-mono text-xs whitespace-nowrap">{i.situacao === "JA_CRIADA"
                        ? (onAbrirOS && i.osExistente ? <button type="button" onClick={() => { onOpenChange(false); onAbrirOS(i.osExistente!.id); }} className="text-info hover:underline">{i.osExistente.numero}</button> : i.osExistente?.numero)
                        : <span className={codigos.get(i.chave) ? "font-semibold text-foreground" : "text-muted-foreground/50"}>{codigos.get(i.chave) ?? "—"}</span>}</td>
                      <td className="py-1.5 text-xs whitespace-nowrap">{fmtData(i.programadaPara)}<span className="block text-muted-foreground">prazo {fmtData(i.prazo)}</span></td>
                      <td className="py-1.5 px-3">{i.ativo}</td>
                      <td className="py-1.5 px-3 text-xs">{i.planoCodigo && <span className="text-muted-foreground">{i.planoCodigo} </span>}{i.plano}{i.rota && i.planoCodigo && <span className="block text-info">rota {i.rota}</span>}</td>
                      <td className={cn("py-1.5 px-3 text-xs", i.atrasada ? "text-danger font-medium" : "text-muted-foreground")}>{i.motivo}</td>
                      <td className="py-1 px-3">{i.situacao === "NOVA" && (
                        <ComboboxWithCreate value={executantePorOS[i.chave] ?? ""} onChange={(v) => setExecutantePorOS((m) => ({ ...m, [i.chave]: v }))} allowNone
                          noneLabel={executante ? "Igual ao geral" : "Automático (do plano)"} options={lk.colaboradores.map((c) => ({ value: c.id, label: c.nome }))} placeholder={executante ? "Igual ao geral" : "Automático"} triggerClassName="h-7 text-xs" />
                      )}</td>
                      <td className="py-1.5 px-3 text-xs text-muted-foreground">
                        {i.situacao === "JA_CRIADA" ? <span className="text-warning">já criada — não será gerada de novo</span>
                          : `${i.checklist} itens de checklist${i.kit ? ` · kit ${i.kit}` : ""}${i.revisao ? ` · revisão ${i.revisao}` : ""}`}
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
                          <button key={i.chave} type="button" onClick={() => toggleItem(i.chave, !selItens.has(i.chave))} title={`${codigos.get(i.chave) ?? ""} ${i.planoCodigo} ${i.plano}\n${i.ativo}\n${i.motivo}`}
                            className={cn("w-full text-left truncate rounded px-1 py-0.5 border text-[11px]", selItens.has(i.chave) ? (i.atrasada ? "bg-danger/10 border-danger/30 text-danger" : "bg-info/10 border-info/30 text-info") : "border-border text-muted-foreground line-through")}>
                            {codigos.get(i.chave) && <span className="font-mono mr-1">{codigos.get(i.chave)!.replace("OS-", "")}</span>}{i.ativo}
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
                  {geradas.map((g) => <li key={g.numero} className="px-3 py-1.5 text-sm flex gap-3"><span className="font-mono font-semibold text-info">{g.numero}</span><span className="w-24 text-xs text-muted-foreground">{g.data ? fmtData(g.data) : ""}</span><span className="flex-1">{g.ativo}</span><span className="text-xs text-muted-foreground">{g.plano}</span></li>)}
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
