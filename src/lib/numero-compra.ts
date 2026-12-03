// ─────────────────────────────────────────────────────────────────────────────
// Número ÚNICO da compra (PC-0430).
//
// SC, CT, PC e DE do mesmo processo carregam o mesmo `numeroCompra`. Ele nasce
// no primeiro documento do processo, sai da sequência "PC" (a mesma do pedido,
// para nunca colidir com números de pedido antigos) e é herdado pelos seguintes.
// O pedido de compras usa o próprio número da compra como `numero`; na divisão
// rara (segundo pedido no mesmo processo) vira PC-0430/2, PC-0430/3…
// ─────────────────────────────────────────────────────────────────────────────
import type { Prisma } from "@prisma/client";
import { generateSimpleDocNumber } from "@/lib/utils";

type Tx = Prisma.TransactionClient;

export async function novoNumeroCompra(tx: Tx, empresaId: string): Promise<string> {
  // SQL direto: o proxy de escopo reescreve a chave da Sequencia para a empresa
  // ATIVA da sessão — compra lançada para outra empresa (ex.: Atlas a partir da
  // Tramontin) consumia a sequência errada (PC-1305/1306 da Atlas, 02/12/2026).
  const [seq] = await tx.$queryRaw<{ ultimo: number }[]>`
    INSERT INTO "Sequencia" ("empresaId", "prefixo", "ultimo") VALUES (${empresaId}, 'PC', 1)
    ON CONFLICT ("empresaId", "prefixo") DO UPDATE SET "ultimo" = "Sequencia"."ultimo" + 1
    RETURNING "ultimo"`;
  return generateSimpleDocNumber("PC", Number(seq.ultimo));
}

/** Número da compra herdado da origem, ou um novo quando o processo começa aqui. */
export async function numeroCompraDaOrigem(
  tx: Tx,
  empresaId: string,
  origem: { necessidadeId?: string | null; cotacaoId?: string | null; pedidoId?: string | null },
): Promise<string> {
  // Leituras em SQL direto pelo mesmo motivo do novoNumeroCompra: com o tx
  // escopado na empresa ativa, a origem de outra empresa não era achada e o
  // processo ganhava número novo em vez de herdar.
  if (origem.pedidoId) {
    const [pc] = await tx.$queryRaw<{ n: string | null }[]>`
      SELECT "numeroCompra" AS n FROM "PedidoCompra" WHERE id = ${origem.pedidoId}`;
    if (pc?.n) return pc.n;
  }
  if (origem.cotacaoId) {
    const [ct] = await tx.$queryRaw<{ n: string | null }[]>`
      SELECT COALESCE(sc."numeroCompra", ct."numeroCompra") AS n
        FROM "CotacaoCompra" ct LEFT JOIN "NecessidadeCompra" sc ON sc.id = ct."necessidadeId"
       WHERE ct.id = ${origem.cotacaoId}`;
    if (ct?.n) return ct.n;
  }
  if (origem.necessidadeId) {
    const [sc] = await tx.$queryRaw<{ n: string | null }[]>`
      SELECT "numeroCompra" AS n FROM "NecessidadeCompra" WHERE id = ${origem.necessidadeId}`;
    if (sc?.n) return sc.n;
  }
  return novoNumeroCompra(tx, empresaId);
}

/** `numero` do pedido: o próprio número da compra, com /2, /3… se já houver pedido nele. */
export async function numeroDoPedido(tx: Tx, empresaId: string, numeroCompra: string): Promise<string> {
  const usados = await tx.$queryRaw<{ numero: string }[]>`
    SELECT numero FROM "PedidoCompra"
     WHERE "empresaId" = ${empresaId} AND (numero = ${numeroCompra} OR numero LIKE ${`${numeroCompra}/%`})`;
  if (usados.length === 0) return numeroCompra;
  const ocupados = new Set(usados.map((u) => u.numero));
  let i = 2;
  while (ocupados.has(`${numeroCompra}/${i}`)) i++;
  return `${numeroCompra}/${i}`;
}

/**
 * Identificador da compra para mensagens e notificações: "PC-0430 —
 * VERGALHÃO…". Usa o número único da compra; sem ele (processo antigo), cai no
 * número do próprio documento. O nome/descrição, quando houver, vem depois.
 */
export function identificadorCompra(
  doc: { numeroCompra?: string | null; numero?: string | null; nome?: string | null } | null | undefined,
): string | null {
  const id = doc?.numeroCompra || doc?.numero || null;
  const nome = doc?.nome?.trim() || null;
  if (id && nome) return `${id} — ${nome}`;
  return id ?? nome;
}

/** Igual a `identificadorCompra`, com o prefixo: "Compra PC-0430 — VERGALHÃO…". */
export function rotuloCompra(
  doc: { numeroCompra?: string | null; numero?: string | null; nome?: string | null } | null | undefined,
  fallback = "Compra",
): string {
  const id = doc?.numeroCompra || doc?.numero || null;
  const ident = identificadorCompra(doc);
  if (!ident) return fallback;
  return id ? `Compra ${ident}` : ident;
}
