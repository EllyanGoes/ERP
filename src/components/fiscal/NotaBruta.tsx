"use client";

// Visualização completa de NF-e/CT-e a partir do XML inteiro (padrão Qive):
// - NotaCompletaBruta: sub-abas por grupo do XML (NF-e, Emitente, Destinatário,
//   Produtos/Serviços, Totais, Transporte, Cobrança, Info. adicionais,
//   Exportação, Compras, Pagamentos) com TODOS os campos, rótulos em português
//   e códigos traduzidos ("1 - Saída").
// - DanfeBruta: DANFE desenhada com cálculo do imposto completo (e IBS/CBS
//   opcional — "Novos impostos"), transportadora/volumes e fatura.
import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { MEIO_PAGAMENTO_NFE } from "@/lib/nfe-xml";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Obj = Record<string, any>;
export type Bruto = { inf: Obj; prot: Obj | null };

const LABEL: Record<string, string> = {
  // identificação
  cUF: "Código da UF", cNF: "Código numérico", natOp: "Natureza da operação", mod: "Modelo", serie: "Série", nNF: "Número", nCT: "Número",
  dhEmi: "Data de emissão", dEmi: "Data de emissão", dhSaiEnt: "Data de saída/entrada", dSaiEnt: "Data de saída/entrada", hSaiEnt: "Hora de saída",
  tpNF: "Tipo da operação", idDest: "Destino da operação", cMunFG: "Município de ocorrência", tpImp: "Formato do DANFE", tpEmis: "Tipo de emissão",
  cDV: "Dígito verificador", tpAmb: "Ambiente", finNFe: "Finalidade", indFinal: "Consumidor final", indPres: "Presença do comprador",
  indIntermed: "Intermediador", procEmi: "Processo de emissão", verProc: "Versão do aplicativo", NFref: "Documentos referenciados", refNFe: "Chave referenciada",
  dhCont: "Entrada em contingência", xJust: "Justificativa",
  // partes
  CNPJ: "CNPJ", CPF: "CPF", xNome: "Nome / Razão social", xFant: "Nome fantasia", IE: "Inscrição estadual", IEST: "IE do substituto tributário",
  IM: "Inscrição municipal", CNAE: "CNAE", CRT: "Regime tributário", enderEmit: "Endereço", enderDest: "Endereço", enderReme: "Endereço", enderToma: "Endereço",
  xLgr: "Logradouro", nro: "Número", xCpl: "Complemento", xBairro: "Bairro", cMun: "Código do município", xMun: "Município", UF: "UF", CEP: "CEP",
  cPais: "Código do país", xPais: "País", fone: "Telefone", indIEDest: "Indicador da IE", email: "E-mail", ISUF: "Inscrição SUFRAMA",
  entrega: "Local de entrega", retirada: "Local de retirada", autXML: "Autorizados a baixar o XML",
  // produto
  prod: "Produto", imposto: "Impostos", cProd: "Código", cEAN: "GTIN", xProd: "Descrição", NCM: "NCM", CEST: "CEST", CFOP: "CFOP", EXTIPI: "EX TIPI",
  uCom: "Unidade comercial", qCom: "Quantidade comercial", vUnCom: "Valor unitário", vProd: "Valor dos produtos", cEANTrib: "GTIN tributável",
  uTrib: "Unidade tributável", qTrib: "Quantidade tributável", vUnTrib: "Valor unitário tributável", vFrete: "Valor do frete", vSeg: "Valor do seguro",
  vDesc: "Desconto", vOutro: "Outras despesas", indTot: "Compõe o total da nota", xPed: "Pedido de compra", nItemPed: "Item do pedido",
  infAdProd: "Informações adicionais do produto", cBenef: "Benefício fiscal", indEscala: "Produzido em escala relevante",
  orig: "Origem da mercadoria", CST: "CST", CSOSN: "CSOSN", modBC: "Modalidade da base de cálculo", vBC: "Base de cálculo", pICMS: "Alíquota do ICMS",
  vICMS: "Valor do ICMS", pRedBC: "Redução da base", modBCST: "Modalidade da BC ST", pMVAST: "MVA ST", vBCST: "Base de cálculo ST", pICMSST: "Alíquota ICMS ST",
  vICMSST: "Valor do ICMS ST", vBCSTRet: "BC ICMS ST retido", vICMSSTRet: "ICMS ST retido", pST: "Alíquota ST (consumidor)", vICMSSubstituto: "ICMS do substituto",
  pCredSN: "Alíquota de crédito (Simples)", vCredICMSSN: "Crédito de ICMS (Simples)", pFCP: "Alíquota FCP", vFCP: "Valor FCP",
  cEnq: "Enquadramento do IPI", pIPI: "Alíquota do IPI", vIPI: "Valor do IPI", pPIS: "Alíquota do PIS", vPIS: "Valor do PIS", pCOFINS: "Alíquota da COFINS",
  vCOFINS: "Valor da COFINS", vTotTrib: "Tributos aproximados (Lei 12.741)", vII: "Imposto de importação",
  // totais
  ICMSTot: "Totais de ICMS", vICMSDeson: "ICMS desonerado", vFCPST: "FCP ST", vFCPSTRet: "FCP ST retido", vST: "Valor do ICMS ST", vIPIDevol: "IPI devolvido",
  vNF: "Valor total da nota", ISSQNtot: "Totais de ISSQN", retTrib: "Retenções", IBSCBSTot: "Totais IBS/CBS", vBCIBSCBS: "Base IBS/CBS", gIBS: "IBS", gCBS: "CBS",
  vIBS: "Valor do IBS", vCBS: "Valor da CBS", gIBSUF: "IBS estadual", gIBSMun: "IBS municipal", vIBSUF: "IBS UF", vIBSMun: "IBS município",
  // transporte
  modFrete: "Modalidade do frete", transporta: "Transportadora", xEnder: "Endereço", veicTransp: "Veículo", placa: "Placa", RNTC: "Código ANTT",
  reboque: "Reboque", vol: "Volumes", qVol: "Quantidade", esp: "Espécie", marca: "Marca", nVol: "Numeração", pesoL: "Peso líquido", pesoB: "Peso bruto",
  // cobrança / pagamento
  fat: "Fatura", nFat: "Número da fatura", vOrig: "Valor original", vLiq: "Valor líquido", dup: "Duplicatas", nDup: "Número", dVenc: "Vencimento", vDup: "Valor",
  detPag: "Pagamento", indPag: "Forma de pagamento", tPag: "Meio de pagamento", xPag: "Descrição do meio", vPag: "Valor pago", vTroco: "Troco",
  card: "Cartão", tpIntegra: "Integração", tBand: "Bandeira", cAut: "Autorização",
  // adicionais / exportação / compras
  infCpl: "Informações complementares", infAdFisco: "Informações ao fisco", obsCont: "Observações do contribuinte", obsFisco: "Observações ao fisco",
  xCampo: "Campo", xTexto: "Texto", UFSaidaPais: "UF de saída do país", xLocExporta: "Local de exportação", xLocDespacho: "Local de despacho",
  xNEmp: "Nota de empenho", xCont: "Contrato", infRespTec: "Responsável técnico", xContato: "Contato", hashCSRT: "Hash CSRT", idCSRT: "ID CSRT",
  // protocolo
  nProt: "Protocolo", dhRecbto: "Data de autorização", cStat: "Código de status", xMotivo: "Motivo", digVal: "Digest value", chNFe: "Chave de acesso",
  chCTe: "Chave de acesso", verAplic: "Versão do aplicativo",
  // CT-e
  CFOPCTe: "CFOP", modal: "Modal", tpServ: "Tipo do serviço", xMunIni: "Município de início", UFIni: "UF de início", xMunFim: "Município de término",
  UFFim: "UF de término", toma3: "Tomador", toma4: "Tomador (outros)", toma: "Tomador", vTPrest: "Valor total da prestação", vRec: "Valor a receber",
  Comp: "Componente", vComp: "Valor", infCarga: "Carga", vCarga: "Valor da carga", proPred: "Produto predominante", infQ: "Quantidades", cUnid: "Unidade",
  tpMed: "Tipo de medida", qCarga: "Quantidade", infDoc: "Documentos", infNFe: "NF-e", chave: "Chave", rem: "Remetente", exped: "Expedidor",
  receb: "Recebedor", vPrest: "Valores da prestação", ICMS: "ICMS", infCTeNorm: "Dados do CT-e normal", compl: "Complemento", tpCTe: "Tipo do CT-e",
};

