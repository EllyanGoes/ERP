import { z } from "zod";

export const itemQtd = z.object({ id: z.string().min(1), quantidade: z.number().min(0).max(10_000_000), motivo: z.string().trim().max(120).nullable().optional() });
/** Quem fez e quando: igual no computador e no app. `chave` impede registro em dobro. */
export const origemSchema = z.object({ chave: z.string().uuid(), feitoEm: z.string().datetime().optional(), fotos: z.number().int().min(0).max(50).optional(), app: z.boolean().optional(), observacao: z.string().trim().max(300).nullable().optional() });
export const valor = z.number().min(0).max(99_999_999);
export const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data.");

/** Caminhão da expedição (placa, tipo, capacidade). */
export const caminhaoSchema = z.object({
  placa: z.string().trim().min(5, "Placa inválida.").max(10).transform((s) => s.toUpperCase()),
  tipo: z.string().trim().max(40).nullable().optional(), capacidadeUn: z.number().min(0).max(1e9).nullable().optional(),
  capacidadeKg: z.number().min(0).max(1e7).nullable().optional(), motoristaId: z.string().min(1).nullable().optional(), ativo: z.boolean().optional(),
});
