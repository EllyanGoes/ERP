export const dynamic = "force-dynamic";
// PDV › Expedição › Cargas: junta entregas (de clientes diferentes) numa viagem —
// mesmo dia, motorista e placa, na ordem de entrega. Não há cadastro de carga:
// a carga é o grupo dia + motorista + placa, o mesmo da Agenda de Entregas.
// "Tirar da carga" devolve a entrega para "sem carga".
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { empresaDaSessao } from "@/lib/pdv/servidor";

const schema = z.union([
  z.object({
    acao: z.literal("montar"),
    minutaIds: z.array(z.string().min(1)).min(1, "Escolha ao menos uma entrega."),
    dataEntrega: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data da viagem."),
    motoristaId: z.string().min(1, "Escolha o motorista."),
    placa: z.string().trim().max(10).nullable(),
  }),
  z.object({ acao: z.literal("tirar"), minutaIds: z.array(z.string().min(1)).min(1) }),
]);

export async function POST(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.expedicao.editar");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dados inválidos." }, { status: 400 });
  const b = parsed.data;
  const empresaId = empresaDaSessao(auth.session);

  // Só entrega do PDV que ainda não saiu.
  const where = { id: { in: b.minutaIds }, empresaId, tipo: "ENTREGA" as const, status: "PENDENTE" as const, pedidoVenda: { pdvChave: { not: null } } };
  const achadas = await db.minuta.findMany({ where, select: { id: true } });
  if (achadas.length !== new Set(b.minutaIds).size) {
    return NextResponse.json({ error: "Alguma entrega já saiu ou não é desta loja. Atualize a tela." }, { status: 409 });
  }

  if (b.acao === "tirar") {
    await db.minuta.updateMany({ where, data: { motoristaId: null, placa: null, ordemEntrega: null } });
    return NextResponse.json({ data: { ok: true } });
  }

  if (!(await db.motorista.findFirst({ where: { id: b.motoristaId, ativo: true }, select: { id: true } }))) {
    return NextResponse.json({ error: "Motorista não encontrado." }, { status: 422 });
  }
  const dia = new Date(b.dataEntrega); // meia-noite UTC, como a Agenda de Entregas grava
  const placa = b.placa ? b.placa.toUpperCase() : null;
  // Continua a ordem da carga, se ela já existe (mesmo dia, motorista e placa).
  const ultima = await db.minuta.aggregate({
    where: { empresaId, motoristaId: b.motoristaId, placa, dataEntrega: dia, id: { notIn: b.minutaIds } },
    _max: { ordemEntrega: true },
  });
  const base = ultima._max.ordemEntrega ?? 0;
  await db.$transaction(b.minutaIds.map((id, i) => db.minuta.update({
    where: { id }, data: { motoristaId: b.motoristaId, placa, dataEntrega: dia, ordemEntrega: base + i + 1 },
  })));
  return NextResponse.json({ data: { ok: true } });
}
