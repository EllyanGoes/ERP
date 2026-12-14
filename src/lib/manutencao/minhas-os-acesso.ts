// Acesso ao app do mecânico ("Minhas OS", sem login do ERP).
//
// O link pessoal (/minhas-os/<token>, HMAC do colaborador + versão) é o CONVITE.
// Para usar, o celular entra com o PIN do mecânico (4 a 6 números, criado no
// primeiro acesso) e fica conectado: um cookie httpOnly guarda um segredo
// aleatório e o banco guarda só o hash (MinhasOsAparelho). O PCM vê e desconecta
// os celulares, zera o PIN e gera link novo (versão +1 invalida o anterior).
// 5 PINs errados travam o acesso por 15 min e avisam o PCM.
import { createHash, randomBytes } from "crypto";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { lerTokenMinhasOS } from "@/lib/manutencao/backlog-executante";
import { notificarUsuario } from "@/lib/notificacoes";

export type ColaboradorDoLink = { id: string; nome: string; empresaIds: string[]; aparelhoId: string | null };
export type LinkMecanico = { id: string; nome: string; empresaIds: string[]; temPin: boolean; bloqueadoAte: Date | null };

const VALIDADE_DIAS = 90;
const MAX_FALHAS = 5;
const BLOQUEIO_MIN = 15;
const DIA = 86_400_000;

/** Nome do cookie do celular (um por colaborador: celular compartilhado não mistura). */
export const cookieAparelho = (colaboradorId: string) => `mos_${colaboradorId}`;
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** Link válido (assinatura, versão vigente, colaborador ativo) — ainda sem conferir o celular. */
export async function linkDoMecanico(token: string): Promise<LinkMecanico | null> {
  const t = lerTokenMinhasOS(token);
  if (!t) return null;
  const c = await prismaSemEscopo.colaborador.findUnique({
    where: { id: t.id },
    select: {
      id: true, nome: true, ativo: true, minhasOsLinkVersao: true, minhasOsPinHash: true, minhasOsBloqueadoAte: true,
      empresas: { select: { id: true } },
    },
  });
  if (!c?.ativo || c.minhasOsLinkVersao !== t.versao) return null;
  const empresaIds = c.empresas.map((e) => e.id);
  const bloqueado = c.minhasOsBloqueadoAte && c.minhasOsBloqueadoAte > new Date() ? c.minhasOsBloqueadoAte : null;
  return { id: c.id, nome: c.nome, empresaIds: empresaIds.length ? empresaIds : [EMPRESA_PADRAO_ID], temPin: !!c.minhasOsPinHash, bloqueadoAte: bloqueado };
}

/** Celular conectado (cookie válido e não expirado) deste colaborador, ou null. */
export async function aparelhoConectado(colaboradorId: string): Promise<{ id: string } | null> {
  const valor = cookies().get(cookieAparelho(colaboradorId))?.value;
  if (!valor || valor.length < 32) return null;
  const ap = await prismaSemEscopo.minhasOsAparelho.findUnique({
    where: { tokenHash: hashToken(valor) },
    select: { id: true, colaboradorId: true, expiraEm: true, ultimoUso: true },
  });
  const agora = Date.now();
  if (!ap || ap.colaboradorId !== colaboradorId || ap.expiraEm.getTime() < agora) return null;
  // Uso renova a validade (90 dias sem abrir = entra com o PIN de novo). Grava no máx. 1x/hora.
  if (agora - ap.ultimoUso.getTime() > 3_600_000) {
    await prismaSemEscopo.minhasOsAparelho.update({
      where: { id: ap.id }, data: { ultimoUso: new Date(agora), expiraEm: new Date(agora + VALIDADE_DIAS * DIA) },
    }).catch(() => null);
  }
  return { id: ap.id };
}

/**
 * Colaborador do link — o que as telas e APIs do app usam. null = link
 * inválido/antigo ou colaborador inativo. O PIN foi DESLIGADO (14/12, pedido do
 * dono): o link pessoal basta; se vazar, o PCM gera link novo. aparelhoId só
 * existe se o celular tinha entrado com PIN antes.
 */
export async function colaboradorDoLink(token: string): Promise<ColaboradorDoLink | null> {
  const link = await linkDoMecanico(token);
  if (!link) return null;
  const ap = await aparelhoConectado(link.id);
  return { id: link.id, nome: link.nome, empresaIds: link.empresaIds, aparelhoId: ap?.id ?? null };
}

/** PIN aceitável: 4 a 6 números, sem todos iguais nem sequência (1234, 4321…). */
export function pinFraco(pin: string): string | null {
  if (!/^\d{4,6}$/.test(pin)) return "O PIN tem de 4 a 6 números.";
  if (/^(\d)\1+$/.test(pin)) return "Não use todos os números iguais.";
  const d = pin.split("").map(Number);
  const passo = d[1] - d[0];
  if (Math.abs(passo) === 1 && d.every((x, i) => i === 0 || x - d[i - 1] === passo)) return "Não use sequência (como 1234).";
  return null;
}

export type ResultadoEntrada =
  | { ok: true; cookie: { nome: string; valor: string; maxAge: number } }
  | { ok: false; status: number; erro: string; restantes?: number; bloqueadoAte?: string };

