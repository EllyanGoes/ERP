"use client";

// PDV › pedido do ERP (de qualquer aparelho ou vendedor): detalhe, impressão e
// alteração. Como no Horus, só o pedido EM ABERTO pode ser alterado.
import { useEffect, useState } from "react";
import { cn, formatBRL } from "@/lib/utils";
import { buildPedidoEscPos, printPedidoA4, printPedidoTermicaDialog, type PedidoPrintData } from "@/lib/print-pedido";
import { enviarPedidoWhatsAppPDF } from "@/lib/pdf-pedido";
import { printEscPosUSB } from "@/lib/webusb-print";
import { SO_EM_ABERTO, STATUS_PDV, type StatusPdv } from "@/lib/pdv/status";
import type { PdvPedidoErp } from "@/lib/pdv/tipos";
import SelectMenu from "@/components/shared/SelectMenu";
import WhatsAppIcone, { BOTAO_WHATSAPP } from "@/components/shared/WhatsAppIcone";
import Popup from "./Popup";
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

/** Abre o pedido na tela de alteração; devolve a mensagem se não puder. */
export async function alterarPedidoErp(id: string): Promise<string> {
  const r = await buscarPedidoErp(id);
  if (!r.ok) return r.erro;
  if (r.pedido.status !== "ABERTO") return SO_EM_ABERTO;
  window.dispatchEvent(new CustomEvent(EVENTO_ALTERAR, { detail: r.pedido }));
  return "";
}

async function imprimirTermica(p: PedidoPrintData) {
  try { await printEscPosUSB(buildPedidoEscPos(p, 48)); }
  catch { try { printPedidoTermicaDialog(p); } catch { /* o botão continua na tela */ } }
}

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const ROTULO_SAIDA: Record<string, string> = { AGORA: "Leva agora", DEPOSITO: "Retira no depósito", ENTREGA: "Entrega" };

