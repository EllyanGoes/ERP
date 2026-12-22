"use client";

// Impressão da expedição em A4 ou bobina 80 mm. O computador lembra a última escolha.
// Bobina: a minuta sai pela impressora térmica do PDV (com o QR que o app lê);
// o romaneio sai pelo diálogo de impressão, no tamanho da bobina.
import QRCode from "qrcode";
import { vale } from "@/lib/pdv/vale";
import type { CargaPdv } from "@/lib/pdv/tipos-expedicao";
import { buscarPedidoErp, imprimirTermica } from "../DetalhePedidoErp";

export type Formato = "A4" | "BOBINA" | "NAO";
const CHAVE = "pdv.impressao.formato";
export const FORMATOS: { v: Formato; r: string }[] = [{ v: "A4", r: "A4" }, { v: "BOBINA", r: "Bobina 80 mm" }, { v: "NAO", r: "Não imprimir" }];
export function formatoSalvo(): Formato { try { const f = localStorage.getItem(CHAVE); return f === "A4" || f === "BOBINA" || f === "NAO" ? f : "A4"; } catch { return "A4"; } }
export function guardarFormato(f: Formato) { try { localStorage.setItem(CHAVE, f); } catch { /* sem armazenamento */ } }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
// Na tela, cada documento é uma folha A4 (e não a janela inteira); na impressão valem as margens do @page.
export const CSS_A4 = "@page{size:A4;margin:14mm}@media screen{html{background:#cbd5e1}.min{box-sizing:border-box;width:210mm;min-height:297mm;margin:6mm auto;padding:14mm;background:#fff;box-shadow:0 2px 12px rgba(15,23,42,.25)}}body{font:13px system-ui,sans-serif;margin:0;color:#111}h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}th{background:#eee}.d{text-align:right;white-space:nowrap}.ass{margin-top:48px;display:flex;gap:40px}.ass div{flex:1;border-top:1px solid #111;padding-top:4px;text-align:center}.q{display:inline-block;width:14px;height:14px;border:1.5px solid #111}small{color:#444}tr{break-inside:avoid}.min{break-after:page}.min:last-child{break-after:auto}.top{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}";
const CSS_BOBINA = "@page{size:80mm auto;margin:3mm}body{font:12px ui-monospace,monospace;margin:0;color:#000;width:74mm}h1{font-size:15px;margin:4px 0;text-align:center}.c{text-align:center}hr{border:0;border-top:1px dashed #000;margin:6px 0}.l{display:flex;justify-content:space-between;gap:6px}.min{break-after:page}.min:last-child{break-after:auto}small{font-size:11px}";

export function abrir(titulo: string, css: string, corpo: string) {
  const w = window.open("", "_blank", "width=900,height=700");
  if (!w) return "O navegador bloqueou a janela de impressão.";
  w.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>${css}</style></head><body>${corpo}</body></html>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  return null;
}

export type MinutaImp = {
  numero: string; tipo: "ENTREGA" | "RETIRADA"; pedidoId: string; pedido: string; codigo?: string | null; cliente: string; endereco?: string | null; por?: string | null; carga?: string | null;
  itens: { pviId: string; descricao: string; un: string; quantidade: number; extra?: string | null }[];
};

