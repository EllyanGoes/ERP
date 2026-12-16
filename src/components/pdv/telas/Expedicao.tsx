"use client";

// PDV › 3. Expedição: só o que já foi pago no caixa e ainda não saiu — retirada
// no depósito (o cliente traz o vale-retirada) e entrega. O estoquista confere
// item a item e dá a saída; a baixa de estoque é a mesma das minutas do ERP.
import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { useTabTitle } from "@/lib/tabs-context";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { cn } from "@/lib/utils";

type Saida = {
  id: string; numero: string; tipo: "RETIRADA" | "ENTREGA"; status: "PENDENTE" | "SAIU_PARA_ENTREGA" | "ENTREGUE";
  criadaEm: string; atualizadaEm: string; motorista: string | null; local: string | null; aPrazo?: boolean;
  pedido: { id: string; numero: string; codigo: string | null };
  cliente: { nome: string; telefone: string | null; endereco: string | null };
  itens: { id: string; codigo: string; descricao: string; un: string; quantidade: number }[];
};

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const qtd = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const GRUPOS: { titulo: string; dica: string; filtro: (s: Saida) => boolean }[] = [
  { titulo: "Retirar no depósito", dica: "O cliente apresenta o vale-retirada. Confira e entregue.", filtro: (s) => s.tipo === "RETIRADA" && s.status === "PENDENTE" },
  { titulo: "Entregas para carregar", dica: "Separe, confira e carregue. O estoque sai ao carregar.", filtro: (s) => s.tipo === "ENTREGA" && s.status === "PENDENTE" },
  { titulo: "Saiu para entrega", dica: "Confirme quando o cliente receber.", filtro: (s) => s.status === "SAIU_PARA_ENTREGA" },
  { titulo: "Saídas recentes", dica: "Últimos dois dias, para conferência.", filtro: (s) => s.status === "ENTREGUE" },
];

