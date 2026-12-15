import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional();
export const botaoSchema = z.object({
  id: z.string().optional(),
  tipo: z.enum(["WHATSAPP", "URL", "INSTAGRAM", "MAPA", "TELEFONE"]),
  rotulo: z.string().trim().min(1).max(60),
  url: z.string().trim().max(500).nullable().optional(),
  mensagem: z.string().trim().max(500).nullable().optional(),
  ativo: z.boolean().optional(),
});
export const canalSchema = z.object({
  id: z.string().optional(),
  codigo: z.string().trim().min(1).max(40),
  nome: z.string().trim().min(1).max(80),
  campanhaId: z.string().nullable().optional(),
  ativo: z.boolean().optional(),
});
export const paginaSchema = z.object({
  empresaId: z.string().optional(), // ignorado: a página é da empresa ativa
  slug: z.string().trim().min(2).max(40),
  titulo: z.string().trim().min(2).max(80),
  descricao: z.string().trim().max(300).nullable().optional(),
  whatsapp: z.string().trim().max(30).nullable().optional(),
  mensagem: z.string().trim().max(500).nullable().optional(),
  cor: hex,
  ativo: z.boolean().optional(),
  botoes: z.array(botaoSchema).max(20).optional(),
  canais: z.array(canalSchema).max(50).optional(),
});
