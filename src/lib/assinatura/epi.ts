// Assinatura eletrônica do recebimento de EPI (substitui o papel da cautela /
// da linha da ficha de histórico). Cobre o LOTE entregue de uma vez: as linhas
// escolhidas, todas do mesmo colaborador e ainda sem assinatura.
import type { Prisma } from "@prisma/client";
import { prismaSemEscopo } from "@/lib/prisma";
import { uploadBlob } from "@/lib/blob";
import { criarAnexoSst } from "@/lib/sst-anexo";
import { textoAceite } from "./aceite";
import { jsonCanonico, normalizarNumeros, sha256, novoCodigoVerificacao, registrarEvento, mascararCelular, fmtDataHora, novoTokenLink, hashToken, cpfConfere, celularBr, LINK_VALIDADE_H, MAX_TENTATIVAS_IDENTIDADE, JANELA_CONCLUSAO_MIN } from "./core";
import { gerarPdfAssinado, type Bloco } from "./pdf";
import { certificadoParaSelar } from "./certificado";

const fmtCnpj = (v: string) => { const d = v.replace(/\D/g, ""); return d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : v; };
const fmtCpf = (v: string | null) => { const d = (v ?? "").replace(/\D/g, ""); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : (v ?? "—"); };
const fmtData = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
const TIPO_TXT: Record<string, string> = { ENTREGA: "", TROCA: " (TROCA)", DEVOLUCAO: " (DEVOLUÇÃO)" };

export type ConteudoEpi = {
  tipo: "EPI_ENTREGA";
  empresa: { id: string; razaoSocial: string; cnpj: string; endereco: string };
  ficha: { id: string; numero: number; historico: boolean } | null;
  colaborador: { id: string; nome: string; cpf: string | null; matricula: string | null; cargo: string; setor: string; admissao: string | null };
  itens: { id: string; data: string; tipo: string; quantidade: number; epi: string; ca: string | null; tamanho: string | null; motivo: string | null; vencimentoUso: string | null }[];
  declaracao: string[];
  geradoEm: string;
};

export function textoDeclaracao(c: Pick<ConteudoEpi, "empresa" | "colaborador" | "itens">): string[] {
  const n = c.itens.length;
  return [
    `Eu, ${c.colaborador.nome.toUpperCase()}, declaro para todos os efeitos previstos na legislação, haver recebido gratuitamente, conforme descrito na C.L.T. nos artigos 166, 167 e demais artigos adstritos à matéria, na NR-06 e nos itens 1.4.2 e 1.5.5.1.2 da NR-01 — Disposições Gerais e Gerenciamento de Riscos Ocupacionais, após treinamento e orientação do uso adequado, aplicação, guarda, conservação, substituição e requisitos de higiene, ministrados pelo Serviço Especializado em Segurança e Medicina do Trabalho da empresa ${c.empresa.razaoSocial.toUpperCase()}${c.empresa.endereco ? `, situada em ${c.empresa.endereco}` : ""}, o(s) ${n} item(ns) de equipamento de proteção individual relacionado(s) na tabela abaixo — todos cobertos por esta assinatura eletrônica —, os quais obrigo-me a usá-lo(s) sistematicamente em meu trabalho, mediante ainda os termos seguintes:`,
    "a) O EPI será usado unicamente para a finalidade a que se destina, e qualquer alteração que o torne parcial ou totalmente danificado será por mim comunicada à empresa;",
    "b) Declaro que me responsabilizo pela guarda e conservação dos EPIs que me foram confiados e que, na impossibilidade de seu uso, deverei comunicar à chefia imediatamente, para as providências que se fizerem necessárias, e os devolverei após o vencimento da duração estipulada;",
    "c) Estou ciente e de pleno acordo que a falta de uso, por mim, dos EPIs fornecidos pela empresa constitui ato faltoso, sujeito às sanções disciplinares previstas na legislação pertinente, no Regulamento Interno e nas Normas de Segurança da empresa;",
    "d) Reconheço expressamente que a sua não utilização configura falta grave capitulada na letra \"h\" do artigo 482 da C.L.T., como ato de indisciplina ou de insubordinação, ensejadora da rescisão do meu contrato de trabalho por justa causa;",
    "e) Autorizo expressamente a empresa a proceder descontos nos meus salários, vencimentos, gratificações e indenizações dos valores dos EPIs que porventura por mim forem: danificados propositadamente; extraviados; não devolvidos à empresa para substituição;",
    "f) Tomei ciência e estou de acordo com os termos da declaração acima, assinando-a eletronicamente de livre e espontânea vontade, após sua leitura nesta data.",
  ];
}

