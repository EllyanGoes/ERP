// Parse do XML da NF-e (modelo 55) para o preenchimento automático do
// Documento de Entrada. Aceita tanto o XML distribuído (nfeProc, com protocolo)
// quanto a NFe "crua". Tudo é lido como string (parseTagValue off) para não
// corromper códigos com zeros à esquerda (cProd, cEAN, nNF).
import { XMLParser } from "fast-xml-parser";

export type NfeItemXml = {
  nItem: number;
  cProd: string;
  cEAN: string | null; // GTIN; null quando ausente ou "SEM GTIN"
  xProd: string;
  ncm: string | null;
  cfop: string | null;
  uCom: string;
  qCom: number;
  vUnCom: number;
  vProd: number;
  vDesc: number; // desconto da linha em R$
  vIPI: number;
  vICMS: number;
};

export type NfeDuplicataXml = {
  numero: string | null;
  vencimento: string | null; // YYYY-MM-DD
  valor: number;
};

/** Meio de pagamento da NF (tag pag/detPag): tPag 01 dinheiro, 03 crédito, 15 boleto, 17 PIX… */
export type NfePagamentoXml = { tPag: string; meio: string; valor: number };
export const MEIO_PAGAMENTO_NFE: Record<string, string> = {
  "01": "Dinheiro", "02": "Cheque", "03": "Cartão de crédito", "04": "Cartão de débito", "05": "Crédito loja",
  "10": "Vale alimentação", "11": "Vale refeição", "12": "Vale presente", "13": "Vale combustível",
  "15": "Boleto", "16": "Depósito", "17": "PIX", "18": "Transferência", "19": "Fidelidade", "90": "Sem pagamento", "99": "Outros",
};

export type NfeXml = {
  chave: string | null;
  numero: string;
  serie: string;
  emissao: string | null; // YYYY-MM-DD (dhEmi ou dEmi)
  emitente: {
    cnpj: string; // só dígitos
    nome: string;
    fantasia: string | null;
    ie: string | null;
    uf: string | null;
  };
  itens: NfeItemXml[];
  totais: {
    vProd: number;
    vFrete: number;
    vSeg: number;
    vDesc: number;
    vOutro: number;
    vIPI: number;
    vICMS: number;
    vNF: number;
  };
  duplicatas: NfeDuplicataXml[];
  pagamentos: NfePagamentoXml[];
  // Campos para o arquivo fiscal (histórico de notas emitidas/recebidas).
  modelo: string; // "55" NF-e | "65" NFC-e
  tpNF: number; // 0 entrada | 1 saída
  finNFe: number;
  tpAmb: number; // 1 produção | 2 homologação
  natOp: string;
  destinatario: {
    cpfCnpj: string | null; nome: string; ie: string | null; indIEDest: number;
    email: string | null;
    endereco: { logradouro: string; numero: string; complemento: string | null; bairro: string; municipio: string; codigoMunicipioIBGE: string; uf: string; cep: string } | null;
  };
  protocolo: { numero: string | null; dataRecebimento: string | null; cStat: string | null } | null;
  infCpl: string | null;
  emitenteEndereco: { logradouro: string; numero: string; bairro: string; municipio: string; uf: string; cep: string; fone: string | null } | null;
  transporte: { modFrete: string | null; nome: string | null; cpfCnpj: string | null; placa: string | null; volumes: number; pesoBruto: number; pesoLiquido: number } | null;
  dhSaiEnt: string | null;
};

