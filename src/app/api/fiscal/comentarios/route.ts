export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// Comentários por chave de acesso (vale p/ emitida, recebida e CT-e).
export async function GET(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const chave = req.nextUrl.searchParams.get("chave") ?? "";
  const data = await db.fiscalComentario.findMany({ where: { empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, chave }, orderBy: { createdAt: "asc" } });
  return NextResponse.json({ data });
}

export async function POST(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const texto = String(b.texto ?? "").trim();
  if (!b.chave || !texto) return NextResponse.json({ error: "Escreva o comentário." }, { status: 400 });
  const c = await db.fiscalComentario.create({ data: { empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, chave: String(b.chave), texto: texto.slice(0, 4000), autorNome: auth.session.nome } });
  return NextResponse.json({ data: c }, { status: 201 });
}
