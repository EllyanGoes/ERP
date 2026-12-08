export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { criarAssinaturaEpi } from "@/lib/assinatura/epi";
import { ipDaRequisicao, mascararCelular } from "@/lib/assinatura/core";

// POST /api/sst/assinaturas { entregaIds } — abre a assinatura eletrônica do
// recebimento de EPI (as linhas entregues de uma vez, mesmo colaborador).
export async function POST(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  try {
    const a = await criarAssinaturaEpi({
      empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, entregaIds: Array.isArray(b.entregaIds) ? b.entregaIds : [],
      operadorId: auth.session.sub, operadorNome: auth.session.nome, ip: ipDaRequisicao(req.headers),
    });
    return NextResponse.json({ data: { id: a.id, codigo: a.codigo, titulo: a.titulo, conteudo: a.conteudo, telefone: a.telefoneCadastro ?? "", telefoneMascarado: mascararCelular(a.telefoneCadastro) } }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao abrir a assinatura" }, { status: 400 });
  }
}
