"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertTriangle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Loader2, MapPin, MessageCircle, Package, Phone, RefreshCw, Truck,
} from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { cn } from "@/lib/utils";

// Entregas no app (M4 — docs/mobile-web-prd.md): o roteiro do dia por
// motorista, com as atrasadas no topo, e as ações de campo "Saiu para entrega"
// e "Entregue". Tudo passa por PATCH /api/comercial/minutas/<id> — a mesma
// regra do desktop (baixa de estoque na saída, conclusão do pedido na entrega).
// Montar/arrastar o roteiro continua na Agenda de Entregas do desktop.

type Status = "PENDENTE" | "SAIU_PARA_ENTREGA" | "ENTREGUE" | "CANCELADA";
type Minuta = {
  id: string; numero: string; numeroFisico: string | null; status: Status; tipo: "ENTREGA" | "RETIRADA";
  dataEntrega: string | null; ordemEntrega: number | null; placa: string | null; observacoes: string | null;
  motorista: { id: string; nome: string } | null;
  localEstoque: { id: string; nome: string } | null;
  pedidoVenda: {
    id: string; numero: string;
    cliente: {
      id: string; razaoSocial: string; nomeFantasia: string | null; cidade: string | null; bairro: string | null;
      logradouro: string | null; numero: string | null; estado: string | null; telefone: string | null; celular: string | null;
    } | null;
  };
  itens: { id: string; quantidade: string | number; item: { descricao: string }; unidade: { sigla: string } | null }[];
};

const hojeISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somaDias = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diaDe = (s: string | null) => (s ? s.slice(0, 10) : null);
const fmtQtd = (n: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 }).format(n);
const fmtDia = (iso: string) => new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
const soDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

const STATUS: Record<Status, { label: string; cls: string }> = {
  PENDENTE: { label: "Pendente", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
  SAIU_PARA_ENTREGA: { label: "Saiu p/ entrega", cls: "bg-info/10 text-info" },
  ENTREGUE: { label: "Entregue", cls: "bg-success/10 text-success" },
  CANCELADA: { label: "Cancelada", cls: "bg-danger/10 text-danger" },
};

async function carregar(url: string): Promise<Minuta[]> {
  const r = await fetch(url);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 403 ? "Você não tem acesso às entregas (comercial)." : j.error || "Não foi possível carregar.");
  return j.data;
}

