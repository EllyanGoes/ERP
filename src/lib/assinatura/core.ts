// Assinatura eletrônica avançada — núcleo (hash, código de verificação, OTP e
// trilha de auditoria encadeada). Ver AssinaturaEletronica no schema.
import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prismaSemEscopo } from "@/lib/prisma";

export const OTP_VALIDADE_MIN = 10;
export const OTP_MAX_TENTATIVAS = 5;
export const OTP_MAX_ENVIOS = 5;
export const OTP_INTERVALO_REENVIO_S = 60;
/** Depois de validar o código, o signatário tem este prazo p/ concluir (selfie + traço). */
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

// Sem 0/O/1/I/L p/ ditar sem erro.
const ALFABETO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/** Código público de verificação: XXXX-XXXX-XXXX (~60 bits). */
export function novoCodigoVerificacao(): string {
  const bloco = () => Array.from({ length: 4 }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");
  return `${bloco()}-${bloco()}-${bloco()}`;
}

function segredoOtp(): string {
  const s = process.env.JWT_SECRET || process.env.PROCESSOS_CRED_KEY;
  if (!s) throw new Error("Servidor sem segredo configurado (JWT_SECRET).");
  return s;
}
export const novoOtp = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
/** O código nunca é gravado em claro: HMAC(id da assinatura + código). */
export const hashOtp = (assinaturaId: string, codigo: string) => createHmac("sha256", segredoOtp()).update(`${assinaturaId}:${codigo}`).digest("hex");
export function otpConfere(assinaturaId: string, codigo: string, gravado: string): boolean {
  const a = Buffer.from(hashOtp(assinaturaId, codigo.replace(/\D/g, "")), "hex"), b = Buffer.from(gravado, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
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
export async function registrarEvento(tx: Tx, assinaturaId: string, tipo: string, dados: Record<string, unknown> | null = null, ip: string | null = null) {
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
    if (sha256(`${ant}|${e.seq}|${e.tipo}|${jsonCanonico(e.dados)}|${e.ip ?? ""}|${e.criadoEm.toISOString()}`) !== e.hash) return false;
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
