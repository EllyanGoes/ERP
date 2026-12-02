import { z } from "zod";

// Valor diferente do saldo na baixa EM LOTE. Regra (igual à baixa individual):
// a diferença NUNCA é tratada sozinha — o usuário escolhe, título a título:
//   • pago a MENOR → "desconto" (quita; diferença vira desconto obtido/concedido,
//     retida com natureza travada) ou "parcial" (título fica com saldo);
//   • pago a MAIOR → "juros" ou "multa" (quita; diferença vira encargo).
// Sem escolha compatível, o título é pulado com o motivo.

export const TRATAMENTOS_DIFERENCA = ["desconto", "parcial", "juros", "multa"] as const;
export type TratamentoDiferenca = (typeof TRATAMENTOS_DIFERENCA)[number];

export const ajustesLoteSchema = z
  .array(z.object({
    id: z.string().min(1),
    valor: z.number().positive("Valor do título deve ser maior que zero"),
    tratamento: z.enum(TRATAMENTOS_DIFERENCA).optional().nullable(),
  }))
  .max(200)
  .optional();

const r2 = (n: number) => Math.round(n * 100) / 100;

export type AjusteResolvido =
  | { erro: string }
  | { valorLinha: number; valorJuros: number; valorMulta: number; valorDesconto: number };

/** Traduz (saldo, valor informado, tratamento) nos parâmetros do baixarTitulo. */
export function resolverAjusteLote(
  saldo: number,
  ajuste: { valor: number; tratamento?: TratamentoDiferenca | null } | undefined,
  descontoDisponivel: boolean,
): AjusteResolvido {
  const valor = ajuste ? r2(ajuste.valor) : saldo;
  const dif = r2(valor - saldo);
  const base = { valorLinha: valor, valorJuros: 0, valorMulta: 0, valorDesconto: 0 };
  if (Math.abs(dif) <= 0.005) return { ...base, valorLinha: saldo };
  const t = ajuste?.tratamento ?? null;
  if (dif < 0) {
    if (t === "parcial") return base;
    if (t === "desconto") {
      if (!descontoDisponivel) return { erro: "Natureza de desconto não existe nesta empresa — trate como parcial" };
      return { ...base, valorDesconto: -dif };
    }
    return { erro: `Valor R$ ${valor.toFixed(2)} menor que o saldo — escolha desconto ou parcial` };
  }
  if (t === "juros") return { ...base, valorJuros: dif };
  if (t === "multa") return { ...base, valorMulta: dif };
  return { erro: `Valor R$ ${valor.toFixed(2)} maior que o saldo — escolha juros ou multa` };
}