/** Imprime as minutas liberadas no formato escolhido. Devolve o erro, se houver. */
export async function imprimirMinutas(ms: MinutaImp[], f: Formato): Promise<string | null> {
  if (f === "NAO" || !ms.length) return null;
  if (f === "BOBINA") {
    for (const m of ms) {
      const r = await buscarPedidoErp(m.pedidoId);
      if (!r.ok) return r.erro;
      const ids = r.pedido.saidas?.map((s) => s.id) ?? [];
      const q = (i: number) => m.itens.filter((x) => x.pviId === ids[i]).reduce((s, x) => s + x.quantidade, 0);
      const v = vale(r.pedido.print, m.numero, (i) => q(i) > 0, q);
      await imprimirTermica({ ...v, observacoes: m.tipo === "ENTREGA" ? `MINUTA DE ENTREGA ${m.numero}${m.carga ? ` · ${m.carga}` : ""}` : `MINUTA DE RETIRADA ${m.numero} — apresente no depósito` });
    }
    return null;
  }
  const blocos = await Promise.all(ms.map(async (m) => {
    const qr = await QRCode.toDataURL(m.numero, { margin: 1, width: 220 });
    return `<section class="min"><div class="top"><div><h1>Minuta de ${m.tipo === "ENTREGA" ? "entrega" : "retirada"} ${esc(m.numero)}</h1><p><b>${esc(m.pedido)}</b>${m.codigo ? ` (${esc(m.codigo)})` : ""} · ${esc(m.cliente)}${m.carga ? ` · ${esc(m.carga)}` : ""}<br>${m.endereco ? `${esc(m.endereco)}<br>` : ""}Liberada em ${new Date().toLocaleString("pt-BR")}${m.por ? ` por ${esc(m.por)}` : ""}</p></div><img src="${qr}" width="110" height="110" alt=""></div>
      <table><thead><tr><th>Produto</th><th class="d">Quantidade</th><th style="width:90px">Conferido</th></tr></thead><tbody>${m.itens.map((i) => `<tr><td>${esc(i.descricao)}</td><td class="d"><b>${num(i.quantidade)} ${esc(i.un)}</b>${i.extra ? `<br><small>${esc(i.extra)}</small>` : ""}</td><td><span class="q"></span></td></tr>`).join("")}</tbody></table>
      <p>${m.tipo === "RETIRADA" ? "Quem retira: ____________________________ · Placa: __________" : "Recebido por: ____________________________ · Doc.: __________"}</p>
      <div class="ass"><div>Estoquista</div><div>${m.tipo === "RETIRADA" ? "Cliente" : "Motorista"}</div></div></section>`;
  }));
  return abrir(ms.length === 1 ? `Minuta ${ms[0].numero}` : "Minutas", CSS_A4, blocos.join(""));
}

/** Romaneio de cada carga, um por página: paradas na ordem, com o que vai em cada uma. */
export function imprimirRomaneioEm(cs: CargaPdv[], f: Formato): string | null {
  if (f === "NAO" || !cs.length) return null;
  const titulo = cs.length === 1 ? `Romaneio ${cs[0].numero}` : `Romaneios ${cs[0].numero} a ${cs[cs.length - 1].numero}`;
  return abrir(titulo, f === "BOBINA" ? CSS_BOBINA : CSS_A4, cs.map((c) => `<section class="min">${corpoRomaneio(c, f)}</section>`).join(""));
}

function corpoRomaneio(c: CargaPdv, f: Formato): string {
  const es = c.entregas.filter((e) => e.status !== "NAO_ENTREGUE");
  const cab = `${esc(c.motorista.nome)}${c.veiculo ? ` · ${esc(c.veiculo)}` : ""}${c.placa ? ` · ${esc(c.placa)}` : ""} · ${c.data.slice(8, 10)}/${c.data.slice(5, 7)}${c.hora ? ` às ${c.hora}` : ""} · ${es.length} ${es.length === 1 ? "parada" : "paradas"}`;
  if (f === "BOBINA") {
    return `<h1>ROMANEIO ${esc(c.numero)}</h1><div class="c">${cab}</div><hr>${es.map((e, i) => `<div><b>${i + 1}. ${esc(e.cliente.nome)}</b><br><small>${esc(e.endereco.texto ?? "")}${e.endereco.referencia ? ` · ${esc(e.endereco.referencia)}` : ""}</small><br><small>${esc(e.pedido.numero)} · ${esc(e.numero)}</small>${e.itens.map((x) => `<div class="l"><span>${esc(x.descricao)}</span><b>${num(x.quantidade)} ${esc(x.un)}</b></div>`).join("")}<br>Recebeu: ____________________</div><hr>`).join("")}<br>Estoquista: ______________<br><br>Motorista: _______________`;
  }
  const linhas = es.map((e, i) => `<tr><td><b>${i + 1}ª</b></td><td><b>${esc(e.cliente.nome)}</b><br>${esc(e.endereco.texto ?? "")}${e.endereco.referencia ? `<br><small>${esc(e.endereco.referencia)}</small>` : ""}${e.cliente.fone ? `<br><small>${esc(e.cliente.fone)}</small>` : ""}</td><td>${esc(e.pedido.numero)}<br><small>${esc(e.numero)}</small></td><td>${e.itens.map((x) => `<span class="q"></span> ${num(x.quantidade)} ${esc(x.un)} ${esc(x.descricao)}`).join("<br>")}</td><td style="width:140px">Nome:<br><br>Assinatura:</td></tr>`).join("");
  return `<h1>Romaneio ${esc(c.numero)}</h1><p>${cab}</p><table><thead><tr><th>Ordem</th><th>Cliente</th><th>Pedido</th><th>Material</th><th>Quem recebeu</th></tr></thead><tbody>${linhas}</tbody></table><div class="ass"><div>Estoquista</div><div>Motorista</div></div>`;
}