const COD: Record<string, Record<string, string>> = {
  tpNF: { "0": "Entrada", "1": "Saída" }, idDest: { "1": "Operação interna", "2": "Interestadual", "3": "Exterior" },
  tpEmis: { "1": "Emissão normal (não em contingência)", "2": "Contingência FS-IA", "4": "Contingência EPEC", "5": "Contingência FS-DA", "6": "Contingência SVC-AN", "7": "Contingência SVC-RS", "9": "Contingência off-line NFC-e" },
  tpAmb: { "1": "Produção", "2": "Homologação" }, finNFe: { "1": "NF-e normal", "2": "Complementar", "3": "Ajuste", "4": "Devolução de mercadoria" },
  indFinal: { "0": "Não", "1": "Sim (consumidor final)" }, indPres: { "0": "Não se aplica", "1": "Presencial", "2": "Internet", "3": "Teleatendimento", "4": "Entrega a domicílio (NFC-e)", "5": "Presencial fora do estabelecimento", "9": "Outros" },
  CRT: { "1": "Simples Nacional", "2": "Simples Nacional - excesso de sublimite", "3": "Regime normal", "4": "MEI" },
  indIEDest: { "1": "Contribuinte do ICMS", "2": "Contribuinte isento", "9": "Não contribuinte" },
  modFrete: { "0": "Por conta do emitente", "1": "Por conta do destinatário", "2": "Por conta de terceiros", "3": "Próprio, do remetente", "4": "Próprio, do destinatário", "9": "Sem frete" },
  orig: { "0": "Nacional", "1": "Estrangeira - importação direta", "2": "Estrangeira - mercado interno", "3": "Nacional, importação 40–70%", "4": "Nacional, processos básicos", "5": "Nacional, importação até 40%", "6": "Estrangeira - importação direta sem similar", "7": "Estrangeira - mercado interno sem similar", "8": "Nacional, importação acima de 70%" },
  indPag: { "0": "À vista", "1": "A prazo" }, tPag: MEIO_PAGAMENTO_NFE, mod: { "55": "NF-e", "65": "NFC-e", "57": "CT-e" },
  indTot: { "0": "Não", "1": "Sim" }, procEmi: { "0": "Aplicativo do contribuinte", "1": "Avulsa pelo fisco", "3": "Aplicativo do fisco" },
  tpImp: { "1": "Retrato", "2": "Paisagem", "4": "DANFE NFC-e" }, modal: { "01": "Rodoviário", "02": "Aéreo", "03": "Aquaviário", "04": "Ferroviário", "05": "Dutoviário", "06": "Multimodal" },
  toma: { "0": "Remetente", "1": "Expedidor", "2": "Recebedor", "3": "Destinatário", "4": "Outros" },
};

