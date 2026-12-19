export const dynamic = "force-dynamic";
// PDV › Configuração › Acesso aos apps: quem entra no app do estoquista e do
// motorista, com CPF e senha. Cria o usuário, dá só a permissão do app e liga o
// motorista ao cadastro dele. Criar usuário é do administrador, como em Usuários.
import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { hashPassword } from "@/lib/auth";
import { cpfValido, soDigitos } from "@/lib/cpf-cnpj";
import { corpo, ErroPdv, rotaPdv, type Acesso } from "@/lib/pdv/acesso";
import { prismaSemEscopo as db } from "@/lib/prisma";

const CHAVES = { ESTOQUISTA: "pdv.estoquista.inserir", MOTORISTA: "pdv.motorista.inserir" } as const;
const soAdmin = (a: Acesso) => { if (a.session.perfil !== "ADMIN") throw new ErroPdv("Só o administrador do ERP dá acesso aos apps.", 403); };

export async function GET() {
  return rotaPdv(["gerente", "expedicao"], async (a) => {
    const [us, mots] = await Promise.all([
      db.usuario.findMany({ where: { permissoes: { some: { modulo: { in: Object.values(CHAVES) } } }, empresas: { some: { empresaId: a.empresaId } } }, orderBy: { nome: "asc" }, select: { id: true, nome: true, cpf: true, ativo: true, permissoes: { select: { modulo: true } }, motorista: { select: { id: true, nome: true } } } }),
      db.motorista.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, cpf: true, usuarioId: true } }),
    ]);
    return {
      podeEditar: a.session.perfil === "ADMIN",
      pessoas: us.map((u) => ({ id: u.id, nome: u.nome, cpf: u.cpf ? `***.***.${u.cpf.slice(6, 9)}-${u.cpf.slice(9)}` : null, ativo: u.ativo, estoquista: u.permissoes.some((p) => p.modulo === CHAVES.ESTOQUISTA), motorista: u.motorista })),
      motoristas: mots.map((m) => ({ id: m.id, nome: m.nome, cpf: m.cpf, livre: !m.usuarioId })),
    };
  });
}

const schema = z.object({
  id: z.string().min(1).nullable().optional(), nome: z.string().trim().min(3, "Informe o nome.").max(120).optional(), cpf: z.string().optional(),
  senha: z.string().min(6, "A senha precisa de ao menos 6 caracteres.").max(100).nullable().optional(),
  estoquista: z.boolean().optional(), motoristaId: z.string().min(1).nullable().optional(), ativo: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  return rotaPdv(["gerente"], async (a) => {
    soAdmin(a);
    const d = await corpo(req, schema);
    const cpf = d.cpf ? soDigitos(d.cpf) : null;
    if (cpf && !cpfValido(cpf)) throw new ErroPdv("CPF inválido.");
    if (!d.id && (!d.nome || !cpf || !d.senha)) throw new ErroPdv("Preencha nome, CPF e senha.", 400);
    if (!d.id && !d.estoquista && !d.motoristaId) throw new ErroPdv("Escolha estoquista, motorista ou os dois.", 400);
    const senha = d.senha ? await hashPassword(d.senha) : null;
    try {
      await db.$transaction(async (tx) => {
        const id = d.id ?? (await tx.usuario.create({ data: { nome: d.nome!, email: `${cpf}@app.interno`, cpf, senha: senha!, perfil: "USUARIO" }, select: { id: true } })).id;
        if (d.id) await tx.usuario.update({ where: { id }, data: { ...(d.nome ? { nome: d.nome } : {}), ...(cpf ? { cpf } : {}), ...(senha ? { senha } : {}), ...(d.ativo === undefined ? {} : { ativo: d.ativo }) } });
        const liga = async (modulo: string, on: boolean) => {
          await tx.permissao.deleteMany({ where: { usuarioId: id, modulo } });
          if (on) await tx.permissao.create({ data: { usuarioId: id, modulo } });
        };
        if (d.estoquista !== undefined) await liga(CHAVES.ESTOQUISTA, d.estoquista);
        if (d.motoristaId !== undefined) {
          await tx.motorista.updateMany({ where: { usuarioId: id }, data: { usuarioId: null } });
          if (d.motoristaId) {
            const ok = await tx.motorista.updateMany({ where: { id: d.motoristaId, usuarioId: null }, data: { usuarioId: id } });
            if (ok.count === 0) throw new ErroPdv("Este motorista já está ligado a outro acesso.", 409);
          }
          await liga(CHAVES.MOTORISTA, !!d.motoristaId);
        }
        if (!(await tx.usuarioEmpresa.count({ where: { usuarioId: id, empresaId: a.empresaId } }))) await tx.usuarioEmpresa.create({ data: { usuarioId: id, empresaId: a.empresaId } });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ErroPdv("Já existe um acesso com este CPF.", 409);
      throw e;
    }
  });
}
