"use client";

// PDV › pedido do ERP (de qualquer aparelho ou vendedor). Aba Pedido: itens, com o
// que já foi entregue. Aba Entrega: cada entrega, retirada e tentativa, com quem,
// quando e as fotos. Alterar segue a regra do servidor (src/lib/pdv/corrigir.ts).
import { useCallback, useEffect, useState } from "react";
import { cn, formatBRL } from "@/lib/utils";
import { buildPedidoEscPos, printPedidoTermicaDialog, type PedidoPrintData } from "@/lib/print-pedido";
import { printEscPosUSB } from "@/lib/webusb-print";
import { STATUS_PDV, type StatusPdv } from "@/lib/pdv/status";
import type { PdvPedidoErp } from "@/lib/pdv/tipos";
import type { EventoDoPedido } from "@/lib/pdv/historico-pedido";
import { baixarComprovante, enviarComprovante } from "@/lib/pdv/comprovante";
import SelectMenu from "@/components/shared/SelectMenu";
import { Pilula } from "./Pecas";
import Popup from "./Popup";
import { VerFoto } from "./FotosMini";
import { PRIMARIO, SECUNDARIO } from "./estilos";

/** Evento que o programa do PDV escuta para abrir o pedido na tela de alteração. */
export const EVENTO_ALTERAR = "pdv-alterar-pedido";
/** Evento para as listas recarregarem depois de uma alteração. */
export const EVENTO_MUDOU = "pdv-pedidos-mudaram";

export function Bolinha({ status, className }: { status: StatusPdv; className?: string }) {
  const s = STATUS_PDV[status];
  return <span role="img" aria-label={s.rotulo} title={s.rotulo} className={cn("inline-block h-3 w-3 shrink-0 rounded-full ring-1 ring-black/10", s.cor, className)} />;
}

/** Legenda do status, como no rodapé do Horus. */
export function LegendaStatus({ className }: { className?: string }) {
  return (
    <ul aria-label="Legenda do status" className={cn("flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground", className)}>
      {(Object.keys(STATUS_PDV) as StatusPdv[]).map((s) => (
        <li key={s} className="flex items-center gap-2"><Bolinha status={s} />{STATUS_PDV[s].rotulo}</li>
      ))}
    </ul>
  );
}

export async function buscarPedidoErp(id: string): Promise<{ ok: true; pedido: PdvPedidoErp } | { ok: false; erro: string }> {
  try {
    const res = await fetch(`/api/pdv/pedidos/${encodeURIComponent(id)}`, { cache: "no-store" });
    const j = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, pedido: j.data } : { ok: false, erro: j.error ?? "Não foi possível abrir o pedido." };
  } catch { return { ok: false, erro: "Sem internet: o pedido do ERP precisa de conexão para abrir." }; }
}

export async function imprimirTermica(dados: PedidoPrintData) {
  const p = { ...dados, qr: dados.qr ?? (dados.status === "ORCAMENTO" ? undefined : dados.numero) };
  try { await printEscPosUSB(buildPedidoEscPos(p, 48)); }
  catch { try { printPedidoTermicaDialog(p); } catch { /* o botão continua na tela */ } }
}

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const ENTREGAS = ["ENTREGUE", "RETIRADO", "NAO_ENTREGUE"];
const FORMAS: Record<string, string> = { DINHEIRO: "Dinheiro", PIX: "Pix", CARTAO: "Cartão" };

