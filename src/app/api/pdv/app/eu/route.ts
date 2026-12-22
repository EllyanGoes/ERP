export const dynamic = "force-dynamic";
// App de campo: quem entrou, o que pode e as regras da empresa.
import { NextResponse } from "next/server";
import { acessoPdv } from "@/lib/pdv/acesso";
import { prismaSemEscopo as db } from "@/lib/prisma";

export async function GET() {
  const a = await acessoPdv();
  if (a instanceof NextResponse) return a;
  const [empresa, c] = await Promise.all([
    db.empresa.findUnique({ where: { id: a.empresaId }, select: { razaoSocial: true, nomeFantasia: true } }),
    db.pdvConfig.findUnique({ where: { empresaId: a.empresaId }, select: { appEstoquista: true, appMotorista: true, fotoObrigatoria: true, financeiroNoErp: true } }),
  ]);
  return NextResponse.json({
    data: {
      id: a.session.sub, nome: a.nome, empresaId: a.empresaId, empresa: empresa?.nomeFantasia || empresa?.razaoSocial || "", gerente: a.gerente,
      estoquista: a.estoquista && (c?.appEstoquista ?? true), motorista: a.motorista && !!a.motoristaId && (c?.appMotorista ?? true),
      semVinculo: a.motorista && !a.motoristaId, fotoObrigatoria: c?.fotoObrigatoria ?? true, financeiroNoErp: !!c?.financeiroNoErp,
    },
  });
}
