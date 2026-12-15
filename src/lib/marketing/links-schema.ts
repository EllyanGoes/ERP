import { z } from "zod";

export const TIPOS_CANAL_VALORES = ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "GOOGLE", "SITE", "ANUNCIO", "IMPRESSO", "LOCALIZACAO", "MARKETPLACE", "TELEFONE", "EMAIL", "INDICACAO", "OUTRO"] as const;

export const canalSchema = z.object({
  tipo: z.enum(TIPOS_CANAL_VALORES),
  nome: z.string().trim().min(1).max(80),
  codigo: z.string().trim().max(40).optional(),
  valor: z.string().trim().max(500).nullable().optional(),
  rotulo: z.string().trim().max(60).nullable().optional(),
  naPagina: z.boolean().optional(),
  ordem: z.number().int().min(0).max(999).optional(),
  ativo: z.boolean().optional(),
});

export const paginaSchema = z.object({
  slug: z.string().trim().min(2).max(40),
  titulo: z.string().trim().min(2).max(80),
  descricao: z.string().trim().max(300).nullable().optional(),
  mensagem: z.string().trim().max(500).nullable().optional(),
  dominio: z.string().trim().toLowerCase().max(100).regex(/^([a-z0-9-]+\.)+[a-z]{2,}$/, "Domínio inválido").nullable().optional().or(z.literal("")),
  cor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  ativo: z.boolean().optional(),
});
