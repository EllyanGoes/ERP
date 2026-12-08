// PDF do documento assinado eletronicamente: o termo (conteúdo assinado) +
// página "Protocolo de assinatura eletrônica" com as provas, e o selo PAdES com
// o certificado A1 da empresa (quando houver). pdf-lib com Helvetica (WinAnsi).
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from "pdf-lib";
import { SignPdf } from "@signpdf/signpdf";
import { P12Signer } from "@signpdf/signer-p12";
import { pdflibAddPlaceholder } from "@signpdf/placeholder-pdf-lib";
import { fmtDataHora } from "./core";

const A4: [number, number] = [595.28, 841.89];
const M = 42; // margem
const PRETO = rgb(0, 0, 0), CINZA = rgb(0.35, 0.35, 0.35), LINHA = rgb(0.6, 0.6, 0.6);

// Helvetica padrão só codifica WinAnsi: troca o resto (emoji, setas…) por "?".
const WIN_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
export const winAnsi = (s: string) => Array.from(s.normalize("NFC")).map((c) => {
  const n = c.charCodeAt(0);
  return (n >= 0x20 && n <= 0x7e) || (n >= 0xa0 && n <= 0xff) || WIN_EXTRA.includes(c) ? c : c === "\n" ? c : "?";
}).join("");

export type Bloco =
  | { t: "titulo"; texto: string }
  | { t: "secao"; texto: string }
  | { t: "par"; texto: string; tamanho?: number; negrito?: boolean; cor?: "cinza" }
  | { t: "campos"; pares: [string, string][]; colunas?: number }
  | { t: "tabela"; colunas: { titulo: string; largura: number; alinhar?: "c" | "e" }[]; linhas: string[][]; tamanho?: number }
  | { t: "assinatura"; tracoPng: Buffer | null; linhas: string[] }
  | { t: "imagens"; itens: { rotulo: string; jpg?: Buffer | null; png?: Buffer | null }[] }
  | { t: "espaco"; altura: number };

