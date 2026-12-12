// Consultas do app mobile (M3 — docs/mobile-web-prd.md): quem pode ver o quê e
// os rótulos de status usados nas telas de produto, cliente, pedido e estoque.
// As telas de detalhe são server components que leem o banco direto (com o
// mesmo `prisma` com escopo de empresa do desktop); aqui ficam as regras.
import { getSession } from "@/lib/auth";
import { getUserModulos, hasModulo } from "@/lib/permissions";

/** Módulos que dão acesso a cada consulta (basta um). */
export const ACESSO_CONSULTA = {
  produto: ["almoxarifado", "comercial", "compras", "pcp", "empresa"],
  estoque: ["almoxarifado", "comercial", "compras", "pcp"],
  cliente: ["comercial", "financeiro", "empresa"],
  pedido: ["comercial"],
} as const;

export type AcessoApp = { userId: string; pode: (modulo: string) => boolean; podeAlgum: (mods: readonly string[]) => boolean };

/** Sessão + checagem de módulo para as telas server do app (null = sem login). */
export async function acessoApp(): Promise<AcessoApp | null> {
  const session = await getSession();
  if (!session) return null;
  const admin = session.perfil === "ADMIN";
  const modulos = admin ? [] : await getUserModulos(session.sub);
  const pode = (m: string) => admin || hasModulo(modulos, m);
  return { userId: session.sub, pode, podeAlgum: (mods) => mods.some(pode) };
}

type Tom = "neutro" | "info" | "ok" | "alerta" | "perigo";
export const STATUS_PEDIDO: Record<string, { label: string; tom: Tom }> = {
  ORCAMENTO: { label: "Orçamento", tom: "neutro" },
  CONFIRMADO: { label: "Confirmado", tom: "info" },
  EM_AGENDAMENTO: { label: "Em agendamento", tom: "info" },
  CONCLUIDO: { label: "Concluído", tom: "ok" },
  CANCELADO: { label: "Cancelado", tom: "perigo" },
};
export const STATUS_ENTREGA: Record<string, { label: string; tom: Tom }> = {
  PENDENTE: { label: "Entrega pendente", tom: "alerta" },
  PARCIAL: { label: "Entrega parcial", tom: "info" },
  ENTREGUE: { label: "Entregue", tom: "ok" },
};
export const STATUS_FIN_PEDIDO: Record<string, { label: string; tom: Tom }> = {
  NAO_FATURADO: { label: "Não faturado", tom: "neutro" },
  A_RECEBER: { label: "A receber", tom: "alerta" },
  PARCIAL: { label: "Recebido em parte", tom: "info" },
  RECEBIDO: { label: "Recebido", tom: "ok" },
};
export const STATUS_MINUTA: Record<string, { label: string; tom: Tom }> = {
  PENDENTE: { label: "Pendente", tom: "alerta" },
  SAIU_PARA_ENTREGA: { label: "Saiu p/ entrega", tom: "info" },
  ENTREGUE: { label: "Entregue", tom: "ok" },
  CANCELADA: { label: "Cancelada", tom: "perigo" },
};
export const STATUS_CLIENTE: Record<string, { label: string; tom: Tom }> = {
  ATIVO: { label: "Ativo", tom: "ok" },
  INATIVO: { label: "Inativo", tom: "neutro" },
  PROSPECTO: { label: "Prospecto", tom: "info" },
};

export const num = (d: unknown) => Number(d ?? 0) || 0;

/** Quantidade em pt-BR, até 3 casas, sem zeros sobrando. */
export const fmtQtd = (n: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 }).format(n);

/** "Hoje" em São Paulo, como meia-noite UTC (mesma base das datas de vencimento). */
export function hojeUTC(): Date {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  return new Date(`${s}T00:00:00Z`);
}