function num(v: unknown): number {
  const n = parseFloat(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

function arr<T>(v: T | T[] | undefined): T[] {
  if (v == null) return [];
  return Array.isArray(v) ? v : [v];
}

/** Lança Error com mensagem amigável quando o XML não é uma NF-e válida. */
export function parseNfeXml(xml: string): NfeXml {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: true,
  });
  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(xml);
  } catch {
    throw new Error("Arquivo não é um XML válido.");
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const root: any = doc as any;
  const nfe = root?.nfeProc?.NFe ?? root?.NFe ?? root?.enviNFe?.NFe;
  const inf = nfe?.infNFe;
  if (!inf) throw new Error("XML não contém uma NF-e (tag infNFe não encontrada).");

  const ide = inf.ide ?? {};
  const emit = inf.emit ?? {};
  const total = inf.total?.ICMSTot ?? {};

  // dhEmi (v4, ISO com fuso) ou dEmi (layouts antigos, YYYY-MM-DD)
  const emissaoRaw = str(ide.dhEmi) || str(ide.dEmi);
  const emissao = emissaoRaw ? emissaoRaw.slice(0, 10) : null;

  const chaveRaw = str(inf["@_Id"]); // "NFe3524..." → 44 dígitos
  const chave = chaveRaw ? chaveRaw.replace(/\D/g, "") || null : null;

  const itens: NfeItemXml[] = arr<any>(inf.det).map((det, i) => {
    const prod = det?.prod ?? {};
    const imposto = det?.imposto ?? {};
    // ICMS vem aninhado num grupo variável (ICMS00, ICMS20, ICMSSN102…)
    const icmsGrupo = imposto.ICMS ? (Object.values(imposto.ICMS)[0] as any) : null;
    const ipiTrib = imposto.IPI?.IPITrib;
    const ean = str(prod.cEAN).toUpperCase();
    return {
      nItem: parseInt(str(det?.["@_nItem"]), 10) || i + 1,
      cProd: str(prod.cProd),
      cEAN: ean && ean !== "SEM GTIN" ? ean : null,
      xProd: str(prod.xProd),
      ncm: str(prod.NCM) || null,
      cfop: str(prod.CFOP) || null,
      uCom: str(prod.uCom),
      qCom: num(prod.qCom),
      vUnCom: num(prod.vUnCom),
      vProd: num(prod.vProd),
      vDesc: num(prod.vDesc),
      vIPI: num(ipiTrib?.vIPI),
      vICMS: num(icmsGrupo?.vICMS),
    };
  });
  if (itens.length === 0) throw new Error("NF-e sem itens (tag det não encontrada).");

  const duplicatas: NfeDuplicataXml[] = arr<any>(inf.cobr?.dup).map((d) => ({
    numero: str(d?.nDup) || null,
    vencimento: str(d?.dVenc) || null,
    valor: num(d?.vDup),
  }));
  const pagamentos: NfePagamentoXml[] = arr<any>(inf.pag?.detPag).map((d) => {
    const tPag = str(d?.tPag).padStart(2, "0");
    return { tPag, meio: MEIO_PAGAMENTO_NFE[tPag] ?? `Código ${tPag}`, valor: num(d?.vPag) };
  });
  /* eslint-enable @typescript-eslint/no-explicit-any */

  const dest = inf.dest ?? {};
  const ender = dest.enderDest;
  const prot = root?.nfeProc?.protNFe?.infProt;
  const cnpj = str(emit.CNPJ ?? emit.CPF).replace(/\D/g, "");
  if (!cnpj) throw new Error("NF-e sem CNPJ/CPF do emitente.");

  return {
    chave,
    numero: str(ide.nNF),
    serie: str(ide.serie),
    emissao,
    emitente: {
      cnpj,
      nome: str(emit.xNome),
      fantasia: str(emit.xFant) || null,
      ie: str(emit.IE) || null,
      uf: str(emit.enderEmit?.UF) || null,
    },
    itens,
    totais: {
      vProd: num(total.vProd),
      vFrete: num(total.vFrete),
      vSeg: num(total.vSeg),
      vDesc: num(total.vDesc),
      vOutro: num(total.vOutro),
      vIPI: num(total.vIPI),
      vICMS: num(total.vICMS),
      vNF: num(total.vNF),
    },
    duplicatas,
    pagamentos,
    modelo: str(ide.mod) || "55",
    tpNF: parseInt(str(ide.tpNF), 10) || 0,
    finNFe: parseInt(str(ide.finNFe), 10) || 1,
    tpAmb: parseInt(str(ide.tpAmb), 10) || 1,
    natOp: str(ide.natOp),
    destinatario: {
      cpfCnpj: str(dest.CNPJ ?? dest.CPF).replace(/\D/g, "") || null,
      nome: str(dest.xNome),
      ie: str(dest.IE) || null,
      indIEDest: parseInt(str(dest.indIEDest), 10) || 9,
      email: str(dest.email) || null,
      endereco: ender ? {
        logradouro: str(ender.xLgr), numero: str(ender.nro), complemento: str(ender.xCpl) || null, bairro: str(ender.xBairro),
        municipio: str(ender.xMun), codigoMunicipioIBGE: str(ender.cMun), uf: str(ender.UF), cep: str(ender.CEP),
      } : null,
    },
    protocolo: prot ? { numero: str(prot.nProt) || null, dataRecebimento: str(prot.dhRecbto) || null, cStat: str(prot.cStat) || null } : null,
    infCpl: str(inf.infAdic?.infCpl) || null,
    emitenteEndereco: emit.enderEmit ? {
      logradouro: str(emit.enderEmit.xLgr), numero: str(emit.enderEmit.nro), bairro: str(emit.enderEmit.xBairro),
      municipio: str(emit.enderEmit.xMun), uf: str(emit.enderEmit.UF), cep: str(emit.enderEmit.CEP), fone: str(emit.enderEmit.fone) || null,
    } : null,
    transporte: inf.transp ? {
      modFrete: str(inf.transp.modFrete) || null,
      nome: str(inf.transp.transporta?.xNome) || null,
      cpfCnpj: str(inf.transp.transporta?.CNPJ ?? inf.transp.transporta?.CPF) || null,
      placa: str(inf.transp.veicTransp?.placa) || null,
      volumes: arr<any>(inf.transp.vol).reduce((t, v) => t + num(v?.qVol), 0), // eslint-disable-line @typescript-eslint/no-explicit-any
      pesoBruto: arr<any>(inf.transp.vol).reduce((t, v) => t + num(v?.pesoB), 0), // eslint-disable-line @typescript-eslint/no-explicit-any
      pesoLiquido: arr<any>(inf.transp.vol).reduce((t, v) => t + num(v?.pesoL), 0), // eslint-disable-line @typescript-eslint/no-explicit-any
    } : null,
    dhSaiEnt: str(ide.dhSaiEnt) || str(ide.dSaiEnt) || null,
  };
}