export default function EntregasMobile() {
  const hoje = hojeISO();
  const [dia, setDia] = useState(hoje);
  const [doDia, setDoDia] = useState<Minuta[] | null>(null);
  const [abertas, setAbertas] = useState<Minuta[]>([]);
  const [erro, setErro] = useState("");
  const [motorista, setMotorista] = useState<string>(""); // "" = todos, "-" = sem motorista
  const [acao, setAcao] = useState<{ m: Minuta; para: Status } | null>(null);
  const [aviso, setAviso] = useState("");

  const recarregar = useCallback(async () => {
    setErro("");
    try {
      const [a, b, c] = await Promise.all([
        carregar(`/api/comercial/minutas?dataFrom=${dia}T00:00:00.000Z&dataTo=${dia}T23:59:59.999Z`),
        carregar("/api/comercial/minutas?status=PENDENTE"),
        carregar("/api/comercial/minutas?status=SAIU_PARA_ENTREGA"),
      ]);
      setDoDia(a.filter((m) => m.status !== "CANCELADA"));
      setAbertas([...b, ...c]);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Sem conexão.");
      setDoDia((d) => d ?? []);
    }
  }, [dia]);

  useEffect(() => { setDoDia(null); recarregar(); }, [recarregar]);
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === "visible") recarregar(); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [recarregar]);

  // Atrasadas: abertas com data prevista antes de hoje (só na visão de hoje).
  const atrasadas = useMemo(
    () => (dia === hoje ? abertas.filter((m) => { const d = diaDe(m.dataEntrega); return d !== null && d < hoje; }) : []),
    [abertas, dia, hoje],
  );
  const semData = useMemo(() => abertas.filter((m) => !m.dataEntrega).length, [abertas]);

  const todas = useMemo(() => [...atrasadas, ...(doDia ?? [])], [atrasadas, doDia]);
  const motoristas = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of todas) if (m.motorista) map.set(m.motorista.id, m.motorista.nome);
    return Array.from(map, ([id, nome]) => ({ id, nome })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [todas]);
  const filtra = (m: Minuta) => motorista === "" || (motorista === "-" ? !m.motorista : m.motorista?.id === motorista);

  // Grupos do dia: por motorista (retiradas à parte), na ordem do roteiro.
  const grupos = useMemo(() => {
    const g = new Map<string, { titulo: string; lista: Minuta[] }>();
    for (const m of (doDia ?? []).filter(filtra)) {
      const chave = m.tipo === "RETIRADA" ? "~ret" : m.motorista?.id ?? "~sem";
      const titulo = m.tipo === "RETIRADA" ? "Retiradas no balcão" : m.motorista?.nome ?? "Sem motorista";
      if (!g.has(chave)) g.set(chave, { titulo, lista: [] });
      g.get(chave)!.lista.push(m);
    }
    const ordem = (m: Minuta) => (m.status === "ENTREGUE" ? 1e6 : 0) + (m.ordemEntrega ?? 9999);
    return Array.from(g, ([chave, v]) => ({ chave, ...v, lista: v.lista.sort((a, b) => ordem(a) - ordem(b)) }))
      .sort((a, b) => (a.chave.startsWith("~") ? 1 : 0) - (b.chave.startsWith("~") ? 1 : 0) || a.titulo.localeCompare(b.titulo, "pt-BR"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doDia, motorista]);

  const doDiaFiltradas = (doDia ?? []).filter(filtra);
  const feitas = doDiaFiltradas.filter((m) => m.status === "ENTREGUE").length;

  async function confirmar(): Promise<string | null> {
    if (!acao) return null;
    const r = await fetch(`/api/comercial/minutas/${acao.m.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: acao.para }),
    }).catch(() => null);
    if (!r) return "Sem conexão. Tente de novo quando tiver sinal.";
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      return (j.error || "Não foi possível mudar a situação.") + " Se precisar ajustar itens ou local, abra a minuta na versão completa.";
    }
    setAviso(`${acao.m.numeroFisico ? `Minuta ${acao.m.numeroFisico}` : acao.m.numero}: ${acao.para === "ENTREGUE" ? "entregue ✓" : "saiu para entrega"}`);
    setTimeout(() => setAviso(""), 3500);
    await recarregar();
    return null;
  }

  return (
    <>
      <MobileHeader
        title="Entregas"
        subtitle={dia === hoje ? "Hoje" : fmtDia(dia)}
        actions={
          <button type="button" onClick={() => { setDoDia(null); recarregar(); }} aria-label="Atualizar" className="flex h-10 w-10 items-center justify-center rounded-full active:bg-muted">
            <RefreshCw className="h-5 w-5" />
          </button>
        }
      />
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 space-y-2 border-b border-border bg-muted/90 p-3 backdrop-blur">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setDia((d) => somaDias(d, -1))} aria-label="Dia anterior" className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card active:bg-muted">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <input type="date" value={dia} onChange={(e) => e.target.value && setDia(e.target.value)}
            className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-card px-3 text-center text-sm font-medium" />
          <button type="button" onClick={() => setDia((d) => somaDias(d, 1))} aria-label="Próximo dia" className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card active:bg-muted">
            <ChevronRight className="h-5 w-5" />
          </button>
          {dia !== hoje && (
            <button type="button" onClick={() => setDia(hoje)} className="h-10 rounded-xl border border-border bg-card px-3 text-sm font-medium active:bg-muted">Hoje</button>
          )}
        </div>
        {(motoristas.length > 0 || todas.some((m) => !m.motorista && m.tipo !== "RETIRADA")) && (
          <div className="-mx-3 flex gap-2 overflow-x-auto px-3 [scrollbar-width:none]">
            {[{ id: "", nome: "Todos" }, ...motoristas, ...(todas.some((m) => !m.motorista) ? [{ id: "-", nome: "Sem motorista" }] : [])].map((o) => (
              <button key={o.id || "todos"} type="button" onClick={() => setMotorista(o.id)}
                className={cn("h-9 shrink-0 rounded-full border px-3 text-sm font-medium", motorista === o.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card")}>
                {o.nome}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-5 p-4">
        {aviso && <p className="rounded-xl bg-success/10 px-4 py-3 text-sm font-medium text-success" role="status">{aviso}</p>}
        {erro && <p className="rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}

        {doDia === null ? (
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <>
            {doDiaFiltradas.length > 0 && (
              <div className="rounded-2xl border border-border bg-card p-3 shadow-sm">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-medium">{feitas} de {doDiaFiltradas.length} concluídas</span>
                  <span className="text-xs text-muted-foreground">{doDiaFiltradas.filter((m) => m.status === "SAIU_PARA_ENTREGA").length} em rota</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-success transition-all" style={{ width: `${(feitas / doDiaFiltradas.length) * 100}%` }} />
                </div>
              </div>
            )}

            {atrasadas.filter(filtra).length > 0 && (
              <Grupo titulo="Atrasadas" alerta>
                {atrasadas.filter(filtra).map((m) => <Cartao key={m.id} m={m} atrasada onAcao={(para) => setAcao({ m, para })} />)}
              </Grupo>
            )}

            {grupos.map((g) => (
              <Grupo key={g.chave} titulo={g.titulo} contagem={`${g.lista.filter((m) => m.status === "ENTREGUE").length}/${g.lista.length}`}>
                {g.lista.map((m, i) => <Cartao key={m.id} m={m} parada={m.tipo === "RETIRADA" ? undefined : i + 1} onAcao={(para) => setAcao({ m, para })} />)}
              </Grupo>
            ))}

            {doDiaFiltradas.length === 0 && atrasadas.filter(filtra).length === 0 && !erro && (
              <div className="flex flex-col items-center gap-2 py-12 text-center">
                <Truck className="h-8 w-8 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">Nenhuma entrega {dia === hoje ? "para hoje" : `em ${fmtDia(dia)}`}.</p>
              </div>
            )}

            {semData > 0 && (
              <p className="text-center text-xs text-muted-foreground">
                {semData} minuta{semData === 1 ? "" : "s"} sem data — agende na Agenda de Entregas (versão completa).
              </p>
            )}
          </>
        )}
      </div>

      <ConfirmarAcao acao={acao} onCancelar={() => setAcao(null)} onConfirmar={async () => { const e = await confirmar(); if (!e) setAcao(null); return e; }} />
    </>
  );
}

function Grupo({ titulo, contagem, alerta, children }: { titulo: string; contagem?: string; alerta?: boolean; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between px-1">
        <h2 className={cn("flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide", alerta ? "text-danger" : "text-muted-foreground")}>
          {alerta && <AlertTriangle className="h-3.5 w-3.5" />}{titulo}
        </h2>
        {contagem && <span className="text-xs tabular-nums text-muted-foreground">{contagem}</span>}
      </div>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function Cartao({ m, parada, atrasada, onAcao }: { m: Minuta; parada?: number; atrasada?: boolean; onAcao: (para: Status) => void }) {
  const [aberto, setAberto] = useState(false);
  const c = m.pedidoVenda.cliente;
  const nome = c ? c.nomeFantasia || c.razaoSocial : "—";
  const endereco = c ? [[c.logradouro, c.numero].filter(Boolean).join(", "), c.bairro, [c.cidade, c.estado].filter(Boolean).join("/")].filter(Boolean).join(" · ") : "";
  const fone = c?.celular || c?.telefone || null;
  const wa = soDigitos(c?.celular).length >= 10 ? `https://wa.me/55${soDigitos(c?.celular).replace(/^55(?=\d{10,11}$)/, "")}` : null;
  const st = STATUS[m.status];
  const feita = m.status === "ENTREGUE";
  const retirada = m.tipo === "RETIRADA";

  return (
    <article className={cn("overflow-hidden rounded-2xl border bg-card shadow-sm", atrasada ? "border-danger/40" : "border-border", feita && "opacity-70")}>
      <button type="button" onClick={() => setAberto((v) => !v)} aria-expanded={aberto} className="flex w-full items-start gap-3 p-3 text-left active:bg-muted">
        <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
          feita ? "bg-success/15 text-success" : retirada ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary")}>
          {feita ? <CheckCircle2 className="h-4 w-4" /> : retirada ? <Package className="h-4 w-4" /> : parada ?? <Truck className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold leading-snug">{nome}</p>
            <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", st.cls)}>{st.label}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {m.numeroFisico ? `Minuta ${m.numeroFisico}` : m.numero} · {m.pedidoVenda.numero}
            {atrasada && m.dataEntrega ? ` · era p/ ${fmtDia(m.dataEntrega.slice(0, 10))}` : ""}
          </p>
          {endereco && !retirada && <p className="mt-1 text-sm text-muted-foreground">{endereco}</p>}
          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            {m.itens.length} {m.itens.length === 1 ? "item" : "itens"}{m.localEstoque ? ` · sai de ${m.localEstoque.nome}` : ""}{m.placa ? ` · ${m.placa}` : ""}
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", aberto && "rotate-180")} />
          </p>
        </div>
      </button>

      {aberto && (
        <div className="border-t border-border bg-muted/30 px-3 py-2">
          <ul className="space-y-1">
            {m.itens.map((i) => (
              <li key={i.id} className="flex justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">{i.item.descricao}</span>
                <span className="shrink-0 font-medium tabular-nums">{fmtQtd(Number(i.quantidade))} {i.unidade?.sigla ?? ""}</span>
              </li>
            ))}
          </ul>
          {m.observacoes && <p className="mt-2 whitespace-pre-line rounded-lg bg-card px-2 py-1.5 text-xs">{m.observacoes}</p>}
          <a href={`/m/pedidos/${m.pedidoVenda.id}`} className="mt-2 inline-block text-xs font-medium text-primary">Ver pedido {m.pedidoVenda.numero}</a>
        </div>
      )}

      {(fone || (endereco && !retirada) || !feita) && (
        <div className="flex items-center gap-2 border-t border-border p-2">
          {fone && (
            <a href={`tel:${soDigitos(fone)}`} aria-label="Ligar" className="flex h-11 w-11 items-center justify-center rounded-xl border border-border active:bg-muted">
              <Phone className="h-5 w-5 text-primary" />
            </a>
          )}
          {wa && (
            <a href={wa} target="_blank" rel="noreferrer" aria-label="WhatsApp" className="flex h-11 w-11 items-center justify-center rounded-xl border border-border active:bg-muted">
              <MessageCircle className="h-5 w-5 text-primary" />
            </a>
          )}
          {endereco && !retirada && (
            <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(endereco)}`} target="_blank" rel="noreferrer" aria-label="Rota no mapa"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-border active:bg-muted">
              <MapPin className="h-5 w-5 text-primary" />
            </a>
          )}
          <div className="flex-1" />
          {m.status === "PENDENTE" && (
            <button type="button" onClick={() => onAcao("SAIU_PARA_ENTREGA")}
              className="h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground active:opacity-90">
              {retirada ? "Cliente retirando" : "Saiu p/ entrega"}
            </button>
          )}
          {m.status === "SAIU_PARA_ENTREGA" && (
            <button type="button" onClick={() => onAcao("ENTREGUE")}
              className="h-11 rounded-xl bg-success px-4 text-sm font-semibold text-white active:opacity-90">
              {retirada ? "Retirado" : "Entregue"}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function ConfirmarAcao({ acao, onCancelar, onConfirmar }: { acao: { m: Minuta; para: Status } | null; onCancelar: () => void; onConfirmar: () => Promise<string | null> }) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  useEffect(() => { if (acao) { setErro(""); setEnviando(false); } }, [acao]);
  if (!acao) return null;
  const { m, para } = acao;
  const nome = m.pedidoVenda.cliente ? m.pedidoVenda.cliente.nomeFantasia || m.pedidoVenda.cliente.razaoSocial : "";
  const saida = para === "SAIU_PARA_ENTREGA";
  return (
    <Dialog.Root open onOpenChange={(o) => !o && !enviando && onCancelar()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl">
          <Dialog.Title className="text-lg font-semibold">{saida ? (m.tipo === "RETIRADA" ? "Cliente está retirando?" : "Saiu para entrega?") : (m.tipo === "RETIRADA" ? "Confirmar retirada?" : "Confirmar entrega?")}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">
            {m.numeroFisico ? `Minuta ${m.numeroFisico}` : m.numero} · {nome}.{" "}
            {saida ? "Os itens saem do estoque agora." : "A minuta fica como entregue e o pedido é atualizado."}
          </Dialog.Description>
          {erro && <p className="mt-3 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{erro}</p>}
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" disabled={enviando} onClick={onCancelar} className="h-12 rounded-xl border border-border text-sm font-semibold active:bg-muted">Voltar</button>
            <button type="button" disabled={enviando}
              onClick={async () => { setEnviando(true); setErro(""); const e = await onConfirmar(); setEnviando(false); if (e) setErro(e); }}
              className={cn("flex h-12 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-white", saida ? "bg-primary" : "bg-success")}>
              {enviando && <Loader2 className="h-4 w-4 animate-spin" />}Confirmar
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
