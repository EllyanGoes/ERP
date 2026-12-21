import QRCode from "qrcode";
// Impressão de Pedido de Venda em dois formatos:
//   • Bobina térmica 80mm — bytes ESC/POS (WebUSB) com fallback pelo diálogo
//     do navegador (mesmo caminho da minuta).
//   • Folha A4 — "DOCUMENTO AUXILIAR DE VENDA" no modelo fornecido pelo dono
//     (cabeçalho da empresa, tabela de itens, totais e assinaturas).

import { corHex, marcaDaEmpresa } from "@/lib/marca-empresa";

export type PedidoPrintData = {
  /** Código lido pelo app do estoquista (vale e pedido do PDV). */
  qr?: string;
  numero: string;
  status: string;
  dataEmissao: string | null;
  condicaoPagamento: string | null;
  formaPagamento: string | null;
  vendedor: string | null;
  observacoes: string | null;
  valorProdutos: number;
  valorDesconto: number;
  valorFrete: number;
  valorTotal: number;
  cliente: {
    razaoSocial: string;
    nomeFantasia: string | null;
    cpfCnpj: string | null;
    logradouro: string | null;
    numero: string | null;
    bairro: string | null;
    cidade: string | null;
    estado: string | null;
    telefone: string | null;
  };
  empresa: {
    /** Para a logo e as cores da empresa no PDF/A4. */
    id?: string;
    razaoSocial: string;
    nomeFantasia: string | null;
    cnpj: string | null;
    logradouro: string | null;
    numero: string | null;
    bairro: string | null;
    cidade: string | null;
    estado: string | null;
    telefone: string | null;
  } | null;
  itens: Array<{
    codigo: string;
    descricao: string;
    un: string;
    quantidade: number;
    precoUnitario: number;
    valorDesconto: number;
    valorTotal: number;
  }>;
};

// ── helpers ──────────────────────────────────────────────────────────────────
const brl = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtde = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

// Desconto dado nos itens: os valores das linhas já vêm líquidos no cupom.
const descontoItens = (p: PedidoPrintData) => Math.round(p.itens.reduce((s, i) => s + i.valorDesconto, 0) * 100) / 100;

// ── Envio do orçamento por WhatsApp ──────────────────────────────────────────
// Telefone só com dígitos + DDI Brasil (55) quando ausente.
export function telWhatsApp(tel: string | null): string {
  const d = (tel ?? "").replace(/\D/g, "");
  if (!d) return "";
  return d.length <= 11 ? `55${d}` : d;
}

/** Texto do orçamento/pedido para WhatsApp (negrito *…* do app). */
export function buildPedidoWhatsAppText(p: PedidoPrintData): string {
  const empresa = p.empresa ? (p.empresa.nomeFantasia || p.empresa.razaoSocial) : "";
  const titulo = p.status === "ORCAMENTO" ? "ORÇAMENTO" : "PEDIDO";
  const linhas = p.itens.map((it) =>
    `• ${it.descricao} — ${qtde(it.quantidade)} ${it.un} x R$ ${brl(it.precoUnitario)} = R$ ${brl(it.valorTotal)}`,
  ).join("\n");
  return [
    `*${titulo} ${p.numero}*`,
    empresa,
    "",
    `Olá! Segue o ${titulo.toLowerCase()}:`,
    linhas,
    "",
    p.valorDesconto > 0 ? `Desconto: R$ ${brl(p.valorDesconto)}` : "",
    p.valorFrete > 0 ? `Frete: R$ ${brl(p.valorFrete)}` : "",
    `*Total: R$ ${brl(p.valorTotal)}*`,
    p.formaPagamento ? `Pagamento: ${p.formaPagamento}` : "",
    p.condicaoPagamento ? `Condição: ${p.condicaoPagamento}` : "",
    p.vendedor ? `Vendedor: ${p.vendedor}` : "",
    "",
    "Qualquer dúvida, estou à disposição!",
  ].filter((l) => l !== "").join("\n");
}

