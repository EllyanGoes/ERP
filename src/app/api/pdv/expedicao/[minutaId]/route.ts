export const dynamic = "force-dynamic";
// Dá saída numa minuta do PDV. Usa a rota das minutas (estoque, contábil e
// status do pedido ficam numa regra só):
//   retirada no depósito: PENDENTE → SAIU_PARA_ENTREGA → ENTREGUE (o cliente leva)
//   entrega:              PENDENTE → SAIU_PARA_ENTREGA (carregou); depois ENTREGUE
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { empresaDaSessao } from "@/lib/pdv/servidor";
import { PATCH as mudarMinuta } from "@/app/api/comercial/minutas/[id]/route";

const schema = z.object({ acao: z.enum(["saida", "entregue"]) });

export async function POST(req: NextRequest, { params }: { params: { minutaId: string } }) {
  const auth = await requireModuloOuPermissao(null, "pdv.expedicao.editar");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  const m = await db.minuta.findFirst({
    where: { id: params.minutaId, empresaId: empresaDaSessao(auth.session), pedidoVenda: { pdvChave: { not: null } } },
    select: { id: true, tipo: true, status: true },
  });
  if (!m) return NextResponse.json({ error: "Saída não encontrada nesta loja." }, { status: 404 });

  const passo = (status: "SAIU_PARA_ENTREGA" | "ENTREGUE") => mudarMinuta(
    new NextRequest(new URL(`/api/comercial/minutas/${m.id}`, req.url), {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }),
    }),
    { params: { id: m.id } },
  );

  const etapas: ("SAIU_PARA_ENTREGA" | "ENTREGUE")[] =
    parsed.data.acao === "entregue" ? (m.status === "SAIU_PARA_ENTREGA" ? ["ENTREGUE"] : []) :
    m.status !== "PENDENTE" ? [] :
    m.tipo === "RETIRADA" ? ["SAIU_PARA_ENTREGA", "ENTREGUE"] : ["SAIU_PARA_ENTREGA"];
  if (etapas.length === 0) return NextResponse.json({ error: "Esta saída já foi registrada. Atualize a tela." }, { status: 409 });
  for (const e of etapas) {
    const r = await passo(e);
    if (!r.ok) return r; // saldo negativo, conflito etc.: a mensagem da regra das minutas
  }
  return NextResponse.json({ data: { ok: true } });
}
