// Geração do orçamento/pedido em PDF (client-side, jsPDF + autotable) e envio
// pelo WhatsApp. No celular/tablet usa a Web Share API (abre o compartilhar
// nativo com o PDF anexado → o vendedor escolhe o WhatsApp); no desktop sem
// suporte, baixa o PDF e abre o WhatsApp com a mensagem (anexo manual).
import { buildPedidoWhatsAppText, ehCelular, linkWhatsApp, telWhatsApp, type PedidoPrintData } from "@/lib/print-pedido";
import { logoDataUrl, marcaDaEmpresa } from "@/lib/marca-empresa";

const brl = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtde = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

function fmtData(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "-" : d.toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

function enderecoLinha(e: { logradouro: string | null; numero: string | null; bairro: string | null; cidade: string | null; estado: string | null }): string {
  const p1 = [e.logradouro, e.numero].filter(Boolean).join(", ");
  const p2 = [e.bairro, [e.cidade, e.estado].filter(Boolean).join("/")].filter(Boolean).join(" - ");
  return [p1, p2].filter(Boolean).join(" — ");
}

function tituloPedido(p: PedidoPrintData): string {
  return p.status === "ORCAMENTO" ? "ORÇAMENTO" : "PEDIDO DE VENDA";
}

/**
 * Monta o PDF do orçamento no MESMO modelo da folha A4 (Documento Auxiliar de
 * Venda) porém colorido — moldura azul, faixas de cabeçalho, tabela com
 * cabeçalho azul e linhas zebradas, total em destaque, assinaturas.
 */
export async function gerarPedidoPDFBlob(p: PedidoPrintData): Promise<{ blob: Blob; nome: string }> {
  const { default: jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  // Paleta da empresa (Tramontin = verde da marca; sem marca = azul do ERP)
  const marca = marcaDaEmpresa(p.empresa);
  const logo = await logoDataUrl(marca.logo);
  const AZUL = marca.cor;
  const AZUL_ESC = marca.corEscura;
  const AZUL_CLR = marca.corClara;
  const AZUL_BORDA = marca.corBorda;
  const CINZA_CLR: [number, number, number] = [248, 250, 252];
  const VERM_FUNDO: [number, number, number] = [254, 242, 242];
  const VERM_TXT: [number, number, number] = [185, 28, 28];
  const TINTA: [number, number, number] = [15, 23, 42];

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const M = 12;
  const W = pageW - 2 * M;
  const x0 = M;
  const yTop = M;
  let y = yTop;

  // ── Cabeçalho (faixas dentro da moldura) ──────────────────────────────────
  // Título — faixa na cor da empresa; com logo, a logo à esquerda e o título/número à direita
  if (logo) {
    const h = 22;
    doc.setFillColor(...AZUL); doc.rect(x0, y, W, h, "F");
    const lh = h - 4, lw = Math.min(lh * logo.proporcao, W / 2);
    doc.addImage(logo.url, x0 + 3, y + 2, lw, lw / logo.proporcao);
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(15);
    doc.text(tituloPedido(p), x0 + W - 4, y + 10, { align: "right" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(10);
    doc.text(`Nº ${p.numero}  ·  ${fmtData(p.dataEmissao)}`, x0 + W - 4, y + 16, { align: "right" });
    y += h;
  } else {
    doc.setFillColor(...AZUL); doc.rect(x0, y, W, 9, "F");
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(13);
    doc.text(tituloPedido(p), x0 + W / 2, y + 6, { align: "center" });
    y += 9;
  }

  // Aviso — faixa vermelha clara
  doc.setFillColor(...VERM_FUNDO); doc.rect(x0, y, W, 7, "F");
  doc.setTextColor(...VERM_TXT); doc.setFont("helvetica", "bold"); doc.setFontSize(7);
  doc.text("NÃO É DOCUMENTO FISCAL — NÃO É VÁLIDO COMO RECIBO/GARANTIA — NÃO COMPROVA PAGAMENTO", x0 + W / 2, y + 4.5, { align: "center" });
  y += 7;

  // Empresa — faixa azul clara, centralizada
  if (p.empresa) {
    const end = enderecoLinha(p.empresa);
    const linhas = [
      `${p.empresa.razaoSocial}${p.empresa.cnpj ? ` — CPF/CNPJ: ${p.empresa.cnpj}` : ""}`,
      end,
      p.empresa.telefone ? `FONE: ${p.empresa.telefone}` : "",
    ].filter(Boolean);
    const h = 3 + linhas.length * 4;
    doc.setFillColor(...AZUL_CLR); doc.rect(x0, y, W, h, "F");
    let yy = y + 4.5;
    linhas.forEach((ln, i) => {
      if (i === 0) { doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(...AZUL_ESC); }
      else { doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...TINTA); }
      doc.text(ln, x0 + W / 2, yy, { align: "center" });
      yy += 4;
    });
    y += h;
    doc.setDrawColor(...AZUL_BORDA); doc.line(x0, y, x0 + W, y);
  }

  // Meta — data/pagamento + cliente + endereço
  const metaLinhas: Array<{ txt: string; bold?: boolean }> = [];
  const pag = [
    `Data: ${fmtData(p.dataEmissao)}`,
    p.formaPagamento ? `Pagamento: ${p.formaPagamento}` : "",
    p.condicaoPagamento ? `Condição: ${p.condicaoPagamento}` : "",
    p.vendedor ? `Vendedor: ${p.vendedor}` : "",
  ].filter(Boolean).join("    ");
  metaLinhas.push({ txt: pag });
  metaLinhas.push({ txt: `Cliente: ${p.cliente.razaoSocial}${p.cliente.nomeFantasia ? ` (${p.cliente.nomeFantasia})` : ""}${p.cliente.cpfCnpj ? ` — ${p.cliente.cpfCnpj}` : ""}`, bold: true });
  const endCli = enderecoLinha(p.cliente);
  metaLinhas.push({ txt: `Endereço: ${endCli || "—"}` });
  const hMeta = 2 + metaLinhas.length * 4.2;
  doc.setFillColor(255, 255, 255); doc.rect(x0, y, W, hMeta, "F");
  let ym = y + 4.5;
  metaLinhas.forEach((l) => {
    doc.setFont("helvetica", l.bold ? "bold" : "normal"); doc.setFontSize(8.5);
    doc.setTextColor(...(l.bold ? AZUL_ESC : TINTA));
    doc.text(l.txt, x0 + 2, ym, { maxWidth: W - 4 });
    ym += 4.2;
  });
  y += hMeta;
  doc.setDrawColor(...AZUL_BORDA); doc.line(x0, y, x0 + W, y);

  // Docnum — faixa cinza
  doc.setFillColor(...CINZA_CLR); doc.rect(x0, y, W, 7, "F");
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...TINTA);
  doc.text(`Nº do Documento: ${p.numero}`, x0 + 2, y + 4.5);
  doc.text("Nº do Documento Fiscal: ____________", x0 + W / 2 + 2, y + 4.5);
  doc.setDrawColor(...AZUL_BORDA); doc.line(x0 + W / 2, y, x0 + W / 2, y + 7);
  y += 7;

  // ── Tabela de itens ───────────────────────────────────────────────────────
  autoTable(doc, {
    startY: y,
    head: [["Código", "Descrição", "UN", "Quant.", "Preço Unit.", "Preço", "Desc.", "TOTAL R$"]],
    body: p.itens.map((it) => [
      it.codigo,
      it.descricao,
      it.un,
      qtde(it.quantidade),
      brl(it.precoUnitario),
      brl(it.quantidade * it.precoUnitario),
      brl(it.valorDesconto),
      brl(it.valorTotal),
    ]),
    theme: "grid",
    styles: { fontSize: 8, cellPadding: 1.4, lineColor: [226, 232, 240], lineWidth: 0.1, textColor: TINTA },
    headStyles: { fillColor: AZUL, textColor: 255, fontStyle: "bold", lineColor: AZUL_ESC, halign: "center" },
    alternateRowStyles: { fillColor: CINZA_CLR },
    columnStyles: {
      0: { cellWidth: 18 },
      2: { cellWidth: 10, halign: "center" },
      3: { cellWidth: 16, halign: "right" },
      4: { cellWidth: 20, halign: "right" },
      5: { cellWidth: 20, halign: "right" },
      6: { cellWidth: 15, halign: "right" },
      7: { cellWidth: 22, halign: "right", fontStyle: "bold", textColor: AZUL_ESC },
    },
    margin: { left: M, right: M },
  });

  // @ts-expect-error lastAutoTable é adicionado pelo plugin autotable
  const fimTabela: number = doc.lastAutoTable?.finalY ?? y;

  // ── Moldura externa azul (envolve cabeçalho + tabela) ─────────────────────
  doc.setDrawColor(...AZUL); doc.setLineWidth(0.5);
  doc.rect(x0, yTop, W, fimTabela - yTop);
  doc.setLineWidth(0.2);

  // ── Totais (à direita) ────────────────────────────────────────────────────
  let yt = fimTabela + 7;
  const dirX = pageW - M;
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...TINTA);
  doc.text(`Itens R$: ${brl(p.valorProdutos)}`, dirX, yt, { align: "right" }); yt += 5;
  if (p.valorDesconto > 0) { doc.text(`Desconto R$: ${brl(p.valorDesconto)}`, dirX, yt, { align: "right" }); yt += 5; }
  if (p.valorFrete > 0) { doc.text(`Frete R$: ${brl(p.valorFrete)}`, dirX, yt, { align: "right" }); yt += 5; }
  // TOTAL em caixa azul
  const totalTxt = `TOTAL R$: ${brl(p.valorTotal)}`;
  doc.setFont("helvetica", "bold"); doc.setFontSize(12);
  const tw = doc.getTextWidth(totalTxt) + 8;
  doc.setFillColor(...AZUL); doc.roundedRect(dirX - tw, yt - 1, tw, 8, 1, 1, "F");
  doc.setTextColor(255, 255, 255);
  doc.text(totalTxt, dirX - 4, yt + 4.5, { align: "right" });
  doc.setTextColor(...TINTA);

  // Observações (à esquerda, na mesma faixa dos totais)
  if (p.observacoes) {
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(71, 85, 105);
    doc.text(`Obs: ${p.observacoes}`, M, fimTabela + 7, { maxWidth: W - 70 });
  }

  // ── Assinaturas ───────────────────────────────────────────────────────────
  const yAss = yt + 26;
  const colW = (W - 18) / 2;
  doc.setDrawColor(148, 163, 184);
  doc.line(M, yAss, M + colW, yAss);
  doc.line(M + colW + 18, yAss, M + W, yAss);
  doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(71, 85, 105);
  const empresaNome = p.empresa ? (p.empresa.nomeFantasia || p.empresa.razaoSocial) : "";
  doc.text(empresaNome, M + colW / 2, yAss + 4, { align: "center" });
  doc.text(p.cliente.nomeFantasia || p.cliente.razaoSocial, M + colW + 18 + colW / 2, yAss + 4, { align: "center" });

  doc.setFontSize(8); doc.setTextColor(148, 163, 184);
  doc.text("É vedada a autenticação deste documento", pageW / 2, yAss + 14, { align: "center" });

  const blob = doc.output("blob");
  const nome = `${tituloPedido(p).toLowerCase().replace(/\s+/g, "-")}-${p.numero}.pdf`;
  return { blob, nome };
}

/**
 * Envia o orçamento/pedido em PDF pelo WhatsApp.
 * Celular/tablet: compartilhar nativo com o PDF anexado (escolhe o WhatsApp).
 * Computador com a extensão "PDV no WhatsApp" (1.2+): ENCAMINHAR — a extensão
 * abre o WhatsApp Web na lista de contatos; a conversa que o vendedor escolher
 * recebe o PDF anexado com a mensagem na legenda, e ele confere e envia. Sem a extensão: abre o WhatsApp Web com a mensagem
 * e baixa o PDF para arrastar na conversa. A aba abre já no clique (antes de
 * gerar o PDF), senão o bloqueador de pop-up do navegador a barra.
 */
/** Devolve "" quando deu certo, ou o aviso para mostrar (a extensão falhou e o PDF foi baixado). */
export async function enviarPedidoWhatsAppPDF(p: PedidoPrintData): Promise<string> {
  const texto = buildPedidoWhatsAppText(p);
  const tel = telWhatsApp(p.cliente.telefone);
  const computador = !ehCelular();
  const versao = computador ? await versaoDaExtensao() : null;
  // Computador sem a extensão: o PDF é baixado (o Windows costuma abrir no Adobe) — avisa como resolver.
  let falhaExtensao = computador && !versao
    ? "Este computador não tem a extensão “PDV no WhatsApp” ativa neste Chrome, por isso o PDF foi baixado em vez de anexado. Instale pela aba WhatsApp do PDV (versão 1.2.1) e tente de novo."
    : "";
  if (versao) {
    const { blob, nome } = await gerarPedidoPDFBlob(p);
    // 1.2+: sem telefone, o vendedor escolhe o contato no WhatsApp (encaminhar); o do cadastro vai como sugestão.
    // 1.1 colaria na conversa que estiver aberta: segue abrindo a do cliente.
    const encaminhar = versaoMaiorOuIgual(versao, "1.2.0");
    const r = await anexarPelaExtensao({ telefone: encaminhar ? "" : tel, sugestao: tel, pedido: p.numero, texto, arquivo: nome, pdf: await emBase64(blob) });
    if (r.ok) return "";
    falhaExtensao = `A extensão do WhatsApp não anexou o PDF (${r.erro || "sem resposta"}). O PDF foi baixado: arraste-o para a conversa.`;
  }
  const janela = computador ? window.open("about:blank", "_blank") : null;
  let gerado: { blob: Blob; nome: string };
  try { gerado = await gerarPedidoPDFBlob(p); }
  catch (e) { janela?.close(); throw e; }
  const { blob, nome } = gerado;

  if (!computador) {
    const file = new File([blob], nome, { type: "application/pdf" });
    const nav = navigator as Navigator & { canShare?: (data: { files: File[] }) => boolean };
    if (typeof navigator.share === "function" && nav.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: texto, title: nome });
        return "";
      } catch (e) {
        // usuário cancelou o compartilhamento → não cai no fallback
        if (e instanceof DOMException && e.name === "AbortError") return "";
      }
    }
  }

  // Baixa o PDF e abre o WhatsApp com a mensagem (o PDF vai arrastado para a conversa).
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);

  const destino = linkWhatsApp(tel, texto, computador);
  if (janela && !janela.closed) janela.location.href = destino;
  else window.open(destino, "_blank");
  return falhaExtensao;
}

