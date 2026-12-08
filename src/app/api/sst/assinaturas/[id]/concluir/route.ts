export const dynamic = "force-dynamic";
export const maxDuration = 60;
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { ipDaRequisicao } from "@/lib/assinatura/core";
import { concluirAssinaturaEpi } from "@/lib/assinatura/epi";
import { baseUrlDe, lerEnvioAssinatura } from "@/lib/assinatura/envio";

// POST multipart { selfie (jpeg), traco (png), tracoPontos (json), evidencias (json), aceite=1 } — presencial.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const a = await prismaSemEscopo.assinaturaEletronica.findUnique({ where: { id: params.id }, select: { id: true, empresaId: true } });
  if (!a || (auth.session.activeEmpresaId && a.empresaId !== auth.session.activeEmpresaId)) return NextResponse.json({ error: "Assinatura não encontrada" }, { status: 404 });
  const env = await lerEnvioAssinatura(req);
  if ("erro" in env) return NextResponse.json({ error: env.erro }, { status: 400 });
  try {
    const r = await concluirAssinaturaEpi({ assinaturaId: a.id, ...env, ip: ipDaRequisicao(req.headers), baseUrl: baseUrlDe(req), usuarioNome: auth.session.nome });
    return NextResponse.json({ data: r });
  } catch (e) {
    console.error("[assinatura] concluir", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao concluir a assinatura" }, { status: 400 });
  }
}
