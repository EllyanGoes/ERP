export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { criarAssinaturaEpi } from "@/lib/assinatura/epi";
import { ipDaRequisicao, mascararCelular } from "@/lib/assinatura/core";
import { baseUrlDe } from "@/lib/assinatura/envio";

// POST /api/sst/assinaturas { entregaIds, canal: "PRESENCIAL" | "LINK", telefone? }
// PRESENCIAL: assina no aparelho do técnico. LINK: devolve o link (só agora — no
// banco fica o hash) e o texto p/ o técnico mandar pelo WhatsApp dele.
export async function POST(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  try {
    const a = await criarAssinaturaEpi({
      empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, entregaIds: Array.isArray(b.entregaIds) ? b.entregaIds : [],
      operadorId: auth.session.sub, operadorNome: auth.session.nome, ip: ipDaRequisicao(req.headers),
      canal: b.canal === "LINK" ? "LINK" : "PRESENCIAL", telefone: b.telefone ?? null, salvarTelefone: b.salvarTelefone === true,
    });
    let link: { url: string; mensagem: string; validoAte: string | null } | null = null;
    if (a.token) {
      const url = `${baseUrlDe(req).replace(/\/$/, "")}/externo/assinar/${a.token}`;
      const ate = a.linkExpiraEm?.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const n = a.conteudo.itens.length;
      link = {
        url, validoAte: a.linkExpiraEm?.toISOString() ?? null,
        mensagem: `Olá, ${a.conteudo.colaborador.nome.split(" ")[0]}! A ${a.nomeEmpresa} registrou a entrega de ${n} EPI${n > 1 ? "s" : ""} para você. Leia o termo e assine pelo link abaixo (vale até ${ate}). Você vai precisar do seu CPF e tirar uma selfie.\n\n${url}`,
      };
    }
    return NextResponse.json({ data: { id: a.id, codigo: a.codigo, titulo: a.titulo, conteudo: a.conteudo, telefone: a.telefoneCadastro ?? "", telefoneMascarado: mascararCelular(a.telefoneCadastro), link } }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao abrir a assinatura" }, { status: 400 });
  }
}
