"use client";

// PDV › 4. Fechamento: o caixa deste aparelho (abertura, sangria, suprimento e
// fechamento cego, em CaixaDoTurno) e os estornos das vendas recebidas nele.
// Mesmo caixa da Frente de caixa: a gaveta é do aparelho (IndexedDB).
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { useTabTitle } from "@/lib/tabs-context";
import { useSession } from "@/lib/session-context";
import { formatBRL } from "@/lib/utils";
import { mudarTurno } from "@/lib/pdv/banco";
import { enviarTurnos } from "@/lib/pdv/envio";
import CaixaDoTurno, { useTurno } from "@/components/pdv/CaixaDoTurno";

type Conta = { id: string; nome: string; tipo?: string; ativo?: boolean; compensacao?: boolean };
type Venda = {
  id: string; numero: string; codigo: string | null; total: number; criadoEm: string; cliente: string;
  estornavel: number; temPendente: boolean;
  itens: { id: string; descricao: string; quantidade: number; disponivel: number; pendente: number }[];
};

const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

export default function FechamentoPage() {
  useTabTitle("Fechamento");
  const { user } = useSession();
  const empresaId = user?.activeEmpresaId;
  const { turno, ultimo, pronto, recarregar } = useTurno(empresaId);
  const [contas, setContas] = useState<Conta[]>([]);
  const [vendas, setVendas] = useState<Venda[] | null>(null);
  const [semPermissao, setSemPermissao] = useState(false);
  const [alvo, setAlvo] = useState<Venda | null>(null);
  const [motivo, setMotivo] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [indo, setIndo] = useState(false);

  useEffect(() => {
    fetch("/api/financeiro/contas").then((r) => r.json()).then((j) => setContas(Array.isArray(j) ? j : (j.data ?? []))).catch(() => {});
  }, []);
  useEffect(() => { void enviarTurnos().then(recarregar); }, [recarregar]);
  const mudou = useCallback(async () => { await recarregar(); void enviarTurnos().then(recarregar); }, [recarregar]);

  const carregarVendas = useCallback(async () => {
    if (!turno) { setVendas(null); return; }
    const res = await fetch(`/api/pdv/estornos?turno=${turno.chave}`).catch(() => null);
    if (res?.status === 403) { setSemPermissao(true); return; }
    const j = await res?.json().catch(() => null);
    if (res?.ok) setVendas(j.data);
  }, [turno]);
  useEffect(() => { void carregarVendas(); }, [carregarVendas]);

  async function estornar() {
    if (!alvo || !turno) return;
    setIndo(true); setMsg(null);
    try {
      const res = await fetch("/api/pdv/estornos", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pedidoVendaId: alvo.id, turnoId: turno.chave, contaId: turno.contaId, motivo }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg({ ok: false, texto: j.error ?? "Não foi possível estornar." }); return; }
      const dinheiro: number = j.data.dinheiro ?? 0;
      // A saída da gaveta entra no caixa do aparelho: o esperado do fechamento cai junto.
      if (dinheiro > 0) {
        await mudarTurno(turno.chave, (t) => (t.fechamento ? null : {
          ...t, entradas: [...t.entradas, { ref: `${alvo.id}:estorno:${j.data.numero}`, forma: "Estorno (dinheiro)", valor: -dinheiro, dinheiro: true }],
        }));
        await mudou();
      }
      setMsg({ ok: true, texto: `Estorno ${j.data.numero}: devolva ${formatBRL(dinheiro)} da gaveta ao cliente.${j.data.aviso ? ` ${j.data.aviso}` : ""}` });
      setAlvo(null); setMotivo("");
      await carregarVendas();
    } catch { setMsg({ ok: false, texto: "Sem conexão. O estorno precisa de internet." }); }
    finally { setIndo(false); }
  }

  return (
    <div className="pb-10">
      <PageHeader title="Fechamento" subtitle="Sangria, suprimento, estorno e fechamento cego do caixa deste aparelho."
        breadcrumbs={[{ label: "PDV" }, { label: "4. Fechamento" }]}
        action={<Button variant="outline" asChild><Link href="/pdv/resumo">Fechamentos da loja</Link></Button>} />
      <div className="grid gap-6 px-8 xl:grid-cols-[minmax(0,560px)_1fr]">
        <section className="rounded-xl border border-border bg-card p-5 text-base">
          {!pronto || !empresaId || !user ? <p className="text-sm text-muted-foreground">Abrindo o caixa deste aparelho…</p> : (
            <CaixaDoTurno empresaId={empresaId} aparelho={`Caixa de ${user.nome}`} operador={user.nome} turno={turno} ultimo={ultimo}
              contas={contas.filter((c) => c.ativo !== false && !c.compensacao)} aoMudar={mudou} />
          )}
        </section>

        <section className="space-y-3">
          <div>
            <h2 className="font-bold text-foreground">Estornos</h2>
            <p className="text-sm text-muted-foreground">Devolve ao cliente, em dinheiro da gaveta, uma venda recebida neste caixa. O material volta ao estoque.</p>
          </div>
          {msg && <p role="status" className={msg.ok ? "rounded-lg bg-success/10 px-4 py-3 text-sm text-success" : "rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger"}>{msg.texto}</p>}
          {semPermissao ? <p className="text-sm text-muted-foreground">Estornar exige a permissão &quot;Estornar venda do caixa&quot; (supervisor).</p>
            : !turno ? <p className="text-sm text-muted-foreground">Abra o caixa para ver as vendas dele.</p>
            : vendas === null ? <p className="text-sm text-muted-foreground">Carregando vendas do caixa…</p>
            : vendas.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma venda recebida neste caixa ainda.</p> : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {vendas.map((v) => (
                <li key={v.id} className="space-y-2 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-sm font-bold">{v.codigo ?? v.numero}</span>
                    <span className="min-w-0 flex-1 truncate text-sm">{v.cliente} · {hora(v.criadoEm)}</span>
                    <span className="font-semibold tabular-nums">{formatBRL(v.total)}</span>
                    <Button size="sm" variant="outline" disabled={v.estornavel <= 0} onClick={() => { setAlvo(v); setMotivo(""); setMsg(null); }}>
                      {v.estornavel > 0 ? "Estornar" : v.temPendente ? "Aguarda saída" : "Estornada"}
                    </Button>
                  </div>
                  {alvo?.id === v.id && (
                    <div className="space-y-2 rounded-lg bg-muted/60 p-3 text-sm">
                      <p>Volta ao estoque: {v.itens.filter((i) => i.disponivel > 0).map((i) => `${i.descricao} (${i.disponivel.toLocaleString("pt-BR")})`).join(", ")}.</p>
                      {v.temPendente && <p className="text-muted-foreground">Itens que ainda não saíram (depósito ou entrega) ficam de fora: cancele a saída pelo Faturamento.</p>}
                      <p className="font-semibold">Devolver até {formatBRL(v.estornavel)} em dinheiro da gaveta.</p>
                      <input autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Motivo do estorno"
                        className="h-10 w-full rounded-lg border border-border bg-card px-3 focus:outline-none focus:ring-2 focus:ring-ring" />
                      <div className="flex gap-2">
                        <Button size="sm" disabled={indo || motivo.trim().length < 3} onClick={estornar}>{indo ? "Estornando…" : "Confirmar estorno"}</Button>
                        <Button size="sm" variant="ghost" onClick={() => setAlvo(null)}>Cancelar</Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
