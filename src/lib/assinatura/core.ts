// Assinatura eletrônica avançada — núcleo (hash, código de verificação, link,
// identidade por CPF e trilha de auditoria encadeada). Ver AssinaturaEletronica no schema.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prismaSemEscopo } from "@/lib/prisma";

/** Link mandado ao celular do colaborador vale este tempo. */
export const LINK_VALIDADE_H = 48;
/** Tentativas de CPF errado antes de travar (o técnico gera outro link). */
export const MAX_TENTATIVAS_IDENTIDADE = 5;
/** Depois de confirmar a identidade, o signatário tem este prazo p/ concluir (selfie + traço). */
export const JANELA_CONCLUSAO_MIN = 30;

export const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

/** JSON com chaves ordenadas (o mesmo conteúdo gera sempre o mesmo hash). */
export function jsonCanonico(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(jsonCanonico).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${jsonCanonico(o[k])}`).join(",")}}`;
}

/**
 * Números com muitas casas (ex.: precisão do GPS 13.534000396728516) voltam do
 * jsonb arredondados na última casa e quebram o hash. Tudo que vai p/ o hash E
 * p/ o banco passa por aqui antes: decimais ficam com 12 algarismos significativos.
 */
export function normalizarNumeros<T>(v: T): T {
  if (typeof v === "number") return (Number.isInteger(v) || !Number.isFinite(v) ? v : Number(v.toPrecision(12))) as T;
  if (v === null || typeof v !== "object" || v instanceof Date) return v;
  if (Array.isArray(v)) return v.map(normalizarNumeros) as T;
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, normalizarNumeros(x)])) as T;
}

/** Hash dos eventos gravados ANTES da normalização: o decimal veio de float32
 *  (precisão do GPS) e o jsonb o devolveu arredondado na 16ª casa — Math.fround
 *  recupera o valor exato original. Só serve p/ conferir, nunca p/ gravar. */
function numerosFloat32(v: unknown): unknown {
  if (typeof v === "number") { const f = Math.fround(v); return !Number.isInteger(v) && Math.abs(f - v) <= Math.abs(v) * 1e-14 ? f : v; }
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(numerosFloat32);
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, numerosFloat32(x)]));
}

// Sem 0/O/1/I/L p/ ditar sem erro.
const ALFABETO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/** Código público de verificação: XXXX-XXXX-XXXX (~60 bits). */
export function novoCodigoVerificacao(): string {
  const bloco = () => Array.from({ length: 4 }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");
  return `${bloco()}-${bloco()}-${bloco()}`;
}

/** Token do link (256 bits, base64url). No banco só o SHA-256 dele. */
export const novoTokenLink = () => randomBytes(32).toString("base64url");
export const hashToken = (t: string) => sha256(`link:${t}`);
/** CPF digitado confere com o do cadastro (só dígitos, comparação em tempo constante). */
export function cpfConfere(digitado: string, cadastro: string | null | undefined): boolean {
  const a = Buffer.from(digitado.replace(/\D/g, "")), b = Buffer.from((cadastro ?? "").replace(/\D/g, ""));
  return b.length === 11 && a.length === b.length && timingSafeEqual(a, b);
}

/** Celular BR → 55 + DDD + número (só dígitos). null se não parecer celular. */
export function celularBr(tel: string | null | undefined): string | null {
  let d = (tel ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) d = d.slice(2);
  if (d.length !== 11 || d[2] !== "9") return null;
  return `55${d}`;
}
/** "(96) 9••••-4567" */
export function mascararCelular(tel: string | null | undefined): string {
  const d = (tel ?? "").replace(/\D/g, "").replace(/^55/, "");
  if (d.length < 10) return "—";
  return `(${d.slice(0, 2)}) ${d[2]}••••-${d.slice(-4)}`;
}
/** "•••.456.789-••" (LGPD: a verificação pública não expõe o CPF inteiro). */
export function mascararCpf(cpf: string | null | undefined): string {
  const d = (cpf ?? "").replace(/\D/g, "");
  if (d.length !== 11) return "—";
  return `•••.${d.slice(3, 6)}.${d.slice(6, 9)}-••`;
}

type Tx = Prisma.TransactionClient | typeof prismaSemEscopo;

/**
 * Acrescenta um evento à trilha (encadeado ao anterior). O 1º evento encadeia
 * no conteudoHash da assinatura. A tabela recusa UPDATE/DELETE (trigger).
 */
export async function registrarEvento(tx: Tx, assinaturaId: string, tipo: string, dadosIn: Record<string, unknown> | null = null, ip: string | null = null) {
  const dados = dadosIn ? normalizarNumeros(dadosIn) : null;
  const ult = await tx.assinaturaEvento.findFirst({ where: { assinaturaId }, orderBy: { seq: "desc" }, select: { seq: true, hash: true } });
  const base = ult ? null : await tx.assinaturaEletronica.findUnique({ where: { id: assinaturaId }, select: { conteudoHash: true } });
  const seq = (ult?.seq ?? 0) + 1;
  const hashAnterior = ult?.hash ?? base?.conteudoHash ?? "";
  const criadoEm = new Date();
  const hash = sha256(`${hashAnterior}|${seq}|${tipo}|${jsonCanonico(dados)}|${ip ?? ""}|${criadoEm.toISOString()}`);
  return tx.assinaturaEvento.create({ data: { assinaturaId, seq, tipo, dados: (dados ?? undefined) as Prisma.InputJsonValue | undefined, ip, criadoEm, hashAnterior, hash } });
}

/** Confere a cadeia inteira (verificação pública/interna). */
export async function cadeiaIntegra(assinaturaId: string): Promise<boolean> {
  const a = await prismaSemEscopo.assinaturaEletronica.findUnique({ where: { id: assinaturaId }, select: { conteudo: true, conteudoHash: true } });
  if (!a || sha256(jsonCanonico(a.conteudo)) !== a.conteudoHash) return false;
  const evs = await prismaSemEscopo.assinaturaEvento.findMany({ where: { assinaturaId }, orderBy: { seq: "asc" } });
  let ant = a.conteudoHash;
  for (let i = 0; i < evs.length; i++) {
    const e = evs[i];
    if (e.seq !== i + 1 || e.hashAnterior !== ant) return false;
    const h = (d: unknown) => sha256(`${ant}|${e.seq}|${e.tipo}|${jsonCanonico(d)}|${e.ip ?? ""}|${e.criadoEm.toISOString()}`);
    if (h(e.dados) !== e.hash && h(numerosFloat32(e.dados)) !== e.hash) return false;
    ant = e.hash;
  }
  return true;
}

/** IP real do cliente atrás da Vercel. */
export function ipDaRequisicao(h: Headers): string | null {
  return h.get("x-real-ip") || h.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

export const TZ = "America/Sao_Paulo";
export const fmtDataHora = (d: Date) => d.toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