export default function Expedicao({ noPrograma = false }: { /** dentro do programa do PDV */ noPrograma?: boolean }) {
  useTabTitle("Expedição");
  const [lista, setLista] = useState<Saida[] | null>(null);
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState("");
  const [q, setQ] = useState("");
  const [conferido, setConferido] = useState<Record<string, boolean>>({});
  const [indo, setIndo] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const res = await fetch("/api/pdv/expedicao").catch(() => null);
    const j = await res?.json().catch(() => null);
    if (res?.ok) { setLista(j.data); setErro(""); } else setErro(j?.error ?? "Sem conexão com o ERP. A Expedição precisa de internet.");
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  // Tempo real: o pedido pago no caixa aparece aqui em segundos.
  usePollingVisivel(carregar, 5_000, true, false);

  const filtrada = useMemo(() => {
    const t = semAcento(q.trim());
    if (!t) return lista ?? [];
    return (lista ?? []).filter((s) => semAcento([s.numero, s.pedido.numero, s.pedido.codigo, s.cliente.nome].filter(Boolean).join(" ")).includes(t));
  }, [lista, q]);

  async function agir(s: Saida, acao: "saida" | "entregue") {
    setIndo(s.id); setMsg("");
    try {
      const res = await fetch(`/api/pdv/expedicao/${s.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg(j.error ?? "Não foi possível registrar a saída."); return; }
      setMsg(acao === "entregue" ? `${s.numero}: entrega confirmada.` : s.tipo === "RETIRADA" ? `${s.numero}: retirada registrada. Estoque baixado.` : `${s.numero}: carregado. Estoque baixado.`);
      await carregar();
    } catch { setMsg("Sem conexão. Tente de novo."); }
    finally { setIndo(null); }
  }

  return (
    <div className="pb-10">
      {noPrograma ? (
        <div className="px-4 pt-4 sm:px-6 sm:pt-6">
          <h2 className="text-2xl font-bold">Expedição</h2>
          <p className="text-muted-foreground">Pedidos pagos ou faturados a prazo, com itens para retirar no depósito ou entregar. Precisa de internet.</p>
        </div>
      ) : (
        <PageHeader title="Expedição" subtitle="Pedidos pagos ou faturados a prazo, com itens para retirar no depósito ou entregar. Confira e dê a saída."
          breadcrumbs={[{ label: "PDV" }, { label: "Expedição" }]} />
      )}
      <div className={cn("space-y-5", noPrograma ? "p-4 sm:px-6" : "px-8")}>
        {erro && <p role="alert" className="rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
        {msg && <p role="status" className="rounded-lg bg-muted px-4 py-3 text-sm text-foreground">{msg}</p>}
        <input type="search" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Código do vale, pedido ou cliente"
          className="h-11 w-full max-w-md rounded-lg border border-border bg-card px-3 focus:outline-none focus:ring-2 focus:ring-ring" />
        {lista === null && !erro && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {GRUPOS.map((g) => {
          const itens = filtrada.filter(g.filtro);
          if (itens.length === 0 && g.filtro({ status: "ENTREGUE" } as Saida)) return null;
          return (
            <section key={g.titulo} className="space-y-2">
              <div className="flex items-baseline gap-3">
                <h2 className="font-bold text-foreground">{g.titulo}</h2>
                <span className="text-sm text-muted-foreground">{itens.length ? `${itens.length} · ${g.dica}` : "Nada aqui."}</span>
              </div>
              <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                {itens.map((s) => {
                  const pend = s.status === "PENDENTE";
                  const tudo = s.itens.every((i) => conferido[i.id]);
                  return (
                    <article key={s.id} className="space-y-3 rounded-xl border border-border bg-card p-4">
                      <header className="flex flex-wrap items-baseline justify-between gap-2">
                        <div>
                          <p className="text-lg font-bold text-foreground">{s.pedido.codigo ?? s.pedido.numero} <span className="text-sm font-normal text-muted-foreground">· {s.numero}</span></p>
                          <p className="text-sm text-foreground">{s.cliente.nome}</p>
                          {s.tipo === "ENTREGA" && s.cliente.endereco && <p className="text-xs text-muted-foreground">{s.cliente.endereco}{s.cliente.telefone ? ` · ${s.cliente.telefone}` : ""}</p>}
                        </div>
                        <span className="text-xs text-muted-foreground">{s.status === "ENTREGUE" ? `saiu ${hora(s.atualizadaEm)}` : `${s.aPrazo ? "faturado a prazo" : "pago"} ${hora(s.criadaEm)}`}{s.motorista ? ` · ${s.motorista}` : ""}</span>
                      </header>
                      <ul className="divide-y divide-border rounded-lg border border-border">
                        {s.itens.map((i) => (
                          <li key={i.id}>
                            <label className={cn("flex min-h-11 items-center gap-3 px-3 py-2 text-sm", pend && "cursor-pointer hover:bg-muted")}>
                              {pend && <input type="checkbox" className="h-5 w-5" checked={!!conferido[i.id]} onChange={(e) => setConferido((c) => ({ ...c, [i.id]: e.target.checked }))} />}
                              <span className="min-w-0 flex-1">{i.descricao} <span className="text-xs text-muted-foreground">{i.codigo}</span></span>
                              <span className="whitespace-nowrap text-base font-bold tabular-nums">{qtd(i.quantidade)} {i.un}</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                      {pend && (
                        <Button className="w-full" disabled={!tudo || indo === s.id} onClick={() => agir(s, "saida")}>
                          {indo === s.id ? "Registrando…" : !tudo ? "Marque os itens conferidos" : s.tipo === "RETIRADA" ? "Entregar ao cliente e dar baixa" : "Carregado: dar baixa na saída"}
                        </Button>
                      )}
                      {s.status === "SAIU_PARA_ENTREGA" && (
                        <Button variant="outline" className="w-full" disabled={indo === s.id} onClick={() => agir(s, "entregue")}>{indo === s.id ? "Registrando…" : "Cliente recebeu"}</Button>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
