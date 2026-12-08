export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/sst/dds/[id] — DDS completo (detalhe e lista de presença impressa):
// empresa (cabeçalho), tema c/ roteiro, ministrante, participantes c/ CPF/função, fotos.
export async function GET(_req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const d = await prisma.sstDds.findUnique({
    where: { id },
    include: {
      empresa: { select: { id: true, razaoSocial: true, nomeFantasia: true, cnpj: true, telefone: true, logradouro: true, numero: true, bairro: true, cidade: true, estado: true } },
      temaCadastro: { select: { id: true, titulo: true, conteudo: true } },
      instrutor: { select: { id: true, nome: true, entidade: true } },
      fotos: { orderBy: { createdAt: "asc" }, select: { id: true, documentoId: true, legenda: true, createdAt: true } },
      participantes: {
        include: {
          colaborador: {
            select: {
              id: true, nome: true, cpf: true, matricula: true, cargo: true, ativo: true,
              setor: { select: { nome: true } },
              sstFuncoes: { where: { fim: null }, take: 1, select: { funcao: { select: { nome: true } } } },
            },
          },
        },
      },
    },
  });
  if (!d) return NextResponse.json({ error: "DDS não encontrado" }, { status: 404 });
  d.participantes.sort((a, b) => a.colaborador.nome.localeCompare(b.colaborador.nome, "pt-BR"));
  return NextResponse.json({ data: d });
}