/**
 * Entrada pelo PIN. Sem PIN cadastrado, `pin` cria o PIN (primeiro acesso);
 * com PIN, confere. Sucesso conecta este celular (novo MinhasOsAparelho).
 */
export async function entrarComPin(link: LinkMecanico, pin: string, nomeAparelho: string | null): Promise<ResultadoEntrada> {
  if (link.bloqueadoAte) {
    return { ok: false, status: 429, erro: "Muitas tentativas erradas. Tente de novo mais tarde ou peça ao PCM para liberar.", bloqueadoAte: link.bloqueadoAte.toISOString() };
  }
  if (!link.temPin) {
    const fraco = pinFraco(pin);
    if (fraco) return { ok: false, status: 422, erro: fraco };
    const hash = await bcrypt.hash(pin, 10);
    // Só grava se ainda não houver PIN (dois celulares no primeiro acesso: vale o primeiro).
    const r = await prismaSemEscopo.colaborador.updateMany({ where: { id: link.id, minhasOsPinHash: null }, data: { minhasOsPinHash: hash, minhasOsPinFalhas: 0 } });
    if (r.count === 0) return { ok: false, status: 409, erro: "O PIN acabou de ser criado em outro celular. Entre com ele." };
  } else {
    const c = await prismaSemEscopo.colaborador.findUnique({ where: { id: link.id }, select: { minhasOsPinHash: true, minhasOsPinFalhas: true } });
    const confere = !!c?.minhasOsPinHash && /^\d{4,6}$/.test(pin) && (await bcrypt.compare(pin, c.minhasOsPinHash));
    if (!confere) {
      const falhas = (c?.minhasOsPinFalhas ?? 0) + 1;
      if (falhas >= MAX_FALHAS) {
        const ate = new Date(Date.now() + BLOQUEIO_MIN * 60_000);
        await prismaSemEscopo.colaborador.update({ where: { id: link.id }, data: { minhasOsPinFalhas: 0, minhasOsBloqueadoAte: ate } });
        avisarPcmBloqueio(link).catch(() => null);
        return { ok: false, status: 429, erro: `PIN errado ${MAX_FALHAS} vezes. O acesso ficou travado por ${BLOQUEIO_MIN} minutos e o PCM foi avisado.`, bloqueadoAte: ate.toISOString() };
      }
      await prismaSemEscopo.colaborador.update({ where: { id: link.id }, data: { minhasOsPinFalhas: falhas } });
      return { ok: false, status: 401, erro: "PIN errado.", restantes: MAX_FALHAS - falhas };
    }
    await prismaSemEscopo.colaborador.update({ where: { id: link.id }, data: { minhasOsPinFalhas: 0, minhasOsBloqueadoAte: null } });
  }
  const segredo = randomBytes(32).toString("base64url");
  await prismaSemEscopo.minhasOsAparelho.create({
    data: { colaboradorId: link.id, tokenHash: hashToken(segredo), nome: nomeAparelho?.slice(0, 80) || null, expiraEm: new Date(Date.now() + VALIDADE_DIAS * DIA) },
  });
  // Cookie longo; quem manda na validade é o banco (expiraEm, renovado no uso).
  return { ok: true, cookie: { nome: cookieAparelho(link.id), valor: segredo, maxAge: 400 * 86_400 } };
}

/** "Sair deste celular": apaga o aparelho do cookie (e as inscrições de aviso dele). */
export async function sairDoAparelho(colaboradorId: string): Promise<void> {
  const valor = cookies().get(cookieAparelho(colaboradorId))?.value;
  if (!valor) return;
  await prismaSemEscopo.minhasOsAparelho.deleteMany({ where: { colaboradorId, tokenHash: hashToken(valor) } });
}

/** Nome legível do celular a partir do User-Agent (só para o PCM reconhecer na lista). */
export function nomeDoAparelho(ua: string | null): string | null {
  if (!ua) return null;
  const so = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? (/Android[^;)]*;\s*([^;)]+?)(?:\s+Build|\))/.exec(ua)?.[1]?.trim() || "Android") : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : "Outro";
  const nav = /SamsungBrowser/.test(ua) ? "Samsung Internet" : /CriOS|Chrome/.test(ua) ? "Chrome" : /FxiOS|Firefox/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : null;
  return nav ? `${so} · ${nav}` : so;
}

async function avisarPcmBloqueio(link: LinkMecanico) {
  const usuarios = await prismaSemEscopo.usuario.findMany({
    where: { ativo: true, permissoes: { some: { modulo: { startsWith: "pcm" } } }, empresas: { some: { empresaId: { in: link.empresaIds } } } },
    select: { id: true },
    take: 30,
  });
  for (const u of usuarios) {
    await notificarUsuario({
      usuarioId: u.id,
      tipo: "MANUT_MINHAS_OS_BLOQUEIO",
      titulo: `App do mecânico travado — ${link.nome}`,
      mensagem: `${MAX_FALHAS} PINs errados no app "Minhas OS". Se não foi ele, gere um link novo em Manutenção › Backlog por executante.`,
      link: "/pcm/relatorios",
    });
  }
}