// ── Extensão "PDV no WhatsApp" (extensao-whatsapp/ponte.js) ─────────────────
/** Versão da extensão que responde na página do PDV (1.1+ anexa o PDF; 1.2+ encaminha), ou null. */
function versaoDaExtensao(): Promise<string | null> {
  return conversar({ tipo: "pdv-ext-ping" }, "pdv-ext-pong", 1200).then((r) => (r ? String((r as { versao?: string }).versao ?? "1.1.0") : null));
}

function versaoMaiorOuIgual(a: string, b: string): boolean {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0; }
  return true;
}

/** Entrega o PDF à extensão, que abre a conversa e anexa. false = não deu (cai no download). */
function anexarPelaExtensao(d: { telefone: string; sugestao?: string; pedido?: string; texto: string; arquivo: string; pdf: string }): Promise<{ ok: boolean; erro?: string }> {
  return conversar({ tipo: "pdv-ext-anexo", ...d }, "pdv-ext-anexo-ok", 15000).then((r) => ({ ok: !!r?.ok, erro: r ? r.erro : "a extensão não respondeu em 15 s" }));
}

function conversar(msg: Record<string, unknown>, resposta: string, ms: number): Promise<{ ok?: boolean; versao?: string; erro?: string } | null> {
  return new Promise((pronto) => {
    const fim = (v: { ok?: boolean; versao?: string; erro?: string } | null) => { clearTimeout(t); window.removeEventListener("message", ouvir); pronto(v); };
    const ouvir = (e: MessageEvent) => { if (e.source === window && e.data?.tipo === resposta) fim(e.data); };
    const t = setTimeout(() => fim(null), ms);
    window.addEventListener("message", ouvir);
    window.postMessage(msg, window.location.origin);
  });
}

function emBase64(blob: Blob): Promise<string> {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = () => falha(r.error);
    r.readAsDataURL(blob);
  });
}

/**
 * Painel da extensão › "PDF" de um pedido: a extensão pede à aba do PDV, que
 * gera o mesmo PDF do botão do PDV e devolve em base64 (a extensão anexa na
 * conversa aberta do WhatsApp Web).
 */
export async function pdfParaExtensao(pedidoId: string): Promise<{ pdf: string; arquivo: string; texto: string; pedido: string }> {
  const res = await fetch(`/api/pdv/extensao/pedido-print?id=${encodeURIComponent(pedidoId)}`, { cache: "no-store" });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "Não consegui abrir o pedido.");
  const p = j.data as PedidoPrintData;
  const { blob, nome } = await gerarPedidoPDFBlob(p);
  return { pdf: await emBase64(blob), arquivo: nome, texto: buildPedidoWhatsAppText(p), pedido: p.numero };
}

