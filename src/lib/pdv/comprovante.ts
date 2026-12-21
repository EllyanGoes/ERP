// Comprovante de entrega e retirada em PDF, com as fotos: baixar ou mandar pelo WhatsApp.
import { ehCelular, linkWhatsApp, telWhatsApp } from "@/lib/print-pedido";
import { marcaDaEmpresa } from "@/lib/marca-empresa";
import type { PdvPedidoErp } from "./tipos";

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

async function foto(id: string): Promise<{ url: string; w: number; h: number } | null> {
  try {
    const b = await fetch(`/api/pdv/fotos/${id}`).then((r) => (r.ok ? r.blob() : null));
    if (!b) return null;
    const bmp = await createImageBitmap(b), k = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return { url: c.toDataURL("image/jpeg", 0.8), w: c.width, h: c.height };
  } catch { return null; }
}

async function gerar(p: PdvPedidoErp): Promise<{ blob: Blob; nome: string }> {
  const { default: jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const M = 14, W = 210 - 2 * M, marca = marcaDaEmpresa(p.print.empresa);
  let y = 18;
  const cabe = (h: number) => { if (y + h > 283) { doc.addPage(); y = 18; } };
  const linha = (t: string, o: { b?: boolean; s?: number; cinza?: boolean } = {}) => {
    doc.setFont("helvetica", o.b ? "bold" : "normal"); doc.setFontSize(o.s ?? 10); doc.setTextColor(o.cinza ? 90 : 20);
    for (const l of doc.splitTextToSize(t, W) as string[]) { cabe(6); doc.text(l, M, y); y += (o.s ?? 10) * 0.5; }
  };
  doc.setFillColor(...marca.cor); doc.rect(0, 0, 210, 6, "F");
  linha("Comprovante de entrega", { b: true, s: 16 }); y += 1;
  linha(`${p.print.empresa?.nomeFantasia || p.print.empresa?.razaoSocial || ""}${p.print.empresa?.cnpj ? ` · CNPJ ${p.print.empresa.cnpj}` : ""}`, { cinza: true });
  linha(`Pedido ${p.numero}${p.pdvNumero ? ` (${p.pdvNumero})` : ""} · ${p.print.cliente.razaoSocial}${p.documento ? ` · ${p.documento}` : ""}`, { b: true }); y += 3;
  for (const e of (p.eventos ?? []).filter((x) => x.tipo === "ENTREGUE" || x.tipo === "RETIRADO")) {
    cabe(36); doc.setDrawColor(200); doc.line(M, y - 2, M + W, y - 2); y += 4;
    const ret = e.tipo === "RETIRADO";
    linha(`${ret ? "Retirada" : "Entrega"} em ${quando(e.feitoEm)}`, { b: true, s: 12 }); y += 1;
    for (const i of e.itens) if (i.recebida > 0) linha(`${num(i.recebida)} ${i.un}  ${i.descricao}`);
    linha(`${ret ? "Retirado por" : "Recebido por"}: ${e.pessoa ?? ""}${typeof e.detalhe?.documento === "string" ? ` (${e.detalhe.documento})` : ""}`);
    linha(ret ? `Estoquista: ${e.responsavel}${e.placa ? ` · Placa ${e.placa}` : ""}` : `Motorista: ${e.carga?.motorista ?? e.responsavel}${e.carga?.placa ? ` · Placa ${e.carga.placa}` : ""}${e.carga ? ` · Carga ${e.carga.numero}` : ""}`, { cinza: true });
    y += 2;
    const fs = (await Promise.all(e.fotos.map(async (f) => ({ f, i: await foto(f.id) })))).filter((x) => x.i);
    for (let k = 0; k < fs.length; k += 2) {
      cabe(66);
      fs.slice(k, k + 2).forEach((x, c) => {
        const esc = Math.min(86 / x.i!.w, 56 / x.i!.h), px = M + c * 92;
        doc.addImage(x.i!.url, "JPEG", px, y, x.i!.w * esc, x.i!.h * esc);
        doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(60); doc.text(`${x.f.tipo} · ${quando(x.f.tiradaEm)} · ${x.f.autor}`, px, y + 60);
      });
      y += 66;
    }
  }
  return { blob: doc.output("blob"), nome: `Comprovante ${p.numero}.pdf` };
}

function salvar(b: Blob, nome: string) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export async function baixarComprovante(p: PdvPedidoErp): Promise<string> {
  const { blob, nome } = await gerar(p); salvar(blob, nome); return "Comprovante baixado.";
}
export async function enviarComprovante(p: PdvPedidoErp): Promise<string> {
  const { blob, nome } = await gerar(p), arquivo = new File([blob], nome, { type: "application/pdf" });
  const texto = `Olá! Segue o comprovante de entrega do pedido ${p.numero}.`;
  if (ehCelular() && navigator.canShare?.({ files: [arquivo] })) { try { await navigator.share({ files: [arquivo], text: texto }); } catch { /* a pessoa fechou */ } return ""; }
  salvar(blob, nome);
  window.open(linkWhatsApp(telWhatsApp(p.print.cliente.telefone), texto, !ehCelular()), "_blank");
  return "O PDF foi baixado. Anexe na conversa que abriu.";
}
