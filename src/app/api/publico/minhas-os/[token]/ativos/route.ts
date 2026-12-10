export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { colaboradorDoLink } from "@/lib/manutencao/minhas-os-acesso";

// GET /api/publico/minhas-os/[token]/ativos — equipamentos das empresas do
// mecânico, para escolher na SS. ?qr=<qrToken> resolve a etiqueta lida pela câmera.
export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  const c = await colaboradorDoLink(params.token);
  if (!c) return NextResponse.json({ error: "Link inválido." }, { status: 404 });
  const qr = (req.nextUrl.searchParams.get("qr") ?? "").trim();
  if (qr) {
    if (!/^[a-f0-9]{16,64}$/i.test(qr)) return NextResponse.json({ error: "QR não é de uma etiqueta de equipamento." }, { status: 400 });
    const a = await prismaSemEscopo.manutAtivo.findFirst({ where: { qrToken: qr, ativo: true, empresaId: { in: c.empresaIds } }, select: { id: true, tag: true, nome: true } });
    if (!a) return NextResponse.json({ error: "Etiqueta não encontrada ou desativada." }, { status: 404 });
    return NextResponse.json({ data: a });
  }
  const ativos = await prismaSemEscopo.manutAtivo.findMany({
    where: { ativo: true, empresaId: { in: c.empresaIds } },
    select: { id: true, tag: true, nome: true, paiId: true, status: true, localizacao: true },
    orderBy: { tag: "asc" },
  });
  const porId = new Map(ativos.map((a) => [a.id, a]));
  const caminho = (id: string | null) => {
    const out: string[] = [];
    let cur = id ? porId.get(id) : undefined;
    for (let i = 0; cur && i < 12; i++) { out.unshift(cur.nome); cur = cur.paiId ? porId.get(cur.paiId) : undefined; }
    return out.join(" › ");
  };
  return NextResponse.json({ data: ativos.map(({ paiId, ...a }) => ({ ...a, caminho: caminho(paiId) })) });
}