class Escritor {
  doc: PDFDocument; f!: PDFFont; fb!: PDFFont; pag!: PDFPage; y = 0;
  rodape: string;
  constructor(doc: PDFDocument, rodape: string) { this.doc = doc; this.rodape = rodape; }
  async init() { this.f = await this.doc.embedFont(StandardFonts.Helvetica); this.fb = await this.doc.embedFont(StandardFonts.HelveticaBold); }
  novaPagina() { this.pag = this.doc.addPage(A4); this.y = A4[1] - M; }
  garantir(h: number) { if (this.y - h < M + 22) this.novaPagina(); }
  quebrar(texto: string, fonte: PDFFont, tam: number, largura: number): string[] {
    const out: string[] = [];
    for (const par of winAnsi(texto).split("\n")) {
      let linha = "";
      for (const palavra of par.split(/\s+/)) {
        const tenta = linha ? `${linha} ${palavra}` : palavra;
        if (fonte.widthOfTextAtSize(tenta, tam) <= largura) { linha = tenta; continue; }
        if (linha) out.push(linha);
        // palavra maior que a linha (hash): corta
        let p = palavra;
        while (fonte.widthOfTextAtSize(p, tam) > largura) {
          let k = p.length; while (k > 1 && fonte.widthOfTextAtSize(p.slice(0, k), tam) > largura) k--;
          out.push(p.slice(0, k)); p = p.slice(k);
        }
        linha = p;
      }
      out.push(linha);
    }
    return out;
  }
  texto(texto: string, o: { x?: number; largura?: number; tam?: number; negrito?: boolean; cor?: typeof PRETO; entre?: number } = {}) {
    const tam = o.tam ?? 9.5, fonte = o.negrito ? this.fb : this.f, x = o.x ?? M, largura = o.largura ?? A4[0] - 2 * M;
    const lh = tam * (o.entre ?? 1.35);
    for (const l of this.quebrar(texto, fonte, tam, largura)) {
      this.garantir(lh);
      this.pag.drawText(l, { x, y: this.y - tam, size: tam, font: fonte, color: o.cor ?? PRETO });
      this.y -= lh;
    }
  }
  async bloco(b: Bloco) {
    const W = A4[0] - 2 * M;
    switch (b.t) {
      case "titulo":
        this.texto(b.texto, { tam: 13, negrito: true });
        this.pag.drawLine({ start: { x: M, y: this.y - 2 }, end: { x: A4[0] - M, y: this.y - 2 }, thickness: 1.2, color: PRETO });
        this.y -= 10; break;
      case "secao":
        this.garantir(30); this.y -= 6;
        this.texto(b.texto, { tam: 10.5, negrito: true });
        this.pag.drawLine({ start: { x: M, y: this.y }, end: { x: A4[0] - M, y: this.y }, thickness: 0.6, color: PRETO });
        this.y -= 5; break;
      case "par":
        this.texto(b.texto, { tam: b.tamanho ?? 9.5, negrito: b.negrito, cor: b.cor === "cinza" ? CINZA : PRETO }); this.y -= 3; break;
      case "campos": {
        const cols = b.colunas ?? 2, cw = W / cols;
        for (let i = 0; i < b.pares.length; i += cols) {
          const lin = b.pares.slice(i, i + cols);
          const alturas = lin.map(([r, v]) => this.quebrar(`${r}: ${v}`, this.f, 9.5, cw - 8).length);
          const h = Math.max(...alturas) * 12.8;
          this.garantir(h);
          const y0 = this.y;
          lin.forEach(([r, v], k) => {
            let yy = y0;
            const ls = this.quebrar(`${r}: ${v}`, this.f, 9.5, cw - 8);
            ls.forEach((l, j) => {
              const x = M + k * cw;
              if (j === 0 && l.startsWith(`${winAnsi(r)}:`)) {
                const rot = `${winAnsi(r)}: `;
                this.pag.drawText(rot, { x, y: yy - 9.5, size: 9.5, font: this.f, color: CINZA });
                this.pag.drawText(l.slice(rot.length), { x: x + this.f.widthOfTextAtSize(rot, 9.5), y: yy - 9.5, size: 9.5, font: this.fb, color: PRETO });
              } else this.pag.drawText(l, { x, y: yy - 9.5, size: 9.5, font: this.fb, color: PRETO });
              yy -= 12.8;
            });
          });
          this.y = y0 - h;
        }
        this.y -= 3; break;
      }
      case "tabela": {
        const tam = b.tamanho ?? 8.8, soma = b.colunas.reduce((s, c) => s + c.largura, 0);
        const ws = b.colunas.map((c) => (c.largura / soma) * W);
        const desenhar = (cels: string[], cab: boolean) => {
          const fonte = cab ? this.fb : this.f;
          const ls = cels.map((c, i) => this.quebrar(c, fonte, tam, ws[i] - 6));
          const h = Math.max(...ls.map((l) => l.length)) * tam * 1.3 + 6;
          this.garantir(h);
          let x = M;
          cels.forEach((_, i) => {
            if (cab) this.pag.drawRectangle({ x, y: this.y - h, width: ws[i], height: h, color: rgb(0.91, 0.91, 0.91) });
            this.pag.drawRectangle({ x, y: this.y - h, width: ws[i], height: h, borderColor: PRETO, borderWidth: 0.5 });
            ls[i].forEach((l, j) => {
              const w = fonte.widthOfTextAtSize(l, tam);
              const al = b.colunas[i].alinhar ?? (cab ? "c" : "e");
              const xx = al === "c" ? x + (ws[i] - w) / 2 : x + 3;
              this.pag.drawText(l, { x: xx, y: this.y - 3 - tam - j * tam * 1.3, size: tam, font: fonte, color: PRETO });
            });
            x += ws[i];
          });
          this.y -= h;
        };
        desenhar(b.colunas.map((c) => c.titulo), true);
        for (const l of b.linhas) desenhar(l, false);
        this.y -= 6; break;
      }
      case "assinatura": {
        this.garantir(120);
        const caixaW = 250, caixaH = 70, x = A4[0] - M - caixaW;
        if (b.tracoPng) {
          const img = await this.doc.embedPng(b.tracoPng);
          const esc = Math.min(caixaW / img.width, caixaH / img.height);
          this.pag.drawImage(img, { x: x + (caixaW - img.width * esc) / 2, y: this.y - caixaH, width: img.width * esc, height: img.height * esc });
        }
        this.y -= caixaH + 2;
        this.pag.drawLine({ start: { x, y: this.y }, end: { x: x + caixaW, y: this.y }, thickness: 0.8, color: PRETO });
        this.y -= 3;
        b.linhas.forEach((l, i) => this.texto(l, { x, largura: caixaW, tam: i === 0 ? 9.5 : 8, negrito: i === 0, cor: i === 0 ? PRETO : CINZA, entre: 1.25 }));
        this.y -= 4; break;
      }
      case "imagens": {
        const h = 120;
        this.garantir(h + 18);
        let x = M;
        for (const it of b.itens) {
          let img: PDFImage | null = null;
          try { img = it.jpg ? await this.doc.embedJpg(it.jpg) : it.png ? await this.doc.embedPng(it.png) : null; } catch { img = null; }
          this.pag.drawText(winAnsi(it.rotulo), { x, y: this.y - 8, size: 8, font: this.fb, color: CINZA });
          if (img) {
            const esc = Math.min(160 / img.width, h / img.height);
            this.pag.drawRectangle({ x, y: this.y - 12 - h, width: 160, height: h, borderColor: LINHA, borderWidth: 0.5 });
            this.pag.drawImage(img, { x: x + (160 - img.width * esc) / 2, y: this.y - 12 - h + (h - img.height * esc) / 2, width: img.width * esc, height: img.height * esc });
          }
          x += 175;
        }
        this.y -= h + 18; break;
      }
      case "espaco": this.y -= b.altura; break;
    }
  }
  numerar() {
    const pags = this.doc.getPages();
    pags.forEach((p, i) => {
      const t = winAnsi(`${this.rodape}  ·  página ${i + 1} de ${pags.length}`);
      this.quebrar(t, this.f, 7, A4[0] - 2 * M).forEach((l, k) => p.drawText(l, { x: M, y: M - 12 - k * 8.5, size: 7, font: this.f, color: CINZA }));
    });
  }
}

