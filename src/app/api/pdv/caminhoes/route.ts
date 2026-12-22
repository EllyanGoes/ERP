export const dynamic = "force-dynamic";
// PDV › Motoristas e caminhões: caminhões da expedição (placa, tipo, capacidade).
import { NextRequest } from "next/server";
import { corpo, ErroPdv, rotaPdv } from "@/lib/pdv/acesso";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { caminhaoSchema } from "@/lib/pdv/esquemas";


export async function GET() {
  return rotaPdv(["vende", "expedicao", "gerente", "estoquista"], async (a) => {
    const cs = await db.pdvCaminhao.findMany({ where: { empresaId: a.empresaId }, orderBy: [{ ativo: "desc" }, { placa: "asc" }], include: { motorista: { select: { id: true, nome: true } } } });
    return cs.map((c) => ({ id: c.id, placa: c.placa, tipo: c.tipo, capacidadeUn: c.capacidadeUn == null ? null : n(c.capacidadeUn), capacidadeKg: c.capacidadeKg == null ? null : n(c.capacidadeKg), motorista: c.motorista, ativo: c.ativo }));
  });
}

export async function POST(req: NextRequest) {
  return rotaPdv(["expedicao", "gerente"], async (a) => {
    const d = await corpo(req, caminhaoSchema);
    if (await db.pdvCaminhao.findFirst({ where: { empresaId: a.empresaId, placa: d.placa } })) throw new ErroPdv(`O caminhão ${d.placa} já está cadastrado.`, 409);
    const c = await db.pdvCaminhao.create({ data: { empresaId: a.empresaId, placa: d.placa, tipo: d.tipo ?? null, capacidadeUn: d.capacidadeUn ?? null, capacidadeKg: d.capacidadeKg ?? null, motoristaId: d.motoristaId ?? null, criadoPor: a.nome }, select: { id: true } });
    return c;
  });
}
