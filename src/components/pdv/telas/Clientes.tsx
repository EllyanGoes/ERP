"use client";

// PDV › Clientes: cadastro rápido, histórico de compras e crédito.
import { useCallback, useEffect, useRef, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import CreditoDoCliente from "@/components/pdv/CreditoDoCliente";
import NovoCliente from "@/components/pdv/NovoCliente";
import Guardado from "@/components/pdv/Guardado";
import { lerPdv } from "@/lib/pdv/leitura";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { temChave } from "@/lib/nav-menu";
import { useSession } from "@/lib/session-context";
import { useTabTitle } from "@/lib/tabs-context";
import { cn, formatBRL } from "@/lib/utils";
import { UserPlus } from "lucide-react";

type Cliente = { id: string; nome: string; doc: string | null; saldo: number };
type Ficha = {
  id: string; nome: string; razaoSocial: string; doc: string | null; telefone: string | null; email: string | null; endereco: string | null;
  compras: number; totalComprado: number; ultimaCompra: string | null; emAberto: number; vencido: number;
  pedidos: { id: string; numero: string; data: string; total: number; forma: string | null; cancelado: boolean; pago: boolean; entregue: boolean; itens: { id: string; descricao: string; quantidade: number; un: string }[] }[];
};
const dia = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" });

export default function Clientes() {
  useTabTitle("Clientes");
  const { user } = useSession();
  const [q, setQ] = useState("");
  const [soCredito, setSoCredito] = useState(false);
  const [clientes, setClientes] = useState<Cliente[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [aba, setAba] = useState<"compras" | "credito">("compras");
  const [novo, setNovo] = useState(false);
  const [aviso, setAviso] = useState("");
  const [erro, setErro] = useState("");
  const [guardado, setGuardado] = useState<string | null>(null);

  const listar = useCallback(async () => {
    const r = await lerPdv<Cliente[]>(`/api/pdv/clientes?q=${encodeURIComponent(q)}${soCredito ? "&credito=1" : ""}`);
    if (r.ok) { setClientes(r.data); setGuardado(r.guardado); setErro(""); } else setErro(r.erro);
  }, [q, soCredito]);
  useEffect(() => { const t = setTimeout(listar, q ? 300 : 0); return () => clearTimeout(t); }, [listar, q]);

  const atual = useRef<string | null>(null);
  const abrir = useCallback(async (id: string) => {
    if (atual.current !== id) setFicha(null);
    atual.current = id;
    setSel(id);
    const r = await lerPdv<Ficha>(`/api/pdv/clientes?id=${id}`);
    if (atual.current !== id) return; // trocou de cliente enquanto carregava
    if (r.ok) { setFicha(r.data); setGuardado(r.guardado); setErro(""); } else setErro(r.erro);
  }, []);

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Clientes" subtitle="Cadastro rápido, compras e crédito. O cadastro completo fica em Cadastros."
        breadcrumbs={[{ label: "PDV" }, { label: "Clientes" }]}
        action={temChave(user, "pdv.clientes.inserir") && <Button onClick={() => setNovo(true)}><UserPlus className="mr-1 h-4 w-4" />Novo cliente</Button>} />
      {erro && <p role="alert" className="mx-8 mb-4 rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
      {guardado && <div className="mx-8 mb-4"><Guardado quando={guardado} /></div>}
      {aviso && <p role="status" className="mx-8 mb-4 rounded-lg bg-info/10 px-4 py-3 text-sm text-foreground">{aviso}</p>}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 px-8 pb-8 lg:grid-cols-[340px_1fr]">
        <section className="flex min-h-0 flex-col rounded-xl border border-border bg-card">
          <div className="space-y-2 border-b border-border p-3">
            <input type="search" aria-label="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome ou CPF/CNPJ"
              className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
            <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={soCredito} onChange={(e) => setSoCredito(e.target.checked)} /> Só quem tem crédito</label>
          </div>
          <div className="flex-1 divide-y divide-border overflow-y-auto">
            {clientes?.length === 0 && <p className="px-4 py-8 text-sm text-muted-foreground">Nenhum cliente encontrado.</p>}
            {clientes?.map((c) => (
              <button key={c.id} type="button" onClick={() => { setAviso(""); void abrir(c.id); }} className={cn("flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted", sel === c.id && "bg-info/10")}>
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{c.nome}</span>{c.doc && <span className="text-xs text-muted-foreground">{c.doc}</span>}</span>
                {c.saldo > 0 && <span className="whitespace-nowrap text-right text-sm font-bold tabular-nums">{formatBRL(c.saldo)}<span className="block text-xs font-normal text-muted-foreground">crédito</span></span>}
              </button>
            ))}
            {clientes?.length === 50 && <p className="px-4 py-3 text-xs text-muted-foreground">Mostrando 50. Busque pelo nome para achar os outros.</p>}
          </div>
        </section>

        <section className="min-h-0 overflow-y-auto rounded-xl border border-border bg-card p-5">
          {!sel ? <p className="py-16 text-center text-muted-foreground">Escolha um cliente para ver as compras e o crédito.</p>
          : !ficha ? <p className="py-16 text-center text-muted-foreground">Carregando…</p> : (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-bold">{ficha.nome}</h2>
                <p className="text-sm text-muted-foreground">{[ficha.razaoSocial !== ficha.nome && ficha.razaoSocial, ficha.doc, ficha.telefone, ficha.email].filter(Boolean).join(", ") || "Sem contato no cadastro"}</p>
                {ficha.endereco && <p className="text-sm text-muted-foreground">{ficha.endereco}</p>}
              </div>
              <dl className="flex flex-wrap gap-x-10 gap-y-3">
                <div><dt className="text-sm text-muted-foreground">Compras</dt><dd className="text-xl font-bold tabular-nums">{ficha.compras}</dd></div>
                <div><dt className="text-sm text-muted-foreground">Total comprado</dt><dd className="text-xl font-bold tabular-nums">{formatBRL(ficha.totalComprado)}</dd></div>
                <div><dt className="text-sm text-muted-foreground">Última compra</dt><dd className="text-xl font-bold tabular-nums">{ficha.ultimaCompra ? dia(ficha.ultimaCompra) : "Nunca"}</dd></div>
                <div><dt className="text-sm text-muted-foreground">Deve à loja</dt><dd className="text-xl font-bold tabular-nums">{formatBRL(ficha.emAberto)}{ficha.vencido > 0 && <span className="block text-sm font-semibold text-danger">{formatBRL(ficha.vencido)} vencido</span>}</dd></div>
              </dl>
              {temChave(user, "pdv.creditos.ver") && (
                <div role="group" aria-label="Ver" className="flex gap-2">
                  <Button size="sm" variant={aba === "compras" ? "default" : "outline"} aria-pressed={aba === "compras"} onClick={() => setAba("compras")}>Compras</Button>
                  <Button size="sm" variant={aba === "credito" ? "default" : "outline"} aria-pressed={aba === "credito"} onClick={() => setAba("credito")}>Crédito</Button>
                </div>
              )}
              {aba === "credito" && temChave(user, "pdv.creditos.ver")
                ? <CreditoDoCliente key={ficha.id} clienteId={ficha.id} aoMudar={() => { void listar(); void abrir(ficha.id); }} />
                : ficha.pedidos.length === 0 ? <p className="text-muted-foreground">Nenhuma compra nesta loja ainda.</p> : (
                  <ul className="divide-y divide-border border-y border-border">
                    {ficha.pedidos.map((p) => (
                      <li key={p.id} className={cn("flex flex-wrap gap-x-5 gap-y-1 py-3 text-sm", p.cancelado && "text-muted-foreground")}>
                        <span className="w-24 tabular-nums">{dia(p.data)}<span className="block font-semibold">{p.numero}</span></span>
                        <span className="min-w-0 flex-1">
                          {p.itens.map((i) => <span key={i.id} className="block">{i.quantidade.toLocaleString("pt-BR")} {i.un} {i.descricao}</span>)}
                          <span className="text-muted-foreground">{[p.forma, p.cancelado ? "cancelado" : p.pago ? "pago" : "não pago", !p.cancelado && (p.entregue ? "entregue" : "a entregar")].filter(Boolean).join(", ")}</span>
                        </span>
                        <span className={cn("font-semibold tabular-nums", p.cancelado && "line-through")}>{formatBRL(p.total)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              {aba === "compras" && ficha.pedidos.length === 30 && <p className="text-xs text-muted-foreground">Mostrando as 30 últimas.</p>}
            </div>
          )}
        </section>
      </div>
      <Dialog open={novo} onOpenChange={setNovo}>
        <DialogContent className="max-h-[92vh] overflow-y-auto p-6 sm:max-w-3xl">
          <DialogHeader><DialogTitle>Novo cliente</DialogTitle></DialogHeader>
          <NovoCliente cancelar={() => setNovo(false)} aoCriar={(c) => { window.dispatchEvent(new CustomEvent("pdv-cliente", { detail: c })); setNovo(false); setAviso(c.aviso ?? `${c.nome} cadastrado.`); void listar(); void abrir(c.id); }} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