const num = (v: unknown) => { const n = parseFloat(String(v ?? "")); return Number.isFinite(n) ? n : null; };
const moeda = (v: unknown) => { const n = num(v); return n == null ? String(v ?? "") : n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
const docFmt = (v: string) => v.length === 14 ? v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : v.length === 11 ? v.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : v;
const dataHora = (v: string) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? v : v.length <= 10 ? d.toLocaleDateString("pt-BR", { timeZone: "UTC" }) : d.toLocaleString("pt-BR"); };

function formatar(k: string, v: unknown): string {
  const s = String(v ?? "");
  if (COD[k]?.[s]) return `${s} - ${COD[k][s]}`;
  if (k === "CNPJ" || k === "CPF") return docFmt(s);
  if (/^(dh|d)[A-Z]/.test(k) && /^\d{4}-\d{2}-\d{2}/.test(s)) return dataHora(s);
  if (/^v[A-Z]/.test(k) && num(s) != null) return `R$ ${moeda(s)}`;
  if (/^p[A-Z]/.test(k) && num(s) != null) return `${moeda(s)}%`;
  if (/^(q|peso)/.test(k) && num(s) != null) return num(s)!.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
  return s;
}
const rotulo = (k: string) => LABEL[k] ?? k.replace(/^@_/, "");
const ehObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const lista = (v: unknown) => (Array.isArray(v) ? v : v == null ? [] : [v]);

