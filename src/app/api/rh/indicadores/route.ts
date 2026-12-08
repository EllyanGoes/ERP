export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { DIMENSOES_ENTREVISTA, MOTIVOS_SAIDA } from "@/lib/rh-desligamento";

// GET /api/rh/indicadores?meses=12&setorId=&tipo=FUNCIONARIO|TODOS
// Turnover mensal = ((admissões + desligamentos) / 2) / headcount médio.
// Fonte: datas de admissão/demissão do cadastro (o histórico já as sincroniza);
// voluntário = pedido do colaborador; precoce = saiu com < 90 dias de casa.
// Motivos/notas: entrevistas de desligamento do período.
export async function GET(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const sp = new URL(req.url).searchParams;
  const meses = Math.min(36, Math.max(1, Number(sp.get("meses")) || 12));
  const setorId = sp.get("setorId") || null;
  const todos = sp.get("tipo") === "TODOS";
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;

  const colabs = await prismaSemEscopo.colaborador.findMany({
    where: { empresas: { some: { id: empresaId } }, ...(todos ? {} : { tipoColaborador: "FUNCIONARIO" }), ...(setorId ? { setorId } : {}) },
    select: {
      id: true, nome: true, ativo: true, dataAdmissao: true, dataDemissao: true, setorId: true, setor: { select: { nome: true } },
      eventos: { where: { tipo: "DEMISSAO" }, select: { data: true, motivo: true } },
      rhDesligamentos: { where: { status: { in: ["EM_ANDAMENTO", "CONCLUIDO"] } }, select: { iniciativa: true, dataDesligamento: true } },
    },
  });

  // Quem entra na conta: ativo (admissão desconhecida = antes de tudo) ou com demissão datada.
  const validos = colabs.filter((c) => c.ativo || c.dataDemissao);
  const qualidade = {
    ativosSemAdmissao: colabs.filter((c) => c.ativo && !c.dataAdmissao).length,
    inativosSemDemissao: colabs.filter((c) => !c.ativo && !c.dataDemissao).length,
  };
  const ativoEm = (c: (typeof validos)[number], dia: Date) =>
    (!c.dataAdmissao || c.dataAdmissao <= dia) && (!c.dataDemissao || c.dataDemissao > dia);
  const voluntario = (c: (typeof validos)[number]) => {
    const dia = c.dataDemissao?.toISOString().slice(0, 10);
    const rh = c.rhDesligamentos.find((d) => d.dataDesligamento.toISOString().slice(0, 10) === dia);
    if (rh) return rh.iniciativa === "COLABORADOR";
    const ev = c.eventos.find((e) => e.data.toISOString().slice(0, 10) === dia);
    return ev?.motivo === "PEDIDO";
  };
  const precoce = (c: (typeof validos)[number]) =>
    !!c.dataAdmissao && !!c.dataDemissao && (c.dataDemissao.getTime() - c.dataAdmissao.getTime()) / 86_400_000 < 90;

  const hoje = new Date();
  const serie: { mes: string; admissoes: number; desligamentos: number; voluntarios: number; precoces: number; hcInicio: number; hcFim: number; turnover: number | null }[] = [];
  for (let i = meses - 1; i >= 0; i--) {
    const ini = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - i, 1));
    const fim = new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + 1, 0, 23, 59, 59));
    const vesp = new Date(ini.getTime() - 1);
    const adm = validos.filter((c) => c.dataAdmissao && c.dataAdmissao >= ini && c.dataAdmissao <= fim);
    const des = validos.filter((c) => c.dataDemissao && c.dataDemissao >= ini && c.dataDemissao <= fim);
    const hcInicio = validos.filter((c) => ativoEm(c, vesp)).length;
    const hcFim = validos.filter((c) => ativoEm(c, fim)).length;
    const medio = (hcInicio + hcFim) / 2;
    serie.push({
      mes: ini.toISOString().slice(0, 7), admissoes: adm.length, desligamentos: des.length,
      voluntarios: des.filter(voluntario).length, precoces: des.filter(precoce).length, hcInicio, hcFim,
      turnover: medio > 0 ? Math.round(((adm.length + des.length) / 2 / medio) * 1000) / 10 : null,
    });
  }
  const inicioPeriodo = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - (meses - 1), 1));
  const desPeriodo = validos.filter((c) => c.dataDemissao && c.dataDemissao >= inicioPeriodo);
  const admPeriodo = validos.filter((c) => c.dataAdmissao && c.dataAdmissao >= inicioPeriodo);
  const hcMedioPeriodo = serie.reduce((s, m) => s + (m.hcInicio + m.hcFim) / 2, 0) / serie.length;
  const totais = {
    headcountAtual: validos.filter((c) => ativoEm(c, hoje)).length,
    admissoes: admPeriodo.length, desligamentos: desPeriodo.length,
    voluntarios: desPeriodo.filter(voluntario).length, precoces: desPeriodo.filter(precoce).length,
    turnoverMedioMensal: serie.filter((m) => m.turnover != null).length ? Math.round((serie.reduce((s, m) => s + (m.turnover ?? 0), 0) / serie.filter((m) => m.turnover != null).length) * 10) / 10 : null,
    turnoverPeriodo: hcMedioPeriodo > 0 ? Math.round(((admPeriodo.length + desPeriodo.length) / 2 / hcMedioPeriodo) * 1000) / 10 : null,
  };

  // Por setor (período).
  const setores = new Map<string, { setor: string; headcount: number; desligamentos: number; voluntarios: number; precoces: number }>();
  for (const c of validos) {
    const k = c.setor?.nome ?? "Sem setor";
    const s = setores.get(k) ?? { setor: k, headcount: 0, desligamentos: 0, voluntarios: 0, precoces: 0 };
    if (ativoEm(c, hoje)) s.headcount++;
    if (c.dataDemissao && c.dataDemissao >= inicioPeriodo) { s.desligamentos++; if (voluntario(c)) s.voluntarios++; if (precoce(c)) s.precoces++; }
    setores.set(k, s);
  }

  // Entrevistas do período.
  const entrevistas = await prismaSemEscopo.rhEntrevistaDesligamento.findMany({
    where: { desligamento: { empresaId, dataDesligamento: { gte: inicioPeriodo }, colaboradorId: { in: validos.map((c) => c.id) } } },
    select: { recusou: true, motivoPrincipal: true, motivosSecundarios: true, notas: true, voltaria: true, recomendaria: true },
  });
  const respondidas = entrevistas.filter((e) => !e.recusou);
  const motivos = Object.entries(MOTIVOS_SAIDA).map(([k, m]) => ({
    motivo: k, label: m.label, lado: m.lado,
    principal: respondidas.filter((e) => e.motivoPrincipal === k).length,
    secundario: respondidas.filter((e) => e.motivosSecundarios.includes(k)).length,
  })).filter((m) => m.principal + m.secundario > 0).sort((a, b) => b.principal - a.principal || b.secundario - a.secundario);
  const notas = Object.entries(DIMENSOES_ENTREVISTA).map(([k, label]) => {
    const vals = respondidas.map((e) => Number((e.notas as Record<string, number> | null)?.[k])).filter((v) => v >= 1 && v <= 5);
    return { dimensao: k, label, media: vals.length ? Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 10) / 10 : null, respostas: vals.length };
  });
  const pct = (campo: "voltaria" | "recomendaria") => {
    const r = respondidas.filter((e) => e[campo]);
    return r.length ? Math.round((r.filter((e) => e[campo] === "SIM").length / r.length) * 100) : null;
  };

  return NextResponse.json({
    data: {
      serie, totais, qualidade,
      setores: Array.from(setores.values()).sort((a, b) => b.desligamentos - a.desligamentos || b.headcount - a.headcount),
      entrevistas: { total: entrevistas.length, recusas: entrevistas.length - respondidas.length, coberturaDesligamentos: desPeriodo.length, motivos, notas, voltariaPct: pct("voltaria"), recomendariaPct: pct("recomendaria") },
    },
  });
}