/** Evento de cancelamento (procEventoNFe 110111) → chave cancelada; null se não for. */
export function lerCancelamentoXml(xml: string): { chave: string; data: string | null; protocolo: string | null } | null {
  if (!/110111/.test(xml) || !/<(\w+:)?(procEventoNFe|evento)[\s>]/.test(xml)) return null;
  const chave = xml.match(/<chNFe>(\d{44})<\/chNFe>/)?.[1];
  if (!chave) return null;
  return { chave, data: xml.match(/<dhRegEvento>([^<]+)<\/dhRegEvento>/)?.[1] ?? xml.match(/<dhEvento>([^<]+)<\/dhEvento>/)?.[1] ?? null, protocolo: xml.match(/<nProt>(\d+)<\/nProt>/)?.[1] ?? null };
}

/** Normaliza descrição p/ matching: maiúsculas, sem acento, espaços colapsados. */
export function normalizarDescricao(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

/**
 * Score de similaridade por tokens (0..1): proporção dos tokens da descrição
 * da NF encontrados na descrição do item. Tokens curtos (1 char) são ignorados.
 */
export function scoreDescricao(nfDesc: string, itemDesc: string): number {
  const a = normalizarDescricao(nfDesc).split(" ").filter((t) => t.length > 1);
  const b = new Set(normalizarDescricao(itemDesc).split(" ").filter((t) => t.length > 1));
  if (a.length === 0 || b.size === 0) return 0;
  const hits = a.filter((t) => b.has(t)).length;
  return hits / a.length;
}

/** Texto pesquisável da nota ("busca no conteúdo"): itens, códigos, NCM, CFOP e informações complementares. */
export function conteudoBuscaNfe(n: NfeXml): string {
  return normalizarDescricao([
    n.natOp, n.emitente.nome, n.emitente.fantasia ?? "", n.destinatario.nome, n.infCpl ?? "",
    ...n.itens.map((i) => `${i.cProd} ${i.xProd} ${i.ncm ?? ""} ${i.cfop ?? ""} ${i.cEAN ?? ""}`),
  ].join(" ")).slice(0, 20000);
}

/**
 * XML inteiro estruturado (para a aba "Nota completa" e a DANFE do arquivo
 * fiscal): infNFe/infCte com todos os grupos + protocolo. Valores como texto
 * (sem perder zeros à esquerda).
 */
export function xmlFiscalBruto(xml: string): { inf: Record<string, unknown>; prot: Record<string, unknown> | null } | null {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", parseTagValue: false, trimValues: true, removeNSPrefix: true });
  /* eslint-disable @typescript-eslint/no-explicit-any */
  let root: any;
  try { root = parser.parse(xml); } catch { return null; }
  const inf = root?.nfeProc?.NFe?.infNFe ?? root?.NFe?.infNFe ?? root?.cteProc?.CTe?.infCte ?? root?.CTe?.infCte;
  if (!inf) return null;
  const prot = root?.nfeProc?.protNFe?.infProt ?? root?.cteProc?.protCTe?.infProt ?? null;
  return { inf, prot };
  /* eslint-enable @typescript-eslint/no-explicit-any */
}

/**
 * Evento de NF-e/CT-e (procEventoNFe / procEventoCTe): cancelamento (110111),
 * carta de correção (110110) e outros. null se o XML não for um evento.
 */
export function lerEventoFiscalXml(xml: string): { chave: string; tipo: string; descricao: string | null; texto: string | null; data: string | null; protocolo: string | null; sequencia: number } | null {
  if (!/<(\w+:)?(procEventoNFe|procEventoCTe|eventoCTe|evento)[\s>]/.test(xml) || /<infNFe[\s>]|<infCte[\s>]/.test(xml)) return null;
  const chave = xml.match(/<ch(?:NFe|CTe)>(\d{44})<\/ch(?:NFe|CTe)>/)?.[1];
  const tipo = xml.match(/<tpEvento>(\d+)<\/tpEvento>/)?.[1];
  if (!chave || !tipo) return null;
  const pega = (t: string) => xml.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1] ?? null;
  return {
    chave, tipo, descricao: pega("descEvento"), texto: pega("xCorrecao") ?? pega("xJust") ?? pega("xCondUso"),
    data: pega("dhRegEvento") ?? pega("dhEvento"), protocolo: pega("nProt"), sequencia: Number(pega("nSeqEvento") ?? 1) || 1,
  };
}
