"use client";

import { useRef, useState } from "react";
import { Paperclip, X } from "lucide-react";
import { comprimirFoto, enviarFoto, type FotoPronta } from "@/lib/pdv/foto";
import type { CargaPdv, DocumentoPdv, MinutaPdv, MinutaRetiradaPdv, OcorrenciaPdv, PendentePdv, RetornoPdv } from "@/lib/pdv/tipos-expedicao";
import { Pilula } from "../Pecas";
import { SECUNDARIO } from "../estilos";

export type Painel = {
  pendentes: PendentePdv[]; cargas: CargaPdv[]; ocorrencias: OcorrenciaPdv[]; retornos: RetornoPdv[]; motoristas: { id: string; nome: string; usaApp: boolean }[];
  config: { appEstoquista: boolean; appMotorista: boolean; fotoObrigatoria: boolean; financeiroNoErp?: boolean; notaNoErp?: boolean }; pode: { expedir: boolean; gerente: boolean; liberar: boolean; organizar?: boolean };
  minutas: MinutaRetiradaPdv[]; liberadas: MinutaPdv[]; caminhoes: { id: string; placa: string; tipo: string | null; capacidadeUn: number | null; motoristaId: string | null }[]; eu: string;
};
export type PropsAba = { p: Painel; recarregar: () => Promise<void>; avisar: (m: string) => void; busca: string };

export const TH = "px-3 py-2 font-semibold";
export const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
export const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const diaBr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const hojeIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const acha = (busca: string, ...txt: (string | null | undefined)[]) => { const t = semAcento(txt.filter(Boolean).join(" ")); return semAcento(busca).split(/\s+/).filter(Boolean).every((x) => t.includes(x)); };
export const kg = (v: number) => `${Math.round(v).toLocaleString("pt-BR")} kg`;
export const Doc = ({ d }: { d: DocumentoPdv }) => <Pilula cor={d.tipo === "INTERNO" ? "cinza" : d.liberado ? "verde" : "amarelo"}>{d.rotulo}</Pilula>;

/** Anexar foto pelo computador (canhoto, guia assinada). */
export function Anexos({ fotos, mudar, rotulo }: { fotos: FotoPronta[]; mudar: (f: FotoPronta[]) => void; rotulo: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={ref} type="file" accept="image/*" multiple className="hidden" onChange={async (e) => {
        setErro("");
        const novas: FotoPronta[] = [];
        for (const f of Array.from(e.target.files ?? [])) { try { novas.push({ chave: crypto.randomUUID(), tipo: rotulo, tiradaEm: new Date().toISOString(), blob: await comprimirFoto(f) }); } catch { setErro("Um arquivo não é imagem."); } }
        e.target.value = ""; mudar([...fotos, ...novas]);
      }} />
      <button type="button" className={SECUNDARIO} onClick={() => ref.current?.click()}><Paperclip aria-hidden className="mr-2 h-4 w-4" />Anexar {rotulo.toLowerCase()}</button>
      {fotos.map((f, i) => <span key={f.chave} className="inline-flex items-center gap-1 rounded-full bg-muted px-3 py-1 text-xs font-semibold">Foto {i + 1}<button type="button" aria-label={`Tirar foto ${i + 1}`} onClick={() => mudar(fotos.filter((x) => x !== f))}><X className="h-3.5 w-3.5" /></button></span>)}
      {erro && <span className="text-sm text-danger">{erro}</span>}
    </div>
  );
}
export async function mandarFotos(fotos: FotoPronta[], chave: string): Promise<string> {
  let falhou = 0;
  for (const f of fotos) if (await enviarFoto(f, chave)) falhou++;
  return falhou ? ` ${falhou === 1 ? "1 foto não subiu" : `${falhou} fotos não subiram`}: anexe de novo pelo pedido.` : "";
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
function imprimirHtml(titulo: string, corpo: string) {
  const w = window.open("", "_blank", "width=900,height=700");
  if (!w) return;
  w.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>body{font:13px system-ui,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}th{background:#eee}.d{text-align:right;white-space:nowrap}.ass{margin-top:48px;display:flex;gap:40px}.ass div{flex:1;border-top:1px solid #111;padding-top:4px;text-align:center}.q{display:inline-block;width:14px;height:14px;border:1.5px solid #111}small{color:#444}tr{break-inside:avoid}</style></head><body>${corpo}</body></html>`);
  w.document.close(); w.focus(); w.print();
}

export function imprimirRomaneio(c: CargaPdv) {
  const entregas = c.entregas.filter((e) => e.status !== "NAO_ENTREGUE");
  const linhas = entregas.map((e, i) => `<tr><td><b>${i + 1}ª</b></td><td><b>${esc(e.cliente.nome)}</b><br>${esc(e.endereco.texto ?? "")}${e.endereco.referencia ? `<br><small>${esc(e.endereco.referencia)}</small>` : ""}${e.cliente.fone ? `<br><small>${esc(e.cliente.fone)}</small>` : ""}</td><td>${esc(e.pedido.numero)}<br><small>${esc(e.documento.rotulo)}</small></td><td>${e.itens.map((x) => `<span class="q"></span> ${num(x.quantidade)} ${esc(x.un)} ${esc(x.descricao)}`).join("<br>")}</td><td class="d">${e.receber > 0 ? e.receber.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "Não"}</td><td style="width:130px">Nome:<br><br>Assinatura:</td></tr>`).join("");
  imprimirHtml(`Romaneio ${c.numero}`, `<h1>Romaneio ${esc(c.numero)}</h1><p>${esc(c.motorista.nome)}${c.veiculo ? ` · ${esc(c.veiculo)}` : ""}${c.placa ? ` · ${esc(c.placa)}` : ""} · ${diaBr(c.data)}${c.hora ? ` às ${c.hora}` : ""} · ${entregas.length} entregas</p><table><thead><tr><th>Ordem</th><th>Cliente</th><th>Pedido</th><th>Material</th><th>Receber</th><th>Quem recebeu</th></tr></thead><tbody>${linhas}</tbody></table><div class="ass"><div>Estoquista</div><div>Motorista</div></div>`);
}

export function imprimirGuia(p: PendentePdv, itens: { descricao: string; un: string; quantidade: number; resta: number }[], pessoa: string, placa: string) {
  imprimirHtml(`Guia de retirada ${p.numero}`, `<h1>Guia de retirada</h1><p><b>${esc(p.numero)}</b>${p.codigo ? ` (${esc(p.codigo)})` : ""} · ${esc(p.cliente.nome)} · ${esc(p.documento.rotulo)}<br>${new Date().toLocaleString("pt-BR")}</p><table><thead><tr><th>Produto</th><th class="d">Retira agora</th><th class="d">Fica no pátio</th></tr></thead><tbody>${itens.map((i) => `<tr><td>${esc(i.descricao)}</td><td class="d"><b>${num(i.quantidade)} ${esc(i.un)}</b></td><td class="d">${num(i.resta)} ${esc(i.un)}</td></tr>`).join("")}</tbody></table><p>Quem retira: <b>${esc(pessoa || "____________________")}</b> · Placa: <b>${esc(placa || "________")}</b></p><div class="ass"><div>Estoquista</div><div>Cliente</div></div>`);
}