/** Um grupo do XML: campos simples em grade rótulo/valor; subgrupos e listas aninhados. */
function Grupo({ titulo, obj, nivel = 0 }: { titulo?: string; obj: Obj; nivel?: number }) {
  const simples = Object.entries(obj).filter(([k, v]) => !ehObj(v) && !Array.isArray(v) && !k.startsWith("@_xmlns") && k !== "@_versao");
  const compostos = Object.entries(obj).filter(([, v]) => ehObj(v) || Array.isArray(v));
  return (
    <div className={cn("border border-border rounded-lg overflow-hidden", nivel > 0 && "mt-2")}>
      {titulo && <div className={cn("px-3 py-2 font-semibold text-sm", nivel === 0 ? "bg-muted" : "bg-muted/50")}>{titulo}</div>}
      {simples.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-[minmax(9rem,auto)_1fr_minmax(9rem,auto)_1fr_minmax(9rem,auto)_1fr] text-sm">
          {simples.map(([k, v]) => (
            <div key={k} className="contents">
              <div className="bg-muted/40 px-3 py-1.5 border-t border-border text-muted-foreground">{rotulo(k)}</div>
              <div className="px-3 py-1.5 border-t border-border text-foreground break-words">{formatar(k.replace(/^@_/, ""), v)}</div>
            </div>
          ))}
        </div>
      )}
      {compostos.length > 0 && (
        <div className="px-2 pb-2">
          {compostos.flatMap(([k, v]) => Array.isArray(v)
            ? v.map((x, i) => ehObj(x) ? <Grupo key={`${k}${i}`} titulo={`${rotulo(k)} ${i + 1}`} obj={x} nivel={nivel + 1} /> : <Grupo key={`${k}${i}`} titulo={rotulo(k)} obj={{ [k]: x }} nivel={nivel + 1} />)
            : [<Grupo key={k} titulo={rotulo(k)} obj={v} nivel={nivel + 1} />])}
        </div>
      )}
    </div>
  );
}