/** Celular/tablet: tem o compartilhar com o WhatsApp. No computador (Mac/Windows) o compartilhar do sistema não tem WhatsApp. */
export function ehCelular(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** Link do WhatsApp: no computador vai direto ao WhatsApp Web, na conversa do cliente. */
export function linkWhatsApp(tel: string, texto: string, computador: boolean): string {
  const t = encodeURIComponent(texto);
  if (computador) return tel ? `https://web.whatsapp.com/send?phone=${tel}&text=${t}` : `https://web.whatsapp.com/send?text=${t}`;
  return tel ? `https://wa.me/${tel}?text=${t}` : `https://wa.me/?text=${t}`;
}

/** Abre o WhatsApp (Web no computador, app no celular) com o orçamento pronto para o telefone do cliente. */
export function enviarPedidoWhatsApp(p: PedidoPrintData): void {
  window.open(linkWhatsApp(telWhatsApp(p.cliente.telefone), buildPedidoWhatsAppText(p), !ehCelular()), "_blank");
}

function fmtData(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "-" : d.toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7e]/g, "");
}

function tituloDocumento(p: PedidoPrintData): string {
  return p.status === "ORCAMENTO"
    ? "DOCUMENTO AUXILIAR DE VENDA - ORÇAMENTO"
    : "DOCUMENTO AUXILIAR DE VENDA - PEDIDO";
}

function enderecoLinha(e: { logradouro: string | null; numero: string | null; bairro: string | null; cidade: string | null; estado: string | null }): string {
  const partes = [
    [e.logradouro, e.numero].filter(Boolean).join(", "),
    e.bairro,
    [e.cidade, e.estado].filter(Boolean).join(", "),
  ].filter(Boolean);
  return partes.join(" — ");
}

// ── ESC/POS (bobina 80mm) ────────────────────────────────────────────────────
const ESC = 0x1b, GS = 0x1d;

export function buildPedidoEscPos(p: PedidoPrintData, cols = 48): Uint8Array {
  const bytes: number[] = [];
  const enc = new TextEncoder();
  const raw = (arr: number[]) => bytes.push(...arr);
  const line = (s = "") => { const e = enc.encode(stripAccents(s)); for (let i = 0; i < e.length; i++) bytes.push(e[i]); bytes.push(0x0a); };
  const sep = (ch = "-") => line(ch.repeat(cols));
  const lr = (l: string, r: string) => {
    const a = stripAccents(l), b = stripAccents(r);
    line(a + " ".repeat(Math.max(1, cols - a.length - b.length)) + b);
  };

  raw([ESC, 0x40]); // init
  raw([ESC, 0x61, 0x01]); // center
  if (p.empresa) {
    raw([ESC, 0x45, 0x01]);
    line(p.empresa.nomeFantasia || p.empresa.razaoSocial);
    raw([ESC, 0x45, 0x00]);
    if (p.empresa.cnpj) line(`CNPJ: ${p.empresa.cnpj}`);
    const end = enderecoLinha(p.empresa);
    if (end) line(end);
    if (p.empresa.telefone) line(`Fone: ${p.empresa.telefone}`);
  }
  sep("=");
  line("DOCUMENTO AUXILIAR DE VENDA");
  line(p.status === "ORCAMENTO" ? "ORCAMENTO" : "PEDIDO");
  line("NAO E DOCUMENTO FISCAL");
  sep("=");
  raw([ESC, 0x45, 0x01]); raw([GS, 0x21, 0x01]);
  line(`PEDIDO ${p.numero}`);
  raw([GS, 0x21, 0x00]); raw([ESC, 0x45, 0x00]);
  raw([ESC, 0x61, 0x00]); // left

  lr("Emissao:", fmtData(p.dataEmissao));
  if (p.formaPagamento) lr("Pagamento:", p.formaPagamento);
  if (p.condicaoPagamento) lr("Condicao:", p.condicaoPagamento);
  if (p.vendedor) lr("Vendedor:", p.vendedor);
  sep();
  raw([ESC, 0x45, 0x01]); line("CLIENTE"); raw([ESC, 0x45, 0x00]);
  line(p.cliente.nomeFantasia || p.cliente.razaoSocial);
  if (p.cliente.cpfCnpj) line(`CPF/CNPJ: ${p.cliente.cpfCnpj}`);
  sep();

  raw([ESC, 0x45, 0x01]); line("ITENS"); raw([ESC, 0x45, 0x00]);
  for (const it of p.itens) {
    line(it.descricao);
    lr(`  ${it.codigo}  ${qtde(it.quantidade)} ${it.un} x ${brl(it.precoUnitario)}`, brl(it.valorTotal));
  }
  sep();

  lr("Itens R$:", brl(p.valorProdutos));
  if (descontoItens(p) > 0) lr("Desconto ja incluido R$:", brl(descontoItens(p)));
  if (p.valorDesconto > 0) lr("Desconto R$:", `-${brl(p.valorDesconto)}`);
  if (p.valorFrete > 0) lr("Frete R$:", brl(p.valorFrete));
  raw([ESC, 0x45, 0x01]);
  lr("TOTAL R$:", brl(p.valorTotal));
  raw([ESC, 0x45, 0x00]);
  if (p.observacoes) { sep(); line("Obs:"); line(p.observacoes); }

  if (p.qr) {
    const d = Array.from(enc.encode(p.qr)), n = d.length + 3;
    raw([ESC, 0x61, 0x01]);
    raw([GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0]); // modelo 2
    raw([GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, 7]); // tamanho
    raw([GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31]); // correção M
    raw([GS, 0x28, 0x6b, n & 0xff, n >> 8, 0x31, 0x50, 0x30, ...d]);
    raw([GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30]);
    line(p.qr);
    raw([ESC, 0x61, 0x00]);
  }
  raw([ESC, 0x64, 2]);
  line("Assinatura:");
  line("_".repeat(Math.min(38, cols)));
  raw([ESC, 0x64, 3]);
  raw([GS, 0x56, 0x42, 0x00]); // corte

  return new Uint8Array(bytes);
}

