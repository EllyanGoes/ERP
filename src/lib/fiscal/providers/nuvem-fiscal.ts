// Adapter Nuvem Fiscal (https://dev.nuvemfiscal.com.br/docs/api) para o contrato
// FiscalProvider — por enquanto só a ENTRADA (notas recebidas + manifestação),
// para o período de teste em paralelo com a Focus NFe. Emissão fica para
// depois da escolha do provedor.
//
// Auth: OAuth2 client credentials (auth.nuvemfiscal.com.br/oauth/token) → Bearer.
// Distribuição: POST /distribuicao/nfe (tipo_consulta dist-nsu) devolve os
// documentos novos a partir do NSU; cada documento tem XML próprio em
// /distribuicao/nfe/documentos/{id}/xml (resNFe = resumo; nfeProc = completo).
// Cobrança por documento/evento, não por chamada. A SEFAZ responde 656
// (consumo indevido) se consultar de novo antes de 1h sem documentos novos.
// Nomes de campo seguem a doc pública; ajustar AQUI se a API real divergir.

import type {
  AmbienteFiscal,
  CredencialFiscal,
  DocumentoDFe,
  FiscalProvider,
  ResultadoEvento,
  TipoManifestacao,
} from "@/lib/fiscal/provider";

const API: Record<AmbienteFiscal, string> = {
  PRODUCAO: "https://api.nuvemfiscal.com.br",
  HOMOLOGACAO: "https://api.sandbox.nuvemfiscal.com.br",
};
const AUTH_URL = "https://auth.nuvemfiscal.com.br/oauth/token";
const ESCOPOS = process.env.NUVEM_FISCAL_SCOPE ?? "empresa nfe nfce nfse cte mdfe cep cnpj distribuicao-nfe";

type J = Record<string, unknown>;
const amb = (a: AmbienteFiscal) => (a === "PRODUCAO" ? "producao" : "homologacao");

// Token em memória por client (vale ~30 dias; renova 5 min antes).
const cacheToken = new Map<string, { token: string; expira: number }>();

export async function tokenNuvemFiscal(clientId: string, clientSecret: string, _ambiente: AmbienteFiscal): Promise<string> {
  const c = cacheToken.get(clientId);
  if (c && c.expira > Date.now() + 300_000) return c.token;
  const pedir = async (comEscopo: boolean) => {
    const body = new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret, ...(comEscopo ? { scope: ESCOPOS } : {}) });
    return fetch(AUTH_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(30_000), cache: "no-store" });
  };
  let res = await pedir(true);
  if (res.status === 400) res = await pedir(false); // escopo não aceito → escopos padrão do client
  const json = (await res.json().catch(() => ({}))) as J;
  if (!res.ok || !json.access_token) {
    throw new Error(`Nuvem Fiscal recusou o login (HTTP ${res.status}): ${String(json.error_description ?? json.error ?? res.statusText)}`);
  }
  const token = String(json.access_token);
  cacheToken.set(clientId, { token, expira: Date.now() + Number(json.expires_in ?? 3600) * 1000 });
  return token;
}

async function nuvemFetch(cred: Pick<CredencialFiscal, "token" | "ambiente">, path: string, init?: { method?: string; body?: unknown; accept?: string }) {
  const res = await fetch(`${API[cred.ambiente]}${path}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${cred.token}`, "Content-Type": "application/json", ...(init?.accept ? { Accept: init.accept } : {}) },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });
  let json: J | null = null;
  try { json = (await res.clone().json()) as J; } catch { json = null; }
  return { status: res.status, json, raw: res };
}

const msgErro = (json: J | null, raw: Response) => {
  const e = json?.error as J | undefined;
  return String(e?.message ?? json?.message ?? json?.motivo_status ?? raw.statusText);
};

/** Campos do resumo/nota a partir do XML (resNFe ou nfeProc) — a listagem traz pouco. */
function lerXml(xml: string) {
  const tag = (t: string, escopo = xml) => escopo.match(new RegExp(`<(?:\\w+:)?${t}>([^<]*)</(?:\\w+:)?${t}>`))?.[1] ?? null;
  const emit = xml.match(/<emit>([\s\S]*?)<\/emit>/)?.[1] ?? xml; // nfeProc: dentro de <emit>; resNFe: na raiz
  const total = xml.match(/<ICMSTot>([\s\S]*?)<\/ICMSTot>/)?.[1];
  const cSit = tag("cSitNFe"); // resNFe: 1 autorizada, 2 denegada, 3 cancelada
  return {
    cnpj: (tag("CNPJ", emit) ?? tag("CPF", emit) ?? "").replace(/\D/g, ""),
    nome: tag("xNome", emit) ?? "",
    uf: tag("UF", emit),
    dhEmi: tag("dhEmi") ?? tag("dEmi"),
    vNF: total ? tag("vNF", total) : tag("vNF"),
    situacao: cSit === "3" ? "CANCELADA" : cSit === "2" ? "DENEGADA" : "AUTORIZADA",
    completo: /<nfeProc|<NFe[\s>]/.test(xml),
  };
}

const EVENTO: Record<TipoManifestacao, string> = {
  CONFIRMACAO: "210200",
  CIENCIA: "210210",
  DESCONHECIMENTO: "210220",
  NAO_REALIZADA: "210240",
};

const naoImplementado = () => { throw new Error("Emissão pela Nuvem Fiscal ainda não implementada (período de teste: só notas recebidas)."); };

