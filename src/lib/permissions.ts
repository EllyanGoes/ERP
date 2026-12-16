import { NextResponse } from "next/server";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { modulosDonosDoDocumento } from "@/lib/documentos";
import { requireSession, type RequireSessionResult, type SessionPayload } from "@/lib/auth";

// As permissões NÃO ficam no JWT (estouravam o limite de ~4KB do cookie quando o
// usuário tinha muitas permissões granulares). O token carrega só a identidade;
// os módulos são carregados do banco quando necessários.

/** Módulos permitidos de um usuário, lidos do banco. ADMIN → ["*"]. */
export async function getUserModulos(userId: string): Promise<string[]> {
  const user = await prisma.usuario.findUnique({
    where: { id: userId },
    select: { perfil: true, permissoes: { select: { modulo: true } } },
  });
  if (!user) return [];
  return user.perfil === "ADMIN" ? ["*"] : user.permissoes.map((p) => p.modulo);
}

/** Verifica acesso a um módulo, suportando "*" e chaves granulares ("comercial.clientes.ver"). */
export function hasModulo(modulos: string[], modulo: string): boolean {
  if (modulos.includes("*")) return true;
  return modulos.some((m) => m === modulo || m.startsWith(modulo + "."));
}

/**
 * Verifica uma AÇÃO granular ("comercial.minutas.editar") do usuário, lida do
 * banco. ADMIN ("*") passa; uma permissão de nível mais alto ("comercial" ou
 * "comercial.minutas") também concede a ação.
 */
export async function temPermissao(userId: string, chave: string): Promise<boolean> {
  const modulos = await getUserModulos(userId);
  if (modulos.includes("*")) return true;
  return modulos.some((m) => m === chave || chave.startsWith(m + "."));
}

/**
 * Guard de Route Handler: exige sessão E acesso ao módulo (mesmo critério do
 * canAccess do front — chave exata, prefixo granular ou "*" de ADMIN).
 *
 * Uso:
 *   const auth = await requireModulo("financeiro");
 *   if (!auth.ok) return auth.response;   // 401 ou 403 padronizado
 */
export async function requireModulo(modulo: string): Promise<RequireSessionResult> {
  const auth = await requireSession();
  if (!auth.ok) return auth;
  if (auth.session.perfil === "ADMIN") return auth;
  const modulos = await getUserModulos(auth.session.sub);
  if (!hasModulo(modulos, modulo)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Sem permissão para este módulo" }, { status: 403 }),
    };
  }
  return auth;
}

/**
 * Guard "qualquer um destes módulos" — para leituras CRUZADAS entre módulos
 * (ex.: o financeiro abre o Documento de Entrada a partir do Contas a Pagar,
 * a tela de produto mostra as movimentações de estoque). Passa se o usuário
 * tem acesso a PELO MENOS UM dos módulos listados.
 */
export async function requireModuloAny(modulosAceitos: string[]): Promise<RequireSessionResult> {
  const auth = await requireSession();
  if (!auth.ok) return auth;
  if (auth.session.perfil === "ADMIN") return auth;
  const modulos = await getUserModulos(auth.session.sub);
  if (!modulosAceitos.some((m) => hasModulo(modulos, m))) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Sem permissão para este módulo" }, { status: 403 }),
    };
  }
  return auth;
}

/**
 * Guard "módulo inteiro OU uma ação específica de outro módulo". Usado nas
 * rotas de pedido que o Caixa do PDV consome: quem só vende no balcão
 * ("pdv.vendas.inserir") NÃO passa numa rota que exige "pdv.caixa.inserir".
 */
export async function requireModuloOuPermissao(modulo: string | null, chave: string): Promise<RequireSessionResult> {
  const auth = await requireSession();
  if (!auth.ok) return auth;
  if (auth.session.perfil === "ADMIN") return auth;
  const modulos = await getUserModulos(auth.session.sub);
  const temChave = modulos.some((m) => m === "*" || m === chave || chave.startsWith(m + "."));
  if (temChave || (modulo && hasModulo(modulos, modulo))) return auth;
  return {
    ok: false,
    response: NextResponse.json({ error: "Sem permissão para esta ação" }, { status: 403 }),
  };
}

/**
 * Guard de LEITURA de um documento do GED: passa com o módulo Documentos OU com
 * o módulo dono do documento (pasta SST/RH/Contratos, contrato, processo).
 * `somenteLeitura` = entrou pelo módulo dono (sem Documentos): só ver/baixar.
 */
export async function requireLeituraDocumento(
  documentoId: string,
): Promise<{ ok: true; session: SessionPayload; somenteLeitura: boolean } | { ok: false; response: NextResponse }> {
  const auth = await requireSession();
  if (!auth.ok) return auth;
  if (auth.session.perfil === "ADMIN") return { ...auth, somenteLeitura: false };
  const modulos = await getUserModulos(auth.session.sub);
  if (hasModulo(modulos, "documentos")) return { ...auth, somenteLeitura: false };
  const doc = await prismaSemEscopo.documento.findUnique({ where: { id: documentoId }, select: { categoriaId: true, contratoId: true, processoId: true } });
  const donos = doc ? await modulosDonosDoDocumento(doc) : [];
  if (donos.some((m) => hasModulo(modulos, m))) return { ...auth, somenteLeitura: true };
  return { ok: false, response: NextResponse.json({ error: "Sem permissão para este módulo" }, { status: 403 }) };
}