function Produtos({ det }: { det: Obj[] }) {
  const [aberto, setAberto] = useState<number | null>(null);
  return (
    <div className="space-y-2">
      <div className="border border-border rounded-lg overflow-auto">
        <table className="w-full text-xs">
          <thead className="bg-muted text-muted-foreground"><tr>{["#", "Código", "Descrição", "NCM", "CFOP", "Qtd", "Unit.", "Total", "ICMS", "IPI", ""].map((h) => <th key={h} className="px-2 py-1.5 text-left font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-border">
            {det.map((d, i) => {
              const p = d.prod ?? {}, imp = d.imposto ?? {};
              const icms = imp.ICMS ? (Object.values(imp.ICMS)[0] as Obj) : {};
              return (
                <tr key={i} className="hover:bg-muted/30 cursor-pointer" onClick={() => setAberto(aberto === i ? null : i)}>
                  <td className="px-2 py-1">{d["@_nItem"] ?? i + 1}</td><td className="px-2 py-1">{p.cProd}</td><td className="px-2 py-1">{p.xProd}</td><td className="px-2 py-1">{p.NCM}</td><td className="px-2 py-1">{p.CFOP}</td>
                  <td className="px-2 py-1 text-right">{formatar("qCom", p.qCom)} {p.uCom}</td><td className="px-2 py-1 text-right">{moeda(p.vUnCom)}</td><td className="px-2 py-1 text-right">{moeda(p.vProd)}</td>
                  <td className="px-2 py-1 text-right">{icms?.vICMS ? moeda(icms.vICMS) : "—"}</td><td className="px-2 py-1 text-right">{imp.IPI?.IPITrib?.vIPI ? moeda(imp.IPI.IPITrib.vIPI) : "—"}</td>
                  <td className="px-2 py-1 text-info">{aberto === i ? "fechar" : "detalhes"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {aberto != null && det[aberto] && <Grupo titulo={`Item ${det[aberto]["@_nItem"] ?? aberto + 1} — ${det[aberto].prod?.xProd ?? ""}`} obj={det[aberto]} />}
    </div>
  );
}

export function NotaCompletaBruta({ b, chave }: { b: Bruto; chave: string | null }) {
  const i = b.inf;
  const ehCte = !!i.vPrest || !!i.infCTeNorm;
  const abas = useMemo(() => {
    const a: { k: string; l: string; render: () => React.ReactNode }[] = [];
    const add = (k: string, l: string, v: unknown, render?: () => React.ReactNode) => { if (v != null && (!ehObj(v) || Object.keys(v).length)) a.push({ k, l, render: render ?? (() => lista(v).map((x, n) => <Grupo key={n} titulo={lista(v).length > 1 ? `${l} ${n + 1}` : l} obj={ehObj(x) ? x : { [k]: x }} />)) }); };
    add("ide", ehCte ? "CT-e" : "NF-e", { ...i.ide, ...(chave ? { chNFe: chave } : {}) }, () => <><Grupo titulo="Principais" obj={{ ...i.ide, ...(chave ? { [ehCte ? "chCTe" : "chNFe"]: chave } : {}) }} />{b.prot && <Grupo titulo="Autorização de uso" obj={b.prot} nivel={1} />}</>);
    add("emit", ehCte ? "Emitente (transportadora)" : "Emitente", i.emit);
    if (ehCte) { add("rem", "Remetente", i.rem); add("exped", "Expedidor", i.exped); add("receb", "Recebedor", i.receb); }
    add("dest", "Destinatário", i.dest, () => <><Grupo titulo="Destinatário" obj={i.dest} />{i.entrega && <Grupo titulo="Local de entrega" obj={i.entrega} nivel={1} />}{i.retirada && <Grupo titulo="Local de retirada" obj={i.retirada} nivel={1} />}{i.autXML && lista(i.autXML).map((x, n) => <Grupo key={n} titulo="Autorizado a baixar o XML" obj={x} nivel={1} />)}</>);
    if (i.det) add("det", "Produtos/Serviços", i.det, () => <Produtos det={lista(i.det) as Obj[]} />);
    if (ehCte) { add("vPrest", "Valores", i.vPrest); add("imp", "Impostos", i.imp); add("infCTeNorm", "Carga e documentos", i.infCTeNorm); }
    add("total", "Totais", i.total);
    add("transp", "Transporte", i.transp);
    add("cobr", "Cobrança", i.cobr);
    add("infAdic", "Info. Adicionais", i.infAdic ?? i.compl);
    add("exporta", "Exportação", i.exporta);
    add("compra", "Compras", i.compra);
    add("pag", "Pagamentos", i.pag);
    return a;
  }, [b, chave, ehCte, i]);
  const [aba, setAba] = useState(abas[0]?.k ?? "ide");
  const atual = abas.find((x) => x.k === aba) ?? abas[0];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1 border-b border-border pb-2">
        {abas.map((a) => <button key={a.k} onClick={() => setAba(a.k)} className={cn("px-3 py-1 rounded-full text-sm", atual?.k === a.k ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}>{a.l}</button>)}
      </div>
      {atual?.render()}
    </div>
  );
}

// ── DANFE ─────────────────────────────────────────────────────────────────────

function C({ r, v, className, dir }: { r: string; v?: React.ReactNode; className?: string; dir?: boolean }) {
  return (
    <div className={cn("border border-neutral-300 px-1.5 pt-0.5 pb-1 min-h-[38px]", className)}>
      <p className="text-[8px] uppercase tracking-wide text-neutral-500 leading-tight">{r}</p>
      <div className={cn("text-[11.5px] leading-tight text-black break-words", dir && "text-right")}>{v ?? " "}</div>
    </div>
  );
}
const T = ({ children }: { children: React.ReactNode }) => <p className="font-bold text-[11px] text-blue-700 pt-2 pb-0.5">{children}</p>;
const chaveFmt = (c: string | null) => (c ?? "").replace(/(\d{4})(?=\d)/g, "$1 ");

export function DanfeBruta({ b, chave, novosImpostos }: { b: Bruto; chave: string | null; novosImpostos: boolean }) {
  const i = b.inf, ide = i.ide ?? {}, emit = i.emit ?? {}, ee = emit.enderEmit ?? {}, dest = i.dest ?? {}, ed = dest.enderDest ?? {};
  const tot = i.total?.ICMSTot ?? {}, ibs = i.total?.IBSCBSTot ?? {}, tr = i.transp ?? {}, tp = tr.transporta ?? {}, vt = tr.veicTransp ?? {};
  const vols = lista(tr.vol) as Obj[];
  const dups = lista(i.cobr?.dup) as Obj[];
  const det = lista(i.det) as Obj[];
  const saida = ide.dhSaiEnt ? new Date(ide.dhSaiEnt) : null;
  return (
    <div id="documento-impressao" className="bg-white text-black p-4 rounded border border-neutral-300 font-sans">
      <div className="grid grid-cols-[1.5fr_0.9fr_1.6fr]">
        <div className="border border-neutral-300 p-2 text-center">
          <p className="text-[8px] uppercase text-neutral-500 text-left">Identificação do emitente</p>
          <p className="font-bold text-[15px] mt-1">{emit.xNome}</p>
          <p className="text-[11px] mt-1">{ee.xLgr}, {ee.nro}{ee.xCpl ? ` ${ee.xCpl}` : ""}<br />{ee.xBairro} - {ee.CEP}<br />{ee.xMun} - {ee.UF}{ee.fone ? ` Fone/Fax: ${ee.fone}` : ""}</p>
        </div>
        <div className="border border-neutral-300 p-2 text-center">
          <p className="font-bold">DANFE</p>
          <p className="text-[9px] leading-tight">Documento Auxiliar da Nota Fiscal Eletrônica</p>
          <p className="mt-2 text-[12px]">{ide.tpNF === "1" ? "1 - Saída" : "0 - Entrada"}</p>
          <p className="font-bold text-[14px]">Nº {ide.nNF}</p>
          <p className="font-bold">SÉRIE {ide.serie}</p>
        </div>
        <div className="grid grid-rows-[auto_auto_1fr]">
          <C r="Chave de acesso" v={<span className="font-mono text-[11px] block text-center">{chaveFmt(chave)}</span>} />
          <C r="" v={<span className="block text-center text-[11px]">Consulta de autenticidade no portal nacional da NF-e<br /><span className="text-blue-700">www.nfe.fazenda.gov.br/portal</span> ou no site da Sefaz Autorizadora</span>} />
        </div>
      </div>
      <div className="grid grid-cols-[1.9fr_1.6fr]">
        <C r="Natureza da operação" v={<span className="block text-center">{ide.natOp}</span>} />
        <C r="Protocolo de autorização de uso" v={<span className="block text-center">{b.prot?.nProt ? `${b.prot.nProt} - ${b.prot.dhRecbto ? new Date(b.prot.dhRecbto).toLocaleString("pt-BR") : ""}` : "—"}</span>} />
      </div>
      <div className="grid grid-cols-3">
        <C r="Inscrição estadual" v={<span className="block text-center">{emit.IE}</span>} />
        <C r="Inscrição estadual do subst. tribut." v={<span className="block text-center">{emit.IEST}</span>} />
        <C r="CNPJ / CPF" v={<span className="block text-center">{docFmt(String(emit.CNPJ ?? emit.CPF ?? ""))}</span>} />
      </div>

      <T>DESTINATÁRIO</T>
      <div className="grid grid-cols-[3fr_1.5fr_1fr]">
        <C r="Nome / razão social" v={dest.xNome} />
        <C r="CNPJ / CPF" v={<span className="block text-center">{docFmt(String(dest.CNPJ ?? dest.CPF ?? ""))}</span>} />
        <C r="Data da emissão" v={<span className="block text-center">{ide.dhEmi ? new Date(ide.dhEmi).toLocaleDateString("pt-BR") : ""}</span>} />
      </div>
      <div className="grid grid-cols-[3fr_1.5fr_1fr_1fr]">
        <C r="Endereço" v={`${ed.xLgr ?? ""}${ed.nro ? `, ${ed.nro}` : ""}${ed.xCpl ? ` ${ed.xCpl}` : ""}`} />
        <C r="Bairro / distrito" v={<span className="block text-center">{ed.xBairro}</span>} />
        <C r="CEP" v={<span className="block text-center">{ed.CEP ? String(ed.CEP).replace(/^(\d{5})(\d{3})$/, "$1-$2") : ""}</span>} />
        <C r="Data da entrada / saída" v={<span className="block text-center">{saida ? saida.toLocaleDateString("pt-BR") : ""}</span>} />
      </div>
      <div className="grid grid-cols-[3fr_0.5fr_1fr_1.5fr_1fr]">
        <C r="Município" v={`${ed.cMun ? `${ed.cMun} - ` : ""}${ed.xMun ?? ""}`} />
        <C r="UF" v={<span className="block text-center">{ed.UF}</span>} />
        <C r="Fone / fax" v={<span className="block text-center">{ed.fone}</span>} />
        <C r="Inscrição estadual" v={<span className="block text-center">{dest.IE}</span>} />
        <C r="Hora da saída" v={<span className="block text-center">{saida ? saida.toLocaleTimeString("pt-BR") : ""}</span>} />
      </div>

      {(dups.length > 0 || i.cobr?.fat) && <>
        <T>FATURA / DUPLICATA</T>
        <div className="flex flex-wrap gap-2">
          {dups.map((d, n) => (
            <div key={n} className="border border-neutral-300 rounded px-3 py-1.5 text-[10.5px] min-w-[150px] grid grid-cols-2 gap-x-6">
              <span>Num</span><span className="text-right">{d.nDup}</span><span>Venc</span><span className="text-right">{d.dVenc ? dataHora(d.dVenc) : ""}</span><span>Valor</span><span className="text-right">{moeda(d.vDup)}</span>
            </div>
          ))}
          {!dups.length && i.cobr?.fat && <div className="border border-neutral-300 rounded px-3 py-1.5 text-[10.5px]">Fatura {i.cobr.fat.nFat} · {moeda(i.cobr.fat.vLiq ?? i.cobr.fat.vOrig)}</div>}
        </div>
      </>}

      <T>CÁLCULO DO IMPOSTO</T>
      <div className="grid grid-cols-7">
        <C r="Base de cálculo do ICMS" v={moeda(tot.vBC)} dir /><C r="Valor do ICMS" v={moeda(tot.vICMS)} dir /><C r="Base de cálc. do ICMS ST" v={moeda(tot.vBCST)} dir />
        <C r="Valor do ICMS ST" v={moeda(tot.vST)} dir /><C r="Valor do imp. importação" v={moeda(tot.vII)} dir /><C r="Valor do PIS" v={moeda(tot.vPIS)} dir />
        <C r="Valor total dos produtos" v={moeda(tot.vProd)} dir />
        <C r="Valor do frete" v={moeda(tot.vFrete)} dir /><C r="Valor do seguro" v={moeda(tot.vSeg)} dir /><C r="Desconto" v={moeda(tot.vDesc)} dir />
        <C r="Outras despesas" v={moeda(tot.vOutro)} dir /><C r="Valor total do IPI" v={moeda(tot.vIPI)} dir /><C r="Valor da COFINS" v={moeda(tot.vCOFINS)} dir />
        <C r="Valor total da nota" v={<b>{moeda(tot.vNF)}</b>} dir />
      </div>
      {novosImpostos && (
        <div className="grid grid-cols-5">
          <C r="Base de cálculo do IBS/CBS" v={moeda(ibs.vBCIBSCBS ?? 0)} dir /><C r="Valor do CBS" v={moeda(ibs.gCBS?.vCBS ?? 0)} dir />
          <C r="Valor do IBS UF" v={moeda(ibs.gIBS?.gIBSUF?.vIBSUF ?? 0)} dir /><C r="Valor do IBS Mun" v={moeda(ibs.gIBS?.gIBSMun?.vIBSMun ?? 0)} dir />
          <C r="Valor do IS" v={moeda(i.total?.ISTot?.vIS ?? 0)} dir />
        </div>
      )}

      <T>TRANSPORTADORA / VOLUMES TRANSPORTADOS</T>
      <div className="grid grid-cols-[2.4fr_1.3fr_0.9fr_1fr_0.5fr_1.5fr]">
        <C r="Nome / razão social" v={<span className="block text-center">{tp.xNome}</span>} />
        <C r="Frete por conta" v={<span className="block text-center">{tr.modFrete != null ? `${tr.modFrete}${COD.modFrete[tr.modFrete] ? ` - ${COD.modFrete[tr.modFrete].replace("Por conta do ", "").replace("Por conta de ", "")}` : ""}` : ""}</span>} />
        <C r="Código ANTT" v={vt.RNTC} /><C r="Placa do veículo" v={vt.placa} /><C r="UF" v={vt.UF} />
        <C r="CNPJ / CPF" v={<span className="block text-center">{docFmt(String(tp.CNPJ ?? tp.CPF ?? ""))}</span>} />
      </div>
      <div className="grid grid-cols-[3.2fr_1.9fr_0.5fr_1.5fr]">
        <C r="Endereço" v={<span className="block text-center">{tp.xEnder}</span>} />
        <C r="Município" v={<span className="block text-center">{tp.xMun}</span>} />
        <C r="UF" v={<span className="block text-center">{tp.UF}</span>} />
        <C r="Inscrição estadual" v={<span className="block text-center">{tp.IE}</span>} />
      </div>
      {(vols.length ? vols : [{}]).map((v, n) => (
        <div key={n} className="grid grid-cols-6">
          <C r="Quantidade" v={<span className="block text-center">{v.qVol}</span>} /><C r="Espécie" v={<span className="block text-center">{v.esp}</span>} />
          <C r="Marca" v={<span className="block text-center">{v.marca}</span>} /><C r="Numeração" v={<span className="block text-center">{v.nVol}</span>} />
          <C r="Peso bruto" v={v.pesoB != null ? formatar("pesoB", v.pesoB) : ""} dir /><C r="Peso líquido" v={v.pesoL != null ? formatar("pesoL", v.pesoL) : ""} dir />
        </div>
      ))}

      <T>DADOS DOS PRODUTOS / SERVIÇOS</T>
      <table className="w-full border-collapse text-[10px]">
        <thead><tr className="text-[8px] uppercase text-neutral-600">
          {["Código", "Descrição", "NCM/SH", "CST", "CFOP", "Un", "Qtd", "V. unit.", "V. total", "BC ICMS", "V. ICMS", "V. IPI", "Alíq. ICMS", "Alíq. IPI"].map((h) => <th key={h} className="border border-neutral-300 px-1 py-0.5 text-left font-medium">{h}</th>)}
        </tr></thead>
        <tbody>
          {det.map((d, n) => {
            const p = d.prod ?? {}, imp = d.imposto ?? {};
            const icms = imp.ICMS ? (Object.values(imp.ICMS)[0] as Obj) : {};
            const ipi = imp.IPI?.IPITrib ?? {};
            return (
              <tr key={n} className="align-top">
                <td className="border border-neutral-300 px-1">{p.cProd}</td>
                <td className="border border-neutral-300 px-1">{p.xProd}{d.infAdProd && <span className="block text-[9px] text-neutral-600">{d.infAdProd}</span>}</td>
                <td className="border border-neutral-300 px-1">{p.NCM}</td><td className="border border-neutral-300 px-1">{`${icms.orig ?? ""}${icms.CST ?? icms.CSOSN ?? ""}`}</td>
                <td className="border border-neutral-300 px-1">{p.CFOP}</td><td className="border border-neutral-300 px-1">{p.uCom}</td>
                <td className="border border-neutral-300 px-1 text-right">{formatar("qCom", p.qCom)}</td><td className="border border-neutral-300 px-1 text-right">{num(p.vUnCom)?.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</td>
                <td className="border border-neutral-300 px-1 text-right">{moeda(p.vProd)}</td><td className="border border-neutral-300 px-1 text-right">{icms.vBC ? moeda(icms.vBC) : ""}</td>
                <td className="border border-neutral-300 px-1 text-right">{icms.vICMS ? moeda(icms.vICMS) : ""}</td><td className="border border-neutral-300 px-1 text-right">{ipi.vIPI ? moeda(ipi.vIPI) : ""}</td>
                <td className="border border-neutral-300 px-1 text-right">{icms.pICMS ? moeda(icms.pICMS) : ""}</td><td className="border border-neutral-300 px-1 text-right">{ipi.pIPI ? moeda(ipi.pIPI) : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <T>DADOS ADICIONAIS</T>
      <div className="grid grid-cols-[2fr_1fr]">
        <C r="Informações complementares" className="min-h-[70px]" v={<span className="whitespace-pre-wrap text-[10.5px]">{i.infAdic?.infCpl}</span>} />
        <C r="Reservado ao fisco" className="min-h-[70px]" v={<span className="whitespace-pre-wrap text-[10.5px]">{i.infAdic?.infAdFisco}</span>} />
      </div>
    </div>
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */
