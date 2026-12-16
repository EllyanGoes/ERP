"use client";

// PDV › Crédito de Clientes: saldo, extrato, entrada de dinheiro (adiantamento
// ou conta corrente) e troca/devolução que vira crédito. O uso é no Caixa.
import { useCallback, useEffect, useRef, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import DevolucaoButton from "@/components/pedidos-venda/DevolucaoButton";
import { useTabTitle } from "@/lib/tabs-context";
import { useSession } from "@/lib/session-context";
import { cn, formatBRL, parseDecimal } from "@/lib/utils";
import { mudarTurno } from "@/lib/pdv/banco";
import { useTurno } from "@/components/pdv/CaixaDoTurno";
import type { TurnoEntrada } from "@/lib/pdv/tipos";

type Cliente = { id: string; nome: string; doc: string | null; saldo: number };
type Linha = { id: string; tipo: string; numero: string; data: string; valor: number; cancelado: boolean; observacoes: string | null; forma: string | null; podeEstornar: boolean };
type Detalhe = { saldo: number; extrato: Linha[]; vendas: { id: string; numero: string; dataEmissao: string; valorTotal: number }[] };

const TIPO: Record<string, string> = {
  ADIANTAMENTO: "Adiantamento", CONTA_CORRENTE: "Conta corrente", DEVOLUCAO: "Troca ou devolução",
  ESTORNO_USO: "Devolvido por venda cancelada", USO: "Usado em venda",
};
const CAMPO = "h-10 w-full rounded-lg border border-border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

export default function CreditosPage() {
  useTabTitle("Crédito de Clientes");
  const { user } = useSession();
  const pode = (acao: string) => {
    const chave = `pdv.creditos.${acao}`;
    return user?.perfil === "ADMIN" || !!user?.modulos.some((m) => m === "*" || m === chave || chave.startsWith(m + "."));
  };
  const [q, setQ] = useState("");
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [sel, setSel] = useState<Cliente | null>(null);
  const [det, setDet] = useState<Detalhe | null>(null);
  const [erro, setErro] = useState("");

  const listar = useCallback(async (texto: string) => {
    const res = await fetch(`/api/pdv/creditos?q=${encodeURIComponent(texto)}`).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (res?.ok) { setClientes(j.data); setErro(""); } else setErro(j?.error ?? "Não foi possível carregar os clientes.");
  }, []);
  useEffect(() => { const t = setTimeout(() => listar(q), q ? 300 : 0); return () => clearTimeout(t); }, [q, listar]);

  const selAtual = useRef("");
  const abrir = useCallback(async (c: Cliente) => {
    selAtual.current = c.id;
    setSel(c); setDet(null);
    const res = await fetch(`/api/pdv/creditos?clienteId=${c.id}`).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (selAtual.current !== c.id) return; // trocou de cliente enquanto carregava
    if (res?.ok) setDet(j.data); else setErro(j?.error ?? "Não foi possível abrir o extrato.");
  }, []);
  const atualizar = () => { if (sel) void abrir(sel); void listar(q); };

  // Dinheiro que entra ou volta por aqui também é do caixa aberto neste computador.
  const { turno } = useTurno(user?.activeEmpresaId);
  const noCaixa = async (e: TurnoEntrada) => { if (turno) await mudarTurno(turno.chave, (t) => (t.fechamento ? null : { ...t, entradas: [...t.entradas, e] })); };

  async function estornar(l: Linha) {
    if (!confirm(`Cancelar o crédito ${l.numero} de ${formatBRL(l.valor)}? O valor também sai do caixa.`)) return;
    const res = await fetch(`/api/pdv/creditos/${l.id}/estornar`, { method: "POST" }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (!res?.ok) setErro(j?.error ?? "Não foi possível cancelar.");
    else if (l.forma) await noCaixa({ ref: l.id, forma: l.forma, valor: -l.valor, dinheiro: !!j?.dinheiro });
    atualizar();
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Crédito de Clientes" subtitle="Dinheiro que o cliente deixou ou que voltou de uma troca. Ele usa no caixa, nas próximas compras."
        breadcrumbs={[{ label: "PDV" }, { label: "Crédito de Clientes" }]} />
      {erro && <p role="alert" className="mx-8 mb-4 rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 px-8 pb-8 lg:grid-cols-[340px_1fr]">
        <section className="flex min-h-0 flex-col rounded-xl border border-border bg-card">
          <div className="border-b border-border p-3">
            <input type="search" aria-label="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome ou CPF/CNPJ" className={CAMPO} />
          </div>
          <div className="flex-1 divide-y divide-border overflow-y-auto">
            {clientes.length === 0 && <p className="px-4 py-8 text-sm text-muted-foreground">{q ? "Nenhum cliente encontrado." : "Nenhum cliente com saldo. Busque pelo nome para lançar."}</p>}
            {clientes.map((c) => (
              <button key={c.id} onClick={() => abrir(c)} className={cn("flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted", sel?.id === c.id && "bg-info/10")}>
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{c.nome}</span>{c.doc && <span className="text-xs text-muted-foreground">{c.doc}</span>}</span>
                <span className={cn("text-sm tabular-nums", c.saldo > 0 ? "font-bold" : "text-muted-foreground")}>{formatBRL(c.saldo)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="min-h-0 overflow-y-auto rounded-xl border border-border bg-card p-5">
          {!sel ? <p className="py-16 text-center text-muted-foreground">Escolha um cliente para ver o extrato ou lançar crédito.</p>
          : !det ? <p className="py-16 text-center text-muted-foreground">Carregando…</p> : (
            <div className="space-y-7">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <h2 className="text-lg font-bold">{sel.nome}</h2>
                <div className="text-right"><p className="text-sm text-muted-foreground">Saldo disponível</p><p className="text-3xl font-bold tabular-nums">{formatBRL(det.saldo)}</p></div>
              </div>
              {pode("inserir") && <NovoCredito key={sel.id} clienteId={sel.id} turnoId={turno?.chave ?? null} noCaixa={noCaixa} feito={atualizar} />}
              {pode("inserir") && det.vendas.length > 0 && (
                <div className="space-y-2">
                  <h3 className="font-semibold">Troca ou devolução</h3>
                  <p className="text-sm text-muted-foreground">Escolha a venda. O material volta para o estoque e o valor vira crédito.</p>
                  <ul className="divide-y divide-border border-y border-border">
                    {det.vendas.map((v) => (
                      <li key={v.id} className="flex flex-wrap items-center gap-4 py-2 text-sm">
                        <span className="font-mono font-bold">{v.numero}</span>
                        <span className="text-muted-foreground">{new Date(v.dataEmissao).toLocaleDateString("pt-BR", { timeZone: "UTC" })}</span>
                        <span className="flex-1 tabular-nums">{formatBRL(v.valorTotal)}</span>
                        <DevolucaoButton pedidoVendaId={v.id} pedidoNumero={v.numero} soCredito onDone={atualizar} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="space-y-2">
                <h3 className="font-semibold">Extrato</h3>
                {det.extrato.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum movimento.</p> : (
                  <ul className="divide-y divide-border border-y border-border">
                    {det.extrato.map((l) => (
                      <li key={l.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm", l.cancelado && "text-muted-foreground")}>
                        <span className="w-20 text-muted-foreground">{new Date(l.data).toLocaleDateString("pt-BR")}</span>
                        <span className="min-w-0 flex-1">
                          <span className={l.cancelado ? "line-through" : ""}>{TIPO[l.tipo] ?? l.tipo}</span> <span className="text-muted-foreground">{l.numero}{l.forma ? `, ${l.forma}` : ""}{l.cancelado ? ", cancelado" : ""}</span>
                          {l.observacoes && <span className="block text-xs text-muted-foreground">{l.observacoes}</span>}
                        </span>
                        <span className={cn("font-semibold tabular-nums", l.cancelado && "line-through")}>{l.valor > 0 ? "+" : "−"} {formatBRL(Math.abs(l.valor))}</span>
                        {l.podeEstornar && pode("excluir") && <Button variant="outline" size="sm" onClick={() => estornar(l)}>Cancelar</Button>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function NovoCredito({ clienteId, turnoId, noCaixa, feito }: { clienteId: string; turnoId: string | null; noCaixa: (e: TurnoEntrada) => Promise<void>; feito: () => void }) {
  const [origem, setOrigem] = useState<"ADIANTAMENTO" | "CONTA_CORRENTE">("ADIANTAMENTO");
  const [valor, setValor] = useState("");
  const [forma, setForma] = useState("");
  const [conta, setConta] = useState("");
  const [obs, setObs] = useState("");
  const [formas, setFormas] = useState<{ nome: string; tipo?: string; ativo?: boolean }[]>([]);
  const [contas, setContas] = useState<{ id: string; nome: string; tipo?: string }[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [indo, setIndo] = useState(false);
  const chave = useRef(crypto.randomUUID());

  useEffect(() => {
    fetch("/api/suprimentos/formas-pagamento").then((r) => r.json()).then((j) => setFormas((Array.isArray(j) ? j : j.data ?? []).filter((x: { tipo?: string; ativo?: boolean }) => x.ativo !== false && !x.tipo?.startsWith("CARTAO")))).catch(() => {});
    fetch("/api/financeiro/contas").then((r) => r.json()).then((j) => setContas((j.data ?? []).filter((c: { ativo?: boolean; compensacao?: boolean; tipo?: string }) => c.ativo !== false && !c.compensacao && c.tipo !== "CARTAO"))).catch(() => {});
  }, []);

  function escolherForma(nome: string) {
    setForma(nome);
    const dinheiro = formas.find((f) => f.nome === nome)?.tipo === "DINHEIRO";
    setConta(dinheiro ? contas.find((c) => c.tipo === "CAIXA")?.id ?? "" : "");
  }

  async function lancar(e: React.FormEvent) {
    e.preventDefault();
    const v = parseDecimal(valor);
    if (!(v > 0)) { setMsg({ ok: false, texto: "Informe o valor." }); return; }
    setIndo(true); setMsg(null);
    try {
      const res = await fetch("/api/pdv/creditos", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chave: chave.current, clienteId, origem, valor: v, forma, contaBancariaId: conta, observacoes: obs || null, pdvTurnoId: turnoId }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg({ ok: false, texto: j.error ?? "Não foi possível lançar." }); return; }
      await noCaixa({ ref: chave.current, forma, valor: v, dinheiro: formas.find((f) => f.nome === forma)?.tipo === "DINHEIRO" });
      chave.current = crypto.randomUUID();
      setValor(""); setObs("");
      setMsg({ ok: true, texto: `Crédito ${j.data.numero} lançado: ${formatBRL(v)}.` });
      feito();
    } catch { setMsg({ ok: false, texto: "Sem conexão. Tente de novo: o crédito não será lançado duas vezes." }); }
    finally { setIndo(false); }
  }

  return (
    <form onSubmit={lancar} className="space-y-4">
      <h3 className="font-semibold">Receber dinheiro como crédito</h3>
      <div role="group" aria-label="Tipo" className="flex flex-wrap gap-2">
        {(["ADIANTAMENTO", "CONTA_CORRENTE"] as const).map((o) => (
          <Button key={o} type="button" aria-pressed={origem === o} variant={origem === o ? "default" : "outline"} onClick={() => setOrigem(o)}>{TIPO[o]}</Button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <label className="space-y-1.5 text-sm font-medium">Valor (R$)<input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value.replace(/[^0-9.,]/g, ""))} placeholder="0,00" className={cn(CAMPO, "text-right font-normal")} /></label>
        <label className="space-y-1.5 text-sm font-medium">Forma<ComboboxWithCreate value={forma} onChange={escolherForma} noneLabel="— Selecionar —" triggerClassName="h-10 rounded-lg font-normal" options={formas.map((f) => ({ value: f.nome, label: f.nome }))} /></label>
        <label className="space-y-1.5 text-sm font-medium">Conta que recebeu<ComboboxWithCreate value={conta} onChange={setConta} noneLabel="— Selecionar —" triggerClassName="h-10 rounded-lg font-normal" options={contas.map((c) => ({ value: c.id, label: c.nome }))} /></label>
        <label className="space-y-1.5 text-sm font-medium">Observação<input value={obs} maxLength={300} onChange={(e) => setObs(e.target.value)} className={cn(CAMPO, "font-normal")} /></label>
      </div>
      {msg && <p role="status" className={cn("text-sm", msg.ok ? "text-success" : "text-danger")}>{msg.texto}</p>}
      <Button type="submit" disabled={indo || !valor || !forma || !conta}>{indo ? "Lançando…" : "Lançar crédito"}</Button>
    </form>
  );
}
