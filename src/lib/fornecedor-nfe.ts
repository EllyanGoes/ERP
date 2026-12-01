// Cadastro de fornecedores × emitentes das NF-e do arquivo fiscal.
// As notas recebidas (SEFAZ/Focus ou XML importado) trazem CNPJ, IE, endereço
// e telefone oficiais do emitente; aqui:
//  - completamos fornecedores existentes (só campos VAZIOS — nada é sobrescrito);
//  - achamos o CNPJ de fornecedores cadastrados sem documento pelo NOME
//    (exato após normalizar = automático; parecido = sugestão p/ confirmar);
//  - listamos emitentes que ainda não têm cadastro (p/ criar em lote).
import { prismaSemEscopo as db } from "@/lib/prisma";
import { streamBlob } from "@/lib/blob";
import { parseNfeXml } from "@/lib/nfe-xml";
import { garantirContaContabilFornecedor } from "@/lib/conta-contabil";

const digitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");
const RUIDO = new Set(["LTDA", "ME", "EPP", "EIRELI", "SA", "S", "A", "MEI", "CIA", "E", "DE", "DA", "DO", "DOS", "DAS", "EM", "LTD", "FILIAL", "MATRIZ"]);

/** Nome "essencial" p/ comparar: sem acento, pontuação e sufixos societários. */
export function nomeEssencial(s: string | null | undefined): string {
  return (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ")
    .split(" ").filter((t) => t && !RUIDO.has(t)).join(" ");
}
function similaridade(a: string, b: string): number {
  const ta = new Set(a.split(" ").filter((t) => t.length > 1)), tb = new Set(b.split(" ").filter((t) => t.length > 1));
  if (!ta.size || !tb.size) return 0;
  let inter = 0; ta.forEach((t) => { if (tb.has(t)) inter++; });
  return inter / Math.min(ta.size, tb.size); // 1 = todas as palavras do nome menor aparecem no outro
}
export const fmtDoc = (d: string) => d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : d;

type Emitente = { cnpj: string; nome: string; notas: number; valor: number; ultima: Date | null };

async function emitentes(): Promise<Emitente[]> {
  const rows = await db.$queryRaw<{ cnpj: string; nome: string; notas: bigint; valor: unknown; ultima: Date | null }[]>`
    SELECT "emitenteCnpj" AS cnpj, max("emitenteNome") AS nome, count(*) AS notas, coalesce(sum("valorTotal"),0) AS valor, max("dataEmissao") AS ultima
      FROM "DocumentoFiscalRecebido" WHERE "emitenteCnpj" <> '' GROUP BY 1`;
  return rows.map((r) => ({ cnpj: r.cnpj, nome: r.nome, notas: Number(r.notas), valor: Number(r.valor), ultima: r.ultima }));
}

/** Dados oficiais do emitente, lidos do XML mais recente dele. */
export async function dadosOficiais(cnpj: string) {
  const docs = await db.documentoFiscalRecebido.findMany({
    where: { emitenteCnpj: cnpj, xmlUrl: { not: null }, tipoDocumento: { not: "CTE" } }, orderBy: { dataEmissao: "desc" }, take: 3, select: { xmlUrl: true },
  });
  for (const d of docs) {
    const s = await streamBlob(d.xmlUrl!);
    if (!s) continue;
    try {
      const n = parseNfeXml(await new Response(s.stream).text());
      const e = n.emitenteEndereco;
      return {
        razaoSocial: n.emitente.nome, nomeFantasia: n.emitente.fantasia, ie: n.emitente.ie && n.emitente.ie !== "ISENTO" ? n.emitente.ie : null,
        logradouro: e?.logradouro || null, numero: e?.numero || null, bairro: e?.bairro || null, cidade: e?.municipio || null, estado: e?.uf || null,
        cep: e?.cep ? e.cep.replace(/^(\d{5})(\d{3})$/, "$1-$2") : null, telefone: e?.fone || null,
      };
    } catch { /* tenta o próximo */ }
  }
  return null;
}

export type Diagnostico = Awaited<ReturnType<typeof diagnosticarFornecedores>>;

export async function diagnosticarFornecedores() {
  const [forns, ems] = await Promise.all([
    db.fornecedor.findMany({ select: { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true, ie: true, logradouro: true, cidade: true, cep: true, telefone: true, ativo: true } }),
    emitentes(),
  ]);
  const porDoc = new Map(forns.filter((f) => digitos(f.cpfCnpj)).map((f) => [digitos(f.cpfCnpj), f]));
  const emPorCnpj = new Map(ems.map((e) => [e.cnpj, e]));
  const usados = new Set<string>();

  // 1) Com CNPJ e algum campo vazio que a nota preenche.
  const completar = forns.filter((f) => {
    const e = emPorCnpj.get(digitos(f.cpfCnpj));
    if (e) usados.add(e.cnpj);
    return e && (!f.ie || !f.logradouro || !f.cidade || !f.cep || !f.telefone);
  }).map((f) => ({ fornecedorId: f.id, nome: f.nomeFantasia || f.razaoSocial, cnpj: digitos(f.cpfCnpj) }));
  forns.forEach((f) => { if (emPorCnpj.has(digitos(f.cpfCnpj))) usados.add(digitos(f.cpfCnpj)); });

  // 2) Sem CNPJ: casa pelo nome (emitentes ainda não cadastrados).
  const livres = ems.filter((e) => !porDoc.has(e.cnpj)).map((e) => ({ ...e, ess: nomeEssencial(e.nome) }));
  const exatos: { fornecedorId: string; nome: string; cnpj: string; emitente: string; notas: number }[] = [];
  const sugestoes: { fornecedorId: string; nome: string; candidatos: { cnpj: string; nome: string; notas: number; score: number }[] }[] = [];
  for (const f of forns.filter((x) => !digitos(x.cpfCnpj))) {
    const nomes = [nomeEssencial(f.razaoSocial), nomeEssencial(f.nomeFantasia)].filter(Boolean);
    if (!nomes.length) continue;
    const iguais = livres.filter((e) => nomes.includes(e.ess));
    const cnpjsIguais = Array.from(new Set(iguais.map((e) => e.cnpj)));
    if (cnpjsIguais.length === 1) { exatos.push({ fornecedorId: f.id, nome: f.nomeFantasia || f.razaoSocial, cnpj: cnpjsIguais[0], emitente: iguais[0].nome, notas: iguais[0].notas }); usados.add(cnpjsIguais[0]); continue; }
    const cands = (cnpjsIguais.length > 1 ? iguais.map((e) => ({ ...e, score: 1 })) : livres.map((e) => ({ ...e, score: Math.max(...nomes.map((n) => similaridade(n, e.ess))) })).filter((e) => e.score >= 0.6))
      .sort((a, b) => b.score - a.score || b.notas - a.notas).slice(0, 4);
    if (cands.length) sugestoes.push({ fornecedorId: f.id, nome: f.nomeFantasia || f.razaoSocial, candidatos: cands.map((c) => ({ cnpj: c.cnpj, nome: c.nome, notas: c.notas, score: Math.round(c.score * 100) })) });
  }

  // 3) Emitentes sem cadastro (nem por CNPJ, nem casados por nome).
  const semCadastro = livres.filter((e) => !usados.has(e.cnpj)).sort((a, b) => b.valor - a.valor)
    .map((e) => ({ cnpj: e.cnpj, nome: e.nome, notas: e.notas, valor: e.valor, ultima: e.ultima }));

  return {
    totais: { fornecedores: forns.length, semDocumento: forns.filter((f) => !digitos(f.cpfCnpj)).length, completar: completar.length, exatos: exatos.length, sugestoes: sugestoes.length, semCadastro: semCadastro.length },
    completar, exatos, sugestoes, semCadastro,
  };
}

/**
 * Completa um fornecedor com os dados oficiais do CNPJ (só campos vazios;
 * grava o CNPJ se faltava). Liga as notas recebidas desse CNPJ ao fornecedor.
 */
export async function completarFornecedor(fornecedorId: string, cnpj: string, usuario: string): Promise<{ ok: boolean; motivo?: string; campos?: string[] }> {
  const f = await db.fornecedor.findUnique({ where: { id: fornecedorId } });
  if (!f) return { ok: false, motivo: "Fornecedor não encontrado." };
  const atual = digitos(f.cpfCnpj);
  if (atual && atual !== cnpj) return { ok: false, motivo: `Fornecedor já tem outro CNPJ (${fmtDoc(atual)}).` };
  if (!atual) {
    const outro = await db.fornecedor.findFirst({ where: { cpfCnpj: { in: [cnpj, fmtDoc(cnpj)] }, NOT: { id: f.id } }, select: { razaoSocial: true } });
    if (outro) return { ok: false, motivo: `O CNPJ ${fmtDoc(cnpj)} já está no fornecedor "${outro.razaoSocial}" — unifique os dois cadastros.` };
  }
  const of = await dadosOficiais(cnpj);
  const data: Record<string, unknown> = {};
  if (!atual) { data.cpfCnpj = fmtDoc(cnpj); data.tipoPessoa = cnpj.length === 11 ? "FISICA" : "JURIDICA"; }
  if (of) {
    for (const k of ["ie", "logradouro", "numero", "bairro", "cidade", "estado", "cep", "telefone", "nomeFantasia"] as const) {
      if (!f[k] && of[k]) data[k] = of[k];
    }
    if (of.ie && !f.ie) data.indIE = 1;
  }
  const campos = Object.keys(data);
  if (campos.length) await db.fornecedor.update({ where: { id: f.id }, data: { ...data, atualizadoPor: usuario } });
  await db.documentoFiscalRecebido.updateMany({ where: { emitenteCnpj: cnpj, fornecedorId: null }, data: { fornecedorId: f.id } });
  return { ok: true, campos };
}

/** Cria o fornecedor a partir do emitente (dados do XML) + conta contábil. */
export async function criarFornecedorDoEmitente(cnpj: string, usuario: string): Promise<{ ok: boolean; id?: string; motivo?: string }> {
  const ja = await db.fornecedor.findFirst({ where: { cpfCnpj: { in: [cnpj, fmtDoc(cnpj)] } }, select: { id: true } });
  if (ja) return { ok: false, motivo: "Já cadastrado." };
  const of = await dadosOficiais(cnpj);
  const nome = of?.razaoSocial ?? (await db.documentoFiscalRecebido.findFirst({ where: { emitenteCnpj: cnpj }, select: { emitenteNome: true } }))?.emitenteNome ?? fmtDoc(cnpj);
  const f = await db.fornecedor.create({
    data: {
      razaoSocial: nome, nomeFantasia: of?.nomeFantasia ?? null, cpfCnpj: fmtDoc(cnpj), tipoPessoa: cnpj.length === 11 ? "FISICA" : "JURIDICA",
      ie: of?.ie ?? null, indIE: of?.ie ? 1 : 9, logradouro: of?.logradouro ?? null, numero: of?.numero ?? null, bairro: of?.bairro ?? null,
      cidade: of?.cidade ?? null, estado: of?.estado ?? null, cep: of?.cep ?? null, telefone: of?.telefone ?? null,
      observacoes: "Cadastrado a partir das NF-e recebidas (arquivo fiscal).", criadoPor: usuario,
    },
  });
  await garantirContaContabilFornecedor(f.id).catch(() => null);
  await db.documentoFiscalRecebido.updateMany({ where: { emitenteCnpj: cnpj, fornecedorId: null }, data: { fornecedorId: f.id } });
  return { ok: true, id: f.id };
}
