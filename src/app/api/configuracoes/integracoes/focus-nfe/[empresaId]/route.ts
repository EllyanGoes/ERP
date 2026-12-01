export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Integração fiscal de UMA empresa do grupo (Configurações → Integrações →
// Focus NFe; só administradores). Credenciais saíram do módulo Fiscal: quem
// tem acesso ao Fiscal emite/consulta, mas não vê nem troca tokens.
//   GET  → situação na Focus (cadastro, certificado, recursos ligados) + credenciais mascaradas
//   POST → cadastra/atualiza a empresa na Focus a partir do cadastro do ERP
//          (+ certificado A1 opcional, recursos, série/próximo número) e grava os tokens
//   PUT  → credenciais/ambiente/provedor principal (Focus e Nuvem Fiscal)
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { getFiscalProvider, mascararSecret, somenteDigitos } from "@/lib/fiscal/provider";
import { focusBuscarEmpresa, focusObterEmpresa, focusSalvarEmpresa, type FocusEmpresa } from "@/lib/fiscal/providers/focus-nfe";

const ehMascarado = (v: unknown) => typeof v !== "string" || v.trim() === "" || v.includes("••");

async function masterToken() {
  const c = await db.configuracao.findUnique({ where: { chave: "fiscal_master_token" } });
  return c?.valor || null;
}

function statusCert(validade: Date | null) {
  if (!validade) return "AUSENTE";
  const dias = (validade.getTime() - Date.now()) / 86400000;
  return dias < 0 ? "VENCIDO" : dias < 30 ? "VENCENDO" : "OK";
}

const RECURSOS = ["habilita_nfe", "habilita_nfce", "habilita_nfse", "habilita_manifestacao", "habilita_manifestacao_cte", "habilita_cte", "habilita_mdfe"] as const;

function resumoFocus(e: FocusEmpresa | null) {
  if (!e) return null;
  return {
    id: e.id, nome: e.nome, cnpj: e.cnpj,
    certificadoValidoAte: e.certificado_valido_ate ?? null, certificadoCnpj: e.certificado_cnpj ?? null,
    recursos: Object.fromEntries(RECURSOS.map((k) => [k, Boolean(e[k])])),
    serieNfeProducao: e.serie_nfe_producao ?? null, proximoNumeroNfeProducao: e.proximo_numero_nfe_producao ?? null,
    serieNfeHomologacao: e.serie_nfe_homologacao ?? null, proximoNumeroNfeHomologacao: e.proximo_numero_nfe_homologacao ?? null,
  };
}

/** Grava tokens/ref/certificado vindos da Focus no EmpresaFiscal (cria se faltar). */
async function gravarDaFocus(empresaId: string, f: FocusEmpresa, quem: string) {
  const validade = f.certificado_valido_ate ? new Date(f.certificado_valido_ate) : null;
  const dados = {
    provedorEmpresaRef: f.id != null ? String(f.id) : null,
    ...(f.token_producao ? { tokenProducao: f.token_producao } : {}),
    ...(f.token_homologacao ? { tokenHomologacao: f.token_homologacao } : {}),
    certificadoValidade: validade, certificadoStatus: statusCert(validade), atualizadoPor: quem,
  };
  const ef = await db.empresaFiscal.findUnique({ where: { empresaId }, select: { id: true } });
  return ef
    ? db.empresaFiscal.update({ where: { id: ef.id }, data: dados })
    : db.empresaFiscal.create({ data: { empresaId, provedor: "FOCUS_NFE", ambiente: "HOMOLOGACAO", criadoPor: quem, ...dados } });
}

function credenciais(ef: Awaited<ReturnType<typeof db.empresaFiscal.findUnique>>) {
  return ef ? {
    provedor: ef.provedor, ambiente: ef.ambiente, provedorEmpresaRef: ef.provedorEmpresaRef,
    tokenHomologacao: mascararSecret(ef.tokenHomologacao), tokenProducao: mascararSecret(ef.tokenProducao),
    nuvemClientId: ef.nuvemClientId, nuvemClientSecret: mascararSecret(ef.nuvemClientSecret),
    certificadoValidade: ef.certificadoValidade, certificadoStatus: ef.certificadoStatus, crt: ef.crt,
  } : null;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ empresaId: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const { empresaId } = await params;
  const [empresa, ef, master] = await Promise.all([
    db.empresa.findUnique({ where: { id: empresaId } }),
    db.empresaFiscal.findUnique({ where: { empresaId } }),
    masterToken(),
  ]);
  if (!empresa) return NextResponse.json({ error: "Empresa não encontrada." }, { status: 404 });
  let focus: FocusEmpresa | null = null;
  let erroFocus: string | null = null;
  if (master) {
    try {
      focus = ef?.provedorEmpresaRef ? await focusObterEmpresa(master, ef.provedorEmpresaRef) : await focusBuscarEmpresa(master, somenteDigitos(empresa.cnpj));
      // Mantém tokens/certificado do ERP em dia com a Focus.
      if (focus) await gravarDaFocus(empresaId, focus, auth.session.nome);
    } catch (e) { erroFocus = e instanceof Error ? e.message : String(e); }
  }
  const efAtual = await db.empresaFiscal.findUnique({ where: { empresaId } });
  const faltando = [
    !empresa.logradouro && "logradouro", !empresa.numero && "número", !empresa.bairro && "bairro",
    !empresa.cidade && "cidade", !empresa.estado && "UF", !empresa.cep && "CEP",
  ].filter(Boolean);
  return NextResponse.json({
    empresa: { id: empresa.id, razaoSocial: empresa.razaoSocial, cnpj: empresa.cnpj, ie: empresa.ie, cidade: empresa.cidade, estado: empresa.estado },
    cadastroIncompleto: faltando, masterConfigurado: !!master, focus: resumoFocus(focus), erroFocus, credenciais: credenciais(efAtual),
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ empresaId: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const { empresaId } = await params;
  const b = await req.json().catch(() => ({}));
  if (b.acao === "testar") {
    try {
      const nome = b.provedor === "NUVEM_FISCAL" ? "NUVEM_FISCAL" : "FOCUS_NFE";
      const { provider, credencial } = await getFiscalProvider(empresaId, nome);
      if (provider.testarConexao) return NextResponse.json(await provider.testarConexao(credencial));
      const r = await provider.consultar(credencial, "teste-conexao-erp");
      const ok = r.situacao !== "ERRO" || /não encontrad/i.test(r.mensagem ?? "");
      return NextResponse.json({ ok, detalhe: ok ? `Conexão OK com a Focus NFe (${credencial.ambiente.toLowerCase()}).` : `Falha: ${"mensagem" in r ? r.mensagem : ""}` });
    } catch (e) { return NextResponse.json({ ok: false, detalhe: e instanceof Error ? e.message : String(e) }); }
  }
  const master = await masterToken();
  if (!master) return NextResponse.json({ error: "Cadastre o token principal da Focus primeiro (acima, em Credenciais da conta)." }, { status: 400 });
  const empresa = await db.empresa.findUnique({ where: { id: empresaId } });
  if (!empresa) return NextResponse.json({ error: "Empresa não encontrada." }, { status: 404 });
  const ef = await db.empresaFiscal.findUnique({ where: { empresaId } });
  const cnpj = somenteDigitos(empresa.cnpj);
  if (cnpj.length !== 14) return NextResponse.json({ error: "Empresa sem CNPJ válido no cadastro (Admin → Empresas do Grupo)." }, { status: 400 });

  try {
    const existente = ef?.provedorEmpresaRef ? await focusObterEmpresa(master, ef.provedorEmpresaRef).catch(() => null) : await focusBuscarEmpresa(master, cnpj);
    if (!existente) {
      const faltando = [!empresa.logradouro && "logradouro", !empresa.numero && "número", !empresa.bairro && "bairro", !empresa.cidade && "cidade", !empresa.estado && "UF", !empresa.cep && "CEP"].filter(Boolean);
      if (faltando.length) return NextResponse.json({ error: `Complete o endereço da empresa (Admin → Empresas do Grupo): falta ${faltando.join(", ")}.` }, { status: 400 });
      if (!b.certificadoBase64) return NextResponse.json({ error: "Para cadastrar a empresa na Focus é preciso enviar o certificado A1 (.pfx) e a senha." }, { status: 400 });
    }
    const body: Record<string, unknown> = {
      nome: empresa.razaoSocial, cnpj,
      ...(empresa.nomeFantasia ? { nome_fantasia: empresa.nomeFantasia } : {}),
      ...(empresa.ie ? { inscricao_estadual: somenteDigitos(empresa.ie) } : {}),
      ...(empresa.im ? { inscricao_municipal: somenteDigitos(empresa.im) } : {}),
      regime_tributario: ef?.crt ?? 3,
      ...(empresa.email ? { email: empresa.email } : {}),
      ...(empresa.telefone ? { telefone: somenteDigitos(empresa.telefone) } : {}),
      ...(empresa.logradouro ? { logradouro: empresa.logradouro } : {}),
      ...(empresa.numero ? { numero: empresa.numero } : {}),
      ...(empresa.complemento ? { complemento: empresa.complemento } : {}),
      ...(empresa.bairro ? { bairro: empresa.bairro } : {}),
      ...(empresa.cidade ? { municipio: empresa.cidade } : {}),
      ...(empresa.estado ? { uf: empresa.estado } : {}),
      ...(empresa.cep ? { cep: somenteDigitos(empresa.cep) } : {}),
      enviar_email_destinatario: Boolean(b.enviarEmailDestinatario ?? true),
      discrimina_impostos: true,
    };
    if (b.certificadoBase64) { body.arquivo_certificado_base64 = String(b.certificadoBase64); body.senha_certificado = String(b.senhaCertificado ?? ""); }
    const habilita = (b.habilita ?? {}) as Record<string, boolean>;
    for (const k of RECURSOS) if (typeof habilita[k] === "boolean") body[k] = habilita[k];
    // Sem a data de início a Focus não começa a buscar os documentos recebidos
    // (foi o que travou as NF-e da Tramontin). Só preenche se ainda estiver vazia
    // — a Focus não deixa alterar depois. 01/01/2025: a SEFAZ entrega ~3 meses.
    if (habilita.habilita_manifestacao && !existente?.data_inicio_recebimento_nfe) body.data_inicio_recebimento_nfe = "2025-01-01";
    if (habilita.habilita_manifestacao_cte && !existente?.data_inicio_recebimento_cte) body.data_inicio_recebimento_cte = "2025-01-01";
    // Série e próximo número (continuar a numeração de quem emitia antes).
    for (const amb of ["producao", "homologacao"] as const) {
      const s = b[`serie_${amb}`], n = b[`proximo_numero_${amb}`];
      if (s) body[`serie_nfe_${amb}`] = String(s);
      if (n) body[`proximo_numero_nfe_${amb}`] = String(n);
    }

    const salva = await focusSalvarEmpresa(master, existente?.id ?? null, body);
    const completa = salva.token_producao ? salva : await focusObterEmpresa(master, salva.id!);
    await gravarDaFocus(empresaId, completa, auth.session.nome);

    // Série local espelhando a da Focus (a numeração oficial vive no banco do ERP).
    for (const [amb, AMB] of [["producao", "PRODUCAO"], ["homologacao", "HOMOLOGACAO"]] as const) {
      const s = Number(b[`serie_${amb}`] || 0), n = Number(b[`proximo_numero_${amb}`] || 0);
      if (!s || !n) continue;
      const ja = await db.serieFiscal.findFirst({ where: { empresaId, modelo: "NFE", serie: s, ambiente: AMB } });
      if (ja) await db.serieFiscal.update({ where: { id: ja.id }, data: { proximoNumero: n, ativo: true } });
      else await db.serieFiscal.create({ data: { empresaId, modelo: "NFE", serie: s, ambiente: AMB, proximoNumero: n, ativo: true } });
    }
    return NextResponse.json({ ok: true, criada: !existente, focus: resumoFocus(completa) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ empresaId: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const { empresaId } = await params;
  const b = await req.json().catch(() => ({}));
  const dados = {
    ...(b.ambiente === "PRODUCAO" || b.ambiente === "HOMOLOGACAO" ? { ambiente: b.ambiente } : {}),
    ...(b.provedor === "FOCUS_NFE" || b.provedor === "NUVEM_FISCAL" ? { provedor: b.provedor } : {}),
    ...(b.nuvemClientId !== undefined ? { nuvemClientId: String(b.nuvemClientId ?? "").trim() || null } : {}),
    ...(!ehMascarado(b.nuvemClientSecret) ? { nuvemClientSecret: String(b.nuvemClientSecret).trim() } : {}),
    ...(!ehMascarado(b.tokenHomologacao) ? { tokenHomologacao: String(b.tokenHomologacao).trim() } : {}),
    ...(!ehMascarado(b.tokenProducao) ? { tokenProducao: String(b.tokenProducao).trim() } : {}),
    atualizadoPor: auth.session.nome,
  };
  const ef = await db.empresaFiscal.findUnique({ where: { empresaId }, select: { id: true } });
  const salvo = ef
    ? await db.empresaFiscal.update({ where: { id: ef.id }, data: dados })
    : await db.empresaFiscal.create({ data: { empresaId, criadoPor: auth.session.nome, ...dados } });
  return NextResponse.json({ ok: true, credenciais: credenciais(salvo) });
}