// ── janela de impressão (compartilhado) ──────────────────────────────────────
function abrirJanela(html: string): void {
  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) throw new Error("O navegador bloqueou a janela de impressão — permita pop-ups para este site.");
  win.document.write(html);
  win.document.close();
  win.focus();
  // Espera as imagens (logo) carregarem antes do diálogo; no máximo 2 s.
  const imgs = Array.from(win.document.images);
  const prontas = Promise.all(imgs.map((i) => (i.complete ? null : new Promise((ok) => { i.onload = ok; i.onerror = ok; }))));
  void Promise.race([prontas, new Promise((ok) => setTimeout(ok, 2000))]).then(() => setTimeout(() => win.print(), 150));
}

function qrSvg(texto: string): string {
  const { size, data } = QRCode.create(texto, { errorCorrectionLevel: "M" }).modules;
  let d = "";
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (data[y * size + x]) d += `M${x} ${y}h1v1h-1z`;
  return `<svg viewBox="-2 -2 ${size + 4} ${size + 4}" width="32mm" height="32mm" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
}

// ── Bobina 80mm pelo diálogo do navegador (fallback do WebUSB) ───────────────
export function printPedidoTermicaDialog(p: PedidoPrintData): void {
  const lr = (l: string, r: string, bold = false) =>
    `<div class="lr${bold ? " bold" : ""}"><span>${esc(l)}</span><span>${esc(r)}</span></div>`;

  const itens = p.itens.map((it) =>
    `<div class="item">${esc(it.descricao)}</div>` +
    lr(`  ${it.codigo}  ${qtde(it.quantidade)} ${it.un} x ${brl(it.precoUnitario)}`, brl(it.valorTotal))
  ).join("");

  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Pedido ${esc(p.numero)}</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { width: 72mm; margin: 0 auto; padding: 2mm 0 6mm; font-family: "Courier New", ui-monospace, monospace; font-size: 10.5pt; line-height: 1.35; color: #000; }
  .center { text-align: center; }
  .bold { font-weight: bold; }
  .sep { border-top: 1px dashed #000; margin: 1.5mm 0; }
  .lr { display: flex; justify-content: space-between; gap: 2mm; }
  .item { margin-top: 1mm; }
</style></head><body>
  ${p.empresa ? `<div class="center bold">${esc(p.empresa.nomeFantasia || p.empresa.razaoSocial)}</div>
  ${p.empresa.cnpj ? `<div class="center">CNPJ: ${esc(p.empresa.cnpj)}</div>` : ""}` : ""}
  <div class="sep"></div>
  <div class="center">DOCUMENTO AUXILIAR DE VENDA — ${p.status === "ORCAMENTO" ? "ORÇAMENTO" : "PEDIDO"}</div>
  <div class="center">NÃO É DOCUMENTO FISCAL</div>
  <div class="sep"></div>
  <div class="center bold" style="font-size:13pt">PEDIDO ${esc(p.numero)}</div>
  ${lr("Emissão:", fmtData(p.dataEmissao))}
  ${p.formaPagamento ? lr("Pagamento:", p.formaPagamento) : ""}
  ${p.condicaoPagamento ? lr("Condição:", p.condicaoPagamento) : ""}
  ${p.vendedor ? lr("Vendedor:", p.vendedor) : ""}
  <div class="sep"></div>
  <div class="bold">CLIENTE</div>
  <div>${esc(p.cliente.nomeFantasia || p.cliente.razaoSocial)}</div>
  ${p.cliente.cpfCnpj ? `<div>CPF/CNPJ: ${esc(p.cliente.cpfCnpj)}</div>` : ""}
  <div class="sep"></div>
  <div class="bold">ITENS</div>
  ${itens}
  <div class="sep"></div>
  ${lr("Itens R$:", brl(p.valorProdutos))}
  ${descontoItens(p) > 0 ? lr("Desconto já incluído R$:", brl(descontoItens(p))) : ""}
  ${p.valorDesconto > 0 ? lr("Desconto R$:", `-${brl(p.valorDesconto)}`) : ""}
  ${p.valorFrete > 0 ? lr("Frete R$:", brl(p.valorFrete)) : ""}
  ${lr("TOTAL R$:", brl(p.valorTotal), true)}
  ${p.observacoes ? `<div class="sep"></div><div>Obs: ${esc(p.observacoes)}</div>` : ""}
  ${p.qr ? `<div class="center" style="margin-top:3mm">${qrSvg(p.qr)}<br>${esc(p.qr)}</div>` : ""}
  <div style="margin-top:10mm">Assinatura:</div>
  <div>______________________________</div>
</body></html>`;
  abrirJanela(html);
}

