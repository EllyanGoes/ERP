"use client";

// PDV › Expedição, em três abas:
//   Itens pendentes: o que os pedidos ainda devem, item a item. Escolhe os itens
//     (inteiros ou em parte) e gera a entrega (minuta) com data e local de estoque.
//   Entregas: as minutas — retirada no depósito, entrega para carregar, saiu.
//     O estoquista confere item a item e dá a saída (baixa = regra das minutas).
//   Cargas: junta entregas de clientes diferentes numa viagem (dia + motorista +
//     placa, na ordem), imprime o romaneio e carrega tudo de uma vez.
// Precisa de internet (no ERP e dentro do programa do PDV).
import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import DatePicker from "@/components/shared/DatePicker";
import Popup from "@/components/pdv/Popup";
import SelectMenu from "@/components/shared/SelectMenu";
import SeletorVisao from "@/components/shared/SeletorVisao";
import { Columns3, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTabTitle } from "@/lib/tabs-context";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";

type Saida = {
  id: string; numero: string; tipo: "RETIRADA" | "ENTREGA"; status: "PENDENTE" | "SAIU_PARA_ENTREGA" | "ENTREGUE";
  criadaEm: string; atualizadaEm: string; motorista: string | null; motoristaId: string | null; placa: string | null;
  ordemEntrega: number | null; dataEntrega: string | null; local: string | null; aPrazo?: boolean;
  pedido: { id: string; numero: string; codigo: string | null };
  cliente: { nome: string; telefone: string | null; endereco: string | null };
  itens: { id: string; codigo: string; descricao: string; un: string; quantidade: number }[];
};
type Pendente = {
  id: string; pedido: { id: string; numero: string; codigo: string | null }; vendidoEm: string;
  opcao: "RETIRADA" | "ENTREGA"; levaAgora?: boolean; quantidade: number; entregue: number; emEntrega: number; saldo: number;
  produto: { codigo: string; descricao: string; un: string };
  cliente: { nome: string; endereco: string | null; bairro: string | null; cidade: string | null; uf: string | null };
};
type Opcao = { id: string; nome: string };
type Aba = "pendentes" | "entregas" | "cargas";

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const qtd = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
/** "YYYY-MM-DD" (data sem hora, gravada em UTC) → dd/mm/aa sem cair um dia por fuso. */
const diaIso = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
const hojeIso = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const ABA = "rounded-lg px-4 py-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const TH = "px-3 py-2 font-semibold";

async function postar(url: string, body: unknown): Promise<{ ok: boolean; erro?: string; data?: unknown }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, data: j.data } : { ok: false, erro: j.error ?? "Não foi possível registrar." };
  } catch { return { ok: false, erro: "Sem conexão. Tente de novo." }; }
}

