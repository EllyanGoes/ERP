export const dynamic = "force-dynamic";
export const maxDuration = 30;
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { requireCaixa, comImap, smtpDe, enderecos, erroEmail } from "@/lib/email/caixa";
import { lerMensagem } from "@/lib/email/mensagem";
import { opcaoDescadastro, descadastrarUmClique } from "@/lib/email/descadastro";

type Ctx = { params: { id: string; uid: string } };

// POST ?pasta= — cancela a inscrição do remetente desta mensagem pelo
// List-Unsubscribe (relido aqui; o cliente não manda destino). Registra em
// EmailDescadastro. LINK devolve { abrir: url } para o usuário concluir no site.
export async function POST(req: NextRequest, { params }: Ctx) {
  const g = await requireCaixa(params.id);
  if (!g.ok) return g.response;
  const pasta = req.nextUrl.searchParams.get("pasta") || "INBOX";
  let r;
  try {
    r = await comImap(g.caixa, (c) => lerMensagem(c, pasta, Number(params.uid)));
  } catch (e) {
    return NextResponse.json({ error: `Não foi possível abrir a mensagem: ${erroEmail(e)}` }, { status: 502 });
  }
  if (!r) return NextResponse.json({ error: "Mensagem não encontrada" }, { status: 404 });
  const o = opcaoDescadastro(r.parsed);
  if (!o) return NextResponse.json({ error: "Este remetente não oferece cancelamento automático. Procure o link no rodapé do e-mail." }, { status: 422 });

  const de = enderecos(r.parsed.from)[0];
  const base = {
    caixaId: g.caixa.id, remetente: (de?.email || "desconhecido").toLowerCase(), remetenteNome: de?.nome || null,
    assunto: r.parsed.subject?.slice(0, 300) ?? null, metodo: o.metodo, destino: o.destino.slice(0, 1000),
    usuarioId: g.userId, usuarioNome: g.userNome,
  };

  let status = "OK", erro: string | null = null;
  try {
    if (o.metodo === "UM_CLIQUE") await descadastrarUmClique(o.destino);
    else if (o.metodo === "EMAIL") {
      await smtpDe(g.caixa).sendMail({ from: { name: g.caixa.nome, address: g.caixa.email }, to: o.para, subject: o.assunto, text: o.corpo });
    } else status = "LINK_ABERTO";
  } catch (e) {
    status = "FALHA"; erro = (e instanceof Error ? e.message : erroEmail(e)).slice(0, 300);
  }
  await prismaSemEscopo.emailDescadastro.create({ data: { ...base, status, erro } });

  if (status === "FALHA") {
    return NextResponse.json({ error: `Não foi possível cancelar a inscrição: ${erro}${o.metodo === "UM_CLIQUE" ? " Tente pelo link no rodapé do e-mail." : ""}` }, { status: 502 });
  }
  return NextResponse.json({ ok: true, metodo: o.metodo, abrir: o.metodo === "LINK" ? o.destino : undefined });
}
