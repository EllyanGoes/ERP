export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/sst/treinamentos/[id] — turma completa para a lista de presença
// impressa e o detalhe: empresa (cabeçalho), tipo, instrutor e participantes
// com CPF, função e setor (ordem alfabética).
export async function GET(_req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const t = await prisma.sstTreinamento.findUnique({
    where: { id },
    include: {
      empresa: { select: { id: true, razaoSocial: true, nomeFantasia: true, cnpj: true, telefone: true, logradouro: true, numero: true, bairro: true, cidade: true, estado: true } },
      tipo: { select: { id: true, nome: true, norma: true, cargaHoraria: true, validadeMeses: true, emiteCertificado: true } },
      instrutorCadastro: { select: { id: true, nome: true, entidade: true, registro: true } },
      participantes: {
        include: {
          colaborador: {
            select: {
              id: true, nome: true, cpf: true, matricula: true, cargo: true,
              setor: { select: { nome: true } },
              sstFuncoes: { where: { fim: null }, take: 1, select: { funcao: { select: { nome: true } } } },
            },
          },
        },
      },
    },
  });
  if (!t) return NextResponse.json({ error: "Turma não encontrada" }, { status: 404 });
  t.participantes.sort((a, b) => a.colaborador.nome.localeCompare(b.colaborador.nome, "pt-BR"));
  return NextResponse.json({ data: t });
}