export default function DetalhePedidoErp({ id, fechar, abaInicial = "pedido", alterar, devolver }: {
  id: string; fechar: () => void; abaInicial?: "pedido" | "entrega";
  /** Pede a alteração (a tela de fora decide se abre, explica ou chama o gerente). */
  alterar?: (p: PdvPedidoErp) => void;
  devolver?: (p: PdvPedidoErp) => void;
}) {
  const [p, setP] = useState<PdvPedidoErp | null>(null);
  const [aba, setAba] = useState(abaInicial);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [trocando, setTrocando] = useState<string | null>(null);
  const [indo, setIndo] = useState(false);
  const carregar = useCallback(async () => { const r = await buscarPedidoErp(id); if (r.ok) { setP(r.pedido); setErro(""); } else setErro(r.erro); }, [id]);
  useEffect(() => { void carregar(); }, [carregar]);

  async function trocarSaida(itemId: string, saida: string) {
    setTrocando(itemId); setAviso("");
    try {
      const res = await fetch("/api/pdv/expedicao/saida", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId, saida }) });
      const j = await res.json().catch(() => ({}));
      setAviso(res.ok ? j.data?.aviso ?? `Agora é ${saida === "ENTREGA" ? "Entrega" : "Retira"}. O preço não mudou.` : j.error ?? "Não foi possível trocar a saída.");
      if (res.ok) { await carregar(); window.dispatchEvent(new Event(EVENTO_MUDOU)); }
    } catch { setAviso("Sem internet: não foi possível trocar a saída."); }
    finally { setTrocando(null); }
  }
  async function comprovante(fazer: (p: PdvPedidoErp) => Promise<string>) {
    if (!p) return;
    setIndo(true); setAviso("");
    try { setAviso(await fazer(p)); } catch { setAviso("Não consegui gerar o comprovante. Tente de novo."); } finally { setIndo(false); }
  }

  const pr = p?.print;
  const eventos = p?.eventos ?? [], entregas = eventos.filter((e) => ENTREGAS.includes(e.tipo)).slice().reverse(), mudancas = eventos.filter((e) => !ENTREGAS.includes(e.tipo)).slice().reverse();
  const qtd = pr?.itens.reduce((s, i) => s + i.quantidade, 0) ?? 0, foi = p?.saidas?.reduce((s, x) => s + (x.entregue ?? 0), 0) ?? 0;
  const uns = new Set(pr?.itens.map((i) => i.un)), un = uns.size === 1 ? ` ${Array.from(uns)[0]}` : "";
  const situacao = !p ? "" : p.status === "CANCELADO" ? "Cancelado" : p.status === "ABERTO" ? "Aguarda o caixa" : foi <= 0 ? "Nada saiu ainda" : foi >= qtd - 0.0005 ? "Tudo entregue" : "Entregue em parte";
  return (
    <Popup titulo={p ? `Pedido ${p.numero}${p.pdvNumero ? ` · ${p.pdvNumero}` : ""}` : "Pedido"} descricao={p ? `${pr?.cliente.razaoSocial} · ${dataHora(p.criadoEm)}${p.criadoPor ? ` · emitido por ${p.criadoPor}` : ""}` : undefined}
      largura="max-w-4xl" fechar={fechar}>
      {!p && !erro && <p className="text-muted-foreground">Carregando…</p>}
      {erro && <p role="alert" className="rounded-lg bg-danger/10 p-3 text-sm text-danger">{erro}</p>}
      {p && pr && (
        <div className="space-y-4">
          <div role="tablist" aria-label="Pedido" className="flex gap-1 border-b border-border">
            {([["pedido", "Pedido"], ["entrega", `Entrega${entregas.length ? ` (${entregas.length})` : ""}`]] as const).map(([a, r]) => (
              <button key={a} type="button" role="tab" aria-selected={aba === a} onClick={() => setAba(a)}
                className={cn("-mb-px border-b-2 px-4 py-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring", aba === a ? "border-blue-700 text-blue-900 dark:text-blue-100" : "border-transparent text-muted-foreground hover:text-foreground")}>{r}</button>
            ))}
          </div>
          {aba === "pedido" && <>
            <dl className="grid gap-3 text-sm sm:grid-cols-4">
              <Dado r="Status"><span className="flex items-center gap-2"><Bolinha status={p.status} />{STATUS_PDV[p.status].rotulo.replace("Pedido ", "").replace(/^./, (c) => c.toUpperCase())}</span></Dado>
              <Dado r="Pagamento">{pr.condicaoPagamento ?? (p.prazo ? "A prazo" : "À vista")}{pr.formaPagamento ? `, ${pr.formaPagamento}` : ""}{p.situacaoFinanceira === "RECEBIDO" ? " (pago)" : p.situacaoFinanceira === "PARCIAL" ? " (pago em parte)" : ""}</Dado>
              <Dado r="Documento">{p.documento ?? "—"}</Dado>
              <Dado r="Entrega">{situacao}</Dado>
            </dl>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted text-left text-xs text-muted-foreground"><tr>
                  <th className="px-3 py-2 font-semibold">Produto</th><th className="px-3 py-2 font-semibold">Saída</th><th className="px-3 py-2 text-right font-semibold">Qtd.</th><th className="px-3 py-2 text-right font-semibold">Entregue</th>
                  <th className="px-3 py-2 text-right font-semibold">Unitário</th><th className="px-3 py-2 text-right font-semibold">Desconto</th><th className="px-3 py-2 text-right font-semibold">Total</th>
                </tr></thead>
                <tbody className="divide-y divide-border">
                  {pr.itens.map((i, k) => {
                    const s = p.saidas?.[k];
                    return (
                      <tr key={k}>
                        <td className="px-3 py-2 font-semibold">{i.descricao}{i.codigo && <span className="block text-xs font-normal text-muted-foreground">{i.codigo}</span>}</td>
                        <td className="px-3 py-1">{!s ? "—" : p.podeTrocarSaida && !(s.entregue ?? 0) && p.status !== "CANCELADO"
                          ? <SelectMenu value={s.saida} title={`Saída de ${i.descricao}`} disabled={trocando === s.id} triggerClassName="h-8 w-28 rounded-md text-xs" options={[{ value: "DEPOSITO", label: "Retira" }, { value: "ENTREGA", label: "Entrega" }]} onChange={(v) => void trocarSaida(s.id, v)} />
                          : s.saida === "ENTREGA" ? "Entrega" : "Retira"}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{num(i.quantidade)} {i.un}</td>
                        <td className={cn("whitespace-nowrap px-3 py-2 text-right tabular-nums", !(s?.entregue ?? 0) && "text-muted-foreground")}>{num(s?.entregue ?? 0)} {i.un}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatBRL(i.precoUnitario)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{i.valorDesconto ? formatBRL(i.valorDesconto) : "—"}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatBRL(i.valorTotal)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t border-border bg-muted font-bold"><tr><td className="px-3 py-2" colSpan={2}>Total do pedido{pr.valorFrete > 0 ? ` (com frete de ${formatBRL(pr.valorFrete)})` : ""}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{un && `${num(qtd)}${un}`}</td><td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{un && `${num(foi)}${un}`}</td><td colSpan={2} /><td className="px-3 py-2 text-right tabular-nums">{formatBRL(pr.valorTotal)}</td></tr></tfoot>
              </table>
            </div>
            {pr.observacoes && <div className="text-sm"><p className="text-muted-foreground">Observações</p><p className="whitespace-pre-line">{pr.observacoes}</p></div>}
            {mudancas.length > 0 && (
              <details className="rounded-xl border border-border p-3 text-sm"><summary className="cursor-pointer font-semibold">Alterações do pedido ({mudancas.length})</summary>
                <ul className="mt-2 divide-y divide-border">{mudancas.map((e) => <Mudanca key={e.id} e={e} />)}</ul></details>
            )}
          </>}
          {aba === "entrega" && <>
            <div className="flex flex-wrap items-center gap-3 text-sm"><span className="font-bold">{num(foi)} de {num(qtd)}{un} {foi === 1 ? "entregue" : "entregues"}</span>
              <span className="h-2 min-w-32 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-green-600" style={{ width: `${qtd > 0 ? Math.min(100, (foi / qtd) * 100) : 0}%` }} /></span>
              {foi < qtd && p.status === "FATURADO" && <span className="text-muted-foreground">Faltam {num(Math.round((qtd - foi) * 1000) / 1000)}{un}{p.permitido?.naRua ? ", no caminhão" : ""}</span>}</div>
            {entregas.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">{foi > 0 ? "Entregue antes do registro de comprovação." : "Nenhuma entrega ou retirada ainda."}</p>
              : <ul className="space-y-3">{entregas.map((e) => <Entrega key={e.id} e={e} />)}</ul>}
          </>}
          {aviso && <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">{aviso}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {aba === "entrega" && entregas.some((e) => e.tipo !== "NAO_ENTREGUE") && <>
              <button type="button" disabled={indo} className={SECUNDARIO} onClick={() => void comprovante(baixarComprovante)}>{indo ? "Gerando…" : "Baixar comprovante (PDF)"}</button>
              <button type="button" disabled={indo} className={SECUNDARIO} onClick={() => void comprovante(enviarComprovante)}>Enviar comprovante pelo WhatsApp</button>
            </>}
            {aba === "pedido" && alterar && p.status !== "CANCELADO" && foi < qtd - 0.0005 && <button type="button" className={SECUNDARIO} onClick={() => alterar(p)}>Alterar</button>}
            {devolver && p.status !== "CANCELADO" && foi > 0.0005 && <button type="button" className={SECUNDARIO} onClick={() => devolver(p)}>Devolução</button>}
            <div className="flex-1" />
            <button type="button" className={PRIMARIO} onClick={fechar}>Fechar</button>
          </div>
        </div>
      )}
    </Popup>
  );
}

const Dado = ({ r, children }: { r: string; children: React.ReactNode }) => <div><dt className="text-muted-foreground">{r}</dt><dd className="font-semibold">{children}</dd></div>;

function Entrega({ e }: { e: EventoDoPedido }) {
  const nao = e.tipo === "NAO_ENTREGUE", ret = e.tipo === "RETIRADO";
  const material = e.itens.filter((i) => nao || i.recebida > 0).map((i) => `${num(nao ? i.saiu ?? 0 : i.recebida)} ${i.un} ${i.descricao}`).join("; ");
  const voltou = nao ? [] : e.itens.filter((i) => i.saiu != null && i.saiu > i.recebida);
  const rec = Object.entries(e.recebido ?? {}).filter(([, v]) => v > 0);
  return (
    <li className="space-y-3 rounded-xl border border-border p-4 text-sm">
      <p className="flex flex-wrap items-center gap-2 text-base font-bold">{nao ? "Tentativa de entrega" : ret ? "Retirada" : "Entrega"}, {dataHora(e.feitoEm)}
        <Pilula cor={nao ? "amarelo" : "verde"}>{nao ? "Não entregue" : ret ? "Retirado" : voltou.length ? "Entregue em parte" : "Entregue"}</Pilula></p>
      <dl className="grid gap-3 sm:grid-cols-4">
        <Dado r="Material">{material}</Dado>
        {nao ? <Dado r="Motivo">{e.motivo}</Dado> : <Dado r={ret ? "Quem retirou" : "Quem recebeu"}>{e.pessoa}{typeof e.detalhe?.documento === "string" ? `, ${e.detalhe.documento}` : ""}</Dado>}
        {ret ? <><Dado r="Estoquista">{e.responsavel}</Dado><Dado r="Placa">{e.placa ?? "—"}</Dado></> : <><Dado r="Motorista">{[e.carga?.motorista, e.carga?.placa].filter(Boolean).join(", ") || e.responsavel}</Dado><Dado r="Carga">{e.carga?.numero ?? "—"}</Dado></>}
        {voltou.length > 0 && <Dado r="Não recebeu">{voltou.map((i) => `${num(Math.round(((i.saiu ?? 0) - i.recebida) * 1000) / 1000)} ${i.un} ${i.descricao}${i.motivo ? ` (${i.motivo})` : ""}`).join("; ")}</Dado>}
        {rec.length > 0 && <Dado r="Pagou na entrega">{rec.map(([f, v]) => `${FORMAS[f] ?? f} ${formatBRL(v)}`).join(" + ")}</Dado>}
        {!nao && e.motivo && <Dado r="Observação">{e.motivo}</Dado>}
      </dl>
      {e.fotos.length > 0 && <Fotos fotos={e.fotos} />}
    </li>
  );
}

export function Fotos({ fotos }: { fotos: EventoDoPedido["fotos"] }) {
  const [aberta, setAberta] = useState<number | null>(null);
  return (
    <><ul className="flex flex-wrap gap-3">
      {fotos.map((f, i) => (
        <li key={f.id} className="w-36 text-xs"><button type="button" aria-label={`Abrir foto: ${f.tipo}`} onClick={() => setAberta(i)} className="block w-full overflow-hidden rounded-lg border border-border focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/pdv/fotos/${f.id}`} alt={f.tipo} loading="lazy" className="h-24 w-full bg-muted object-cover" /></button>
          <span className="mt-1 block font-semibold">{f.tipo}</span><span className="text-muted-foreground">{dataHora(f.tiradaEm)}, {f.autor}</span></li>
      ))}
    </ul>
    {aberta !== null && <VerFoto fotos={fotos} inicio={aberta} fechar={() => setAberta(null)} />}</>
  );
}

type Retrato = { total: number; condicao: string | null; itens: { item: string; quantidade: number; saida: string }[] };
function Mudanca({ e }: { e: EventoDoPedido }) {
  const d = (e.detalhe ?? {}) as { antes?: Retrato; depois?: Retrato; parcial?: boolean; forma?: string | null; sobra?: number; nota?: number };
  const lista = (r?: Retrato) => r && `${r.itens.map((i) => `${num(i.quantidade)} ${i.item} (${i.saida})`).join("; ")} · ${r.condicao ?? ""} · ${formatBRL(r.total)}`;
  const titulo = e.tipo === "CANCELAMENTO" ? (d.parcial ? "Cancelou o que faltava sair" : "Cancelou o pedido") : e.tipo === "NOTA_CANCELADA" ? `Cancelou a NF-e ${d.nota ?? ""}` : e.tipo === "CARTA_CORRECAO" ? `Carta de correção da NF-e ${d.nota ?? ""}` : "Alterou";
  return (
    <li className="space-y-1 py-2"><p><span className="font-semibold">{titulo}</span> <span className="text-muted-foreground">{dataHora(e.feitoEm)}, {e.responsavel}</span></p>
      {e.motivo && <p>Motivo: {e.motivo}</p>}
      {d.antes && <p className="text-muted-foreground">Antes: {lista(d.antes)}</p>}{d.depois && <p className="text-muted-foreground">Depois: {lista(d.depois)}</p>}
      {(d.sobra ?? 0) > 0 && <p>{formatBRL(d.sobra!)} {d.forma === "CREDITO" ? "viraram crédito do cliente" : "devolvidos em dinheiro"}.</p>}</li>
  );
}