// ── Folha A4 — DAV no modelo fornecido ───────────────────────────────────────
export function printPedidoA4(p: PedidoPrintData): void {
  const linhas = p.itens.map((it) => `
    <tr>
      <td class="c">${esc(it.codigo)}</td>
      <td>${esc(it.descricao)}</td>
      <td class="c">${esc(it.un)}</td>
      <td class="r">${qtde(it.quantidade)}</td>
      <td class="r">${brl(it.precoUnitario)}</td>
      <td class="r">${brl(it.quantidade * it.precoUnitario)}</td>
      <td class="r">${brl(it.valorDesconto)}</td>
      <td class="r bold">${brl(it.valorTotal)}</td>
    </tr>`).join("");

  const empresaNome = p.empresa ? (p.empresa.nomeFantasia || p.empresa.razaoSocial) : "";
  const marca = marcaDaEmpresa(p.empresa);
  const [COR, COR_ESC, COR_CLR, COR_BORDA] = [marca.cor, marca.corEscura, marca.corClara, marca.corBorda].map(corHex);
  const logoSrc = marca.logo ? new URL(marca.logo, window.location.origin).href : "";
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<title>${esc(p.numero)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  /* força a impressão das cores de fundo (senão o navegador as remove) */
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 9.5pt; color: #0f172a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  /* Na tela, a folha A4 (e não a janela inteira); na impressão, as margens do @page. */
  @media screen {
    html { background: #cbd5e1; }
    body { width: 210mm; min-height: 297mm; margin: 6mm auto; padding: 12mm; background: #fff; box-shadow: 0 2px 12px rgba(15, 23, 42, .25); }
  }
  .moldura { border: 1.5px solid ${COR}; border-radius: 2px; overflow: hidden; }
  .titulo { text-align: center; font-weight: bold; font-size: 12pt; padding: 2.5mm; background: ${COR}; color: #fff; letter-spacing: .5px; }
  .marca { display: flex; align-items: center; justify-content: space-between; background: ${COR}; color: #fff; padding: 2mm 4mm; }
  .marca img { height: 20mm; }
  .marca > div { text-align: right; font-size: 10pt; }
  .marca .doc { font-weight: bold; font-size: 15pt; letter-spacing: .5px; }
  .aviso { text-align: center; font-weight: bold; font-size: 8.5pt; padding: 1.5mm 2mm; border-bottom: 1px solid ${COR_BORDA}; background: #fef2f2; color: #b91c1c; }
  .empresa { text-align: center; padding: 2mm; border-bottom: 1px solid ${COR_BORDA}; line-height: 1.5; background: ${COR_CLR}; }
  .empresa .nome { font-weight: bold; color: ${COR_ESC}; font-size: 10.5pt; }
  .meta { padding: 1.5mm 2mm; border-bottom: 1px solid ${COR_BORDA}; }
  .meta .cliente { font-weight: bold; color: ${COR_ESC}; }
  .docnum { display: flex; border-bottom: 1.5px solid ${COR}; background: #f8fafc; }
  .docnum div { flex: 1; padding: 1.5mm 2mm; }
  .docnum div + div { border-left: 1px solid ${COR_BORDA}; }
  table { width: 100%; border-collapse: collapse; }
  th { padding: 1.8mm 1mm; font-size: 8.5pt; background: ${COR}; color: #fff; border-right: 1px solid ${COR_ESC}; }
  td { border-bottom: 1px solid #e2e8f0; border-right: 1px solid #eef2f7; padding: 1.5mm 1mm; vertical-align: top; }
  tbody tr:nth-child(even) td { background: #f8fafc; }
  .c { text-align: center; } .r { text-align: right; white-space: nowrap; } .bold { font-weight: bold; }
  td.bold { color: ${COR_ESC}; }
  .rodape { display: flex; justify-content: space-between; margin-top: 4mm; gap: 8mm; }
  .obs { flex: 1; font-size: 8.5pt; color: #475569; }
  .totais { text-align: right; line-height: 1.7; min-width: 60mm; }
  .totais .total { font-weight: bold; font-size: 13pt; color: #fff; background: ${COR}; padding: 1.5mm 3mm; border-radius: 2px; margin-top: 1mm; display: inline-block; }
  .assinaturas { display: flex; gap: 18mm; margin-top: 22mm; }
  .assinaturas div { flex: 1; border-top: 1px solid #94a3b8; text-align: center; font-size: 8pt; padding-top: 1mm; color: #475569; }
  .vedada { text-align: center; margin-top: 10mm; font-size: 8.5pt; color: #94a3b8; }
</style></head><body>
  <div class="moldura">
    ${logoSrc ? `<div class="marca"><img src="${logoSrc}" alt=""><div><div class="doc">${p.status === "ORCAMENTO" ? "ORÇAMENTO" : "PEDIDO DE VENDA"}</div><div>Nº ${esc(p.numero)} · ${fmtData(p.dataEmissao)}</div></div></div>`
      : `<div class="titulo">${esc(tituloDocumento(p))}</div>`}
    <div class="aviso">NÃO É DOCUMENTO FISCAL — NÃO É VÁLIDO COMO RECIBO E COMO GARANTIA<br>DE MERCADORIA - NÃO COMPROVA PAGAMENTO</div>
    ${p.empresa ? `<div class="empresa">
      <div class="nome">${esc(p.empresa.razaoSocial)}${p.empresa.cnpj ? ` — CPF/CNPJ: ${esc(p.empresa.cnpj)}` : ""}</div>
      <div>${esc(enderecoLinha(p.empresa))}</div>
      ${p.empresa.telefone ? `<div>FONE: ${esc(p.empresa.telefone)}</div>` : ""}
    </div>` : ""}
    <div class="meta">
      <div>Data: ${fmtData(p.dataEmissao)}${p.formaPagamento ? ` &nbsp;&nbsp;Pagamento: ${esc(p.formaPagamento)}` : ""}${p.condicaoPagamento ? ` &nbsp;&nbsp;Condição: ${esc(p.condicaoPagamento)}` : ""}${p.vendedor ? ` &nbsp;&nbsp;Vendedor: ${esc(p.vendedor)}` : ""}</div>
      <div class="cliente">Cliente: ${esc(p.cliente.razaoSocial)}${p.cliente.nomeFantasia ? ` (${esc(p.cliente.nomeFantasia)})` : ""}${p.cliente.cpfCnpj ? ` — ${esc(p.cliente.cpfCnpj)}` : ""}</div>
      <div>Endereço: ${esc(enderecoLinha(p.cliente)) || "—"}</div>
    </div>
    <div class="docnum">
      <div>Nº do Documento: <b>${esc(p.numero)}</b></div>
      <div>Nº do Documento Fiscal: ______________</div>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:14mm">Código</th>
          <th>Descrição</th>
          <th style="width:10mm">UN</th>
          <th style="width:14mm">Quant.</th>
          <th style="width:20mm">Preço Unit.</th>
          <th style="width:20mm">Preço</th>
          <th style="width:14mm">Desc.</th>
          <th style="width:22mm">TOTAL R$</th>
        </tr>
      </thead>
      <tbody>${linhas}</tbody>
    </table>
  </div>

  <div class="rodape">
    <div class="obs">${p.observacoes ? `Obs: ${esc(p.observacoes)}` : ""}</div>
    <div class="totais">
      <div>Itens R$: ${brl(p.valorProdutos)}</div>
      ${p.valorDesconto > 0 ? `<div>Desconto global R$: ${brl(p.valorDesconto)}</div>` : ""}
      ${p.valorFrete > 0 ? `<div>Frete R$: ${brl(p.valorFrete)}</div>` : ""}
      <div class="total">TOTAL R$: ${brl(p.valorTotal)}</div>
    </div>
  </div>

  <div class="assinaturas">
    <div>${esc(empresaNome)}</div>
    <div>${esc(p.cliente.nomeFantasia || p.cliente.razaoSocial)}</div>
  </div>
  <div class="vedada">É vedada a autenticação deste documento</div>
</body></html>`;
  abrirJanela(html);
}

// ── Comprovante simples (fechamento de caixa, sangria) ───────────────────────
/** Texto, par "rótulo / valor" ou null (linha divisória). `forte` = negrito. */
export type LinhaComprovante = string | [string, string] | { forte: [string, string] } | null;

export function buildComprovanteEscPos(titulo: string, linhas: LinhaComprovante[], cols = 48): Uint8Array {
  const enc = new TextEncoder();
  const bytes: number[] = [ESC, 0x40, ESC, 0x61, 0x01, ESC, 0x45, 0x01];
  const line = (s: string) => { bytes.push(...Array.from(enc.encode(stripAccents(s))), 0x0a); };
  const lr = ([l, r]: [string, string]) => {
    const a = stripAccents(l), b = stripAccents(r);
    line(a + " ".repeat(Math.max(1, cols - a.length - b.length)) + b);
  };
  line(titulo);
  bytes.push(ESC, 0x45, 0x00, ESC, 0x61, 0x00);
  for (const l of linhas) {
    if (l === null) line("-".repeat(cols));
    else if (typeof l === "string") line(l);
    else if (Array.isArray(l)) lr(l);
    else { bytes.push(ESC, 0x45, 0x01); lr(l.forte); bytes.push(ESC, 0x45, 0x00); }
  }
  bytes.push(ESC, 0x64, 2);
  line("Assinatura:"); line("_".repeat(Math.min(38, cols)));
  bytes.push(ESC, 0x64, 3, GS, 0x56, 0x42, 0x00); // corte
  return new Uint8Array(bytes);
}

export function printComprovanteDialog(titulo: string, linhas: LinhaComprovante[]): void {
  const lr = ([l, r]: [string, string], forte = false) => `<div class="lr${forte ? " b" : ""}"><span>${esc(l)}</span><span>${esc(r)}</span></div>`;
  abrirJanela(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
  @page { size: 80mm auto; margin: 0; } * { margin: 0; padding: 0; box-sizing: border-box; }
  body { width: 72mm; margin: 0 auto; padding: 2mm 0 6mm; font-family: "Courier New", ui-monospace, monospace; font-size: 10.5pt; line-height: 1.35; color: #000; }
  .b { font-weight: bold; } .sep { border-top: 1px dashed #000; margin: 1.5mm 0; } .lr { display: flex; justify-content: space-between; gap: 2mm; }
</style></head><body><div class="b" style="text-align:center">${esc(titulo)}</div>
${linhas.map((l) => (l === null ? `<div class="sep"></div>` : typeof l === "string" ? `<div>${esc(l)}</div>` : Array.isArray(l) ? lr(l) : lr(l.forte, true))).join("\n")}
<div style="margin-top:10mm">Assinatura:</div><div>______________________________</div></body></html>`);
}
