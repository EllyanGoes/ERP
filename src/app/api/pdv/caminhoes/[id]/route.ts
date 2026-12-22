export const dynamic = "force-dynamic";
// PDV › Motoristas e caminhões: editar um caminhão.
import { NextRequest } from "next/server";
import { corpo, ErroPdv, rotaPdv } from "@/lib/pdv/acesso";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { caminhaoSchema } from "@/lib/pdv/esquemas";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  return rotaPdv(["expedicao", "gerente"], async (a) => {
    const d = await corpo(req, caminhaoSchema.partial());
    const c = await db.pdvCaminhao.findFirst({ where: { id: params.id, empresaId: a.empresaId } });
    if (!c) throw new ErroPdv("Caminhão não encontrado.", 404);
    if (d.placa && d.placa !== c.placa && await db.pdvCaminhao.findFirst({ where: { empresaId: a.empresaId, placa: d.placa } })) throw new ErroPdv(`O caminhão ${d.placa} já está cadastrado.`, 409);
    await db.pdvCaminhao.update({ where: { id: c.id }, data: d });
    return { id: c.id };
  });
}
