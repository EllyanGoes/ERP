// Quem faz o quê no processo do PDV. Uma leitura das permissões por requisição.
import { NextResponse } from "next/server";
import { requireSession, type SessionPayload } from "@/lib/auth";
import { getUserModulos } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { SaldoNegativoError, respostaSaldoNegativo } from "@/lib/estoque-guard";
import { CategoriaLocalInvalidaError, respostaCategoriaInvalida } from "@/lib/estoque-categoria";
import { ConflictError } from "@/lib/minuta-mover";
import { empresaDaSessao } from "./servidor";

/** Erro com mensagem pronta para a tela. */
export class ErroPdv extends Error {
  constructor(msg: string, readonly status = 422, readonly codigo?: string) { super(msg); }
}

export type Acesso = {
  session: SessionPayload; empresaId: string; nome: string;
  gerente: boolean; expedicao: boolean; estoquista: boolean; motorista: boolean; caixa: boolean; vende: boolean; fiscal: boolean;
  /** Cadastro do motorista ligado a este usuário. */
  motoristaId: string | null;
};
type Papel = "gerente" | "expedicao" | "estoquista" | "motorista" | "caixa" | "vende" | "fiscal";

export async function acessoPdv(): Promise<Acesso | NextResponse> {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const mods = session.perfil === "ADMIN" ? ["*"] : await getUserModulos(session.sub);
  const pode = (chave: string) => mods.includes("*") || mods.some((m) => m === chave || chave.startsWith(m + "."));
  const expedicao = pode("pdv.expedicao.editar");
  const mot = await db.motorista.findFirst({ where: { usuarioId: session.sub, ativo: true }, select: { id: true } });
  return {
    session, empresaId: empresaDaSessao(session), nome: session.nome,
    gerente: pode("pdv.gerente.editar"), expedicao, estoquista: pode("pdv.estoquista.inserir"),
    motorista: pode("pdv.motorista.inserir"), caixa: pode("pdv.caixa.inserir"),
    vende: pode("pdv.vendas.inserir") || pode("pdv.caixa.ver") || pode("pdv.configuracao.ver"),
    fiscal: mods.includes("*") || mods.some((m) => m === "fiscal" || m.startsWith("fiscal.")),
    motoristaId: mot?.id ?? null,
  };
}

/** Rota do PDV: confere o papel, roda e traduz os erros conhecidos. */
export async function rotaPdv(papeis: Papel[], fn: (a: Acesso) => Promise<unknown>): Promise<NextResponse> {
  const a = await acessoPdv();
  if (a instanceof NextResponse) return a;
  if (!papeis.some((p) => a[p])) return NextResponse.json({ error: "Sem permissão para esta ação" }, { status: 403 });
  try {
    const r = await fn(a);
    return r instanceof NextResponse ? r : NextResponse.json({ data: r ?? { ok: true } });
  } catch (e) {
    if (e instanceof ErroPdv) return NextResponse.json({ error: e.message, codigo: e.codigo }, { status: e.status });
    if (e instanceof ConflictError) return NextResponse.json({ error: e.message }, { status: 409 });
    if (e instanceof SaldoNegativoError) return respostaSaldoNegativo(e);
    if (e instanceof CategoriaLocalInvalidaError) return respostaCategoriaInvalida(e);
    console.error("[pdv]", e);
    return NextResponse.json({ error: "O ERP não conseguiu registrar. Tente de novo." }, { status: 500 });
  }
}

/** Corpo da requisição conferido pelo schema; erro legível se não bater. */
export async function corpo<T>(req: Request, schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: { message: string }[] } } }): Promise<T> {
  const r = schema.safeParse(await req.json().catch(() => null));
  if (!r.success) throw new ErroPdv(r.error.issues[0]?.message ?? "Dados inválidos.", 400);
  return r.data;
}
