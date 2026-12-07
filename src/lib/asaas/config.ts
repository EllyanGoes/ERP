// Configuração da Asaas por empresa (IntegracaoPagamento provedor "ASAAS").
// A chave de API é gravada CIFRADA quando o cofre (PROCESSOS_CRED_KEY) existe;
// sem cofre fica em texto, como o token da Stone. Só sai daqui decifrada para
// chamar a API — nunca vai para o navegador.
import { randomBytes } from "node:crypto";
import { prismaSemEscopo } from "@/lib/prisma";
import { cifrar, decifrar, cofreConfigurado } from "@/lib/processos-cofre";
import type { AmbienteAsaas, CredencialAsaas } from "./api";

export const PROVEDOR_ASAAS = "ASAAS";

/** Impostos da NFS-e em % (formato da Asaas: taxes.{iss, pis, ...}). */
export type ImpostosNfse = { retainIss: boolean; iss: number; pis: number; cofins: number; csll: number; inss: number; ir: number };

export type ConfigAsaas = {
  /** Conta bancária do ERP que representa o saldo na Asaas (baixa automática cai aqui). */
  contaBancariaId: string | null;
  /** Gera a cobrança N dias antes do vencimento da parcela do contrato. */
  diasAntecedencia: number;
  /** Emitir NFS-e junto com a cobrança. */
  emitirNfse: boolean;
  servicoMunicipalId: string | null;
  servicoMunicipalCodigo: string | null;
  servicoMunicipalNome: string | null;
  /** Descrição padrão do serviço na nota (a assinatura pode ter a sua). Variáveis: {titulo}, {competencia}, {competencia_mm}, {contrato}, {cliente}. */
  descricaoServico: string;
  observacoesNfse: string;
  impostos: ImpostosNfse;
  /** Gera cobranças automáticas dos contratos de receita. */
  cobrarContratos: boolean;
};

export const CONFIG_PADRAO: ConfigAsaas = {
  contaBancariaId: null,
  diasAntecedencia: 10,
  emitirNfse: true,
  servicoMunicipalId: null,
  servicoMunicipalCodigo: null,
  servicoMunicipalNome: null,
  descricaoServico: "Referente a {titulo} — competência de {competencia}",
  observacoesNfse: "",
  impostos: { retainIss: false, iss: 0, pis: 0, cofins: 0, csll: 0, inss: 0, ir: 0 },
  cobrarContratos: true,
};

export function normalizarConfig(v: unknown): ConfigAsaas {
  const o = (v && typeof v === "object" ? v : {}) as Partial<ConfigAsaas>;
  const num = (x: unknown, d = 0) => (typeof x === "number" && isFinite(x) ? x : typeof x === "string" && x.trim() !== "" && isFinite(Number(x.replace(",", "."))) ? Number(x.replace(",", ".")) : d);
  const imp = (o.impostos ?? {}) as Partial<ImpostosNfse>;
  const str = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : null);
  return {
    contaBancariaId: str(o.contaBancariaId),
    diasAntecedencia: Math.max(0, Math.min(60, Math.round(num(o.diasAntecedencia, CONFIG_PADRAO.diasAntecedencia)))),
    emitirNfse: o.emitirNfse ?? CONFIG_PADRAO.emitirNfse,
    servicoMunicipalId: str(o.servicoMunicipalId),
    servicoMunicipalCodigo: str(o.servicoMunicipalCodigo),
    servicoMunicipalNome: str(o.servicoMunicipalNome),
    descricaoServico: str(o.descricaoServico) ?? CONFIG_PADRAO.descricaoServico,
    observacoesNfse: typeof o.observacoesNfse === "string" ? o.observacoesNfse : "",
    impostos: {
      retainIss: !!imp.retainIss,
      iss: num(imp.iss), pis: num(imp.pis), cofins: num(imp.cofins), csll: num(imp.csll), inss: num(imp.inss), ir: num(imp.ir),
    },
    cobrarContratos: o.cobrarContratos ?? CONFIG_PADRAO.cobrarContratos,
  };
}

export const guardarSegredo = (v: string) => (cofreConfigurado() ? cifrar(v) : v);
export const lerSegredo = (v: string) => (v.startsWith("v1.") && cofreConfigurado() ? decifrar(v) : v);
export const novoTokenWebhook = () => randomBytes(32).toString("base64url");

export type IntegracaoAsaas = {
  empresaId: string;
  ativo: boolean;
  cred: CredencialAsaas;
  webhookToken: string | null;
  config: ConfigAsaas;
};

/** Integração da empresa ou null se não houver chave. `exigirAtiva` ignora as desligadas. */
export async function integracaoAsaas(empresaId: string, exigirAtiva = true): Promise<IntegracaoAsaas | null> {
  const i = await prismaSemEscopo.integracaoPagamento.findUnique({
    where: { empresaId_provedor: { empresaId, provedor: PROVEDOR_ASAAS } },
  });
  if (!i?.accessToken) return null;
  if (exigirAtiva && !i.ativo) return null;
  return {
    empresaId,
    ativo: i.ativo,
    cred: { apiKey: lerSegredo(i.accessToken), ambiente: (i.ambiente === "SANDBOX" ? "SANDBOX" : "PRODUCAO") as AmbienteAsaas },
    webhookToken: i.webhookToken ? lerSegredo(i.webhookToken) : null,
    config: normalizarConfig(i.configuracao),
  };
}
