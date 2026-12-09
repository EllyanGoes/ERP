export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// Termo de ADESÃO à assinatura eletrônica dos documentos de SST (MP 2.200-2,
// art. 10 §2º: assinatura sem ICP vale quando "admitida pelas partes como
// válida"). Assinado UMA vez em papel; o escaneado vai p/ o GED.
//   GET  ?tel=  → HTML do termo p/ imprimir
//   POST { documentoId, telefone?, data? } → registra a adesão (+ celular no cadastro, se informado)
//   DELETE → desfaz o registro (o arquivo continua no GED)

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const fmtCpf = (c: string | null) => { const d = (c ?? "").replace(/\D/g, ""); return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : c ?? ""; };
const fmtCnpj = (c: string | null) => { const d = (c ?? "").replace(/\D/g, ""); return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : c ?? ""; };
const fmtTel = (t: string) => { const d = t.replace(/\D/g, "").replace(/^55(?=\d{11}$)/, ""); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : t; };

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const c = await prismaSemEscopo.colaborador.findUnique({ where: { id: params.id }, select: { nome: true, cpf: true, matricula: true, cargo: true, telefone: true } });
  if (!c) return NextResponse.json({ error: "Colaborador não encontrado" }, { status: 404 });
  const e = await prismaSemEscopo.empresa.findUnique({ where: { id: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID }, select: { razaoSocial: true, cnpj: true, cidade: true, estado: true } });
  const tel = new URL(req.url).searchParams.get("tel") || c.telefone || "";
  const empresa = esc(e?.razaoSocial ?? "");
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Termo de adesão — ${esc(c.nome)}</title>
<style>
  @page { size: A4; margin: 18mm 18mm 16mm; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11.5pt; line-height: 1.45; color: #111; max-width: 180mm; margin: 0 auto; }
  h1 { font-size: 13pt; text-align: center; margin: 0 0 4mm; text-transform: uppercase; }
  .sub { text-align: center; font-size: 9.5pt; color: #444; margin-bottom: 6mm; }
  p { margin: 0 0 3mm; text-align: justify; }
  ol { margin: 0 0 4mm; padding-left: 6mm; } li { margin-bottom: 2.2mm; text-align: justify; }
  .campo { margin: 6mm 0 2mm; font-size: 11.5pt; }
  .linha { display: inline-block; min-width: 70mm; border-bottom: 1px solid #000; padding: 0 2mm; font-weight: bold; }
  .ass { display: flex; gap: 14mm; margin-top: 16mm; }
  .ass div { flex: 1; border-top: 1px solid #000; padding-top: 1.5mm; text-align: center; font-size: 9.5pt; }
  .noprint { margin: 6mm 0; text-align: center; } @media print { .noprint { display: none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:12pt;padding:6px 18px">Imprimir</button></div>
<h1>Termo de adesão à assinatura eletrônica</h1>
<div class="sub">Documentos de segurança e saúde no trabalho</div>
<p>Eu, <b>${esc(c.nome.toUpperCase())}</b>, CPF <b>${esc(fmtCpf(c.cpf)) || "____________________"}</b>${c.matricula ? `, matrícula <b>${esc(c.matricula)}</b>` : ""}${c.cargo ? `, cargo <b>${esc(c.cargo)}</b>` : ""}, empregado(a) de <b>${empresa}</b>${e?.cnpj ? `, CNPJ ${esc(fmtCnpj(e.cnpj))}` : ""}, declaro que:</p>
<ol>
  <li>Concordo em assinar <b>eletronicamente</b> os documentos de segurança e saúde no trabalho que a empresa me apresentar — como os termos de recebimento, troca e devolução de EPI e demais registros previstos nas Normas Regulamentadoras —, e reconheço essa assinatura como válida e com o mesmo efeito da assinatura em papel, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001, do item 6.5.1 da NR-06 e do item 1.6 da NR-01.</li>
  <li>Como o uso de celular pessoal não é permitido na área de trabalho, a assinatura será feita, em regra, em <b>aparelho da empresa</b> (celular ou tablet do almoxarifado, da segurança do trabalho ou do responsável pela entrega), na presença desse responsável. Se eu informar um número abaixo, a assinatura também poderá ser feita no <b>meu celular</b>, por link enviado a esse número, que declaro ser meu e de uso pessoal. Em qualquer caso, confirmo minha identidade digitando o meu CPF, tirando uma selfie e assinando com o dedo na tela, e o registro indica em qual aparelho a assinatura foi feita.</li>
  <li>Fui informado(a) de que em cada assinatura ficam registrados data e hora, a selfie, o traço da assinatura, o endereço IP, dados do aparelho e, se eu autorizar, a localização; e de que o documento assinado recebe o certificado digital ICP-Brasil da empresa e um código de verificação, podendo ser conferido a qualquer tempo. Esses dados são tratados para cumprimento de obrigação legal (Lei 13.709/2018 — LGPD, art. 7º, II, e art. 11, II, “a”).</li>
  <li>Comprometo-me a ler cada documento antes de assinar, a não pedir nem permitir que outra pessoa assine por mim, a não repassar a terceiros os links que receber e a avisar a empresa se trocar de número ou perder o celular. Posso, a qualquer momento, pedir para assinar em papel.</li>
  <li>Receberei cópia de cada documento que assinar.</li>
</ol>
<div class="campo">Meu celular (WhatsApp) — opcional, só se eu quiser receber os links nele: <span class="linha">${tel ? esc(fmtTel(tel)) : "&nbsp;"}</span></div>
<div class="campo">${esc(e?.cidade ?? "________________")}${e?.estado ? `/${esc(e.estado)}` : ""}, ______ de ________________________ de __________.</div>
<div class="ass"><div>${esc(c.nome.toUpperCase())}<br>colaborador(a)</div><div>${empresa}<br>responsável (nome e assinatura)</div></div>
<script>window.addEventListener("load", () => setTimeout(() => window.print(), 300));</script>
</body></html>`;
  return new NextResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  if (!b.documentoId) return NextResponse.json({ error: "Anexe o termo de adesão assinado." }, { status: 400 });
  // Celular é opcional (uso de celular é proibido na área — regra é o aparelho da empresa).
  const d = String(b.telefone ?? "").replace(/\D/g, "").replace(/^55(?=\d{11}$)/, "");
  if (d && d.length !== 11) return NextResponse.json({ error: "Celular inválido: informe com DDD (11 dígitos) ou deixe em branco." }, { status: 400 });
  const doc = await prismaSemEscopo.documento.findUnique({ where: { id: String(b.documentoId) }, select: { id: true } });
  if (!doc) return NextResponse.json({ error: "Arquivo não encontrado." }, { status: 404 });
  const data = await prismaSemEscopo.colaborador.update({
    where: { id: params.id },
    data: { adesaoAssinaturaEm: b.data ? new Date(b.data) : new Date(), adesaoAssinaturaDocId: doc.id, adesaoAssinaturaTelefone: d || null, ...(d ? { telefone: d } : {}) },
    select: { adesaoAssinaturaEm: true, adesaoAssinaturaDocId: true, adesaoAssinaturaTelefone: true, telefone: true },
  });
  return NextResponse.json({ data });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  await prismaSemEscopo.colaborador.update({ where: { id: params.id }, data: { adesaoAssinaturaEm: null, adesaoAssinaturaDocId: null, adesaoAssinaturaTelefone: null } });
  return NextResponse.json({ ok: true });
}
