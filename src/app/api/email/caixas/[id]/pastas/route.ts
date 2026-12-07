export const dynamic = "force-dynamic";
export const maxDuration = 30;
import { NextRequest, NextResponse } from "next/server";
import { requireCaixa, comImap, listarPastas, erroEmail } from "@/lib/email/caixa";

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const g = await requireCaixa(params.id);
  if (!g.ok) return g.response;
  try {
    const pastas = await comImap(g.caixa, (c) => listarPastas(c, true));
    return NextResponse.json({ data: pastas });
  } catch (e: any) {
    return NextResponse.json({ error: `Não foi possível conectar à caixa: ${erroEmail(e)}` }, { status: 502 });
  }
}
