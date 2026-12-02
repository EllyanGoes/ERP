// Adapter Focus NFe (https://focusnfe.com.br/doc/) para o contrato FiscalProvider.
// Auth: HTTP Basic com o token como usuário e senha vazia. O `ref` (idempotência)
// é o NotaFiscal.id. Endpoints e nomes de campo seguem a doc v2 da Focus; a
// emissão real em homologação (F0) é o teste de aderência — ajustar aqui se a
// doc divergir, sem tocar o resto do módulo.

import type {
  AmbienteFiscal,
  CredencialFiscal,
  DadosEmitente,
  DocumentoDFe,
  EventoFiscalNormalizado,
  FiscalProvider,
  NfePayload,
  ResultadoEmissao,
  ResultadoEvento,
  TipoManifestacao,
} from "@/lib/fiscal/provider";

const BASE: Record<AmbienteFiscal, string> = {
  PRODUCAO: "https://api.focusnfe.com.br",
  HOMOLOGACAO: "https://homologacao.focusnfe.com.br",
};

type FocusJson = Record<string, unknown>;

async function focusFetch(
  cred: Pick<CredencialFiscal, "token" | "ambiente">,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<{ status: number; json: FocusJson | null; raw: Response }> {
  const res = await fetch(`${BASE[cred.ambiente]}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Basic ${Buffer.from(`${cred.token}:`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });
  let json: FocusJson | null = null;
  try {
    json = (await res.clone().json()) as FocusJson;
  } catch {
    json = null;
  }
  return { status: res.status, json, raw: res };
}

// ── Mapeamentos ───────────────────────────────────────────────────────────────

function mapStatus(json: FocusJson): ResultadoEmissao {
  const status = String(json.status ?? "");
  switch (status) {
    case "autorizado":
      return {
        situacao: "AUTORIZADA",
        chave: String(json.chave_nfe ?? json.chave ?? "").replace(/^NFe/, ""),
        protocolo: String(json.protocolo ?? json.numero_protocolo ?? ""),
        xmlPath: (json.caminho_xml_nota_fiscal as string) ?? null,
        danfePath: (json.caminho_danfe as string) ?? null,
        numero: json.numero != null ? Number(json.numero) : null,
        serie: json.serie != null ? Number(json.serie) : null,
      };
    case "cancelado":
      return { situacao: "CANCELADA", protocolo: (json.protocolo as string) ?? null };
    case "erro_autorizacao":
      return {
        situacao: "REJEITADA",
        codigo: (json.status_sefaz as string) ?? null,
        mensagem: String(json.mensagem_sefaz ?? json.mensagem ?? "Rejeitada pela SEFAZ"),
      };
    case "denegado":
      return {
        situacao: "DENEGADA",
        codigo: (json.status_sefaz as string) ?? null,
        mensagem: String(json.mensagem_sefaz ?? "Denegada pela SEFAZ"),
      };
    case "processando_autorizacao":
    default:
      return { situacao: "PROCESSANDO", provedorRef: String(json.ref ?? "") };
  }
}

function mapNfeParaFocus(cnpjEmitente: string, nota: NfePayload): FocusJson {
  const d = nota.destinatario;
  const cpfCnpj = (d.cpfCnpj ?? "").replace(/\D/g, "");
  return {
    natureza_operacao: nota.naturezaOperacao,
    serie: nota.serie,
    numero: nota.numero,
    data_emissao: nota.dataEmissao,
    tipo_documento: nota.tipoOperacao, // 0 entrada | 1 saída
    finalidade_emissao: nota.finalidade,
    consumidor_final: nota.consumidorFinal ? 1 : 0,
    presenca_comprador: nota.presencial ? 1 : 9,
    cnpj_emitente: cnpjEmitente,
    local_destino: d.endereco && d.endereco.uf ? undefined : undefined, // Focus calcula
    // Destinatário
    ...(cpfCnpj.length === 14 ? { cnpj_destinatario: cpfCnpj } : cpfCnpj.length === 11 ? { cpf_destinatario: cpfCnpj } : {}),
    nome_destinatario: d.nome,
    indicador_inscricao_estadual_destinatario: d.indIE,
    ...(d.ie ? { inscricao_estadual_destinatario: d.ie } : {}),
    ...(d.email ? { email_destinatario: d.email } : {}),
    ...(d.endereco
      ? {
          logradouro_destinatario: d.endereco.logradouro,
          numero_destinatario: d.endereco.numero,
          ...(d.endereco.complemento ? { complemento_destinatario: d.endereco.complemento } : {}),
          bairro_destinatario: d.endereco.bairro,
          municipio_destinatario: d.endereco.municipio,
          uf_destinatario: d.endereco.uf,
          cep_destinatario: d.endereco.cep.replace(/\D/g, ""),
          codigo_municipio_destinatario: d.endereco.codigoMunicipioIBGE,
        }
      : {}),
    // Totais
    valor_produtos: nota.totais.vProdutos,
    valor_desconto: nota.totais.vDesconto,
    valor_frete: nota.totais.vFrete,
    valor_seguro: nota.totais.vSeguro,
    valor_outras_despesas: nota.totais.vOutro,
    icms_base_calculo: nota.totais.vBcIcms,
    icms_valor_total: nota.totais.vIcms,
    icms_valor_total_st: nota.totais.vIcmsSt,
    valor_ipi: nota.totais.vIpi,
    valor_pis: nota.totais.vPis,
    valor_cofins: nota.totais.vCofins,
    valor_total: nota.totais.vTotal,
    modalidade_frete: nota.modalidadeFrete,
    ...(nota.chaveReferenciada
      ? { notas_referenciadas: [{ chave_nfe: nota.chaveReferenciada }] }
      : {}),
    ...(nota.observacoes ? { informacoes_adicionais_contribuinte: nota.observacoes } : {}),
    items: nota.itens.map((i) => ({
      numero_item: i.ordem,
      codigo_produto: i.codigo,
      descricao: i.descricao,
      codigo_ncm: i.ncm.replace(/\D/g, ""),
      ...(i.cest ? { cest: i.cest.replace(/\D/g, "") } : {}),
      codigo_barras_comercial: i.gtin,
      codigo_barras_tributavel: i.gtin,
      cfop: i.cfop.replace(/\D/g, ""),
      unidade_comercial: i.unidade,
      unidade_tributavel: i.unidade,
      quantidade_comercial: i.quantidade,
      quantidade_tributavel: i.quantidade,
      valor_unitario_comercial: i.vUnitario,
      valor_unitario_tributavel: i.vUnitario,
      ...(i.vDesconto ? { valor_desconto: i.vDesconto } : {}),
      valor_bruto: i.vTotal,
      icms_origem: i.origem,
      // CRT 1 (Simples) usa CSOSN; regime normal usa CST — o motor de
      // tributação já grava o código certo em cstIcms.
      ...(nota.crt === 1
        ? { icms_situacao_tributaria: i.cstIcms ?? "102" }
        : {
            icms_situacao_tributaria: i.cstIcms ?? "00",
            ...(i.vBcIcms != null ? { icms_base_calculo: i.vBcIcms } : {}),
            ...(i.aliqIcms != null ? { icms_aliquota: i.aliqIcms } : {}),
            ...(i.vIcms != null ? { icms_valor: i.vIcms } : {}),
          }),
      ...(i.cstIpi ? { ipi_situacao_tributaria: i.cstIpi, ...(i.vIpi != null ? { ipi_valor: i.vIpi } : {}) } : {}),
      pis_situacao_tributaria: i.cstPis ?? "07",
      ...(i.aliqPis != null ? { pis_aliquota_porcentual: i.aliqPis, pis_base_calculo: i.vTotal } : {}),
      ...(i.vPis != null ? { pis_valor: i.vPis } : {}),
      cofins_situacao_tributaria: i.cstCofins ?? "07",
      ...(i.aliqCofins != null ? { cofins_aliquota_porcentual: i.aliqCofins, cofins_base_calculo: i.vTotal } : {}),
      ...(i.vCofins != null ? { cofins_valor: i.vCofins } : {}),
      ...(i.cClassTrib ? { codigo_classificacao_tributaria: i.cClassTrib } : {}),
    })),
  };
}

const MANIFESTO: Record<TipoManifestacao, string> = {
  CIENCIA: "ciencia",
  CONFIRMACAO: "confirmacao",
  DESCONHECIMENTO: "desconhecimento",
  NAO_REALIZADA: "nao_realizada",
};

function mapEvento(status: number, json: FocusJson | null): ResultadoEvento {
  if (status >= 200 && status < 300) {
    const st = String(json?.status ?? "");
    if (st === "erro" || st === "rejeitado") {
      return { status: "REJEITADO", mensagem: String(json?.mensagem ?? json?.mensagem_sefaz ?? "Evento rejeitado") };
    }
    return {
      status: "REGISTRADO",
      protocolo: (json?.protocolo as string) ?? null,
      xmlPath: (json?.caminho_xml as string) ?? (json?.caminho_xml_cancelamento as string) ?? null,
      mensagem: (json?.mensagem_sefaz as string) ?? null,
    };
  }
  return {
    status: "REJEITADO",
    mensagem: String(json?.mensagem ?? json?.mensagem_sefaz ?? `Erro HTTP ${status} no provedor`),
  };
}

// ── Provider ──────────────────────────────────────────────────────────────────

export const focusNfeProvider: FiscalProvider = {
  nome: "FOCUS_NFE",

  async emitirNfe(cred, ref, nota) {
    const { status, json } = await focusFetch(cred, `/v2/nfe?ref=${encodeURIComponent(ref)}`, {
      method: "POST",
      body: mapNfeParaFocus(cred.cnpjEmitente, nota),
    });
    if (status === 422 || status === 400) {
      // erro de validação do próprio provedor (antes da SEFAZ)
      const erros = Array.isArray(json?.erros)
        ? (json?.erros as FocusJson[]).map((e) => `${e.campo ?? ""}: ${e.mensagem ?? ""}`).join("; ")
        : String(json?.mensagem ?? "Payload rejeitado pelo provedor");
      return { situacao: "REJEITADA", codigo: String(json?.codigo ?? status), mensagem: erros };
    }
    if (status >= 500) return { situacao: "ERRO", mensagem: `Provedor indisponível (HTTP ${status})` };
    if (json && json.status) return mapStatus(json);
    return { situacao: "PROCESSANDO", provedorRef: ref };
  },

  async consultar(cred, ref) {
    const { status, json } = await focusFetch(cred, `/v2/nfe/${encodeURIComponent(ref)}?completa=1`);
    if (status === 404) return { situacao: "ERRO", mensagem: "Nota não encontrada no provedor" };
    if (!json) return { situacao: "ERRO", mensagem: `Resposta inválida do provedor (HTTP ${status})` };
    return mapStatus(json);
  },

  async cancelar(cred, ref, justificativa) {
    const { status, json } = await focusFetch(cred, `/v2/nfe/${encodeURIComponent(ref)}`, {
      method: "DELETE",
      body: { justificativa },
    });
    return mapEvento(status, json);
  },

  async cartaCorrecao(cred, ref, correcao) {
    const { status, json } = await focusFetch(cred, `/v2/nfe/${encodeURIComponent(ref)}/carta_correcao`, {
      method: "POST",
      body: { correcao },
    });
    return mapEvento(status, json);
  },

  async inutilizar(cred, p) {
    const { status, json } = await focusFetch(cred, `/v2/nfe/inutilizacao`, {
      method: "POST",
      body: {
        cnpj: cred.cnpjEmitente,
        serie: String(p.serie),
        numero_inicial: String(p.numeroInicial),
        numero_final: String(p.numeroFinal),
        justificativa: p.justificativa,
      },
    });
    return mapEvento(status, json);
  },

  // Notas recebidas (NF-e emitidas contra o CNPJ) — doc v2 "NFe Recebidas":
  // GET /v2/nfes_recebidas?cnpj=&versao= devolve até 100 por chamada; o cursor é
  // a `versao` (cabeçalho X-Max-Version = maior versão devolvida); X-Total-Count
  // = total pendente (inclui o que passou do limite). `nfe_completa` indica XML
  // completo disponível (resumo vira completo depois da manifestação), baixado
  // em /v2/nfes_recebidas/{chave}.xml. Consumido por lib/fiscal/entrada.ts.
  async distribuicaoDFe(cred, ultimaVersao) {
    const { status, json, raw } = await focusFetch(
      cred,
      `/v2/nfes_recebidas?cnpj=${cred.cnpjEmitente}&versao=${encodeURIComponent(ultimaVersao || "0")}`,
    );
    if (status >= 400) throw new Error(`Consulta de NF-e recebidas falhou (HTTP ${status}): ${json?.mensagem ?? raw.statusText}`);
    const lista = (Array.isArray(json) ? (json as unknown as FocusJson[]) : (json?.data as FocusJson[]) ?? []) as FocusJson[];
    const MANIF: Record<string, string> = { ciencia: "CIENCIA", confirmacao: "CONFIRMADA", desconhecimento: "DESCONHECIMENTO", nao_realizada: "NAO_REALIZADA" };
    let maior = Number(ultimaVersao || 0);
    const documentos: DocumentoDFe[] = lista.map((doc) => {
      const versao = Number(doc.versao ?? 0);
      if (versao > maior) maior = versao;
      const chave = String(doc.chave_nfe ?? "").replace(/^NFe/, "");
      // nfe_completa: boolean na NfeRecebidaCompleta, string no resumo (doc inconsistente).
      const completa = doc.nfe_completa === true || doc.nfe_completa === "true" || doc.nfe_completa === "1" || doc.nfe_completa === 1;
      return {
        chave,
        nsu: String(versao),
        tipoDocumento: completa ? "NFE" : "RESUMO_NFE",
        emitenteCnpj: String(doc.documento_emitente ?? doc.cnpj_emitente ?? "").replace(/\D/g, ""),
        emitenteNome: String(doc.nome_emitente ?? ""),
        emitenteUf: null,
        dataEmissao: (doc.data_emissao as string) ?? null,
        valorTotal: doc.valor_total != null ? Number(doc.valor_total) : null,
        situacaoSefaz: doc.situacao ? String(doc.situacao).toUpperCase() : null,
        xmlPath: completa ? `/v2/nfes_recebidas/${chave}.xml` : null,
        manifestacao: doc.manifestacao_destinatario ? MANIF[String(doc.manifestacao_destinatario)] ?? null : null,
      };
    });
    const header = Number(raw.headers.get("X-Max-Version") ?? 0);
    const total = Number(raw.headers.get("X-Total-Count") ?? lista.length);
    return { documentos, ultimoNsu: String(Math.max(maior, header || 0)), temMais: total > lista.length && lista.length > 0 };
  },

  // CT-e recebidos: GET /v2/ctes_recebidas?cnpj=&versao= (mesmo esquema das NF-e: 100 por
  // página, X-Max-Version). A receita já entrega o XML completo do CT-e.
  async distribuicaoCte(cred, ultimaVersao) {
    const { status, json, raw } = await focusFetch(cred, `/v2/ctes_recebidas?cnpj=${cred.cnpjEmitente}&versao=${encodeURIComponent(ultimaVersao || "0")}`);
    if (status >= 400) throw new Error(`Consulta de CT-e recebidos falhou (HTTP ${status}): ${json?.mensagem ?? raw.statusText}`);
    const lista = (Array.isArray(json) ? (json as unknown as FocusJson[]) : []) as FocusJson[];
    let maior = Number(ultimaVersao || 0);
    const documentos: DocumentoDFe[] = lista.map((doc) => {
      const versao = Number(doc.versao ?? 0);
      if (versao > maior) maior = versao;
      const chave = String(doc.chave_cte ?? doc.chave ?? "").replace(/\D/g, "");
      return {
        chave, nsu: String(versao), tipoDocumento: "CTE", emitenteCnpj: String(doc.documento_emitente ?? "").replace(/\D/g, ""),
        emitenteNome: String(doc.nome_emitente ?? ""), dataEmissao: (doc.data_emissao as string) ?? null,
        valorTotal: doc.valor_total != null ? Number(doc.valor_total) : null, situacaoSefaz: doc.situacao ? String(doc.situacao).toUpperCase() : null,
        xmlPath: `/v2/ctes_recebidas/${chave}.xml`,
      };
    });
    const header = Number(raw.headers.get("X-Max-Version") ?? 0);
    const total = Number(raw.headers.get("X-Total-Count") ?? lista.length);
    return { documentos, ultimoNsu: String(Math.max(maior, header || 0)), temMais: total > lista.length && lista.length > 0 };
  },

  // Uma nota por chave: GET /v2/nfes_recebidas/{chave}.json — `nfe_completa`
  // diz se a Focus já tem o XML completo (sem ?completa=1 volta só o resumo,
  // que basta para saber). Não força consulta à SEFAZ: reflete o que a Focus
  // já recebeu da Distribuição DF-e.
  async consultarRecebida(cred, chave) {
    const { status, json } = await focusFetch(cred, `/v2/nfes_recebidas/${chave}.json`);
    if (status === 404) return { encontrada: false, completa: false, xmlPath: null, manifestacao: null, situacaoSefaz: null };
    if (status >= 400) throw new Error(`Consulta da NF-e recebida falhou (HTTP ${status}): ${String(json?.mensagem ?? "")}`);
    const MANIF: Record<string, string> = { ciencia: "CIENCIA", confirmacao: "CONFIRMADA", desconhecimento: "DESCONHECIMENTO", nao_realizada: "NAO_REALIZADA" };
    const c = json?.nfe_completa;
    const completa = c === true || c === "true" || c === "1" || c === 1;
    return {
      encontrada: true, completa,
      xmlPath: completa ? `/v2/nfes_recebidas/${chave}.xml` : null,
      manifestacao: json?.manifestacao_destinatario ? MANIF[String(json.manifestacao_destinatario)] ?? null : null,
      situacaoSefaz: json?.situacao ? String(json.situacao).toUpperCase() : null,
    };
  },

  async manifestar(cred, chave, evento, justificativa) {
    const { status, json } = await focusFetch(cred, `/v2/nfes_recebidas/${chave}/manifesto`, {
      method: "POST",
      body: { tipo: MANIFESTO[evento], ...(justificativa ? { justificativa } : {}) },
    });
    return mapEvento(status, json);
  },

  async testarConexao(cred) {
    const { status, json } = await focusFetch(cred, `/v2/nfe/teste-conexao-erp`);
    if (status === 404) return { ok: true, detalhe: `Conexão OK com a Focus NFe (${cred.ambiente.toLowerCase()}).` };
    return { ok: false, detalhe: `Token recusado pela Focus (HTTP ${status}): ${String(json?.mensagem ?? "")}` };
  },

  async baixarArquivo(cred, path) {
    const res = await fetch(`${BASE[cred.ambiente]}${path.startsWith("/") ? path : `/${path}`}`, {
      headers: { Authorization: `Basic ${Buffer.from(`${cred.token}:`).toString("base64")}` },
      signal: AbortSignal.timeout(60_000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Download falhou (HTTP ${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  },

  // Cria/atualiza a empresa na conta Focus (master token) e devolve os tokens
  // de emissão por ambiente. O certificado A1 é enviado depois, pela própria
  // tela da Focus ou por PUT com arquivo_certificado_base64 + senha.
  async sincronizarEmpresa(masterToken, ambiente, e) {
    const body = {
      nome: e.razaoSocial,
      nome_fantasia: e.nomeFantasia ?? undefined,
      cnpj: e.cnpj.replace(/\D/g, ""),
      inscricao_estadual: e.ie ?? undefined,
      inscricao_municipal: e.im ?? undefined,
      regime_tributario: e.crt,
      email: e.email ?? undefined,
      telefone: e.telefone ?? undefined,
      logradouro: e.endereco.logradouro,
      numero: e.endereco.numero,
      complemento: e.endereco.complemento ?? undefined,
      bairro: e.endereco.bairro,
      municipio: e.endereco.municipio,
      uf: e.endereco.uf,
      cep: e.endereco.cep.replace(/\D/g, ""),
      codigo_municipio: e.endereco.codigoMunicipioIBGE,
      habilita_nfe: true,
    };
    const cred = { token: masterToken, ambiente };
    // tenta criar; se já existe (409/422 com cnpj duplicado), atualiza
    let { status, json } = await focusFetch(cred, `/v2/empresas`, { method: "POST", body });
    if (status === 422 || status === 409) {
      const busca = await focusFetch(cred, `/v2/empresas?cnpj=${body.cnpj}`);
      const existente = Array.isArray(busca.json) ? (busca.json as unknown as FocusJson[])[0] : null;
      if (existente?.id != null) {
        ({ status, json } = await focusFetch(cred, `/v2/empresas/${existente.id}`, { method: "PUT", body }));
        json = { ...existente, ...(json ?? {}) };
      }
    }
    if (status >= 400 || !json) {
      throw new Error(`Falha ao sincronizar empresa no provedor (HTTP ${status}): ${JSON.stringify(json?.erros ?? json?.mensagem ?? "")}`);
    }
    return {
      provedorEmpresaRef: String(json.id ?? body.cnpj),
      tokenHomologacao: (json.token_homologacao as string) ?? null,
      tokenProducao: (json.token_producao as string) ?? null,
    };
  },

  parseWebhook(body) {
    if (!body || typeof body !== "object") return null;
    const b = body as FocusJson;
    const ref = String(b.ref ?? "");
    if (!ref) return null;
    return { ref, resultado: mapStatus(b) };
  },
};

// ── Gestão de empresas (token principal/master, sempre na API de produção) ────
// Doc: POST/PUT/GET /v2/empresas — o certificado A1 vai em
// arquivo_certificado_base64 + senha_certificado; os tokens de emissão da
// empresa voltam em token_producao / token_homologacao.

export type FocusEmpresa = Record<string, unknown> & {
  id?: number; cnpj?: string; nome?: string; token_producao?: string; token_homologacao?: string;
  certificado_valido_ate?: string; certificado_cnpj?: string;
};

async function masterFetch(master: string, path: string, init?: { method?: string; body?: unknown }) {
  return focusFetch({ token: master, ambiente: "PRODUCAO" }, path, init);
}

const erroFocus = (status: number, json: FocusJson | null) => {
  const erros = Array.isArray(json?.erros) ? (json!.erros as FocusJson[]).map((e) => `${e.campo ? `${e.campo}: ` : ""}${e.mensagem}`).join("; ") : "";
  return `Focus NFe (HTTP ${status}): ${erros || String(json?.mensagem ?? "erro desconhecido")}`;
};

export async function focusBuscarEmpresa(master: string, cnpj: string): Promise<FocusEmpresa | null> {
  const { status, json } = await masterFetch(master, `/v2/empresas?cnpj=${cnpj.replace(/\D/g, "")}`);
  if (status === 401) throw new Error("Token principal da Focus inválido.");
  if (status >= 400) throw new Error(erroFocus(status, json));
  const lista = Array.isArray(json) ? (json as unknown as FocusEmpresa[]) : [];
  return lista[0] ?? null;
}

export async function focusObterEmpresa(master: string, id: string | number): Promise<FocusEmpresa> {
  const { status, json } = await masterFetch(master, `/v2/empresas/${id}`);
  if (status >= 400 || !json) throw new Error(erroFocus(status, json));
  return json as FocusEmpresa;
}

/** Cria (id null) ou atualiza a empresa na Focus. */
export async function focusSalvarEmpresa(master: string, id: string | number | null, body: Record<string, unknown>): Promise<FocusEmpresa> {
  const { status, json } = id
    ? await masterFetch(master, `/v2/empresas/${id}`, { method: "PUT", body })
    : await masterFetch(master, `/v2/empresas`, { method: "POST", body });
  if (status >= 400 || !json) throw new Error(erroFocus(status, json));
  return json as FocusEmpresa;
}