export default function Expedicao({ noPrograma = false }: { /** dentro do programa do PDV */ noPrograma?: boolean }) {
  useTabTitle("Expedição");
  const [aba, setAba] = usePersistedState<Aba>("pdv.expedicao.aba", "pendentes");
  const [lista, setLista] = useState<Saida[] | null>(null);
  const [pend, setPend] = useState<{ itens: Pendente[]; locais: Opcao[]; motoristas: Opcao[] } | null>(null);
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState("");

  const carregar = useCallback(async () => {
    const [a, b] = await Promise.all([fetch("/api/pdv/expedicao").catch(() => null), fetch("/api/pdv/expedicao/pendentes").catch(() => null)]);
    const ja = await a?.json().catch(() => null);
    const jb = await b?.json().catch(() => null);
    if (a?.ok) setLista(ja.data);
    if (b?.ok) setPend(jb.data);
    setErro(a?.ok && b?.ok ? "" : ja?.error ?? jb?.error ?? "Sem conexão com o ERP. A Expedição precisa de internet.");
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  // Tempo real: pedido pago no caixa ou faturado aparece aqui em segundos.
  usePollingVisivel(carregar, 5_000, true, false);

  const semCarga = (lista ?? []).filter((s) => s.tipo === "ENTREGA" && s.status === "PENDENTE" && !s.motoristaId).length;
  const abas: { a: Aba; rotulo: string; n: number }[] = [
    { a: "pendentes", rotulo: "Itens pendentes de entrega", n: pend?.itens.length ?? 0 },
    { a: "cargas", rotulo: "Cargas", n: semCarga },
    { a: "entregas", rotulo: "Entregas/Retiradas", n: (lista ?? []).filter((s) => s.status !== "ENTREGUE").length },
  ];

  return (
    <div className="pb-10">
      {noPrograma ? (
        <div className="px-4 pt-4 sm:px-6 sm:pt-6">
          <h2 className="text-2xl font-bold">Expedição</h2>
          <p className="text-muted-foreground">Itens pendentes, cargas e entregas/retiradas. Precisa de internet.</p>
        </div>
      ) : (
        <PageHeader title="Expedição" subtitle="Itens a entregar, entregas e cargas dos pedidos do PDV."
          breadcrumbs={[{ label: "PDV" }, { label: "Expedição" }]} />
      )}
      <div className={cn("space-y-4", noPrograma ? "p-4 sm:px-6" : "px-8")}>
        <div role="tablist" aria-label="Expedição" className="flex flex-wrap gap-1 border-b border-border pb-2">
          {abas.map((x) => (
            <button key={x.a} type="button" role="tab" aria-selected={aba === x.a} onClick={() => { setAba(x.a); setMsg(""); }}
              className={cn(ABA, aba === x.a ? "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "text-foreground hover:bg-muted")}>
              {x.rotulo}{x.n > 0 && <span className="ml-2 rounded-full bg-card px-2 py-0.5 text-xs tabular-nums ring-1 ring-border">{x.n}</span>}
            </button>
          ))}
        </div>
        {erro && <p role="alert" className="rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
        {msg && <p role="status" className="rounded-lg bg-muted px-4 py-3 text-sm text-foreground">{msg}</p>}
        {aba === "pendentes" && <ItensPendentes dados={pend} aviso={setMsg} recarregar={carregar} />}
        {aba === "entregas" && <Entregas lista={lista} aviso={setMsg} recarregar={carregar} />}
        {aba === "cargas" && <Cargas lista={lista} motoristas={pend?.motoristas ?? []} aviso={setMsg} recarregar={carregar} />}
      </div>
    </div>
  );
}

const ROTULO_SAIDA: Record<string, string> = { AGORA: "Leva agora", DEPOSITO: "Retira no depósito", ENTREGA: "Entrega" };
const OPCOES_SAIDA = [{ value: "DEPOSITO", label: "Depósito" }, { value: "ENTREGA", label: "Entrega" }, { value: "AGORA", label: "Leva agora" }];

// ── Itens pendentes ─────────────────────────────────────────────────────────

function ItensPendentes({ dados, aviso, recarregar }: {
  dados: { itens: Pendente[]; locais: Opcao[] } | null; aviso: (m: string) => void; recarregar: () => Promise<void>;
}) {
  const [q, setQ] = usePersistedState("pdv.expedicao.pend.q", "");
  const [cidade, setCidade] = usePersistedState("pdv.expedicao.pend.cidade", "");
  const [opcao, setOpcao] = usePersistedState("pdv.expedicao.pend.opcao", "");
  const [marcados, setMarcados] = useState<Record<string, number>>({}); // id → quantidade a entregar
  const [gerando, setGerando] = useState(false);
  const [trocando, setTrocando] = useState<string | null>(null);
  const [confirmarAgora, setConfirmarAgora] = useState<Pendente | null>(null);

  const saidaDe = (i: Pendente) => (i.opcao === "ENTREGA" ? "ENTREGA" : i.levaAgora ? "AGORA" : "DEPOSITO");
  async function trocarSaida(i: Pendente, saida: string) {
    if (saida === saidaDe(i)) return;
    setTrocando(i.id);
    try {
      const res = await fetch("/api/pdv/expedicao/saida", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId: i.id, saida }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { aviso(j.error ?? "Não foi possível trocar a saída."); return; }
      aviso(j.data?.aviso ?? `${i.produto.descricao} (${i.pedido.numero}): saída trocada para ${ROTULO_SAIDA[saida]}.`);
      await recarregar();
    } catch { aviso("Sem internet: não foi possível trocar a saída."); }
    finally { setTrocando(null); }
  }

  const itens = useMemo(() => dados?.itens ?? [], [dados]);
  const cidades = useMemo(() => Array.from(new Set(itens.map((i) => i.cliente.cidade).filter((c): c is string => !!c))).sort((a, b) => a.localeCompare(b, "pt-BR")), [itens]);
  const filtrados = useMemo(() => {
    const t = semAcento(q.trim());
    return itens.filter((i) => (!cidade || i.cliente.cidade === cidade) && (!opcao || i.opcao === opcao) &&
      (!t || semAcento([i.pedido.codigo, i.pedido.numero, i.cliente.nome, i.produto.codigo, i.produto.descricao, i.cliente.bairro].filter(Boolean).join(" ")).includes(t)));
  }, [itens, q, cidade, opcao]);
  // Item que sumiu (entregue por outro aparelho) sai da seleção.
  useEffect(() => { setMarcados((m) => Object.fromEntries(Object.entries(m).filter(([id]) => itens.some((i) => i.id === id)))); }, [itens]);

  const escolhidos = itens.filter((i) => marcados[i.id] !== undefined);
  const todos = filtrados.length > 0 && filtrados.every((i) => marcados[i.id] !== undefined);
  const marcar = (i: Pendente, on: boolean) => setMarcados((m) => { const n = { ...m }; if (on) n[i.id] = i.saldo; else delete n[i.id]; return n; });

  if (!dados) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <input type="search" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pedido, cliente, produto ou bairro"
          className="h-10 w-full max-w-sm rounded-lg border border-border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
        <SelectMenu value={cidade} onChange={setCidade} className="w-48" title="Cidade"
          options={[{ value: "", label: "Todas as cidades" }, ...cidades.map((c) => ({ value: c, label: c }))]} />
        <SelectMenu value={opcao} onChange={setOpcao} className="w-52" title="Opção de entrega"
          options={[{ value: "", label: "Retirada e entrega" }, { value: "ENTREGA", label: "Só entrega" }, { value: "RETIRADA", label: "Só retirada no depósito" }]} />
      </div>
      {itens.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum item pendente de entrega.</p> : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[1100px] text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-muted text-xs text-muted-foreground">
                <th scope="col" className="w-10 px-3 py-2">
                  <input type="checkbox" aria-label="Selecionar todos" className="h-4 w-4" checked={todos}
                    onChange={(e) => setMarcados((m) => { const n = { ...m }; for (const i of filtrados) { if (e.target.checked) n[i.id] ??= i.saldo; else delete n[i.id]; } return n; })} />
                </th>
                <th scope="col" className={TH}>Opção</th>
                <th scope="col" className={TH}>Pedido</th>
                <th scope="col" className={TH}>Venda</th>
                <th scope="col" className={TH}>Cliente</th>
                <th scope="col" className={TH}>Endereço</th>
                <th scope="col" className={TH}>Cidade</th>
                <th scope="col" className={TH}>Produto</th>
                <th scope="col" className={cn(TH, "text-right")}>Pedido</th>
                <th scope="col" className={cn(TH, "text-right")}>Entregue</th>
                <th scope="col" className={cn(TH, "text-right")}>Saldo</th>
                <th scope="col" className={cn(TH, "w-32 text-right")}>A entregar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtrados.map((i) => {
                const on = marcados[i.id] !== undefined;
                return (
                  <tr key={i.id} className={cn(on && "bg-blue-50 dark:bg-blue-500/10")}>
                    <td className="px-3 py-1.5"><input type="checkbox" aria-label={`Selecionar ${i.produto.descricao} de ${i.cliente.nome}`} className="h-4 w-4" checked={on} onChange={(e) => marcar(i, e.target.checked)} /></td>
                    <td className="whitespace-nowrap px-3 py-1.5">
                      <SelectMenu value={saidaDe(i)} title={`Saída de ${i.produto.descricao}`} disabled={trocando === i.id || i.emEntrega > 0 || i.entregue > 0}
                        triggerClassName={cn("h-7 w-32 rounded-md border-0 px-2 text-xs font-semibold", i.opcao === "ENTREGA" ? "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200" : i.levaAgora ? "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100" : "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100")}
                        options={OPCOES_SAIDA}
                        onChange={(v) => { if (v === "AGORA") setConfirmarAgora(i); else void trocarSaida(i, v); }} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5"><span className="block font-semibold">{i.pedido.numero}</span>{i.pedido.codigo && i.pedido.codigo !== i.pedido.numero && <span className="block text-xs text-muted-foreground">{i.pedido.codigo}</span>}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-muted-foreground">{diaIso(i.vendidoEm.slice(0, 10))}</td>
                    <td className="px-3 py-1.5">{i.cliente.nome}</td>
                    <td className="px-3 py-1.5 text-muted-foreground">{[i.cliente.endereco, i.cliente.bairro].filter(Boolean).join(" · ") || "–"}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">{i.cliente.cidade ? `${i.cliente.cidade}${i.cliente.uf ? `/${i.cliente.uf}` : ""}` : "–"}</td>
                    <td className="px-3 py-1.5">{i.produto.descricao} <span className="text-xs text-muted-foreground">{i.produto.codigo}</span></td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{qtd(i.quantidade)}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-muted-foreground">{qtd(i.entregue)}{i.emEntrega > 0 && <span className="block text-xs">+{qtd(i.emEntrega)} em entrega</span>}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right font-semibold tabular-nums">{qtd(i.saldo)} <span className="text-xs font-normal text-muted-foreground">{i.produto.un}</span></td>
                    <td className="px-3 py-1">
                      <input type="number" inputMode="decimal" min={0} max={i.saldo} step="any" aria-label={`A entregar de ${i.produto.descricao}`} disabled={!on}
                        value={on ? marcados[i.id] : ""} placeholder="–"
                        onChange={(e) => { const v = Number(e.target.value); setMarcados((m) => ({ ...m, [i.id]: Number.isFinite(v) ? v : 0 })); }}
                        className="h-8 w-full rounded-md border border-border bg-card px-2 text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-ring disabled:bg-muted" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
        <span className="text-sm text-muted-foreground">{escolhidos.length} de {itens.length} itens selecionados</span>
        <div className="flex-1" />
        {escolhidos.length > 0 && <Button variant="outline" onClick={() => setMarcados({})}>Limpar seleção</Button>}
        <Button disabled={escolhidos.length === 0} onClick={() => setGerando(true)}>Gerar entrega</Button>
      </div>
      {gerando && (
        <GerarEntrega itens={escolhidos} quantidades={marcados} locais={dados.locais} fechar={() => setGerando(false)}
          gerou={async (m) => { setGerando(false); setMarcados({}); aviso(m); await recarregar(); }} />
      )}
      {confirmarAgora && (
        <Popup titulo="Leva agora" fechar={() => setConfirmarAgora(null)}>
          <p>O cliente já levou {qtd(confirmarAgora.saldo)} {confirmarAgora.produto.un} de {confirmarAgora.produto.descricao} ({confirmarAgora.pedido.numero})?</p>
          <p className="mt-2 text-sm text-muted-foreground">Se o pedido já foi faturado ou recebido, a saída do estoque é registrada agora. Senão, o caixa dá a saída ao receber.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmarAgora(null)}>Cancelar</Button>
            <Button autoFocus onClick={() => { const i = confirmarAgora; setConfirmarAgora(null); void trocarSaida(i, "AGORA"); }}>Sim, levou agora</Button>
          </div>
        </Popup>
      )}
    </div>
  );
}

function GerarEntrega({ itens, quantidades, locais, fechar, gerou }: {
  itens: Pendente[]; quantidades: Record<string, number>; locais: Opcao[]; fechar: () => void; gerou: (msg: string) => Promise<void>;
}) {
  const [data, setData] = useState(hojeIso());
  const [local, setLocal] = usePersistedState("pdv.expedicao.local", "");
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const invalidos = itens.filter((i) => !(quantidades[i.id] > 0) || quantidades[i.id] > i.saldo + 1e-6);
  const pedidos = new Set(itens.map((i) => i.pedido.id)).size;

  async function confirmar() {
    setIndo(true); setErro("");
    const r = await postar("/api/pdv/expedicao/entregas", {
      dataEntrega: data, localEstoqueId: locais.some((l) => l.id === local) ? local : null,
      itens: itens.map((i) => ({ id: i.id, quantidade: quantidades[i.id] })),
    });
    setIndo(false);
    if (!r.ok) { setErro(r.erro ?? ""); return; }
    const d = r.data as { minutas: string[]; erros: string[] };
    await gerou(`${d.minutas.length > 1 ? "Entregas geradas" : "Entrega gerada"}: ${d.minutas.join(", ")}. Estão na aba Entregas.${d.erros.length ? ` Não gerou: ${d.erros.join(" ")}` : ""}`);
  }

  return (
    <Popup titulo="Gerar entrega" descricao={`${itens.length} ${itens.length === 1 ? "item" : "itens"} de ${pedidos} ${pedidos === 1 ? "pedido" : "pedidos"}. Nasce uma minuta por pedido e opção de entrega.`} fechar={fechar} largura="max-w-2xl">
      <ul className="mb-4 max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm">
        {itens.map((i) => (
          <li key={i.id} className="flex items-center gap-3 px-3 py-1.5">
            <span className="font-semibold">{i.pedido.numero}</span>{i.pedido.codigo && i.pedido.codigo !== i.pedido.numero && <span className="text-muted-foreground"> · {i.pedido.codigo}</span>}
            <span className="min-w-0 flex-1 truncate">{i.cliente.nome} · {i.produto.descricao}</span>
            <span className={cn("whitespace-nowrap font-semibold tabular-nums", invalidos.includes(i) && "text-danger")}>{qtd(quantidades[i.id] ?? 0)} {i.produto.un}</span>
          </li>
        ))}
      </ul>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-semibold">
          <span>Data de entrega</span>
          <DatePicker value={data} onChange={setData} allowClear={false} className="w-full" />
        </label>
        <div className="space-y-1 text-sm font-semibold">
          <span>Local de estoque</span>
          <SelectMenu value={locais.some((l) => l.id === local) ? local : ""} onChange={setLocal} title="Local de estoque"
            options={[{ value: "", label: "O de cada item (padrão)" }, ...locais.map((l) => ({ value: l.id, label: l.nome }))]} />
        </div>
      </div>
      {invalidos.length > 0 && <p className="mt-3 text-sm text-danger">Confira a quantidade a entregar: precisa ser maior que zero e até o saldo.</p>}
      {erro && <p role="alert" className="mt-3 text-sm text-danger">{erro}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={fechar}>Cancelar</Button>
        <Button disabled={indo || !data || invalidos.length > 0} onClick={confirmar}>{indo ? "Gerando…" : "Confirmar entrega"}</Button>
      </div>
    </Popup>
  );
}

// ── Entregas ────────────────────────────────────────────────────────────────

const GRUPOS: { titulo: string; dica: string; filtro: (s: Saida) => boolean }[] = [
  { titulo: "Retirar no depósito", dica: "O cliente apresenta o vale-retirada. Confira e entregue.", filtro: (s) => s.tipo === "RETIRADA" && s.status === "PENDENTE" },
  { titulo: "Entregas para carregar", dica: "Separe, confira e carregue. O estoque sai ao carregar.", filtro: (s) => s.tipo === "ENTREGA" && s.status === "PENDENTE" },
  { titulo: "Saiu para entrega", dica: "Confirme quando o cliente receber.", filtro: (s) => s.status === "SAIU_PARA_ENTREGA" },
  { titulo: "Saídas recentes", dica: "Últimos dois dias, para conferência.", filtro: (s) => s.status === "ENTREGUE" },
];

const VISOES = [{ key: "lista", label: "Lista", icon: List }, { key: "kanban", label: "Kanban", icon: Columns3 }] as const;

function Entregas({ lista, aviso, recarregar }: { lista: Saida[] | null; aviso: (m: string) => void; recarregar: () => Promise<void> }) {
  const [q, setQ] = useState("");
  const [visao, setVisao] = usePersistedState<"lista" | "kanban">("pdv.expedicao.entregas.visao", "lista");
  const [conferido, setConferido] = useState<Record<string, boolean>>({});
  const [indo, setIndo] = useState<string | null>(null);

  const filtrada = useMemo(() => {
    const t = semAcento(q.trim());
    if (!t) return lista ?? [];
    return (lista ?? []).filter((s) => semAcento([s.numero, s.pedido.numero, s.pedido.codigo, s.cliente.nome].filter(Boolean).join(" ")).includes(t));
  }, [lista, q]);

  async function agir(s: Saida, acao: "saida" | "entregue") {
    setIndo(s.id); aviso("");
    const r = await postar(`/api/pdv/expedicao/${s.id}`, { acao });
    setIndo(null);
    if (!r.ok) { aviso(r.erro ?? ""); return; }
    aviso(acao === "entregue" ? `${s.numero}: entrega confirmada.` : s.tipo === "RETIRADA" ? `${s.numero}: retirada registrada. Estoque baixado.` : `${s.numero}: carregado. Estoque baixado.`);
    await recarregar();
  }

  const cartao = (s: Saida) => {
                const pend = s.status === "PENDENTE";
    const tudo = s.itens.every((i) => conferido[i.id]);
    return (
      <article key={s.id} className="space-y-3 rounded-xl border border-border bg-card p-4">
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-lg font-bold text-foreground">{s.pedido.numero} <span className="text-sm font-normal text-muted-foreground">· {[s.pedido.codigo !== s.pedido.numero ? s.pedido.codigo : null, s.numero].filter(Boolean).join(" · ")}</span></p>
            <p className="text-sm text-foreground">{s.cliente.nome}</p>
            {s.tipo === "ENTREGA" && s.cliente.endereco && <p className="text-xs text-muted-foreground">{s.cliente.endereco}{s.cliente.telefone ? ` · ${s.cliente.telefone}` : ""}</p>}
          </div>
          <span className="text-xs text-muted-foreground">
            {s.status === "ENTREGUE" ? `saiu ${hora(s.atualizadaEm)}` : s.dataEntrega ? `entrega ${diaIso(s.dataEntrega)}` : `${s.aPrazo ? "faturado a prazo" : "pago"} ${hora(s.criadaEm)}`}
            {s.motorista ? ` · ${s.motorista}${s.placa ? ` ${s.placa}` : ""}` : ""}
          </span>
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
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <input type="search" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Código do vale, pedido ou cliente"
          className="h-10 w-full max-w-md rounded-lg border border-border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
        <SeletorVisao opcoes={VISOES} valor={visao} onChange={setVisao} align="end" className="h-10" />
      </div>
      {lista === null && <p className="text-sm text-muted-foreground">Carregando…</p>}
      {visao === "kanban" && lista && (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {GRUPOS.map((g) => {
            const itens = filtrada.filter(g.filtro);
            return (
              <section key={g.titulo} aria-label={g.titulo} className="flex max-h-[calc(100vh-17rem)] w-80 shrink-0 flex-col rounded-xl bg-muted/60 p-2">
                <header className="flex items-baseline justify-between gap-2 px-2 py-1.5">
                  <h3 className="font-bold text-foreground">{g.titulo}</h3>
                  <span className="rounded-full bg-card px-2 text-xs font-semibold tabular-nums">{itens.length}</span>
                </header>
                <p className="px-2 pb-2 text-xs text-muted-foreground">{g.dica}</p>
                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
                  {itens.length === 0 ? <p className="px-2 py-4 text-center text-sm text-muted-foreground">Nada aqui.</p> : itens.map((s) => cartao(s))}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {visao === "lista" && GRUPOS.map((g) => {
        const itens = filtrada.filter(g.filtro);
        if (itens.length === 0 && g.filtro({ status: "ENTREGUE" } as Saida)) return null;
        return (
          <section key={g.titulo} className="space-y-2">
            <div className="flex items-baseline gap-3">
              <h3 className="font-bold text-foreground">{g.titulo}</h3>
              <span className="text-sm text-muted-foreground">{itens.length ? `${itens.length} · ${g.dica}` : "Nada aqui."}</span>
            </div>
            {itens.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted text-xs text-muted-foreground">
                      <th scope="col" className="px-3 py-2 font-semibold">Pedido</th>
                      <th scope="col" className="px-3 py-2 font-semibold">Cliente</th>
                      <th scope="col" className="px-3 py-2 font-semibold">Itens</th>
                      <th scope="col" className="px-3 py-2 font-semibold">Quando</th>
                      <th scope="col" className="px-3 py-2 font-semibold">Motorista</th>
                      <th scope="col" className="px-3 py-2"><span className="sr-only">Ação</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {itens.map((s) => {
                      const pend = s.status === "PENDENTE";
                      const tudo = s.itens.every((i) => conferido[i.id]);
                      return (
                        <tr key={s.id} className="align-top">
                          <th scope="row" className="whitespace-nowrap px-3 py-2 font-bold">{s.pedido.numero}<span className="block text-xs font-normal text-muted-foreground">{[s.pedido.codigo !== s.pedido.numero ? s.pedido.codigo : null, s.numero].filter(Boolean).join(" · ")}</span></th>
                          <td className="px-3 py-2">{s.cliente.nome}
                            {s.tipo === "ENTREGA" && s.cliente.endereco && <span className="block text-xs text-muted-foreground">{s.cliente.endereco}{s.cliente.telefone ? ` · ${s.cliente.telefone}` : ""}</span>}
                          </td>
                          <td className="px-3 py-1">
                            {s.itens.map((i) => (
                              <label key={i.id} className={cn("flex min-h-9 items-center gap-2 py-0.5", pend && "cursor-pointer")}>
                                {pend && <input type="checkbox" className="h-5 w-5 shrink-0" checked={!!conferido[i.id]} onChange={(e) => setConferido((c) => ({ ...c, [i.id]: e.target.checked }))} />}
                                <span className="min-w-0 flex-1">{i.descricao}</span>
                                <span className="whitespace-nowrap font-bold tabular-nums">{qtd(i.quantidade)} {i.un}</span>
                              </label>
                            ))}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                            {s.status === "ENTREGUE" ? `saiu ${hora(s.atualizadaEm)}` : s.dataEntrega ? `entrega ${diaIso(s.dataEntrega)}` : `${s.aPrazo ? "faturado a prazo" : "pago"} ${hora(s.criadaEm)}`}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{s.motorista ? `${s.motorista}${s.placa ? ` · ${s.placa}` : ""}` : "—"}</td>
                          <td className="whitespace-nowrap px-3 py-1.5 text-right">
                            {pend && (
                              <Button size="sm" disabled={!tudo || indo === s.id} title={tudo ? undefined : "Marque os itens conferidos"} onClick={() => agir(s, "saida")}>
                                {indo === s.id ? "Registrando…" : !tudo ? "Marque os itens" : s.tipo === "RETIRADA" ? "Entregar e dar baixa" : "Carregado: dar baixa"}
                              </Button>
                            )}
                            {s.status === "SAIU_PARA_ENTREGA" && <Button size="sm" variant="outline" disabled={indo === s.id} onClick={() => agir(s, "entregue")}>{indo === s.id ? "Registrando…" : "Cliente recebeu"}</Button>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

// ── Cargas ──────────────────────────────────────────────────────────────────

type Carga = { chave: string; data: string | null; motorista: string; motoristaId: string; placa: string | null; entregas: Saida[] };

function Cargas({ lista, motoristas, aviso, recarregar }: { lista: Saida[] | null; motoristas: Opcao[]; aviso: (m: string) => void; recarregar: () => Promise<void> }) {
  const [marcadas, setMarcadas] = useState<Record<string, boolean>>({});
  const [montando, setMontando] = useState(false);
  const [indo, setIndo] = useState<string | null>(null);
  const [carregar, setCarregar] = useState<Carga | null>(null);

  const entregas = useMemo(() => (lista ?? []).filter((s) => s.tipo === "ENTREGA" && s.status === "PENDENTE"), [lista]);
  const soltas = entregas.filter((s) => !s.motoristaId);
  const cargas = useMemo(() => {
    const m = new Map<string, Carga>();
    for (const s of entregas) {
      if (!s.motoristaId) continue;
      const chave = `${s.dataEntrega ?? ""}|${s.motoristaId}|${s.placa ?? ""}`;
      const c = m.get(chave) ?? { chave, data: s.dataEntrega, motorista: s.motorista ?? "", motoristaId: s.motoristaId, placa: s.placa, entregas: [] };
      c.entregas.push(s); m.set(chave, c);
    }
    const r = Array.from(m.values());
    for (const c of r) c.entregas.sort((a, b) => (a.ordemEntrega ?? 999) - (b.ordemEntrega ?? 999));
    return r.sort((a, b) => (a.data ?? "").localeCompare(b.data ?? "") || a.motorista.localeCompare(b.motorista, "pt-BR"));
  }, [entregas]);
  const escolhidas = soltas.filter((s) => marcadas[s.id]);

  async function tirar(s: Saida) {
    setIndo(s.id);
    const r = await postar("/api/pdv/expedicao/cargas", { acao: "tirar", minutaIds: [s.id] });
    setIndo(null);
    aviso(r.ok ? `${s.numero} saiu da carga.` : r.erro ?? "");
    if (r.ok) await recarregar();
  }

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div className="flex flex-wrap items-baseline gap-3">
          <h3 className="font-bold">Entregas sem carga</h3>
          <span className="text-sm text-muted-foreground">{soltas.length ? "Escolha as entregas que vão na mesma viagem, mesmo de clientes diferentes." : "Nada aqui."}</span>
          <div className="flex-1" />
          <Button disabled={escolhidas.length === 0} onClick={() => setMontando(true)}>Montar carga{escolhidas.length ? ` (${escolhidas.length})` : ""}</Button>
        </div>
        {soltas.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-muted text-xs text-muted-foreground">
                  <th scope="col" className="w-10 px-3 py-2">
                    <input type="checkbox" aria-label="Selecionar todas" className="h-4 w-4" checked={soltas.every((s) => marcadas[s.id])}
                      onChange={(e) => setMarcadas(Object.fromEntries(soltas.map((s) => [s.id, e.target.checked])))} />
                  </th>
                  <th scope="col" className={TH}>Entrega</th>
                  <th scope="col" className={TH}>Data</th>
                  <th scope="col" className={TH}>Cliente</th>
                  <th scope="col" className={TH}>Endereço</th>
                  <th scope="col" className={TH}>Itens</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {soltas.map((s) => (
                  <tr key={s.id} className={cn(marcadas[s.id] && "bg-blue-50 dark:bg-blue-500/10")}>
                    <td className="px-3 py-1.5"><input type="checkbox" aria-label={`Selecionar ${s.numero}`} className="h-4 w-4" checked={!!marcadas[s.id]} onChange={(e) => setMarcadas((m) => ({ ...m, [s.id]: e.target.checked }))} /></td>
                    <td className="whitespace-nowrap px-3 py-1.5"><span className="block font-semibold">{s.pedido.numero}</span><span className="block text-xs text-muted-foreground">{[s.pedido.codigo !== s.pedido.numero ? s.pedido.codigo : null, s.numero].filter(Boolean).join(" · ")}</span></td>
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{s.dataEntrega ? diaIso(s.dataEntrega) : "–"}</td>
                    <td className="px-3 py-1.5">{s.cliente.nome}</td>
                    <td className="px-3 py-1.5 text-muted-foreground">{s.cliente.endereco ?? "–"}</td>
                    <td className="px-3 py-1.5 text-muted-foreground">{s.itens.map((i) => `${qtd(i.quantidade)} ${i.un} ${i.descricao}`).join("; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="font-bold">Cargas montadas</h3>
        {cargas.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma carga a sair.</p>}
        <div className="grid gap-3 xl:grid-cols-2">
          {cargas.map((c) => (
            <article key={c.chave} className="space-y-3 rounded-xl border border-border bg-card p-4">
              <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p className="text-lg font-bold">{c.motorista}{c.placa && <span className="ml-2 text-sm font-normal text-muted-foreground">{c.placa}</span>}</p>
                <span className="text-sm text-muted-foreground">{c.data ? diaIso(c.data) : "sem data"} · {c.entregas.length} {c.entregas.length === 1 ? "entrega" : "entregas"}</span>
              </header>
              <ol className="divide-y divide-border rounded-lg border border-border text-sm">
                {c.entregas.map((s, i) => (
                  <li key={s.id} className="flex items-start gap-3 px-3 py-2">
                    <span className="w-5 font-bold tabular-nums text-muted-foreground">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p><span className="font-semibold">{s.cliente.nome}</span> <span className="text-muted-foreground">· {s.pedido.numero}{s.pedido.codigo && s.pedido.codigo !== s.pedido.numero ? ` · ${s.pedido.codigo}` : ""} · {s.numero}</span></p>
                      {s.cliente.endereco && <p className="text-xs text-muted-foreground">{s.cliente.endereco}</p>}
                      <p className="text-xs">{s.itens.map((x) => `${qtd(x.quantidade)} ${x.un} ${x.descricao}`).join("; ")}</p>
                    </div>
                    <button type="button" disabled={indo === s.id} onClick={() => void tirar(s)} className="text-xs font-semibold text-muted-foreground underline hover:text-foreground">Tirar</button>
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => imprimirRomaneio(c)}>Imprimir romaneio</Button>
                <div className="flex-1" />
                <Button onClick={() => setCarregar(c)}>Carregado: dar baixa</Button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {montando && (
        <MontarCarga entregas={escolhidas} motoristas={motoristas} fechar={() => setMontando(false)}
          montou={async (m) => { setMontando(false); setMarcadas({}); aviso(m); await recarregar(); }} />
      )}
      {carregar && <CarregarCarga carga={carregar} fechar={() => setCarregar(null)} feito={async (m) => { setCarregar(null); aviso(m); await recarregar(); }} />}
    </div>
  );
}

function MontarCarga({ entregas, motoristas, fechar, montou }: { entregas: Saida[]; motoristas: Opcao[]; fechar: () => void; montou: (m: string) => Promise<void> }) {
  const datas = Array.from(new Set(entregas.map((e) => e.dataEntrega).filter((d): d is string => !!d))).sort();
  const [data, setData] = useState(datas[0] ?? hojeIso());
  const [motorista, setMotorista] = useState("");
  const [placa, setPlaca] = useState("");
  const [ordem, setOrdem] = useState(entregas.map((e) => e.id));
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const porId = new Map(entregas.map((e) => [e.id, e]));
  const mover = (i: number, d: number) => setOrdem((o) => { const n = [...o]; const j = i + d; if (j < 0 || j >= n.length) return o; [n[i], n[j]] = [n[j], n[i]]; return n; });

  async function confirmar() {
    setIndo(true); setErro("");
    const r = await postar("/api/pdv/expedicao/cargas", { acao: "montar", minutaIds: ordem, dataEntrega: data, motoristaId: motorista, placa: placa.trim() || null });
    setIndo(false);
    if (!r.ok) { setErro(r.erro ?? ""); return; }
    await montou(`Carga montada: ${ordem.length} ${ordem.length === 1 ? "entrega" : "entregas"} para ${motoristas.find((m) => m.id === motorista)?.nome ?? ""}.`);
  }

  return (
    <Popup titulo="Montar carga" descricao="Uma viagem: dia, motorista e placa. Ajuste a ordem de entrega." fechar={fechar} largura="max-w-2xl">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm font-semibold"><span>Data da viagem</span><DatePicker value={data} onChange={setData} allowClear={false} className="w-full" /></label>
        <div className="space-y-1 text-sm font-semibold"><span>Motorista</span>
          <SelectMenu value={motorista} onChange={setMotorista} placeholder={motoristas.length ? "Escolher…" : "Nenhum motorista cadastrado"} title="Motorista"
            options={motoristas.map((m) => ({ value: m.id, label: m.nome }))} />
        </div>
        <label className="space-y-1 text-sm font-semibold"><span>Placa</span>
          <input value={placa} onChange={(e) => setPlaca(e.target.value.toUpperCase())} maxLength={10} placeholder="ABC1D23"
            className="h-10 w-full rounded-lg border border-border bg-card px-3 font-normal uppercase focus:outline-none focus:ring-2 focus:ring-ring" />
        </label>
      </div>
      {datas.length > 1 && <p className="mt-2 text-xs text-muted-foreground">As entregas tinham datas diferentes; todas passam para a data da viagem.</p>}
      <ol className="mt-4 divide-y divide-border rounded-lg border border-border text-sm">
        {ordem.map((id, i) => {
          const s = porId.get(id)!;
          return (
            <li key={id} className="flex items-center gap-3 px-3 py-1.5">
              <span className="w-5 font-bold tabular-nums text-muted-foreground">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate"><span className="font-semibold">{s.cliente.nome}</span> <span className="text-muted-foreground">· {s.numero}{s.cliente.endereco ? ` · ${s.cliente.endereco}` : ""}</span></span>
              <button type="button" aria-label={`Subir ${s.numero}`} disabled={i === 0} onClick={() => mover(i, -1)} className="rounded px-2 py-1 hover:bg-muted disabled:opacity-30">↑</button>
              <button type="button" aria-label={`Descer ${s.numero}`} disabled={i === ordem.length - 1} onClick={() => mover(i, 1)} className="rounded px-2 py-1 hover:bg-muted disabled:opacity-30">↓</button>
            </li>
          );
        })}
      </ol>
      {erro && <p role="alert" className="mt-3 text-sm text-danger">{erro}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={fechar}>Cancelar</Button>
        <Button disabled={indo || !data || !motorista} onClick={confirmar}>{indo ? "Montando…" : "Montar carga"}</Button>
      </div>
    </Popup>
  );
}

function CarregarCarga({ carga, fechar, feito }: { carga: Carga; fechar: () => void; feito: (m: string) => Promise<void> }) {
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  async function confirmar() {
    setIndo(true); setErro("");
    const ok: string[] = [];
    for (const s of carga.entregas) {
      const r = await postar(`/api/pdv/expedicao/${s.id}`, { acao: "saida" });
      if (!r.ok) { setIndo(false); setErro(`${s.numero}: ${r.erro}${ok.length ? ` (já carregadas: ${ok.join(", ")})` : ""}`); return; }
      ok.push(s.numero);
    }
    await feito(`Carga de ${carga.motorista} carregada: ${ok.join(", ")}. Estoque baixado.`);
  }
  return (
    <Popup titulo="Carregar a carga" descricao={`${carga.motorista}${carga.placa ? ` · ${carga.placa}` : ""}. Confira o material no caminhão: o estoque das ${carga.entregas.length} entregas sai agora.`} fechar={fechar}>
      {erro && <p role="alert" className="mb-3 text-sm text-danger">{erro}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={fechar}>Cancelar</Button>
        <Button disabled={indo} onClick={confirmar}>{indo ? "Registrando…" : "Confirmar carregamento"}</Button>
      </div>
    </Popup>
  );
}

function imprimirRomaneio(c: Carga) {
  const w = window.open("", "_blank", "width=900,height=700");
  if (!w) return;
  const linhas = c.entregas.map((s, i) => `<tr><td>${i + 1}</td><td><b>${esc(s.cliente.nome)}</b><br><small>${esc(s.cliente.endereco ?? "")}${s.cliente.telefone ? ` · ${esc(s.cliente.telefone)}` : ""}</small></td><td>${esc(s.pedido.numero)}<br><small>${esc([s.pedido.codigo !== s.pedido.numero ? s.pedido.codigo : null, s.numero].filter(Boolean).join(" · "))}</small></td><td>${s.itens.map((x) => `${qtd(x.quantidade)} ${esc(x.un)} ${esc(x.descricao)}`).join("<br>")}</td><td style="width:140px"></td></tr>`).join("");
  w.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Romaneio ${esc(c.motorista)}</title><style>body{font:13px system-ui,sans-serif;margin:24px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}th{background:#eee}small{color:#555}</style></head><body><h2>Romaneio de carga</h2><p>Motorista: <b>${esc(c.motorista)}</b> · Placa: <b>${esc(c.placa ?? "–")}</b> · Data: <b>${c.data ? diaIso(c.data) : "–"}</b></p><table><thead><tr><th>#</th><th>Cliente</th><th>Pedido</th><th>Itens</th><th>Recebido por</th></tr></thead><tbody>${linhas}</tbody></table></body></html>`);
  w.document.close(); w.focus(); w.print();
}