/**
 * Abre a assinatura (PENDENTE) das linhas escolhidas. canal LINK: gera o token
 * do link (vale LINK_VALIDADE_H) p/ o celular informado. Cancela só pendente que
 * cubra alguma das MESMAS linhas (link de outra entrega continua valendo).
 */
export async function criarAssinaturaEpi(p: { empresaId: string; entregaIds: string[]; operadorId: string; operadorNome: string; ip: string | null; canal?: "PRESENCIAL" | "LINK"; telefone?: string | null; salvarTelefone?: boolean }) {
  const canal = p.canal === "LINK" ? "LINK" : "PRESENCIAL";
  const tel = canal === "LINK" ? celularBr(p.telefone) : null;
  if (canal === "LINK" && !tel) throw new Error("Informe o celular do colaborador com DDD (11 dígitos).");
  const ids = Array.from(new Set(p.entregaIds.filter(Boolean)));
  if (!ids.length) throw new Error("Nenhuma entrega escolhida.");
  const ents = await prismaSemEscopo.sstEpiEntrega.findMany({
    where: { id: { in: ids }, empresaId: p.empresaId },
    orderBy: [{ data: "asc" }, { createdAt: "asc" }],
    include: { epi: { select: { nome: true, ca: true } }, ficha: { select: { id: true, numero: true, historico: true, documentoId: true } } },
  });
  if (ents.length !== ids.length) throw new Error("Entrega não encontrada.");
  const colaboradorId = ents[0].colaboradorId;
  if (ents.some((e) => e.colaboradorId !== colaboradorId)) throw new Error("As entregas são de colaboradores diferentes.");
  if (ents.some((e) => e.assinaturaId || e.documentoId)) throw new Error("Há entrega que já tem termo assinado.");
  const fichaIds = Array.from(new Set(ents.map((e) => e.fichaId ?? "")));
  if (fichaIds.length > 1) throw new Error("As entregas são de fichas diferentes.");

  const [colab, emp] = await Promise.all([
    prismaSemEscopo.colaborador.findUnique({ where: { id: colaboradorId }, select: { id: true, nome: true, cpf: true, matricula: true, cargo: true, dataAdmissao: true, telefone: true, setor: { select: { nome: true } }, sstFuncoes: { where: { fim: null }, take: 1, select: { funcao: { select: { nome: true } } } } } }),
    prismaSemEscopo.empresa.findUnique({ where: { id: p.empresaId }, select: { id: true, razaoSocial: true, cnpj: true, logradouro: true, numero: true, bairro: true, cidade: true, estado: true } }),
  ]);
  if (!colab || !emp) throw new Error("Colaborador/empresa não encontrados.");
  if (!colab.cpf) throw new Error("Cadastre o CPF do colaborador antes de assinar.");
  const endereco = [[emp.logradouro, emp.numero].filter(Boolean).join(", "), emp.bairro, [emp.cidade, emp.estado].filter(Boolean).join("/")].filter(Boolean).join(" · ");
  const f = ents[0].ficha;
  const base = {
    empresa: { id: emp.id, razaoSocial: emp.razaoSocial, cnpj: emp.cnpj, endereco },
    colaborador: {
      id: colab.id, nome: colab.nome, cpf: colab.cpf, matricula: colab.matricula,
      cargo: colab.sstFuncoes[0]?.funcao.nome.split(" — ")[0] ?? colab.cargo ?? "—", setor: colab.setor?.nome ?? "—",
      admissao: colab.dataAdmissao?.toISOString() ?? null,
    },
    itens: ents.map((e) => ({
      id: e.id, data: e.data.toISOString(), tipo: e.tipo, quantidade: e.quantidade, epi: e.epi.nome,
      ca: e.ca || e.epi.ca || null, tamanho: e.tamanho, motivo: e.motivo, vencimentoUso: e.vencimentoUso?.toISOString() ?? null,
    })),
  };
  const conteudo: ConteudoEpi = {
    tipo: "EPI_ENTREGA", ...base, ficha: f ? { id: f.id, numero: f.numero, historico: f.historico } : null,
    declaracao: textoDeclaracao(base), geradoEm: new Date().toISOString(),
  };
  const conteudoHash = sha256(jsonCanonico(normalizarNumeros(conteudo)));
  const numero = f ? String(f.numero).padStart(4, "0") : null;
  const titulo = `${f?.historico ? "Recebimento de EPI" : "Termo de EPI"}${numero ? ` — ficha nº ${numero}` : ""} — ${colab.nome}`;

  const token = canal === "LINK" ? novoTokenLink() : null;
  return prismaSemEscopo.$transaction(async (tx) => {
    const pendentes = await tx.assinaturaEletronica.findMany({ where: { colaboradorId, documentoTipo: "EPI_ENTREGA", status: "PENDENTE" }, select: { id: true, conteudo: true } });
    const antigas = pendentes.filter((x) => ((x.conteudo as unknown as ConteudoEpi).itens ?? []).some((i) => ids.includes(i.id)));
    for (const a of antigas) {
      await tx.assinaturaEletronica.update({ where: { id: a.id }, data: { status: "CANCELADA", canceladoEm: new Date(), canceladoMotivo: "Substituída por nova assinatura" } });
      await registrarEvento(tx, a.id, "CANCELADA", { motivo: "Substituída por nova assinatura", por: p.operadorNome }, p.ip);
    }
    const a = await tx.assinaturaEletronica.create({
      data: {
        empresaId: p.empresaId, codigo: novoCodigoVerificacao(), documentoTipo: "EPI_ENTREGA", referenciaId: f?.id ?? null, titulo,
        colaboradorId, signatarioNome: colab.nome, signatarioCpf: colab.cpf, conteudo: normalizarNumeros(conteudo) as unknown as Prisma.InputJsonValue, conteudoHash,
        operadorId: p.operadorId, operadorNome: p.operadorNome,
        canal, telefone: tel, linkTokenHash: token ? hashToken(token) : null, linkExpiraEm: token ? new Date(Date.now() + LINK_VALIDADE_H * 3_600_000) : null,
      },
      select: { id: true, codigo: true, linkExpiraEm: true },
    });
    await registrarEvento(tx, a.id, "CRIADA", { titulo, itens: ids.length, operador: p.operadorNome, canal }, p.ip);
    if (token) {
      await registrarEvento(tx, a.id, "LINK_GERADO", { celular: mascararCelular(tel), validoAte: a.linkExpiraEm?.toISOString() ?? null, por: p.operadorNome }, p.ip);
      // Celular só vai p/ o cadastro quando o técnico confirma (fica na trilha).
      if (p.salvarTelefone && celularBr(colab.telefone) !== tel) {
        await tx.colaborador.update({ where: { id: colaboradorId }, data: { telefone: tel!.slice(2) } });
        await registrarEvento(tx, a.id, "TELEFONE_CADASTRADO", { anterior: colab.telefone ? mascararCelular(celularBr(colab.telefone)) : null, novo: mascararCelular(tel), por: p.operadorNome }, p.ip);
      }
    }
    return { ...a, titulo, conteudo, telefoneCadastro: colab.telefone, token, nomeEmpresa: emp.razaoSocial };
  });
}

