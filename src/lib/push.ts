import webpush from "web-push";
import { prismaSemEscopo } from "@/lib/prisma";

// Web Push do app mobile (PWA) — docs/mobile-web-prd.md.
//
// Toda notificação in-app (notificarUsuario) também vai por push para os
// aparelhos em que o usuário ativou as notificações (PushInscricao). Precisa
// das chaves VAPID nas variáveis de ambiente — sem elas o push fica desligado e
// nada mais muda:
//   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY → `npx web-push generate-vapid-keys`
//   VAPID_SUBJECT (opcional)             → "mailto:..." ou URL do ERP

let configurado: boolean | null = null;

export function chavePublicaPush(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

function configurar(): boolean {
  if (configurado !== null) return configurado;
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return (configurado = false);
  try {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:erp@localhost", pub, priv);
    configurado = true;
  } catch (e) {
    console.warn("[push] chaves VAPID inválidas — push desligado:", e);
    configurado = false;
  }
  return configurado;
}

export function pushConfigurado(): boolean {
  return configurar();
}

/**
 * Para onde o toque na notificação leva: telas que existem no app abrem nele;
 * o resto abre a tela do ERP (versão completa).
 */
const PEDE_APROVACAO = new Set([
  "COTACAO_APROVACAO_SOLICITADA", "PEDIDO_APROVACAO_SOLICITADA", "EXCLUSAO_COLABORADOR_SOLICITADA",
  "DESLIGAMENTO_SOLICITADO", "REQUISICAO_VAGA_SOLICITADA",
]);

export function linkNoApp(link: string | null | undefined, tipo: string): string {
  if (PEDE_APROVACAO.has(tipo) || link?.startsWith("/aprovacoes")) return "/m/aprovacoes";
  // SS nova aponta para o quadro de OS no desktop; no celular, a fila de SS.
  if (tipo.startsWith("MANUT_SS_")) return "/m/pcm/ss";
  if (!link) return "/m";
  if (link.startsWith("/pcm/solicitacoes")) return "/m/pcm/ss";
  if (link.startsWith("/pcm/os")) return "/m/pcm/os";
  if (link === "/pcm") return "/m/pcm";
  return link;
}

export type PushMensagem = { titulo: string; mensagem: string; link?: string | null; tipo: string };

/** Envia a todos os aparelhos inscritos do usuário (best-effort, não lança). */
export async function enviarPush(usuarioId: string, m: PushMensagem): Promise<{ enviados: number; falhas: number }> {
  return enviar({ usuarioId }, {
    title: m.titulo,
    body: m.mensagem,
    url: linkNoApp(m.link, m.tipo),
    // mesma pendência (tipo + link) substitui a anterior em vez de empilhar
    tag: `${m.tipo}|${m.link ?? ""}`,
  });
}

/**
 * Push para o "Minhas OS" do mecânico (link pessoal, sem login): aparelhos
 * inscritos pelo colaborador. `url` já é o destino final (ex.: /os/<link>?eu=…).
 */
export async function enviarPushColaborador(colaboradorId: string, m: { titulo: string; mensagem: string; url: string; tag: string; icone?: string }) {
  return enviar({ colaboradorId }, { title: m.titulo, body: m.mensagem, url: m.url, tag: m.tag, icon: m.icone ?? "/icons/os-192.png" });
}

async function enviar(
  where: { usuarioId: string } | { colaboradorId: string },
  conteudo: { title: string; body: string; url: string; tag: string; icon?: string },
): Promise<{ enviados: number; falhas: number }> {
  const out = { enviados: 0, falhas: 0 };
  if (!configurar()) return out;
  try {
    const inscricoes = await prismaSemEscopo.pushInscricao.findMany({ where });
    if (inscricoes.length === 0) return out;
    const payload = JSON.stringify(conteudo);
    await Promise.all(inscricoes.map(async (i) => {
      try {
        await webpush.sendNotification(
          { endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth } },
          payload,
          { TTL: 60 * 60 * 24, timeout: 5000 },
        );
        out.enviados++;
        await prismaSemEscopo.pushInscricao.update({ where: { id: i.id }, data: { ultimoEnvio: new Date() } }).catch(() => {});
      } catch (e) {
        out.falhas++;
        const status = (e as { statusCode?: number }).statusCode;
        // Inscrição expirada/revogada pelo navegador: some da lista.
        if (status === 404 || status === 410) {
          await prismaSemEscopo.pushInscricao.delete({ where: { id: i.id } }).catch(() => {});
        } else {
          console.warn("[push] envio falhou:", status ?? e);
        }
      }
    }));
  } catch (e) {
    console.warn("[push] falhou (não bloqueia):", e);
  }
  return out;
}
