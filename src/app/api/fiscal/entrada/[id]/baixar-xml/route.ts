export const dynamic = "force-dynamic";
export const maxDuration = 60;
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { baixarXmlAgora } from "@/lib/fiscal/entrada";
import { FiscalConfigError } from "@/lib/fiscal/provider";

// POST /api/fiscal/entrada/{id}/baixar-xml — "Baixar XML agora" no visualizador:
// pergunta ao provedor (Focus, por chave) se o XML completo já está liberado e,
// se estiver, guarda no blob. Resposta: { status: JA_TINHA | BAIXADO |
// INDISPONIVEL | SEM_CIENCIA, mensagem }.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  try {
    const r = await baixarXmlAgora(auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, id);
    return NextResponse.json({ data: r });
  } catch (e) {
    if (e instanceof FiscalConfigError) return NextResponse.json({ error: e.message }, { status: 422 });
    return NextResponse.json({ error: e instanceof Error ? e.message : "Falha ao buscar o XML." }, { status: 502 });
  }
}