/** Confere o CPF digitado pelo signatário (5 tentativas). Devolve a mensagem de erro ou null. */
export async function identificarSignatario(assinaturaId: string, cpf: string, ip: string | null): Promise<string | null> {
  const a = await prismaSemEscopo.assinaturaEletronica.findUnique({ where: { id: assinaturaId }, select: { id: true, status: true, signatarioCpf: true, otpTentativas: true } });
  if (!a || a.status !== "PENDENTE") return "Esta assinatura não está mais disponível.";
  if (a.otpTentativas >= MAX_TENTATIVAS_IDENTIDADE) return "Muitas tentativas erradas. Peça um novo link a quem fez a entrega.";
  if (!cpfConfere(cpf, a.signatarioCpf)) {
    await prismaSemEscopo.$transaction(async (tx) => {
      await tx.assinaturaEletronica.update({ where: { id: a.id }, data: { otpTentativas: { increment: 1 } } });
      await registrarEvento(tx, a.id, "IDENTIDADE_ERRADA", { tentativa: a.otpTentativas + 1 }, ip);
    });
    const resta = MAX_TENTATIVAS_IDENTIDADE - a.otpTentativas - 1;
    return resta > 0 ? `CPF não confere. ${resta} tentativa(s) restante(s).` : "CPF não confere. Peça um novo link a quem fez a entrega.";
  }
  await prismaSemEscopo.$transaction(async (tx) => {
    await tx.assinaturaEletronica.update({ where: { id: a.id }, data: { identificadoEm: new Date() } });
    await registrarEvento(tx, a.id, "IDENTIDADE_CONFIRMADA", { metodo: "CPF" }, ip);
  });
  return null;
}