/**
 * Monta o PDF (documento + protocolo) e, com certificado, sela em PAdES.
 * Devolve os bytes finais — o hash deles é o que a verificação compara.
 */
export async function gerarPdfAssinado(p: {
  titulo: string; documento: Bloco[]; protocolo: Bloco[]; rodape: string;
  cert?: { pfx: Buffer; senha: string; titular: string } | null; motivo: string; local: string;
}): Promise<{ bytes: Buffer; selado: boolean }> {
  const doc = await PDFDocument.create();
  doc.setTitle(winAnsi(p.titulo)); doc.setProducer("ERP — assinatura eletrônica"); doc.setCreator("ERP"); doc.setCreationDate(new Date());
  const e = new Escritor(doc, p.rodape);
  await e.init();
  e.novaPagina();
  for (const b of p.documento) await e.bloco(b);
  e.novaPagina();
  for (const b of p.protocolo) await e.bloco(b);
  e.numerar();
  if (!p.cert) return { bytes: Buffer.from(await doc.save()), selado: false };
  pdflibAddPlaceholder({
    pdfDoc: doc, reason: winAnsi(p.motivo), contactInfo: "", name: winAnsi(p.cert.titular), location: winAnsi(p.local),
    signatureLength: 16384, signingTime: new Date(),
  });
  const comEspaco = Buffer.from(await doc.save({ useObjectStreams: false }));
  const assinado = await new SignPdf().sign(comEspaco, new P12Signer(p.cert.pfx, { passphrase: p.cert.senha }));
  return { bytes: Buffer.from(assinado), selado: true };
}

export { fmtDataHora };
