export const dynamic = "force-dynamic";
export const maxDuration = 60;
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { JANELA_CONCLUSAO_MIN, ipDaRequisicao } from "@/lib/assinatura/core";
import { concluirAssinaturaEpi, type EvidenciasCliente } from "@/lib/assinatura/epi";

const MAX_BYTES = 2.5 * 1024 * 1024;

// POST multipart { selfie (jpeg), traco (png), tracoPontos (json), evidencias (json), aceite=1 }
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const a = await prismaSemEscopo.assinaturaEletronica.findUnique({ where: { id: params.id }, select: { id: true, empresaId: true, status: true, otpValidadoEm: true } });
  if (!a || (auth.session.activeEmpresaId && a.empresaId !== auth.session.activeEmpresaId)) return NextResponse.json({ error: "Assinatura não encontrada" }, { status: 404 });
  if (a.status !== "PENDENTE") return NextResponse.json({ error: "Esta assinatura não está mais pendente." }, { status: 409 });
  if (!a.otpValidadoEm) return NextResponse.json({ error: "Valide o código do celular primeiro." }, { status: 400 });
  if (Date.now() - a.otpValidadoEm.getTime() > JANELA_CONCLUSAO_MIN * 60_000) return NextResponse.json({ error: "O código foi validado há muito tempo. Envie outro." }, { status: 410 });

  const fd = await req.formData().catch(() => null);
  const selfie = fd?.get("selfie"), traco = fd?.get("traco");
  if (fd?.get("aceite") !== "1") return NextResponse.json({ error: "É preciso aceitar os termos." }, { status: 400 });
  if (!(selfie instanceof File) || selfie.size === 0 || selfie.size > MAX_BYTES || !/jpe?g/.test(selfie.type)) return NextResponse.json({ error: "Selfie ausente ou inválida." }, { status: 400 });
  if (!(traco instanceof File) || traco.size === 0 || traco.size > MAX_BYTES || traco.type !== "image/png") return NextResponse.json({ error: "Assinatura ausente ou inválida." }, { status: 400 });
  let pontos: unknown = null, evid: EvidenciasCliente = {};
  try { pontos = JSON.parse(String(fd?.get("tracoPontos") ?? "null")); evid = JSON.parse(String(fd?.get("evidencias") ?? "{}")); } catch { /* segue sem */ }
  if (!Array.isArray(pontos) || pontos.flat().length < 10) return NextResponse.json({ error: "Assinatura muito curta: assine de novo." }, { status: 400 });

  try {
    const r = await concluirAssinaturaEpi({
      assinaturaId: a.id, selfie: Buffer.from(await selfie.arrayBuffer()), tracoPng: Buffer.from(await traco.arrayBuffer()),
      traco: pontos, evidencias: { userAgent: req.headers.get("user-agent") ?? evid.userAgent, tela: evid.tela, fuso: evid.fuso, idioma: evid.idioma, geo: evid.geo ?? null, geoNegada: !!evid.geoNegada },
      ip: ipDaRequisicao(req.headers), baseUrl: process.env.NEXT_PUBLIC_BASE_URL || req.nextUrl.origin, usuarioNome: auth.session.nome,
    });
    return NextResponse.json({ data: r });
  } catch (e) {
    console.error("[assinatura] concluir", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao concluir a assinatura" }, { status: 500 });
  }
}
