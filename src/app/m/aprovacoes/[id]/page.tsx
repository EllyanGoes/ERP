"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Star, XCircle } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import DecisaoSheet, { type Decisao } from "@/components/mobile/DecisaoSheet";
import { numeroDaAprovacao, PRIORIDADE, type Aprovacao } from "@/lib/aprovacoes-compra";
import { cn } from "@/lib/utils";

// Detalhe de uma aprovação de compras no celular: o essencial para decidir
// (o que é, quem pediu, propostas comparadas, itens do fornecedor indicado) e
// a decisão no rodapé. A compra inteira continua na versão completa.

const brl = (v: unknown) => (v == null || v === "" ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const num = (v: unknown) => Number(v ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const data = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : null);
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

type Resumo = {
  assunto: string | null; solicitante: string | null; setor: string | null; prioridade: number | null;
  dataNecessidade: string | null; entregaPrevista: string | null;
};

type ItemProposta = {
  id: string; quantidade: string; precoUnitario: string | null; subtotal: string | null; disponivel: boolean; situacao: string | null;
  item: { descricao: string; unidadeMedida: string | null };
};
type Proposta = {
  id: string; status: string; melhorOpcao: boolean; totalCalculado: string | null; prazoEntregaDias: number | null;
  condicoesPagamento: string | null; frete: string | null; tipoFrete: string | null; observacao: string | null;
  fornecedor: { razaoSocial: string; nomeFantasia: string | null };
  itens: ItemProposta[];
};

export default function AprovacaoDetalheMobile({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [ap, setAp] = useState<(Aprovacao & { aprovadorId?: string }) | null>(null);
  const [erro, setErro] = useState("");
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [propostas, setPropostas] = useState<Proposta[] | null>(null);
  const [semItens, setSemItens] = useState(false);
  const [decisao, setDecisao] = useState<Decisao | null>(null);

  const carregar = useCallback(async () => {
    setErro("");
    const r = await fetch(`/api/aprovacoes/${params.id}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error || "Não foi possível abrir a aprovação."); return; }
    const a: Aprovacao = j.data;
    setAp(a);

    const numero = numeroDaAprovacao(a);
    const empresa = a.cotacao?.empresaId ?? a.pedidoCompra?.empresaId ?? a.necessidade?.empresaId;
    // Resumo da compra (lê nas empresas do usuário, mesmo fora da ativa).
    if (numero) {
      fetch(`/api/compras/compra/${encodeURIComponent(numero)}${empresa ? `?empresa=${empresa}` : ""}`)
        .then((x) => (x.ok ? x.json() : null))
        .then((c) => c && setResumo(c))
        .catch(() => {});
    }
    // Propostas com itens: a cotação é lida na empresa ativa — de outra
    // empresa do grupo fica só o comparativo de totais.
    if (a.cotacao) {
      fetch(`/api/suprimentos/cotacoes/${a.cotacao.id}`)
        .then((x) => (x.ok ? x.json() : null))
        .then((c) => {
          if (!c?.data) { setSemItens(true); return; }
          const lista: Proposta[] = (c.data.fornecedores as Proposta[])
            .filter((f) => f.melhorOpcao || f.status === "RESPONDIDA")
            .sort((x, y) => Number(y.melhorOpcao) - Number(x.melhorOpcao) || Number(x.totalCalculado ?? Infinity) - Number(y.totalCalculado ?? Infinity));
          setPropostas(lista);
        })
        .catch(() => setSemItens(true));
    }
  }, [params.id]);

  useEffect(() => { void carregar(); }, [carregar]);

  async function confirmar(obs: string): Promise<string | null> {
    if (!decisao) return null;
    try {
      const r = await fetch(`/api/aprovacoes/${params.id}/responder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao: decisao === "aprovar" ? "APROVAR" : "REPROVAR", observacao: obs }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return j.error || "Não foi possível registrar a decisão.";
    } catch {
      return "Sem conexão. Tente de novo.";
    }
    setDecisao(null);
    window.dispatchEvent(new Event("aprovacoes:changed"));
    await carregar();
    return null;
  }

  if (erro) {
    return (
      <>
        <MobileHeader title="Aprovação" back="/m/aprovacoes" />
        <div className="flex flex-col items-center gap-3 p-8 text-center">
          <AlertTriangle className="h-10 w-10 text-warning" />
          <p>{erro}</p>
          <button type="button" onClick={() => router.push("/m/aprovacoes")} className="h-11 rounded-xl border border-border px-5 active:bg-muted">
            Voltar às aprovações
          </button>
        </div>
      </>
    );
  }
  if (!ap) {
    return (
      <>
        <MobileHeader title="Aprovação" back="/m/aprovacoes" />
        <div className="flex justify-center py-16 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
      </>
    );
  }

  const numero = numeroDaAprovacao(ap);
  const empresa = ap.cotacao?.empresaId ?? ap.pedidoCompra?.empresaId ?? ap.necessidade?.empresaId;
  const linkCompleta = `/compras/compra/${encodeURIComponent(numero)}${empresa ? `?empresa=${empresa}` : ""}`;
  const pendente = ap.status === "PENDENTE";
  const podeDecidir = pendente && (ap.cotacao || ap.pedidoCompra);
  const indicado = propostas?.find((p) => p.melhorOpcao) ?? propostas?.[0] ?? null;
  const prio = resumo?.prioridade ? PRIORIDADE[resumo.prioridade] : null;

  return (
    <>
      <MobileHeader
        title={`Compra ${numero}`}
        subtitle={ap.cotacao ? "Aprovação da cotação" : ap.pedidoCompra ? "Reaprovação do pedido alterado" : "Solicitação"}
        back="/m/aprovacoes"
      />

      <div className={cn("space-y-4 p-4", podeDecidir && "pb-28")}>
        {!pendente && (
          <div className={cn(
            "flex items-start gap-3 rounded-2xl border p-4",
            ap.status === "APROVADO" ? "border-success/30 bg-success/10" : "border-danger/30 bg-danger/10",
          )}>
            {ap.status === "APROVADO" ? <CheckCircle2 className="h-5 w-5 text-success" /> : <XCircle className="h-5 w-5 text-danger" />}
            <div className="text-sm">
              <p className="font-semibold">{ap.status === "APROVADO" ? "Aprovada" : "Reprovada"}{ap.respondidoEm ? ` em ${dataHora(ap.respondidoEm)}` : ""}</p>
              {ap.observacao && <p className="text-muted-foreground">{ap.observacao}</p>}
            </div>
          </div>
        )}

        <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          {(resumo?.assunto || ap.cotacao?.nome) && <p className="text-base font-semibold">{ap.cotacao?.nome || resumo?.assunto}</p>}
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <Campo rotulo="Solicitante" valor={resumo?.solicitante} />
            <Campo rotulo="Setor" valor={resumo?.setor} />
            <Campo rotulo="Encaminhada por" valor={ap.solicitadoPorNome} />
            <Campo rotulo="Em" valor={dataHora(ap.createdAt)} />
            {prio && <Campo rotulo="Prioridade" valor={<span className={prio.cls}>{prio.label}</span>} />}
            <Campo rotulo="Precisa até" valor={data(resumo?.dataNecessidade)} />
          </dl>
        </section>

        {ap.pedidoCompra && (
          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h2 className="mb-2 text-sm font-semibold">Pedido alterado</h2>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <Campo rotulo="Fornecedor" valor={ap.pedidoCompra.fornecedor.nomeFantasia || ap.pedidoCompra.fornecedor.razaoSocial} />
              <Campo rotulo="Valor" valor={brl(ap.pedidoCompra.valorTotal)} />
              <Campo rotulo="Itens" valor={String(ap.pedidoCompra._count.itens)} />
              <Campo rotulo="Entrega prevista" valor={data(resumo?.entregaPrevista)} />
            </dl>
          </section>
        )}

        {ap.cotacao && (
          <section className="rounded-2xl border border-border bg-card shadow-sm">
            <h2 className="px-4 pt-4 text-sm font-semibold">Propostas comparadas</h2>
            <ul className="mt-2 divide-y divide-border">
              {ap.cotacao.fornecedores.map((f, i) => (
                <li key={i} className="flex items-center gap-3 px-4 py-3">
                  {i === 0 ? <Star className="h-4 w-4 shrink-0 fill-amber-400 text-amber-500" /> : <span className="w-4" />}
                  <span className={cn("min-w-0 flex-1 truncate text-sm", i === 0 && "font-semibold")}>
                    {f.fornecedor.nomeFantasia || f.fornecedor.razaoSocial}
                  </span>
                  <span className={cn("text-sm tabular-nums", i === 0 && "font-semibold")}>{brl(f.totalCalculado)}</span>
                </li>
              ))}
            </ul>
            <p className="px-4 pb-3 pt-1 text-xs text-muted-foreground">★ fornecedor indicado pelo comprador</p>
          </section>
        )}

        {indicado && (
          <section className="rounded-2xl border border-border bg-card shadow-sm">
            <div className="px-4 pt-4">
              <h2 className="text-sm font-semibold">Itens — {indicado.fornecedor.nomeFantasia || indicado.fornecedor.razaoSocial}</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {[
                  indicado.condicoesPagamento && `Pagamento: ${indicado.condicoesPagamento}`,
                  indicado.prazoEntregaDias != null && `Entrega em ${indicado.prazoEntregaDias} dia${indicado.prazoEntregaDias === 1 ? "" : "s"}`,
                  indicado.frete && Number(indicado.frete) > 0 && `Frete ${brl(indicado.frete)}`,
                  indicado.tipoFrete,
                ].filter(Boolean).join(" · ")}
              </p>
            </div>
            <ul className="mt-2 divide-y divide-border">
              {indicado.itens.filter((it) => it.disponivel && it.situacao !== "DESCONSIDERA").map((it) => (
                <li key={it.id} className="px-4 py-3 text-sm">
                  <p className="font-medium">{it.item.descricao}</p>
                  <div className="mt-0.5 flex justify-between text-muted-foreground">
                    <span>{num(it.quantidade)} {it.item.unidadeMedida ?? ""} × {brl(it.precoUnitario)}</span>
                    <span className="font-medium text-foreground tabular-nums">{brl(it.subtotal)}</span>
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex justify-between border-t border-border px-4 py-3 font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{brl(indicado.totalCalculado)}</span>
            </div>
          </section>
        )}
        {ap.cotacao && semItens && (
          <p className="px-1 text-xs text-muted-foreground">
            Os itens desta cotação ficam visíveis com a empresa dela ativa (seletor no topo) ou na versão completa.
          </p>
        )}

        <a href={linkCompleta} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm font-medium active:bg-muted">
          <ExternalLink className="h-4 w-4" /> Abrir a compra completa
        </a>
      </div>

      {podeDecidir && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-border bg-card/95 backdrop-blur">
          <div className="mx-auto grid max-w-xl grid-cols-2 gap-3 p-3">
            <button
              type="button"
              onClick={() => setDecisao("reprovar")}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border border-danger/30 text-base font-semibold text-danger active:bg-danger/10"
            >
              <XCircle className="h-5 w-5" /> Reprovar
            </button>
            <button
              type="button"
              onClick={() => setDecisao("aprovar")}
              className="flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-base font-semibold text-white active:bg-emerald-700"
            >
              <CheckCircle2 className="h-5 w-5" /> Aprovar
            </button>
          </div>
        </div>
      )}

      <DecisaoSheet
        aberto={!!decisao}
        decisao={decisao ?? "aprovar"}
        titulo={`${decisao === "reprovar" ? "Reprovar" : "Aprovar"} a compra ${numero}?`}
        descricao={decisao === "aprovar"
          ? ap.cotacao ? "Aprovar gera o pedido de compras com o fornecedor indicado." : "O pedido alterado volta a valer."
          : undefined}
        onCancelar={() => setDecisao(null)}
        onConfirmar={confirmar}
      />
    </>
  );
}

function Campo({ rotulo, valor }: { rotulo: string; valor: React.ReactNode | null | undefined }) {
  if (valor == null || valor === "") return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="truncate">{valor}</dd>
    </div>
  );
}
