export const dynamic = "force-dynamic";
// PDV › troca a saída de um item (Leva agora / Depósito / Entrega). Expedição
// (pdv.expedicao.editar) e admin (requireModuloOuPermissao deixa o ADMIN passar).
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { empresaDaSessao } from "@/lib/pdv/servidor";
import { SAIDAS_PDV, trocarSaidaItem } from "@/lib/pdv/trocar-saida";

const schema = z.object({ itemId: z.string().min(1), saida: z.enum(SAIDAS_PDV) });

export async function POST(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.expedicao.editar");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  const r = await trocarSaidaItem(parsed.data.itemId, parsed.data.saida, empresaDaSessao(auth.session));
  if (r.erro) return NextResponse.json({ error: r.erro }, { status: 409 });
  return NextResponse.json({ data: { aviso: r.aviso ?? null } });
}
