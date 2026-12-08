export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { notificarUsuario } from "@/lib/notificacoes";
import { statusDerivado } from "@/lib/documentos";
import { sendTelegramMessage, escMD } from "@/lib/telegram";

/**
 * Cron diário: recomputa status por validade, notifica responsáveis em marcos
 * (diasAlerta, 7d, 1d, vencimento e toda segunda depois de vencido) e manda o
 * resumo dos críticos no Telegram. Protegido por CRON_SECRET.
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const docs = await prismaSemEscopo.documento.findMany({
    where: { validade: { not: null }, status: { notIn: ["ARQUIVADO"] } },
    include: { categoria: true },
  });
  const empresas = await prismaSemEscopo.empresa.findMany({ select: { id: true, nomeFantasia: true, razaoSocial: true } });
  const nomeEmpresa = new Map(empresas.map((e) => [e.id, e.nomeFantasia || e.razaoSocial]));

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  let notificados = 0;
  const criticos: string[] = [];

  for (const d of docs) {
    const diasAlerta = d.diasAlerta ?? d.categoria.diasAlerta;
    const novoStatus = statusDerivado(d.status, d.validade, diasAlerta);
    if (novoStatus !== d.status) {
      await prismaSemEscopo.documento.update({ where: { id: d.id }, data: { status: novoStatus } });
    }
    if (novoStatus !== "VENCE_EM_BREVE" && novoStatus !== "VENCIDO") continue;

    const v = new Date(d.validade!);
    v.setHours(0, 0, 0, 0);
    const dias = Math.round((v.getTime() - hoje.getTime()) / 86_400_000);
    const empresaNome = nomeEmpresa.get(d.empresaId) ?? "";

    // Marcos: exatamente diasAlerta/7/1/0; vencido → toda segunda-feira
    const marco = dias === diasAlerta || dias === 7 || dias === 1 || dias === 0 || (dias < 0 && hoje.getDay() === 1);
    if (!marco) {
      if (dias <= 7) criticos.push(`• ${d.titulo} (${empresaNome}) — ${dias < 0 ? `vencido há ${-dias}d` : dias === 0 ? "vence HOJE" : `vence em ${dias}d`}`);
      continue;
    }

    if (d.responsavelId) {
      await notificarUsuario({
        usuarioId: d.responsavelId,
        tipo: "DOCUMENTO_VENCIMENTO",
        titulo: dias < 0 ? `Documento vencido: ${d.titulo}` : `Documento vence ${dias === 0 ? "hoje" : `em ${dias} dia${dias > 1 ? "s" : ""}`}`,
        mensagem: `${d.titulo}${d.numero ? ` (${d.numero})` : ""} — ${empresaNome}. Validade: ${v.toLocaleDateString("pt-BR")}.`,
        link: `/documentos/${d.id}`,
      });
      notificados++;
    }
    criticos.push(`• ${d.titulo} (${empresaNome}) — ${dias < 0 ? `vencido há ${-dias}d` : dias === 0 ? "vence HOJE" : `vence em ${dias}d`}`);
  }

  if (criticos.length > 0) {
    await sendTelegramMessage({
      text: `📄 *Documentos — vencimentos*\n${escMD(Array.from(new Set(criticos)).slice(0, 20).join("\n"))}`,
    }).catch((e) => console.warn("[documentos] telegram falhou:", e));
  }

  const certificados = await avisarCertificados(nomeEmpresa).catch((e) => { console.warn("[certificados] aviso falhou:", e); return 0; });

  return NextResponse.json({ ok: true, avaliados: docs.length, notificados, criticos: criticos.length, certificados });
}

// Certificados A1 EM USO (selo) vencendo: avisa os ADMIN no sino nos marcos
// 60/30/15/7/3/1/0 dias e quando já venceu (Telegram junto).
const MARCOS_CERT = [60, 30, 15, 7, 3, 1, 0];
async function avisarCertificados(nomeEmpresa: Map<string, string>) {
  const certs = await prismaSemEscopo.certificadoDigital.findMany({ where: { ativo: true }, select: { id: true, empresaId: true, titular: true, validoAte: true } });
  const admins = await prismaSemEscopo.usuario.findMany({ where: { ativo: true, perfil: "ADMIN" }, select: { id: true } });
  let n = 0;
  for (const c of certs) {
    const dias = Math.ceil((c.validoAte.getTime() - Date.now()) / 86_400_000);
    if (!MARCOS_CERT.includes(dias) && !(dias < 0 && dias % 7 === 0)) continue;
    const emp = nomeEmpresa.get(c.empresaId) ?? c.empresaId;
    const quando = dias < 0 ? `venceu há ${-dias} dia(s)` : dias === 0 ? "vence HOJE" : `vence em ${dias} dia(s)`;
    const titulo = `Certificado digital ${quando}`;
    const mensagem = `${c.titular} (${emp}) — ${c.validoAte.toLocaleDateString("pt-BR")}. Renove e envie o novo em Configurações → Certificados digitais; sem ele os termos assinados saem sem selo.`;
    for (const a of admins) await notificarUsuario({ usuarioId: a.id, tipo: "CERTIFICADO_VENCENDO", titulo, mensagem, link: "/admin/certificados" }).catch(() => {});
    await sendTelegramMessage({ text: `🔐 *${escMD(titulo)}*\n${escMD(mensagem)}` }).catch(() => {});
    n++;
  }
  return n;
}
