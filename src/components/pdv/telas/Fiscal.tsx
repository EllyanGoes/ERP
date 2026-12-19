"use client";

// PDV › Fiscal: as notas emitidas pela empresa (todas, do ERP ou importadas) e
// as notas dos pedidos da loja. Mostra o que foi vendido com NF-e
// e ainda não tem nota autorizada, e as notas já feitas. "Emitir NF-e" abre a
// tela do módulo Fiscal em popup, já com o pedido escolhido. Precisa de internet.
import { useCallback, useEffect, useMemo, useState } from "react";
import SelectMenu from "@/components/shared/SelectMenu";
import EscClose from "@/components/shared/EscClose";
import { Button } from "@/components/ui/button";
import { linkEmitirNota } from "@/lib/pdv/documento";
import { usePersistedState } from "@/lib/use-persisted-state";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { cn, formatBRL } from "@/lib/utils";
import { Settings2, X } from "lucide-react";
import { useAcoesPedido } from "../AcoesPedido";
import CorrigirNota from "../CorrigirNota";

type Nota = { id: string; modelo: string; serie: number; numero: number | null; status: string; total: number; chave: string | null };
type Emitida = { id: string; modelo: string; serie: number; numero: number; status: string; dia: string; total: number; chave: string | null; natureza: string; origem: string; destinatario: string; doc: string | null; pedidoId: string | null; cancelaAte: string | null; porqueNao: string | null; pedido: string | null };
type Pedido = { id: string; numero: string; codigo: string | null; dia: string; total: number; documento: string; cliente: string; doc: string | null; notas: Nota[] };

const STATUS: Record<string, { label: string; cls: string }> = {
  EM_DIGITACAO: { label: "Rascunho", cls: "bg-muted text-muted-foreground" },
  ENVIANDO: { label: "Enviando…", cls: "bg-info/15 text-info" },
  AUTORIZADA: { label: "Autorizada", cls: "bg-success/15 text-success" },
  REJEITADA: { label: "Rejeitada", cls: "bg-danger/15 text-danger" },
  DENEGADA: { label: "Denegada", cls: "bg-danger/15 text-danger" },
  CANCELADA: { label: "Cancelada", cls: "bg-muted text-muted-foreground line-through" },
  ERRO: { label: "Erro de envio", cls: "bg-warning/15 text-warning" },
};
const DOC: Record<string, string> = { NFE: "NF-e", NFCE: "NFC-e", INTERNO: "Controle interno" };
const diaIso = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const ativa = (n: Nota) => n.status !== "CANCELADA";
const TH = "px-3 py-2 font-semibold";

