export const dynamic = "force-dynamic";
export const maxDuration = 60;
import { NextRequest, NextResponse } from "next/server";
import { ipDaRequisicao } from "@/lib/assinatura/core";
import { assinaturaPorToken, concluirAssinaturaEpi } from "@/lib/assinatura/epi";
import { baseUrlDe, lerEnvioAssinatura } from "@/lib/assinatura/envio";

// POST multipart (selfie, traço, aceite…) — o colaborador conclui no celular dele.
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const a = await assinaturaPorToken(params.token);
  if (!a) return NextResponse.json({ error: "Link inválido." }, { status: 404 });
  const env = await lerEnvioAssinatura(req);
  if ("erro" in env) return NextResponse.json({ error: env.erro }, { status: 400 });
  try {
    const r = await concluirAssinaturaEpi({ assinaturaId: a.id, ...env, ip: ipDaRequisicao(req.headers), baseUrl: baseUrlDe(req), usuarioNome: a.operadorNome ?? a.signatarioNome });
    return NextResponse.json({ data: { codigo: r.codigo, urlVerificacao: r.urlVerificacao, selado: r.selado } });
  } catch (e) {
    console.error("[assinatura] concluir (link)", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao concluir a assinatura" }, { status: 400 });
  }
}