export default function DetalhePedidoErp({ id, fechar }: { id: string; fechar: () => void }) {
  const [p, setP] = useState<PdvPedidoErp | null>(null);
  const [erro, setErro] = useState("");
  const [bloqueio, setBloqueio] = useState(false);
  const [aviso, setAviso] = useState("");
  const [trocando, setTrocando] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void buscarPedidoErp(id).then((r) => { if (!vivo) return; if (r.ok) setP(r.pedido); else setErro(r.erro); });
    return () => { vivo = false; };
  }, [id]);

  async function trocarSaida(itemId: string, saida: string) {
    setTrocando(itemId); setAviso(""); setErro("");
    try {
      const res = await fetch("/api/pdv/expedicao/saida", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId, saida }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setAviso(j.error ?? "Não foi possível trocar a saída."); return; }
      setAviso(j.data?.aviso ?? `Saída trocada para ${ROTULO_SAIDA[saida]}.`);
      const r = await buscarPedidoErp(id);
      if (r.ok) setP(r.pedido);
      window.dispatchEvent(new Event(EVENTO_MUDOU));
    } catch { setAviso("Sem internet: não foi possível trocar a saída."); }
    finally { setTrocando(null); }
  }

  const pr = p?.print;
  return (
    <Popup titulo={p ? `Pedido ${p.numero}${p.pdvNumero ? ` · ${p.pdvNumero}` : ""}` : "Pedido"} descricao={p ? `${pr?.cliente.razaoSocial} · ${dataHora(p.criadoEm)}${p.criadoPor ? ` · emitido por ${p.criadoPor}` : ""}` : undefined}
      largura="max-w-3xl" fechar={fechar}>
      {!p && !erro && <p className="text-muted-foreground">Carregando…</p>}
      {erro && <p role="alert" className="rounded-lg bg-danger/10 p-3 text-sm text-danger">{erro}</p>}
      {p && pr && (
        <div className="space-y-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted-foreground">Status</dt><dd className="flex items-center gap-2 font-semibold"><Bolinha status={p.status} />{STATUS_PDV[p.status].rotulo}</dd></div>
            <div><dt className="text-muted-foreground">Pagamento</dt><dd className="font-semibold">{p.prazo ? "A prazo" : "À vista"}{pr.condicaoPagamento ? ` · ${pr.condicaoPagamento}` : ""}{pr.formaPagamento ? `, ${pr.formaPagamento}` : ""}</dd></div>
            <div><dt className="text-muted-foreground">Vendedor</dt><dd className="font-semibold">{pr.vendedor ?? "—"}</dd></div>
          </dl>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground"><tr>
                <th className="px-3 py-2 font-semibold">Produto</th>{p.saidas && <th className="px-3 py-2 font-semibold">Saída</th>}<th className="px-3 py-2 text-right font-semibold">Qtd</th>
                <th className="px-3 py-2 text-right font-semibold">Unitário</th><th className="px-3 py-2 text-right font-semibold">Desconto</th><th className="px-3 py-2 text-right font-semibold">Total</th>
              </tr></thead>
              <tbody className="divide-y divide-border">
                {pr.itens.map((i, k) => (
                  <tr key={k}>
                    <td className="px-3 py-2">{i.codigo && <span className="mr-1 text-muted-foreground">{i.codigo}</span>}{i.descricao}</td>
                    {p.saidas && (() => {
                      const s = p.saidas[k];
                      if (!s) return <td className="px-3 py-2">—</td>;
                      if (!p.podeTrocarSaida || s.emMinuta) return <td className="whitespace-nowrap px-3 py-2" title={s.emMinuta ? "Já está em minuta: para trocar, exclua a minuta." : undefined}>{ROTULO_SAIDA[s.saida]}</td>;
                      return (
                        <td className="px-3 py-1">
                          <SelectMenu value={s.saida} title={`Saída de ${i.descricao}`} disabled={trocando === s.id} triggerClassName="h-8 w-40 rounded-md text-xs"
                            options={Object.entries(ROTULO_SAIDA).map(([value, label]) => ({ value, label }))} onChange={(v) => void trocarSaida(s.id, v)} />
                        </td>
                      );
                    })()}
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{i.quantidade.toLocaleString("pt-BR")} {i.un}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatBRL(i.precoUnitario)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{i.valorDesconto ? formatBRL(i.valorDesconto) : "—"}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatBRL(i.valorTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="ml-auto w-full max-w-xs space-y-1 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Produtos</dt><dd className="tabular-nums">{formatBRL(pr.valorProdutos)}</dd></div>
            {pr.valorFrete > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Frete</dt><dd className="tabular-nums">{formatBRL(pr.valorFrete)}</dd></div>}
            <div className="flex justify-between border-t border-border pt-1 text-base font-bold"><dt>Total</dt><dd className="tabular-nums">{formatBRL(pr.valorTotal)}</dd></div>
          </dl>
          {aviso && <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">{aviso}</p>}
          {p.podeTrocarSaida && p.status !== "ABERTO" && <p className="text-xs text-muted-foreground">Admin: a saída dos itens pode ser trocada aqui. Virar “Leva agora” num pedido faturado dá a saída do estoque na hora; item já em minuta só muda excluindo a minuta.</p>}
          {pr.observacoes && <div className="text-sm"><p className="text-muted-foreground">Observações</p><p className="whitespace-pre-line">{pr.observacoes}</p></div>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={SECUNDARIO} onClick={() => void imprimirTermica(pr)}>Imprimir</button>
            <button type="button" className={SECUNDARIO} onClick={() => printPedidoA4(pr)}>PDF A4</button>
            <button type="button" className={cn(BOTAO_WHATSAPP, "min-h-11")} onClick={() => { void enviarPedidoWhatsAppPDF(pr).then((m) => { if (m) setAviso(m); }, () => setErro("Não consegui gerar o PDF.")); }}>
              <WhatsAppIcone className="h-5 w-5" />Encaminhar PDF pelo WhatsApp
            </button>
            <button type="button" className={PRIMARIO} onClick={() => {
              if (p.status !== "ABERTO") { setBloqueio(true); return; }
              window.dispatchEvent(new CustomEvent(EVENTO_ALTERAR, { detail: p }));
              fechar();
            }}>Alterar pedido</button>
          </div>
        </div>
      )}
      {bloqueio && (
        <Popup titulo="Atenção" fechar={() => setBloqueio(false)}>
          <p>{SO_EM_ABERTO}</p>
          <div className="mt-4 flex justify-end"><button type="button" autoFocus className={PRIMARIO} onClick={() => setBloqueio(false)}>OK</button></div>
        </Popup>
      )}
    </Popup>
  );
}