export default function Fiscal({ admin = false, gerente = false }: { gerente?: boolean; /** só o administrador mexe na configuração fiscal */ admin?: boolean }) {
  const [lista, setLista] = useState<Pedido[] | null>(null);
  const [erro, setErro] = useState("");
  const [ver, setVer] = usePersistedState<"notas" | "emitir" | "todos">("pdv.fiscal.ver2", "notas");
  const [emitidas, setEmitidas] = useState<Emitida[] | null>(null);
  const [diasNotas, setDiasNotas] = usePersistedState("pdv.fiscal.diasNotas", "0");
  const [nova, setNova] = useState(false);
  const [config, setConfig] = useState(false);
  const [dias, setDias] = usePersistedState("pdv.fiscal.dias", "30");
  const [q, setQ] = useState("");
  const [emitindo, setEmitindo] = useState<Pedido | null>(null);
  const [vendo, setVendo] = useState<string | null>(null);
  const [corrigindo, setCorrigindo] = useState<Emitida | null>(null);
  const [aviso, setAviso] = useState("");
  const acoes = useAcoesPedido();

  const carregar = useCallback(async () => {
    const r = await fetch(`/api/pdv/fiscal?dias=${dias}`).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (r?.ok) { setLista(j.data); setErro(""); }
    else setErro(r?.status === 403 ? "Sem acesso ao módulo Fiscal." : j?.error ?? "Sem conexão com o ERP. O Fiscal precisa de internet.");
  }, [dias]);
  useEffect(() => { void carregar(); }, [carregar]);
  const carregarNotas = useCallback(async () => {
    const r = await fetch(`/api/pdv/fiscal/notas?dias=${diasNotas}`).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (r?.ok) { setEmitidas(j.data); setErro(""); }
    else setErro(r?.status === 403 ? "Sem acesso ao módulo Fiscal." : j?.error ?? "Sem conexão com o ERP. O Fiscal precisa de internet.");
  }, [diasNotas]);
  useEffect(() => { if (ver === "notas") void carregarNotas(); }, [carregarNotas, ver]);
  const notasFiltradas = useMemo(() => {
    const t = semAcento(q.trim());
    return (emitidas ?? []).filter((x) => !t || semAcento([x.numero, x.serie, x.destinatario, x.doc, x.natureza, x.pedido, x.chave].filter(Boolean).join(" ")).includes(t));
  }, [emitidas, q]);
  usePollingVisivel(carregar, 30_000, true, false);

  const filtrada = useMemo(() => {
    const t = semAcento(q.trim());
    return (lista ?? []).filter((p) => {
      if (ver === "emitir" && !(p.documento === "NFE" && !p.notas.some((n) => n.status === "AUTORIZADA"))) return false;
      return !t || semAcento([p.codigo, p.numero, p.cliente, p.doc, ...p.notas.map((n) => String(n.numero ?? ""))].filter(Boolean).join(" ")).includes(t);
    });
  }, [lista, ver, q]);
  const aEmitir = (lista ?? []).filter((p) => p.documento === "NFE" && !p.notas.some((n) => n.status === "AUTORIZADA")).length;
  const nfce = (lista ?? []).filter((p) => p.documento === "NFCE").length;

  return (
    <div className="space-y-4 p-4 pb-10 sm:p-6">
      <h2 className="sr-only">Fiscal</h2>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Quais pedidos" className="flex gap-1">
          {([["notas", "Notas emitidas"], ["emitir", `NF-e a emitir${aEmitir ? ` (${aEmitir})` : ""}`], ["todos", "Todos os pedidos"]] as const).map(([v, r]) => (
            <button key={v} type="button" aria-pressed={ver === v} onClick={() => setVer(v)}
              className={cn("rounded-lg px-4 py-2 text-sm font-semibold", ver === v ? "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "hover:bg-muted")}>{r}</button>
          ))}
        </div>
        <div className="flex-1" />
        <input type="search" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pedido, cliente, documento ou nº da nota"
          className="h-10 w-full max-w-sm rounded-lg border border-border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
        {ver === "notas" ? (
          <SelectMenu value={diasNotas} onChange={setDiasNotas} className="w-44" title="Período"
            options={[{ value: "30", label: "Últimos 30 dias" }, { value: "90", label: "Últimos 90 dias" }, { value: "365", label: "Últimos 12 meses" }, { value: "0", label: "Todas" }]} />
        ) : (
          <SelectMenu value={dias} onChange={setDias} className="w-44" title="Período"
            options={[{ value: "7", label: "Últimos 7 dias" }, { value: "30", label: "Últimos 30 dias" }, { value: "90", label: "Últimos 90 dias" }]} />
        )}
        {admin && <Button variant="outline" onClick={() => setConfig(true)}><Settings2 className="mr-1.5 h-4 w-4" />Configuração fiscal</Button>}
        <Button onClick={() => setNova(true)}>Nova NF-e</Button>
      </div>
      {aviso && <p role="status" className="rounded-lg bg-muted px-4 py-3 text-sm">{aviso}</p>}
      {ver === "notas" && (emitidas === null ? (!erro && <p className="text-sm text-muted-foreground">Carregando…</p>) : notasFiltradas.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma nota no período.</p> : (
        <div className="max-h-[calc(100vh-15rem)] overflow-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-border bg-muted text-xs text-muted-foreground">
                <th scope="col" className={TH}>Nota</th>
                <th scope="col" className={TH}>Emissão</th>
                <th scope="col" className={TH}>Destinatário</th>
                <th scope="col" className={TH}>Natureza da operação</th>
                <th scope="col" className={TH}>Pedido</th>
                <th scope="col" className={cn(TH, "text-right")}>Total</th>
                <th scope="col" className={TH}>Situação</th>
                <th scope="col" className={TH}>Dá para cancelar?</th>
                <th scope="col" className={TH}><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {notasFiltradas.map((x) => (
                <tr key={x.id} onClick={() => setVendo(x.id)} className="cursor-pointer hover:bg-muted/50">
                  <th scope="row" className="whitespace-nowrap px-3 py-1.5 font-semibold tabular-nums">{x.modelo === "NFCE" ? "NFC-e" : x.modelo === "NFSE" ? "NFS-e" : "NF-e"} {x.serie}-{x.numero}{x.origem === "IMPORTADA" && <span className="block text-xs font-normal text-muted-foreground">importada</span>}</th>
                  <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-muted-foreground">{new Date(x.dia).toLocaleDateString("pt-BR")}</td>
                  <td className="px-3 py-1.5">{x.destinatario}{x.doc && <span className="block text-xs text-muted-foreground">{x.doc}</span>}</td>
                  <td className="px-3 py-1.5 text-muted-foreground">{x.natureza}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">{x.pedido ?? "–"}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right font-semibold tabular-nums">{formatBRL(x.total)}</td>
                  <td className="px-3 py-1.5"><span className={cn("rounded px-1.5 py-0.5 text-xs font-semibold", STATUS[x.status]?.cls)}>{STATUS[x.status]?.label ?? x.status}</span></td>
                  <td className="px-3 py-1.5">{x.status !== "AUTORIZADA" ? "" : x.cancelaAte ? <><span className="font-semibold">Sim</span><span className="block text-xs text-muted-foreground">Até {new Date(x.cancelaAte).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span></> : <><span className="font-semibold">Não</span><span className="block text-xs text-muted-foreground">{x.porqueNao}</span></>}</td>
                  <td className="px-3 py-1 text-right" onClick={(e) => e.stopPropagation()}>{x.status === "AUTORIZADA" && x.origem === "ERP" && <Button size="sm" variant="outline" onClick={() => { setAviso(""); setCorrigindo(x); }}>Corrigir</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">{notasFiltradas.length} notas · {formatBRL(notasFiltradas.filter((x) => x.status === "AUTORIZADA").reduce((s, x) => s + x.total, 0))} autorizadas</p>
        </div>
      ))}
      {ver !== "notas" && <>
      {nfce > 0 && ver === "todos" && <p className="text-sm text-muted-foreground">A NFC-e ainda não é emitida pelo ERP: o pedido fica registrado como NFC-e.</p>}
      {erro && <p role="alert" className="rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
      {lista === null && !erro && <p className="text-sm text-muted-foreground">Carregando…</p>}
      {lista && filtrada.length === 0 && <p className="text-sm text-muted-foreground">{ver === "emitir" ? "Nenhuma NF-e a emitir." : "Nenhum pedido no período."}</p>}
      {filtrada.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-muted text-xs text-muted-foreground">
                <th scope="col" className={TH}>Pedido</th>
                <th scope="col" className={TH}>Data</th>
                <th scope="col" className={TH}>Cliente</th>
                <th scope="col" className={TH}>Documento</th>
                <th scope="col" className={cn(TH, "text-right")}>Total</th>
                <th scope="col" className={TH}>Nota</th>
                <th scope="col" className={TH}><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtrada.map((p) => {
                const notas = p.notas.filter(ativa);
                const autorizada = notas.some((n) => n.status === "AUTORIZADA");
                return (
                  <tr key={p.id} className="align-top">
                    <th scope="row" className="whitespace-nowrap px-3 py-2 font-semibold">{p.codigo ?? p.numero}<span className="block text-xs font-normal text-muted-foreground">{p.numero}</span></th>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-muted-foreground">{diaIso(p.dia)}</td>
                    <td className="px-3 py-2">{p.cliente}{p.doc && <span className="block text-xs text-muted-foreground">{p.doc}</span>}</td>
                    <td className="whitespace-nowrap px-3 py-2">{DOC[p.documento] ?? p.documento}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{formatBRL(p.total)}</td>
                    <td className="px-3 py-2">
                      {notas.length === 0 ? <span className="text-muted-foreground">–</span> : notas.map((n) => (
                        <button key={n.id} type="button" onClick={() => setVendo(n.id)} className="mb-1 mr-2 inline-flex items-center gap-2 hover:underline">
                          <span className="tabular-nums">{n.modelo === "65" ? "NFC-e" : "NF-e"} {n.numero ? `${n.serie}-${n.numero}` : "rascunho"}</span>
                          <span className={cn("rounded px-1.5 py-0.5 text-xs font-semibold", STATUS[n.status]?.cls)}>{STATUS[n.status]?.label ?? n.status}</span>
                        </button>
                      ))}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right">
                      {!autorizada && p.documento !== "NFCE" && (
                        <Button size="sm" variant={p.documento === "NFE" ? "default" : "outline"} onClick={() => setEmitindo(p)}>
                          {notas.length > 0 ? "Continuar NF-e" : "Emitir NF-e"}
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </>}
      {corrigindo && <CorrigirNota n={corrigindo} gerente={gerente} fechar={() => setCorrigindo(null)} feito={(m) => { setCorrigindo(null); setAviso(m); void carregarNotas(); void carregar(); }} devolver={(id) => { setCorrigindo(null); acoes.devolver(id); }} />}
      {config && <TelaDoFiscal titulo="Configuração fiscal" url={CONFIG_FISCAL[0][1]} abas={CONFIG_FISCAL} fechar={() => setConfig(false)} />}
      {nova && <TelaDoFiscal titulo="Nova NF-e" url="/fiscal/notas?nova=1" fechar={() => { setNova(false); void carregarNotas(); }} />}
      {(emitindo || vendo) && (
        <TelaDoFiscal
          titulo={emitindo ? `NF-e do pedido ${emitindo.codigo ?? emitindo.numero}` : "Nota fiscal"}
          url={emitindo ? (emitindo.notas.some(ativa) ? `/fiscal/notas?nota=${emitindo.notas.find(ativa)!.id}` : linkEmitirNota(emitindo.id, emitindo.numero)) : `/fiscal/notas?nota=${vendo}`}
          fechar={() => { setEmitindo(null); setVendo(null); void carregar(); if (ver === "notas") void carregarNotas(); }} />
      )}
    </div>
  );
}

/** A tela do módulo Fiscal dentro do PDV, em popup (modo popup do ERP: sem menu). */
// As telas de configuração fiscal do ERP, abertas no PDV.
const CONFIG_FISCAL: [string, string][] = [
  ["Configuração", "/fiscal/cadastros/configuracao"], ["Séries", "/fiscal/cadastros/series"],
  ["Operações fiscais", "/fiscal/cadastros/operacoes"], ["Regras de tributação", "/fiscal/cadastros/regras"],
];

export function TelaDoFiscal({ titulo, url: inicial, fechar, abas }: { titulo: string; url: string; fechar: () => void; /** [rótulo, url]: troca a tela dentro do popup */ abas?: [string, string][] }) {
  const [url, setUrl] = useState(inicial);
  const src = `${url}${url.includes("?") ? "&" : "?"}popup=1`;
  // A janela do Fiscal fechou lá dentro (Cancelar/X): fecha o popup também.
  useEffect(() => {
    const ouvir = (e: MessageEvent) => { if (e.origin === window.location.origin && e.data?.tipo === "pdv-fiscal-fechar") fechar(); };
    window.addEventListener("message", ouvir);
    return () => window.removeEventListener("message", ouvir);
  }, [fechar]);
  return (
    <div role="dialog" aria-modal="true" aria-label={titulo} className="fixed inset-0 z-50 !m-0 flex bg-black/40 p-2 sm:p-4">
      <EscClose onClose={fechar} />
      <div className="mx-auto flex w-full max-w-[1400px] flex-col overflow-hidden rounded-xl bg-card shadow-2xl">
        <div className="flex items-center gap-3 border-b border-border px-4 py-2.5">
          <h3 className="text-lg font-bold">{titulo}</h3>
          {abas && (
            <div role="tablist" className="flex flex-wrap gap-1">
              {abas.map(([r, u]) => (
                <button key={u} type="button" role="tab" aria-selected={url === u} onClick={() => setUrl(u)}
                  className={cn("rounded-lg px-3 py-1.5 text-sm font-semibold", url === u ? "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "hover:bg-muted")}>{r}</button>
              ))}
            </div>
          )}
          <div className="flex-1" />
          <a href={url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-info hover:underline">Abrir no ERP</a>
          <button type="button" aria-label="Fechar" onClick={fechar} className="rounded-lg border border-border p-2 hover:bg-muted"><X aria-hidden className="h-4 w-4" /></button>
        </div>
        <iframe title={titulo} src={src} className="min-h-0 w-full flex-1 bg-background" />
      </div>
    </div>
  );
}