export const nuvemFiscalProvider: FiscalProvider = {
  nome: "NUVEM_FISCAL",

  emitirNfe: naoImplementado,
  consultar: naoImplementado,
  cancelar: naoImplementado,
  cartaCorrecao: naoImplementado,
  inutilizar: naoImplementado,
  sincronizarEmpresa: naoImplementado,
  parseWebhook: () => null,

  async testarConexao(cred) {
    const { status, json, raw } = await nuvemFetch(cred, `/empresas/${cred.cnpjEmitente}`);
    if (status === 200) return { ok: true, detalhe: `Conexão OK com a Nuvem Fiscal (${cred.ambiente.toLowerCase()}) — empresa cadastrada.` };
    if (status === 404) return { ok: false, detalhe: "Login OK, mas a empresa (CNPJ) não está cadastrada na Nuvem Fiscal — cadastre e envie o certificado A1 no painel deles." };
    return { ok: false, detalhe: `Falha (HTTP ${status}): ${msgErro(json, raw)}` };
  },

  async distribuicaoDFe(cred, ultimoNsu) {
    const { status, json, raw } = await nuvemFetch(cred, "/distribuicao/nfe", {
      method: "POST",
      body: { cpf_cnpj: cred.cnpjEmitente, ambiente: amb(cred.ambiente), tipo_consulta: "dist-nsu", dist_nsu: Number(ultimoNsu || 0) },
    });
    if (status >= 400) throw new Error(`Nuvem Fiscal: distribuição falhou (HTTP ${status}): ${msgErro(json, raw)}`);
    const r = json ?? {};
    const cStat = String(r.codigo_status ?? "");
    if (cStat === "656") throw new Error("Nuvem Fiscal: a SEFAZ pediu para aguardar 1 hora antes de consultar de novo (consumo indevido).");
    const ult = String(r.ultimo_nsu ?? r.ult_nsu ?? ultimoNsu ?? "0");
    const max = String(r.max_nsu ?? ult);
    const docs = (Array.isArray(r.documentos) ? r.documentos : []) as J[];

    const documentos: DocumentoDFe[] = [];
    for (const d of docs) {
      const tipo = String(d.tipo_documento ?? d.schema ?? "").toLowerCase();
      if (tipo.includes("evento")) continue; // eventos (cancelamento etc.) chegam também na lista de notas
      const id = String(d.id ?? "");
      let chave = String(d.chave_acesso ?? d.chave ?? "").replace(/\D/g, "");
      let x: ReturnType<typeof lerXml> | null = null;
      if (id) {
        const xr = await nuvemFetch(cred, `/distribuicao/nfe/documentos/${id}/xml`, { accept: "application/xml" });
        if (xr.status < 400) {
          const txt = await xr.raw.text();
          x = lerXml(txt);
          if (!chave) chave = txt.match(/<chNFe>(\d{44})<\/chNFe>/)?.[1] ?? txt.match(/Id="NFe(\d{44})"/)?.[1] ?? "";
        }
      }
      if (!chave) continue;
      const completo = x ? x.completo : tipo.includes("nota") || tipo.includes("procnfe");
      documentos.push({
        chave,
        nsu: String(d.nsu ?? ""),
        tipoDocumento: completo ? "NFE" : "RESUMO_NFE",
        emitenteCnpj: x?.cnpj || chave.slice(6, 20),
        emitenteNome: x?.nome || String(d.nome_razao_social ?? d.emitente_nome ?? ""),
        emitenteUf: x?.uf ?? null,
        dataEmissao: x?.dhEmi ?? (d.data_emissao as string) ?? null,
        valorTotal: x?.vNF != null ? Number(x.vNF) : d.valor_nfe != null ? Number(d.valor_nfe) : null,
        situacaoSefaz: x?.situacao ?? null,
        xmlPath: completo && id ? `/distribuicao/nfe/documentos/${id}/xml` : null,
      });
    }
    return { documentos, ultimoNsu: ult, temMais: docs.length > 0 && BigInt(ult || "0") < BigInt(max || "0") };
  },

  async manifestar(cred, chave, evento, justificativa): Promise<ResultadoEvento> {
    const { status, json, raw } = await nuvemFetch(cred, "/distribuicao/nfe/manifestacoes", {
      method: "POST",
      body: { cpf_cnpj: cred.cnpjEmitente, ambiente: amb(cred.ambiente), chave_acesso: chave, tipo_evento: EVENTO[evento], ...(justificativa ? { justificativa } : {}) },
    });
    if (status >= 400) return { status: "REJEITADO", mensagem: msgErro(json, raw) };
    const st = String(json?.status ?? "").toLowerCase();
    const cStat = String(json?.codigo_status ?? (json?.evento as J | undefined)?.codigo_status ?? "");
    const motivo = String(json?.motivo_status ?? (json?.evento as J | undefined)?.motivo_status ?? "");
    if (st === "pendente") return { status: "PENDENTE", mensagem: motivo || null };
    if (st === "registrado" || cStat === "135" || cStat === "136") return { status: "REGISTRADO", protocolo: (json?.numero_protocolo as string) ?? null, mensagem: motivo || null };
    return { status: "REJEITADO", mensagem: motivo || st || "Manifestação não registrada." };
  },

  async baixarArquivo(cred, path) {
    const { status, raw } = await nuvemFetch(cred, path.startsWith("/") ? path : `/${path}`, { accept: "application/xml" });
    if (status >= 400) throw new Error(`Download falhou (HTTP ${status})`);
    return Buffer.from(await raw.arrayBuffer());
  },
};
