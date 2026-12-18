// Endereços de entrega do cliente: o principal (do cadastro) + os extras
// (ClienteEndereco: obras, filiais). Usado no cadastro do ERP e no PDV, onde o
// vendedor escolhe para onde vai o pedido CIF.
import { z } from "zod";
import { prismaSemEscopo as db } from "@/lib/prisma";

export type EnderecoCliente = {
  /** "principal" = o do cadastro do cliente. */
  id: string; principal: boolean; apelido: string | null;
  cep: string | null; logradouro: string | null; numero: string | null; complemento: string | null;
  bairro: string | null; cidade: string | null; estado: string | null; referencia: string | null;
};

const texto = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
export const enderecoSchema = z.object({
  apelido: texto(60),
  cep: texto(9),
  logradouro: z.string().trim().min(1, "Informe a rua.").max(150),
  numero: texto(20),
  complemento: texto(100),
  bairro: texto(100),
  cidade: texto(100),
  estado: texto(2),
  referencia: texto(200),
});
export type EnderecoEntrada = z.infer<typeof enderecoSchema>;

/** Principal primeiro (se tiver rua), depois os extras ativos, do mais novo ao mais antigo. */
export async function listarEnderecosCliente(clienteId: string): Promise<EnderecoCliente[] | null> {
  const c = await db.cliente.findUnique({
    where: { id: clienteId },
    select: {
      cep: true, logradouro: true, numero: true, complemento: true, bairro: true, cidade: true, estado: true,
      enderecos: { where: { ativo: true }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!c) return null;
  const lista: EnderecoCliente[] = [];
  if (c.logradouro?.trim()) {
    lista.push({
      id: "principal", principal: true, apelido: "Endereço do cadastro",
      cep: c.cep, logradouro: c.logradouro, numero: c.numero, complemento: c.complemento,
      bairro: c.bairro, cidade: c.cidade, estado: c.estado, referencia: null,
    });
  }
  for (const e of c.enderecos) {
    lista.push({
      id: e.id, principal: false, apelido: e.apelido,
      cep: e.cep, logradouro: e.logradouro, numero: e.numero, complemento: e.complemento,
      bairro: e.bairro, cidade: e.cidade, estado: e.estado, referencia: e.referencia,
    });
  }
  return lista;
}

const chave = (e: Pick<EnderecoCliente, "logradouro" | "numero" | "cidade">) =>
  [e.logradouro, e.numero, e.cidade].map((x) => (x ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim()).join("|");

/** Cria o endereço; se já existe um igual (rua + número + cidade), devolve o existente. */
export async function criarEnderecoCliente(clienteId: string, e: EnderecoEntrada, criadoPor: string | null): Promise<EnderecoCliente | null> {
  const atuais = await listarEnderecosCliente(clienteId);
  if (!atuais) return null;
  const igual = atuais.find((a) => chave(a) === chave(e));
  if (igual) return igual;
  const n = await db.clienteEndereco.create({ data: { clienteId, ...e, criadoPor } });
  return {
    id: n.id, principal: false, apelido: n.apelido, cep: n.cep, logradouro: n.logradouro, numero: n.numero,
    complemento: n.complemento, bairro: n.bairro, cidade: n.cidade, estado: n.estado, referencia: n.referencia,
  };
}
