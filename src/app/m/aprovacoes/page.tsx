"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Briefcase, CheckCircle2, ChevronRight, Clock, Loader2, RefreshCw, ShoppingCart, Trash2, UserMinus, XCircle, type LucideIcon,
} from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import DecisaoSheet, { type Decisao } from "@/components/mobile/DecisaoSheet";
import { numeroDaAprovacao, compraDaCotacao, type Aprovacao } from "@/lib/aprovacoes-compra";
import { TIPOS_DESLIGAMENTO } from "@/lib/rh-desligamento-const";
import { MOTIVOS_VAGA } from "@/lib/rh-recrutamento-const";
import { cn } from "@/lib/utils";

// Minhas Aprovações no celular (fase M1 do docs/mobile-web-prd.md): as mesmas
// 4 filas da tela do desktop, pelas mesmas APIs — nenhuma regra repetida aqui.

const brl = (v: unknown) => (v == null || v === "" ? null : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const dataCurta = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
const dataUTC = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" });

type Exclusao = { id: string; descricao: string; motivo: string | null; solicitadoPorNome: string | null; createdAt: string };
type Desligamento = {
  id: string; numero: string; tipo: string; dataDesligamento: string; motivoResumo: string | null; criadoPor: string | null; createdAt: string;
  colaborador: { nome: string; cargo: string | null; setor: { nome: string } | null; cargoCadastro: { nome: string } | null };
};
type Requisicao = {
  id: string; numero: string; quantidade: number; motivo: string; salarioProposto: string | null; justificativa: string | null; criadoPor: string | null; setorNome: string | null;
  cargo: { nome: string; salarioMin: string | null; salarioMax: string | null };
};

/** Um card de pendência, qualquer que seja a fila. */
type Card = {
  key: string;
  tipo: string;
  icon: LucideIcon;
  iconCls: string;
  titulo: string;
  linhas: string[];
  destaque?: string | null;
  alerta?: string | null;
  href?: string;
  data?: string;
  /** null = sem ação pelo app (ex.: aprovação legada de SC). */
  acao: null | {
    url: string;
    corpo: (d: Decisao, obs: string) => Record<string, string>;
    motivoObrigatorio: boolean;
    confirmaAprovar: string;
  };
};

function cardCompra(a: Aprovacao): Card {
  const numero = numeroDaAprovacao(a);
  const corpo = (d: Decisao, obs: string) => ({ acao: d === "aprovar" ? "APROVAR" : "REPROVAR", observacao: obs });
  if (a.cotacao) {
    const venc = a.cotacao.fornecedores[0];
    const forn = venc ? venc.fornecedor.nomeFantasia || venc.fornecedor.razaoSocial : null;
    const outras = a.cotacao.fornecedores.length - 1;
    return {
      key: `c-${a.id}`, tipo: "Compra · cotação", icon: ShoppingCart, iconCls: "text-amber-600 dark:text-amber-400",
      titulo: `Compra ${compraDaCotacao(a.cotacao)}`,
      linhas: [
        a.cotacao.nome ?? "",
        forn ? `Fornecedor indicado: ${forn}${outras > 0 ? ` (+${outras} proposta${outras > 1 ? "s" : ""})` : ""}` : "",
        a.solicitadoPorNome ? `Encaminhada por ${a.solicitadoPorNome}` : "",
      ].filter(Boolean),
      destaque: brl(venc?.totalCalculado),
      href: `/m/aprovacoes/${a.id}`,
      data: a.createdAt,
      acao: { url: `/api/aprovacoes/${a.id}/responder`, corpo, motivoObrigatorio: false, confirmaAprovar: "Aprovar gera o pedido de compras com o fornecedor indicado." },
    };
  }
  if (a.pedidoCompra) {
    const p = a.pedidoCompra;
    return {
      key: `c-${a.id}`, tipo: "Pedido alterado", icon: ShoppingCart, iconCls: "text-amber-600 dark:text-amber-400",
      titulo: `Compra ${numero}`,
      linhas: [
        `Fornecedor: ${p.fornecedor.nomeFantasia || p.fornecedor.razaoSocial}`,
        `${p._count.itens} ite${p._count.itens === 1 ? "m" : "ns"} · reaprovação após edição`,
        a.solicitadoPorNome ? `Encaminhada por ${a.solicitadoPorNome}` : "",
      ].filter(Boolean),
      destaque: brl(p.valorTotal),
      href: `/m/aprovacoes/${a.id}`,
      data: a.createdAt,
      acao: { url: `/api/aprovacoes/${a.id}/responder`, corpo, motivoObrigatorio: false, confirmaAprovar: "O pedido alterado volta a valer." },
    };
  }
  // Aprovação legada na Solicitação: descontinuada (a API responde 410).
  return {
    key: `c-${a.id}`, tipo: "Solicitação (legado)", icon: ShoppingCart, iconCls: "text-muted-foreground",
    titulo: `Compra ${numero}`,
    linhas: [a.necessidade?.motivo || a.necessidade?.justificativa || "", "A aprovação agora é feita na cotação."].filter(Boolean),
    data: a.createdAt,
    acao: null,
  };
}

function cardExclusao(e: Exclusao): Card {
  return {
    key: `e-${e.id}`, tipo: "Exclusão de colaborador", icon: Trash2, iconCls: "text-danger",
    titulo: e.descricao,
    linhas: [e.motivo ? `Motivo: ${e.motivo}` : "", e.solicitadoPorNome ? `Pedido por ${e.solicitadoPorNome}` : ""].filter(Boolean),
    data: e.createdAt,
    acao: {
      url: `/api/aprovacoes/exclusoes/${e.id}`, corpo: (d, obs) => ({ acao: d, observacao: obs }), motivoObrigatorio: false,
      confirmaAprovar: "Aprovar exclui o colaborador do cadastro.",
    },
  };
}

function cardDesligamento(d: Desligamento): Card {
  return {
    key: `d-${d.id}`, tipo: "Desligamento", icon: UserMinus, iconCls: "text-pink-600 dark:text-pink-400",
    titulo: `${d.numero} — ${d.colaborador.nome}`,
    linhas: [
      `${TIPOS_DESLIGAMENTO[d.tipo]?.label ?? d.tipo} · desligamento em ${dataUTC(d.dataDesligamento)}`,
      `${d.colaborador.cargoCadastro?.nome ?? d.colaborador.cargo ?? "—"} · ${d.colaborador.setor?.nome ?? "sem setor"}`,
      `Pedido por ${d.criadoPor ?? "—"}${d.motivoResumo ? ` · ${d.motivoResumo}` : ""}`,
    ],
    data: d.createdAt,
    acao: {
      url: `/api/rh/desligamentos/${d.id}/acoes`, corpo: (x, obs) => ({ acao: x, observacao: obs }), motivoObrigatorio: true,
      confirmaAprovar: "Aprovar inicia o processo de desligamento.",
    },
  };
}

function cardRequisicao(r: Requisicao): Card {
  const v = Number(r.salarioProposto);
  const fora = !!v && ((r.cargo.salarioMin != null && v < Number(r.cargo.salarioMin)) || (r.cargo.salarioMax != null && v > Number(r.cargo.salarioMax)));
  return {
    key: `r-${r.id}`, tipo: "Requisição de vaga", icon: Briefcase, iconCls: "text-info",
    titulo: `${r.numero} — ${r.quantidade}× ${r.cargo.nome}`,
    linhas: [
      `${MOTIVOS_VAGA[r.motivo] ?? r.motivo} · ${r.setorNome ?? "sem setor"}`,
      `Pedido por ${r.criadoPor ?? "—"}${r.justificativa ? ` · ${r.justificativa}` : ""}`,
    ],
    destaque: brl(r.salarioProposto),
    alerta: fora ? `Salário fora da faixa do cargo (${brl(r.cargo.salarioMin) ?? "—"} a ${brl(r.cargo.salarioMax) ?? "—"})` : null,
    acao: {
      url: `/api/rh/requisicoes/${r.id}`, corpo: (x, obs) => ({ acao: x, observacao: obs }), motivoObrigatorio: true,
      confirmaAprovar: "Aprovar libera a abertura da vaga.",
    },
  };
}

async function lerLista<T>(url: string): Promise<T[]> {
  try {
    const r = await fetch(url);
    if (!r.ok) return [];
    return ((await r.json()).data ?? []) as T[];
  } catch {
    return [];
  }
}

type Aba = "pendentes" | "respondidas";

export default function AprovacoesMobile() {
  const [aba, setAba] = useState<Aba>("pendentes");
  const [cards, setCards] = useState<Card[] | null>(null);
  const [respondidas, setRespondidas] = useState<Aprovacao[] | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [decidindo, setDecidindo] = useState<{ card: Card; decisao: Decisao } | null>(null);
  const [feitos, setFeitos] = useState<Record<string, "aprovado" | "reprovado">>({});

  const carregar = useCallback(async () => {
    setCarregando(true);
    const [compras, exclusoes, desligamentos, requisicoes] = await Promise.all([
      lerLista<Aprovacao>("/api/aprovacoes?status=PENDENTE&limit=50"),
      lerLista<Exclusao>("/api/aprovacoes/exclusoes?status=PENDENTE"),
      lerLista<Desligamento>("/api/rh/desligamentos?aguardandoMinha=1"),
      lerLista<Requisicao>("/api/rh/requisicoes?aguardandoMinha=1"),
    ]);
    setCards([
      ...compras.map(cardCompra),
      ...exclusoes.map(cardExclusao),
      ...desligamentos.map(cardDesligamento),
      ...requisicoes.map(cardRequisicao),
    ]);
    setFeitos({});
    setCarregando(false);
  }, []);

  const carregarRespondidas = useCallback(async () => {
    setCarregando(true);
    const todas = await lerLista<Aprovacao>("/api/aprovacoes?status=all&limit=50");
    setRespondidas(todas.filter((a) => a.status !== "PENDENTE"));
    setCarregando(false);
  }, []);

  useEffect(() => {
    if (aba === "pendentes") void carregar();
    else void carregarRespondidas();
  }, [aba, carregar, carregarRespondidas]);

  async function confirmar(obs: string): Promise<string | null> {
    if (!decidindo?.card.acao) return null;
    const { card, decisao } = decidindo;
    try {
      const r = await fetch(card.acao!.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(card.acao!.corpo(decisao, obs)),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return j.error || "Não foi possível registrar a decisão.";
    } catch {
      return "Sem conexão. Tente de novo.";
    }
    setFeitos((f) => ({ ...f, [card.key]: decisao === "aprovar" ? "aprovado" : "reprovado" }));
    setDecidindo(null);
    window.dispatchEvent(new Event("aprovacoes:changed"));
    return null;
  }

  const pendentes = cards?.filter((c) => !feitos[c.key]) ?? [];
  const decididos = cards?.filter((c) => feitos[c.key]) ?? [];

  return (
    <>
      <MobileHeader
        title="Aprovações"
        actions={
          <button
            type="button"
            onClick={() => (aba === "pendentes" ? carregar() : carregarRespondidas())}
            className="flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground active:bg-muted"
            aria-label="Atualizar"
          >
            {carregando ? <Loader2 className="h-5 w-5 animate-spin" /> : <RefreshCw className="h-5 w-5" />}
          </button>
        }
      />

      <div className="p-4">
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="tablist">
          {([["pendentes", "Pendentes", Clock], ["respondidas", "Respondidas", CheckCircle2]] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={aba === id}
              onClick={() => setAba(id)}
              className={cn(
                "flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-medium",
                aba === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              <Icon className="h-4 w-4" /> {label}
              {id === "pendentes" && pendentes.length > 0 && (
                <span className="rounded-full bg-amber-500 px-1.5 text-[11px] font-bold text-white tabular-nums">{pendentes.length}</span>
              )}
            </button>
          ))}
        </div>

        {aba === "pendentes" ? (
          cards === null ? (
            <Carregando />
          ) : (
            <div className="space-y-3">
              {pendentes.length === 0 && decididos.length === 0 && (
                <Vazio texto="Nada aguardando sua decisão." />
              )}
              {pendentes.map((c) => (
                <CardPendencia key={c.key} card={c} onDecidir={(d) => setDecidindo({ card: c, decisao: d })} />
              ))}
              {decididos.map((c) => (
                <div key={c.key} className="flex items-center gap-3 rounded-2xl border border-border bg-card/60 px-4 py-3 text-sm">
                  {feitos[c.key] === "aprovado"
                    ? <CheckCircle2 className="h-5 w-5 text-success" />
                    : <XCircle className="h-5 w-5 text-danger" />}
                  <span className="min-w-0 flex-1 truncate">{c.titulo}</span>
                  <span className="text-muted-foreground">{feitos[c.key]}</span>
                </div>
              ))}
            </div>
          )
        ) : respondidas === null ? (
          <Carregando />
        ) : (
          <div className="space-y-3">
            <p className="px-1 text-xs text-muted-foreground">Últimas 50 decisões de compras.</p>
            {respondidas.length === 0 && <Vazio texto="Nenhuma aprovação respondida ainda." />}
            {respondidas.map((a) => {
              const c = cardCompra(a);
              const aprovado = a.status === "APROVADO";
              const inner = (
                <>
                  <div className="flex items-start gap-3">
                    {aprovado ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{c.titulo}</p>
                      <p className="truncate text-sm text-muted-foreground">{c.linhas[0] ?? c.tipo}</p>
                      {!aprovado && a.observacao && <p className="mt-1 text-sm text-danger">Motivo: {a.observacao}</p>}
                    </div>
                    <div className="shrink-0 text-right">
                      {c.destaque && <p className="text-sm font-semibold tabular-nums">{c.destaque}</p>}
                      {a.respondidoEm && <p className="text-xs text-muted-foreground">{dataCurta(a.respondidoEm)}</p>}
                    </div>
                  </div>
                </>
              );
              return c.href ? (
                <Link key={a.id} href={c.href} className="block rounded-2xl border border-border bg-card p-4 shadow-sm active:bg-muted">{inner}</Link>
              ) : (
                <div key={a.id} className="rounded-2xl border border-border bg-card p-4 shadow-sm">{inner}</div>
              );
            })}
          </div>
        )}
      </div>

      <DecisaoSheet
        aberto={!!decidindo}
        decisao={decidindo?.decisao ?? "aprovar"}
        titulo={decidindo ? `${decidindo.decisao === "aprovar" ? "Aprovar" : "Reprovar"} ${decidindo.card.titulo}?` : ""}
        descricao={decidindo?.decisao === "aprovar" ? decidindo.card.acao?.confirmaAprovar : undefined}
        motivoObrigatorio={decidindo?.card.acao?.motivoObrigatorio}
        onCancelar={() => setDecidindo(null)}
        onConfirmar={confirmar}
      />
    </>
  );
}

function CardPendencia({ card, onDecidir }: { card: Card; onDecidir: (d: Decisao) => void }) {
  const Icon = card.icon;
  const corpo = (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted">
        <Icon className={cn("h-[18px] w-[18px]", card.iconCls)} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{card.tipo}</p>
        <p className="font-semibold leading-snug">{card.titulo}</p>
        {card.linhas.map((l, i) => (
          <p key={i} className="mt-0.5 text-sm text-muted-foreground">{l}</p>
        ))}
        {card.alerta && <p className="mt-1 text-sm font-medium text-warning">{card.alerta}</p>}
      </div>
      <div className="shrink-0 text-right">
        {card.destaque && <p className="font-semibold tabular-nums">{card.destaque}</p>}
        {card.data && <p className="text-xs text-muted-foreground">{dataCurta(card.data)}</p>}
        {card.href && <ChevronRight className="ml-auto mt-1 h-5 w-5 text-muted-foreground" />}
      </div>
    </div>
  );
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      {card.href ? (
        <Link href={card.href} className="block p-4 active:bg-muted">{corpo}</Link>
      ) : (
        <div className="p-4">{corpo}</div>
      )}
      {card.acao && (
        <div className="grid grid-cols-2 gap-2 border-t border-border p-3">
          <button
            type="button"
            onClick={() => onDecidir("reprovar")}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-danger/30 text-sm font-semibold text-danger active:bg-danger/10"
          >
            <XCircle className="h-4 w-4" /> Reprovar
          </button>
          <button
            type="button"
            onClick={() => onDecidir("aprovar")}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-sm font-semibold text-white active:bg-emerald-700"
          >
            <CheckCircle2 className="h-4 w-4" /> Aprovar
          </button>
        </div>
      )}
    </div>
  );
}

function Carregando() {
  return (
    <div className="flex justify-center py-16 text-muted-foreground">
      <Loader2 className="h-6 w-6 animate-spin" />
    </div>
  );
}

function Vazio({ texto }: { texto: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-16 text-center text-muted-foreground">
      <CheckCircle2 className="h-10 w-10 text-success" />
      <p>{texto}</p>
    </div>
  );
}
