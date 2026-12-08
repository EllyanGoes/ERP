export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { notificarUsuario, marcarNotificacoesLidasPorLink } from "@/lib/notificacoes";
import { sendTelegramDM, escMD } from "@/lib/telegram";
import { efetivarDesligamentosVencidos } from "@/lib/rh-desligamento";
import { situacaoAdmissao } from "@/lib/rh-admissao";
import { anonimizarCandidatosVencidos } from "@/lib/rh-recrutamento";

/**
 * Cron diário do ciclo de vida (RH):
 *  - efetiva os desligamentos cuja data chegou (DEMISSAO no histórico);
 *  - avisa o gestor (ou o RH) dos marcos de experiência em 10, 5 e 1 dia e vencidos;
 *  - resume ao RH: rescisões no prazo crítico, admissões perto do início com
 *    bloqueio (sem ASO/documentos) e desligados com acesso ao ERP.
 * Protegido por CRON_SECRET.
 */
const DIA = 86_400_000;
const fmt = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "UTC" });

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const efetivados = await efetivarDesligamentosVencidos(null);
  // LGPD: candidatos com retenção vencida (12 meses do último contato) e sem processo aberto.
  const anonimizados = await anonimizarCandidatosVencidos().catch((e) => { console.error("[cron rh-ciclo] anonimizar", e); return 0; });
  const hoje = new Date();
  const empresas = await prismaSemEscopo.empresa.findMany({ select: { id: true, nomeFantasia: true, razaoSocial: true } });
  const rhUsuarios = await prismaSemEscopo.usuario.findMany({
    where: { ativo: true, convidado: false, permissoes: { some: { modulo: { startsWith: "rh" } } } },
    select: { id: true, colaborador: { select: { telegramChatId: true } }, empresas: { select: { empresaId: true } } },
  });
  const enviar = async (usuarioId: string, chat: string | null | undefined, tipo: string, titulo: string, linhas: string[], link: string) => {
    await marcarNotificacoesLidasPorLink(usuarioId, link, tipo).catch(() => {});
    await notificarUsuario({ usuarioId, tipo, titulo, mensagem: linhas.slice(0, 8).join("\n") + (linhas.length > 8 ? `\n… e mais ${linhas.length - 8}` : ""), link }).catch(() => {});
    if (chat) await sendTelegramDM(chat, { text: [`🧑‍💼 *${escMD(titulo)}*`, "", ...linhas.slice(0, 8).map((l) => escMD(`• ${l}`))].join("\n") }).catch(() => {});
  };

  const resumo: Record<string, unknown>[] = [];
  for (const emp of empresas) {
    const rhDaEmpresa = rhUsuarios.filter((u) => u.empresas.some((e) => e.empresaId === emp.id));

    // 1) Experiência: aviso ao gestor em 10/5/1 dia e no vencimento (sem repetir o mesmo degrau).
    const marcos = await prismaSemEscopo.rhExperienciaDecisao.findMany({
      where: { empresaId: emp.id, decisao: null, venceEm: { lte: new Date(hoje.getTime() + 10 * DIA) }, colaborador: { ativo: true } },
      include: { colaborador: { select: { nome: true } }, admissao: { select: { gestorId: true } } },
    });
    const experienciaRh: string[] = [];
    for (const m of marcos) {
      const dias = Math.ceil((m.venceEm.getTime() - hoje.getTime()) / DIA);
      const degrau = dias <= 0 ? 0 : dias <= 1 ? 1 : dias <= 5 ? 5 : 10;
      const linha = `${m.colaborador.nome}: ${m.marco}º marco da experiência ${dias < 0 ? `venceu em ${fmt(m.venceEm)} sem decisão` : dias === 0 ? "vence hoje" : `vence em ${dias} dia(s) (${fmt(m.venceEm)})`}`;
      experienciaRh.push(linha);
      if (m.avisoDias === degrau) continue;
      if (m.admissao?.gestorId) {
        const g = await prismaSemEscopo.usuario.findUnique({ where: { id: m.admissao.gestorId }, select: { id: true, ativo: true, colaborador: { select: { telegramChatId: true } } } });
        if (g?.ativo) await enviar(g.id, g.colaborador?.telegramChatId, "RH_EXPERIENCIA", "Decidir a experiência", [linha, "Efetivar, prorrogar ou encerrar em RH › Experiência."], "/rh/experiencia");
      }
      await prismaSemEscopo.rhExperienciaDecisao.update({ where: { id: m.id }, data: { avisoDias: degrau } });
    }

    // 2) Rescisão: prazo legal em ≤ 3 dias (ou vencido) sem a data de pagamento.
    const rescisoes = await prismaSemEscopo.rhDesligamento.findMany({
      where: { empresaId: emp.id, status: { in: ["EM_ANDAMENTO", "CONCLUIDO"] }, rescisaoPagaEm: null, prazoRescisao: { not: null, lte: new Date(hoje.getTime() + 3 * DIA) } },
      select: { numero: true, prazoRescisao: true, colaborador: { select: { nome: true } } },
    });

    // 3) Admissões a ≤ 2 dias do início (ou já passadas) com bloqueio.
    const admissoes = await prismaSemEscopo.rhAdmissao.findMany({
      where: { empresaId: emp.id, status: "EM_ANDAMENTO", dataPrevistaInicio: { lte: new Date(hoje.getTime() + 2 * DIA) } },
      select: { id: true, numero: true, nome: true, dataPrevistaInicio: true },
    });
    const admissoesLinhas: string[] = [];
    for (const a of admissoes) {
      const s = await situacaoAdmissao(a.id);
      if (s && !s.podeConcluir) admissoesLinhas.push(`${a.numero} ${a.nome} (início ${fmt(a.dataPrevistaInicio)}): ${s.bloqueios.join("; ")}`);
      else if (a.dataPrevistaInicio < hoje) admissoesLinhas.push(`${a.numero} ${a.nome}: começou em ${fmt(a.dataPrevistaInicio)} e a admissão não foi concluída (CLT art. 41)`);
    }

    // 4) Desligado (pelo processo) com usuário do ERP ativo.
    const comAcesso = await prismaSemEscopo.rhDesligamento.findMany({
      where: { empresaId: emp.id, efetivadoEm: { not: null }, status: { in: ["EM_ANDAMENTO", "CONCLUIDO"] }, colaborador: { ativo: false, usuario: { ativo: true } } },
      select: { numero: true, colaborador: { select: { nome: true } } },
    });

    const linhas = [
      ...rescisoes.map((d) => `Rescisão ${d.numero} ${d.colaborador.nome}: prazo ${fmt(d.prazoRescisao!)}${d.prazoRescisao! < hoje ? " — VENCIDO" : ""}, sem data de pagamento`),
      ...admissoesLinhas,
      ...comAcesso.map((d) => `${d.colaborador.nome} (${d.numero}) desligado com acesso ao ERP ativo`),
      ...experienciaRh,
    ];
    resumo.push({ empresa: emp.id, rescisoes: rescisoes.length, admissoes: admissoesLinhas.length, comAcesso: comAcesso.length, experiencia: experienciaRh.length });
    if (linhas.length === 0) continue;
    const titulo = `RH ${emp.nomeFantasia || emp.razaoSocial}: ${linhas.length} pendência(s) do ciclo`;
    for (const u of rhDaEmpresa) await enviar(u.id, u.colaborador?.telegramChatId, "RH_PENDENCIAS", titulo, linhas, "/rh/desligamentos");
  }
  return NextResponse.json({ ok: true, efetivados, anonimizados, resumo });
}
