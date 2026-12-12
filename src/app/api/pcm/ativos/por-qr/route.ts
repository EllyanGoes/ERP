export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prisma, prismaSemEscopo } from "@/lib/prisma";

// GET ?token=<qrToken> — o app lê a etiqueta QR (/ativo/<token>) e preenche o
// equipamento da SS. Qualquer usuário logado (todo mundo pode pedir manutenção);
// busca na empresa ativa e, se a etiqueta for de outra, diz qual.
export async function GET(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const token = (req.nextUrl.searchParams.get("token") ?? "").trim();
  if (!/^[a-f0-9]{16,64}$/i.test(token)) return NextResponse.json({ error: "QR não é de uma etiqueta de equipamento." }, { status: 400 });
  const a = await prisma.manutAtivo.findFirst({ where: { qrToken: token, ativo: true }, select: { id: true, tag: true, nome: true } });
  if (a) return NextResponse.json({ data: a });
  // Só diz o nome da outra empresa se o usuário tiver acesso a ela.
  const outra = await prismaSemEscopo.manutAtivo.findFirst({
    where: { qrToken: token, ativo: true, empresa: { usuarioEmpresas: { some: { usuarioId: auth.session.sub } } } },
    select: { empresa: { select: { nomeFantasia: true, razaoSocial: true } } },
  });
  const empresa = outra ? outra.empresa.nomeFantasia || outra.empresa.razaoSocial : null;
  return NextResponse.json(
    { error: empresa ? `Essa etiqueta é de outra empresa (${empresa}). Troque a empresa no topo e leia de novo.` : "Etiqueta não encontrada ou desativada." },
    { status: 404 },
  );
}
