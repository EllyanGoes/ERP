// Trava de duplicidade de fornecedor: mesmo CPF/CNPJ (por dígitos, qualquer
// formatação) e nomes parecidos (mesmo critério do "Completar pelas NF-e").
import { prismaSemEscopo as db } from "@/lib/prisma";
import { soDigitos } from "@/lib/cpf-cnpj";
import { nomeEssencial } from "@/lib/fornecedor-nfe";

export async function fornecedorPorDocumento(doc: string, excetoId?: string) {
  const d = soDigitos(doc);
  if (d.length < 11) return null;
  const rows = await db.$queryRaw<{ id: string; razaoSocial: string; ativo: boolean }[]>`
    SELECT id, "razaoSocial", ativo FROM "Fornecedor"
     WHERE regexp_replace(coalesce("cpfCnpj", ''), '\\D', '', 'g') = ${d} AND id <> ${excetoId ?? ""} LIMIT 1`;
  return rows[0] ?? null;
}

export async function fornecedoresParecidos(nome: string, excetoId?: string, limite = 5) {
  const alvo = nomeEssencial(nome);
  if (alvo.length < 3) return [];
  const ta = new Set(alvo.split(" ").filter((t) => t.length > 1));
  const todos = await db.fornecedor.findMany({ where: { ativo: true, NOT: { id: excetoId ?? "" } }, select: { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true } });
  const score = (n: string) => {
    const e = nomeEssencial(n);
    if (!e) return 0;
    if (e === alvo) return 1;
    const tb = new Set(e.split(" ").filter((t) => t.length > 1));
    if (!ta.size || !tb.size) return 0;
    let inter = 0; ta.forEach((t) => { if (tb.has(t)) inter++; });
    return inter / Math.min(ta.size, tb.size);
  };
  return todos.map((f) => ({ ...f, score: Math.max(score(f.razaoSocial), score(f.nomeFantasia ?? "")) }))
    .filter((f) => f.score >= 0.75).sort((a, b) => b.score - a.score).slice(0, limite);
}
