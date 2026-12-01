// Parse do XML do CT-e (cteProc/CTe, modelo 57) para o arquivo fiscal:
// partes (emitente/transportadora, remetente, destinatário, tomador),
// valores, rota e as NF-e transportadas (chaves referenciadas).
import { XMLParser } from "fast-xml-parser";

/* eslint-disable @typescript-eslint/no-explicit-any */
const str = (v: unknown) => (v == null ? "" : String(v).trim());
const num = (v: unknown) => { const n = parseFloat(str(v).replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const arr = <T,>(v: T | T[] | undefined): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const doc = (o: any) => str(o?.CNPJ ?? o?.CPF).replace(/\D/g, "") || null;

export type ParteCte = { cpfCnpj: string | null; nome: string; uf: string | null; municipio: string | null } | null;
export type CteXml = {
  chave: string; numero: string; serie: string; emissao: string | null; cfop: string; natOp: string; modal: string; tpCTe: string;
  emitente: { cnpj: string; nome: string; uf: string | null };
  remetente: ParteCte; destinatario: ParteCte; expedidor: ParteCte; recebedor: ParteCte;
  tomador: { papel: "REMETENTE" | "EXPEDIDOR" | "RECEBEDOR" | "DESTINATARIO" | "OUTROS"; cpfCnpj: string | null; nome: string | null };
  municipioInicio: string; ufInicio: string; municipioFim: string; ufFim: string;
  vPrestacao: number; vReceber: number; vCarga: number; produtoPredominante: string | null;
  chavesNfe: string[]; protocolo: { numero: string | null; cStat: string | null } | null;
  componentes: { nome: string; valor: number }[];
};

const MODAL: Record<string, string> = { "01": "Rodoviário", "02": "Aéreo", "03": "Aquaviário", "04": "Ferroviário", "05": "Dutoviário", "06": "Multimodal" };

function parte(o: any, ender: string): ParteCte {
  if (!o) return null;
  const e = o[ender] ?? {};
  return { cpfCnpj: doc(o), nome: str(o.xNome), uf: str(e.UF) || null, municipio: str(e.xMun) || null };
}

export function ehXmlCte(xml: string): boolean {
  return /<(\w+:)?(cteProc|CTe)[\s>]/.test(xml) && /<infCte[\s>]/.test(xml);
}

export function parseCteXml(xml: string): CteXml {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", parseTagValue: false, trimValues: true });
  const root: any = parser.parse(xml);
  const cte = root?.cteProc?.CTe ?? root?.CTe;
  const inf = cte?.infCte;
  if (!inf) throw new Error("XML não contém um CT-e (tag infCte não encontrada).");
  const ide = inf.ide ?? {};
  const emit = inf.emit ?? {};
  const rem = parte(inf.rem, "enderReme"), dest = parte(inf.dest, "enderDest"), exped = parte(inf.exped, "enderExped"), receb = parte(inf.receb, "enderReceb");
  const tomaCod = str(ide.toma3?.toma ?? ide.toma ?? ide.toma4?.toma);
  let tomador: CteXml["tomador"];
  if (ide.toma4) tomador = { papel: "OUTROS", cpfCnpj: doc(ide.toma4), nome: str(ide.toma4.xNome) || null };
  else {
    const mapa: Record<string, [CteXml["tomador"]["papel"], ParteCte]> = { "0": ["REMETENTE", rem], "1": ["EXPEDIDOR", exped], "2": ["RECEBEDOR", receb], "3": ["DESTINATARIO", dest] };
    const [papel, p] = mapa[tomaCod] ?? ["REMETENTE", rem];
    tomador = { papel, cpfCnpj: p?.cpfCnpj ?? null, nome: p?.nome ?? null };
  }
  const norm = inf.infCTeNorm ?? {};
  const chavesNfe = arr<any>(norm.infDoc?.infNFe).map((n) => str(n?.chave)).filter((c) => c.length === 44);
  const prot = root?.cteProc?.protCTe?.infProt;
  return {
    chave: str(inf["@_Id"]).replace(/\D/g, ""), numero: str(ide.nCT), serie: str(ide.serie), emissao: (str(ide.dhEmi) || null)?.slice(0, 10) ?? null,
    cfop: str(ide.CFOP), natOp: str(ide.natOp), modal: MODAL[str(ide.modal)] ?? str(ide.modal), tpCTe: str(ide.tpCTe),
    emitente: { cnpj: doc(emit) ?? "", nome: str(emit.xNome), uf: str(emit.enderEmit?.UF) || null },
    remetente: rem, destinatario: dest, expedidor: exped, recebedor: receb, tomador,
    municipioInicio: str(ide.xMunIni), ufInicio: str(ide.UFIni), municipioFim: str(ide.xMunFim), ufFim: str(ide.UFFim),
    vPrestacao: num(inf.vPrest?.vTPrest), vReceber: num(inf.vPrest?.vRec), vCarga: num(norm.infCarga?.vCarga),
    produtoPredominante: str(norm.infCarga?.proPred) || null, chavesNfe,
    protocolo: prot ? { numero: str(prot.nProt) || null, cStat: str(prot.cStat) || null } : null,
    componentes: arr<any>(inf.vPrest?.Comp).map((c) => ({ nome: str(c?.xNome), valor: num(c?.vComp) })),
  };
}

/** Papel da empresa no CT-e (para a coluna "Papel" e para decidir se o documento é dela). */
export function papelNoCte(c: CteXml, cnpj: string): string | null {
  if (c.emitente.cnpj === cnpj) return "Emitente (transportadora)";
  if (c.tomador.cpfCnpj === cnpj) return "Tomador (paga o frete)";
  if (c.remetente?.cpfCnpj === cnpj) return "Remetente";
  if (c.destinatario?.cpfCnpj === cnpj) return "Destinatário";
  if (c.expedidor?.cpfCnpj === cnpj) return "Expedidor";
  if (c.recebedor?.cpfCnpj === cnpj) return "Recebedor";
  return null;
}
/* eslint-enable @typescript-eslint/no-explicit-any */
