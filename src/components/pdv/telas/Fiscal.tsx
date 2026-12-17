"use client";

// PDV › Fiscal: as notas dos pedidos da loja. Mostra o que foi vendido com NF-e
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
import { X } from "lucide-react";

type Nota = { id: string; modelo: string; serie: number; numero: number | null; status: string; total: number; chave: string | null };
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

export default function Fiscal() {
  const [lista, setLista] = useState<Pedido[] | null>(null);
  const [erro, setErro] = useState("");
  const [ver, setVer] = usePersistedState<"emitir" | "todos">("pdv.fiscal.ver", "emitir");
  const [dias, setDias] = usePersistedState("pdv.fiscal.dias", "30");
  const [q, setQ] = useState("");
  const [emitindo, setEmitindo] = useState<Pedido | null>(null);
  const [vendo, setVendo] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const r = await fetch(`/api/pdv/fiscal?dias=${dias}`).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (r?.ok) { setLista(j.data); setErro(""); }
    else setErro(r?.status === 403 ? "Sem acesso ao módulo Fiscal." : j?.error ?? "Sem conexão com o ERP. O Fiscal precisa de internet.");
  }, [dias]);
  useEffect(() => { void carregar(); }, [carregar]);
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
      <div>
        <h2 className="text-2xl font-bold">Fiscal</h2>
        <p className="text-muted-foreground">Notas dos pedidos da loja. A NF-e é emitida pelo módulo Fiscal do ERP. Precisa de internet.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Quais pedidos" className="flex gap-1">
          {([["emitir", `NF-e a emitir${aEmitir ? ` (${aEmitir})` : ""}`], ["todos", "Todos os pedidos"]] as const).map(([v, r]) => (
            <button key={v} type="button" aria-pressed={ver === v} onClick={() => setVer(v)}
              className={cn("rounded-lg px-4 py-2 text-sm font-semibold", ver === v ? "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "hover:bg-muted")}>{r}</button>
          ))}
        </div>
        <input type="search" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pedido, cliente, documento ou nº da nota"
          className="h-10 w-full max-w-sm rounded-lg border border-border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
        <SelectMenu value={dias} onChange={setDias} className="w-44" title="Período"
          options={[{ value: "7", label: "Últimos 7 dias" }, { value: "30", label: "Últimos 30 dias" }, { value: "90", label: "Últimos 90 dias" }]} />
      </div>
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
      {(emitindo || vendo) && (
        <TelaDoFiscal
          titulo={emitindo ? `NF-e do pedido ${emitindo.codigo ?? emitindo.numero}` : "Nota fiscal"}
          url={emitindo ? (emitindo.notas.some(ativa) ? `/fiscal/notas?nota=${emitindo.notas.find(ativa)!.id}` : linkEmitirNota(emitindo.id, emitindo.numero)) : `/fiscal/notas?nota=${vendo}`}
          fechar={() => { setEmitindo(null); setVendo(null); void carregar(); }} />
      )}
    </div>
  );
}

/** A tela do módulo Fiscal dentro do PDV, em popup (modo popup do ERP: sem menu). */
export function TelaDoFiscal({ titulo, url, fechar }: { titulo: string; url: string; fechar: () => void }) {
  const src = `${url}${url.includes("?") ? "&" : "?"}popup=1`;
  return (
    <div role="dialog" aria-modal="true" aria-label={titulo} className="fixed inset-0 z-50 flex bg-black/40 p-2 sm:p-4">
      <EscClose onClose={fechar} />
      <div className="mx-auto flex w-full max-w-[1400px] flex-col overflow-hidden rounded-xl bg-card shadow-2xl">
        <div className="flex items-center gap-3 border-b border-border px-4 py-2.5">
          <h3 className="text-lg font-bold">{titulo}</h3>
          <div className="flex-1" />
          <a href={url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-info hover:underline">Abrir no ERP</a>
          <button type="button" aria-label="Fechar" onClick={fechar} className="rounded-lg border border-border p-2 hover:bg-muted"><X aria-hidden className="h-4 w-4" /></button>
        </div>
        <iframe title={titulo} src={src} className="min-h-0 w-full flex-1 bg-background" />
      </div>
    </div>
  );
}
