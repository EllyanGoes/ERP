export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { getUserModulos, hasModulo, requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { filtroVisibilidade } from "@/lib/processos";
import { caminhosPastas } from "@/lib/documentos";
import { podeMapa } from "@/lib/mapa/server";

// GET /api/mapa/opcoes — combos do Mapa (processos visíveis, contratos, pastas do
// GED p/ guardar o arquivo original) + o que o usuário pode fazer.
export async function GET() {
  const auth = await requireModulo("mapa");
  if (!auth.ok) return auth.response;
  const modulos = auth.session.perfil === "ADMIN" ? ["*"] : await getUserModulos(auth.session.sub);
  const podeDocs = hasModulo(modulos, "documentos");
  const [processos, contratos, pastas, pode] = await Promise.all([
    prisma.processo.findMany({ where: await filtroVisibilidade(auth.session), orderBy: { codigo: "desc" }, select: { id: true, codigo: true, titulo: true, imovel: true } }),
    hasModulo(modulos, "contratos") || hasModulo(modulos, "mapa")
      ? prisma.contrato.findMany({ orderBy: { numero: "desc" }, take: 1000, select: { id: true, numero: true, titulo: true } })
      : Promise.resolve([]),
    podeDocs ? prismaSemEscopo.documentoCategoria.findMany({ where: { ativo: true }, orderBy: [{ ordem: "asc" }, { nome: "asc" }], select: { id: true, nome: true, slug: true, paiId: true } }) : Promise.resolve([]),
    Promise.all([
      podeMapa(auth.session, "areas", "inserir"), podeMapa(auth.session, "areas", "editar"), podeMapa(auth.session, "areas", "excluir"),
      podeMapa(auth.session, "camadas", "inserir"), podeMapa(auth.session, "camadas", "editar"), podeMapa(auth.session, "camadas", "excluir"),
    ]),
  ]);
  const caminhos = caminhosPastas(pastas);
  return NextResponse.json({
    data: {
      processos, contratos,
      pastas: pastas.map((p) => ({ id: p.id, slug: p.slug, nome: p.nome, caminho: caminhos.get(p.id) ?? p.nome })),
      podeDocumentos: podeDocs,
      pode: { inserir: pode[0], editar: pode[1], excluir: pode[2], camadaInserir: pode[3], camadaEditar: pode[4], camadaExcluir: pode[5] },
    },
  });
}