/** Link público → assinatura (null se não existe, expirou ou já não está pendente). */
export async function assinaturaPorToken(token: string) {
  if (!token || token.length < 30) return null;
  return prismaSemEscopo.assinaturaEletronica.findUnique({ where: { linkTokenHash: hashToken(token) } });
}

/** aparelho: onde a assinatura foi feita — PROPRIO (celular do colaborador) ou
 *  EMPRESA (aparelho da empresa, com o responsável). No link, o próprio signatário responde. */
export type EvidenciasCliente = { aparelho?: "PROPRIO" | "EMPRESA"; userAgent?: string; tela?: string; fuso?: string; idioma?: string; geo?: { lat: number; lng: number; precisao: number } | null; geoNegada?: boolean };

/**
 * Conclui: grava selfie/traço, monta o PDF com o protocolo, sela com o A1 da
 * empresa, arquiva no GED e liga as entregas. Exige o código já validado.
 */
export async function concluirAssinaturaEpi(p: {
  assinaturaId: string; selfie: Buffer; tracoPng: Buffer; traco: unknown; evidencias: EvidenciasCliente; ip: string | null; baseUrl: string; usuarioNome: string;
}) {
  const a = await prismaSemEscopo.assinaturaEletronica.findUnique({ where: { id: p.assinaturaId } });
  if (!a || a.status !== "PENDENTE") throw new Error("Esta assinatura não está mais pendente.");
  if (!a.identificadoEm) throw new Error("Confirme o CPF primeiro.");
  if (Date.now() - a.identificadoEm.getTime() > JANELA_CONCLUSAO_MIN * 60_000) throw new Error("O CPF foi confirmado há muito tempo. Confirme de novo.");
  if (a.canal === "LINK" && (!a.linkExpiraEm || a.linkExpiraEm.getTime() < Date.now())) throw new Error("O link expirou. Peça um novo a quem fez a entrega.");
  const conteudo = a.conteudo as unknown as ConteudoEpi;
  // As linhas ainda existem e ninguém assinou por outro caminho (papel/tela).
  const ainda = await prismaSemEscopo.sstEpiEntrega.findMany({ where: { id: { in: conteudo.itens.map((i) => i.id) } }, select: { assinaturaId: true, documentoId: true } });
  if (ainda.length !== conteudo.itens.length) throw new Error("Esta entrega foi alterada ou excluída. Peça um novo link.");
  if (ainda.some((e) => e.assinaturaId || e.documentoId)) throw new Error("Esta entrega já foi assinada.");
  const agora = new Date();
  const selfieHash = sha256(p.selfie), tracoHash = sha256(p.tracoPng);
  const [selfie, traco] = await Promise.all([
    uploadBlob(`assinaturas/${a.empresaId}/${a.id}/selfie.jpg`, p.selfie, "image/jpeg"),
    uploadBlob(`assinaturas/${a.empresaId}/${a.id}/traco.png`, p.tracoPng, "image/png"),
  ]);
  const evid = { ...p.evidencias, ip: p.ip };
  await prismaSemEscopo.$transaction(async (tx) => {
    await tx.assinaturaEletronica.update({
      where: { id: a.id },
      data: { selfieUrl: selfie.url, selfieHash, tracoUrl: traco.url, tracoHash, traco: p.traco as Prisma.InputJsonValue, evidencias: evid as Prisma.InputJsonValue, assinadoEm: agora },
    });
    await registrarEvento(tx, a.id, "ASSINADA", { selfieHash, tracoHash, aceite: textoAceite(conteudo.itens.length), aparelho: aparelhoDe(a.canal, p.evidencias), geo: p.evidencias.geo ?? null, userAgent: p.evidencias.userAgent ?? null }, p.ip);
  });
  const eventos = await prismaSemEscopo.assinaturaEvento.findMany({ where: { assinaturaId: a.id }, orderBy: { seq: "asc" } });

  // ── PDF ──
  const c = conteudo;
  const urlVerif = `${p.baseUrl.replace(/\/$/, "")}/externo/assinatura/${a.codigo}`;
  const numero = c.ficha ? String(c.ficha.numero).padStart(4, "0") : "—";
  const documento: Bloco[] = [
    { t: "titulo", texto: "Declaração de Recebimento de Equipamento de Proteção Individual e Responsabilidade de Uso e Guarda" },
    { t: "par", texto: `${c.empresa.razaoSocial.toUpperCase()} · CNPJ ${fmtCnpj(c.empresa.cnpj)}${c.empresa.endereco ? ` · ${c.empresa.endereco}` : ""}`, tamanho: 9, negrito: true },
    { t: "par", texto: `${c.ficha?.historico ? "Ficha de histórico" : "Cautela"} nº ${numero} · documento assinado eletronicamente`, tamanho: 8.5, cor: "cinza" },
    { t: "secao", texto: "Informações do funcionário" },
    { t: "campos", pares: [["Funcionário", c.colaborador.nome.toUpperCase()], ["Setor", c.colaborador.setor.toUpperCase()], ["CPF", fmtCpf(c.colaborador.cpf)], ["Matrícula", c.colaborador.matricula ?? "—"], ["Cargo", c.colaborador.cargo.toUpperCase()], ["Admissão", fmtData(c.colaborador.admissao)]] },
    { t: "secao", texto: "Declaração" },
    ...c.declaracao.map((d): Bloco => ({ t: "par", texto: d, tamanho: 8.8 })),
    { t: "secao", texto: "EPIs recebidos" },
    {
      t: "tabela",
      colunas: [{ titulo: "Data", largura: 13, alinhar: "c" }, { titulo: "Qtd.", largura: 6, alinhar: "c" }, { titulo: "EPI", largura: 50 }, { titulo: "CA", largura: 10, alinhar: "c" }, { titulo: "Tam./cor", largura: 11, alinhar: "c" }, { titulo: "Troca prevista", largura: 13, alinhar: "c" }],
      linhas: c.itens.map((i) => [fmtData(i.data), String(i.quantidade), `${i.epi.toUpperCase()}${TIPO_TXT[i.tipo] ?? ""}${i.motivo ? ` — ${i.motivo}` : ""}`, i.ca ?? "—", i.tamanho ?? "—", fmtData(i.vencimentoUso)]),
    },
    { t: "par", texto: `Fim da relação — ${c.itens.length} item(ns), todos cobertos pela assinatura abaixo.`, tamanho: 8, cor: "cinza" },
    { t: "espaco", altura: 8 },
    { t: "assinatura", tracoPng: p.tracoPng, linhas: [c.colaborador.nome.toUpperCase(), `CPF ${fmtCpf(c.colaborador.cpf)}`, `Assinado eletronicamente em ${fmtDataHora(agora)} (Brasília)`, `Código de verificação ${a.codigo}`] },
  ];
  const ev = evid;
  const geo = ev.geo ? `${ev.geo.lat.toFixed(6)}, ${ev.geo.lng.toFixed(6)} (precisão ~${Math.round(ev.geo.precisao)} m)` : ev.geoNegada ? "não autorizada pelo aparelho" : "indisponível";
  const ev1 = (t: string) => eventos.find((e) => e.tipo === t);
  const linkGerado = ev1("LINK_GERADO"), linkAberto = ev1("LINK_ABERTO"), idOk = [...eventos].reverse().find((e) => e.tipo === "IDENTIDADE_CONFIRMADA");
  const porLink = a.canal === "LINK";
  const empresaAparelho = aparelhoDe(a.canal, ev) === "EMPRESA";
  const op = a.operadorNome ?? "responsável pela entrega";
  const comoFoi = !porLink
    ? `o documento foi assinado presencialmente em aparelho da empresa, conduzido por ${op}`
    : empresaAparelho
      ? `o link de assinatura foi gerado por ${op} e o documento foi assinado presencialmente em aparelho da empresa, com o responsável pela entrega (declarado na assinatura)`
      : "o documento foi enviado por link ao celular do signatário (WhatsApp) e assinado no próprio aparelho dele (declarado na assinatura)";
  const forma = !porLink ? "presencial — aparelho da empresa" : empresaAparelho ? "link aberto em aparelho da empresa (presencial)" : "link no celular do próprio colaborador";
  const EV_TXT: Record<string, string> = {
    CRIADA: "Documento gerado para assinatura", LINK_GERADO: "Link de assinatura gerado para o celular do colaborador", LINK_ABERTO: "Link aberto",
    IDENTIDADE_ERRADA: "CPF informado não confere", IDENTIDADE_CONFIRMADA: "Identidade confirmada (CPF)", TELEFONE_CADASTRADO: "Celular cadastrado/alterado",
    ASSINADA: "Selfie e assinatura registradas", CANCELADA: "Cancelada",
  };
  const protocolo: Bloco[] = [
    { t: "titulo", texto: "Protocolo de assinatura eletrônica" },
    { t: "par", texto: `Assinatura eletrônica avançada (Lei nº 14.063/2020, art. 4º, II, e MP nº 2.200-2/2001, art. 10, § 2º): ${comoFoi}, com identidade confirmada pelo CPF, selfie, assinatura manuscrita digital, data/hora do servidor, IP, aparelho e localização. Qualquer alteração deste arquivo é detectável pelo hash abaixo e pelo selo digital.`, tamanho: 8.5, cor: "cinza" },
    { t: "par", texto: `Aceite marcado pelo signatário: “${textoAceite(c.itens.length)}”`, tamanho: 8.5 },
    { t: "secao", texto: "Documento" },
    { t: "campos", colunas: 1, pares: [["Título", a.titulo], ["Código de verificação", a.codigo], ["Verificar em", urlVerif], ["SHA-256 do conteúdo assinado", a.conteudoHash]] },
    { t: "secao", texto: "Signatário" },
    { t: "campos", pares: [["Nome", c.colaborador.nome], ["CPF", fmtCpf(c.colaborador.cpf)], ["Forma", forma], ["Celular do link", porLink ? mascararCelular(a.telefone) : "—"], ["Link enviado", linkGerado ? fmtDataHora(linkGerado.criadoEm) : "—"], ["Link aberto", linkAberto ? fmtDataHora(linkAberto.criadoEm) : "—"], ["Identidade", idOk ? `CPF confirmado em ${fmtDataHora(idOk.criadoEm)}` : "—"], ["Assinado em", `${fmtDataHora(agora)} (Brasília) · ${agora.toISOString()} UTC`]] },
    { t: "imagens", itens: [{ rotulo: "Selfie no momento da assinatura", jpg: p.selfie }, { rotulo: "Assinatura manuscrita (traço)", png: p.tracoPng }] },
    { t: "campos", colunas: 1, pares: [["SHA-256 da selfie", selfieHash], ["SHA-256 do traço", tracoHash]] },
    { t: "secao", texto: "Ambiente" },
    { t: "campos", colunas: 1, pares: [["IP", ev.ip ?? "—"], ["Aparelho/navegador", ev.userAgent ?? "—"], ["Localização", geo], ["Tela · fuso · idioma", [ev.tela, ev.fuso, ev.idioma].filter(Boolean).join(" · ") || "—"], [porLink ? "Enviado por (usuário do ERP)" : "Operador (usuário do ERP que conduziu)", a.operadorNome ?? "—"]] },
    { t: "secao", texto: "Trilha de auditoria (encadeada por hash)" },
    {
      t: "tabela", tamanho: 7.5,
      colunas: [{ titulo: "#", largura: 4, alinhar: "c" }, { titulo: "Data/hora (Brasília)", largura: 18, alinhar: "c" }, { titulo: "Evento", largura: 36 }, { titulo: "IP", largura: 14, alinhar: "c" }, { titulo: "Hash", largura: 28 }],
      linhas: eventos.map((e) => [String(e.seq), fmtDataHora(e.criadoEm), EV_TXT[e.tipo] ?? e.tipo, e.ip ?? "—", e.hash]),
    },
  ];
  const cert = await certificadoParaSelar(a.empresaId);
  protocolo.push({ t: "par", tamanho: 8, cor: "cinza", texto: cert
    ? `Este PDF foi selado digitalmente com o certificado ICP-Brasil de ${cert.titular}. A validade do selo pode ser conferida no leitor de PDF ou em validar.iti.gov.br; a integridade do arquivo, pelo código de verificação.`
    : "Este PDF não tem selo ICP-Brasil (certificado da empresa não configurado); a integridade é comprovada pelo hash do arquivo registrado no servidor e conferível pelo código de verificação." });

  const { bytes, selado } = await gerarPdfAssinado({
    titulo: a.titulo, documento, protocolo, cert,
    rodape: `Documento assinado eletronicamente · código ${a.codigo} · verifique em ${urlVerif}`,
    motivo: `Recebimento de EPI — ${c.colaborador.nome}`, local: c.empresa.endereco || c.empresa.razaoSocial,
  });
  const pdfHash = sha256(bytes);
  const pdf = await uploadBlob(`assinaturas/${a.empresaId}/${a.id}/documento.pdf`, bytes, "application/pdf");

  // GED (SST — Termo de EPI), como o papel escaneado.
  const file = new File([new Uint8Array(bytes)], `${a.titulo}.pdf`, { type: "application/pdf" });
  const ged = await criarAnexoSst({ file, tipo: "termo-epi", titulo: `${a.titulo} (assinado eletronicamente)`, empresaId: a.empresaId, usuarioNome: p.usuarioNome, colaboradorId: c.colaborador.id });
  const documentoId = "documentoId" in ged ? ged.documentoId : null;

  await prismaSemEscopo.$transaction(async (tx) => {
    await tx.assinaturaEletronica.update({ where: { id: a.id }, data: { status: "ASSINADA", pdfUrl: pdf.url, pdfHash, seloTitular: selado ? cert!.titular : null, documentoId } });
    await registrarEvento(tx, a.id, "DOCUMENTO_GERADO", { pdfHash, selado, seloTitular: selado ? cert!.titular : null, documentoId }, null);
    const ids = c.itens.map((i) => i.id);
    await tx.sstEpiEntrega.updateMany({ where: { id: { in: ids } }, data: { assinaturaId: a.id, ...(documentoId ? { documentoId } : {}) } });
    // Cautela avulsa: o termo assinado é o da ficha inteira.
    if (c.ficha && !c.ficha.historico && documentoId) {
      const total = await tx.sstEpiEntrega.count({ where: { fichaId: c.ficha.id } });
      if (total === ids.length) await tx.sstEpiFicha.update({ where: { id: c.ficha.id }, data: { documentoId, assinadaEm: agora, atualizadoPor: p.usuarioNome } });
    }
  });
  return { codigo: a.codigo, pdfUrl: pdf.url, pdfHash, selado, documentoId, urlVerificacao: urlVerif };
}

/** Onde foi assinado: presencial é sempre aparelho da empresa; no link vale o que
 *  o signatário respondeu (sem resposta = registros antigos, tratados como próprio). */
export function aparelhoDe(canal: string, ev: { aparelho?: string } | null | undefined): "PROPRIO" | "EMPRESA" {
  if (canal !== "LINK") return "EMPRESA";
  return ev?.aparelho === "EMPRESA" ? "EMPRESA" : "PROPRIO";
}
