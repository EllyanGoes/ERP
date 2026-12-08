export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { DIMENSOES_ENTREVISTA, MOTIVOS_SAIDA } from "@/lib/rh-desligamento";

// GET /api/rh/indicadores?meses=12&setorId=&tipo=FUNCIONARIO|TODOS
// Turnover mensal = ((admissões + desligamentos) / 2) / headcount médio.
// Fonte: eventos ADMISSAO/DEMISSAO do histórico + datas do cadastro (recontratação = 2 vínculos);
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
      eventos: { where: { tipo: { in: ["ADMISSAO", "DEMISSAO"] } }, select: { tipo: true, data: true, motivo: true } },
      rhDesligamentos: { where: { status: { in: ["EM_ANDAMENTO", "CONCLUIDO"] } }, select: { iniciativa: true, dataDesligamento: true } },
      rhAdmissoes: { where: { status: "EM_ANDAMENTO" }, select: { id: true } },
    },
  });

  // Vínculos por colaborador: marcas de entrada/saída do histórico (ADMISSAO/DEMISSAO)
  // + datas do cadastro — recontratação limpa a demissão do cadastro, o evento não.
  type Marca = { tipo: "A" | "D"; data: Date; motivo?: string | null };
  const diaIso = (d: Date) => d.toISOString().slice(0, 10);
  const pessoas = colabs
    .filter((c) => !(c.rhAdmissoes.length && !c.ativo && !c.dataAdmissao)) // pré-admissão não conta
    .map((c) => {
      const m = new Map<string, Marca>();
      for (const e of c.eventos) m.set(`${e.tipo === "ADMISSAO" ? "A" : "D"}${diaIso(e.data)}`, { tipo: e.tipo === "ADMISSAO" ? "A" : "D", data: e.data, motivo: e.motivo });
      if (c.dataAdmissao && !m.has(`A${diaIso(c.dataAdmissao)}`)) m.set(`A${diaIso(c.dataAdmissao)}`, { tipo: "A", data: c.dataAdmissao });
      if (c.dataDemissao && !m.has(`D${diaIso(c.dataDemissao)}`)) m.set(`D${diaIso(c.dataDemissao)}`, { tipo: "D", data: c.dataDemissao });
      const marcas = Array.from(m.values()).sort((x, y) => x.data.getTime() - y.data.getTime());
      return { ...c, marcas };
    })
    // Quem entra na conta: ativo ou com alguma saída datada.
    .filter((c) => c.ativo || c.marcas.some((x) => x.tipo === "D"));
  const validos = pessoas;
  const qualidade = {
    ativosSemAdmissao: colabs.filter((c) => c.ativo && !c.dataAdmissao).length,
    inativosSemDemissao: colabs.filter((c) => !c.ativo && !c.dataDemissao && !c.eventos.some((e) => e.tipo === "DEMISSAO") && !c.rhAdmissoes.length).length,
  };
  type P = (typeof pessoas)[number];
  /** Ativo no dia: a última marca até o dia é entrada; sem marca até lá, ativo se a 1ª marca for saída (entrou antes do registro) ou se não há marca e está ativo. */
  const ativoEm = (c: P, dia: Date) => {
    const ate = c.marcas.filter((x) => x.data <= dia);
    if (ate.length) return ate[ate.length - 1].tipo === "A";
    if (c.marcas.length) return c.marcas[0].tipo === "D";
    return c.ativo;
  };
  const saidas = (c: P) => c.marcas.filter((x) => x.tipo === "D");
  const entradas = (c: P) => c.marcas.filter((x) => x.tipo === "A");
  const voluntaria = (c: P, d: Marca) => {
    const rh = c.rhDesligamentos.find((x) => diaIso(x.dataDesligamento) === diaIso(d.data));
    return rh ? rh.iniciativa === "COLABORADOR" : d.motivo === "PEDIDO";
  };
  const precoce = (c: P, d: Marca) => {
    const ent = entradas(c).filter((x) => x.data <= d.data).pop();
    return !!ent && (d.data.getTime() - ent.data.getTime()) / 86_400_000 < 90;
  };
  const saidasEntre = (ini: Date, fim: Date) => validos.flatMap((c) => saidas(c).filter((d) => d.data >= ini && d.data <= fim).map((d) => ({ c, d })));
  const entradasEntre = (ini: Date, fim: Date) => validos.flatMap((c) => entradas(c).filter((x) => x.data >= ini && x.data <= fim));

  const hoje = new Date();
  const serie: { mes: string; admissoes: number; desligamentos: number; voluntarios: number; precoces: number; hcInicio: number; hcFim: number; turnover: number | null }[] = [];
  for (let i = meses - 1; i >= 0; i--) {
    const ini = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - i, 1));
    const fim = new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + 1, 0, 23, 59, 59));
    const vesp = new Date(ini.getTime() - 1);
    const adm = entradasEntre(ini, fim);
    const des = saidasEntre(ini, fim);
    const hcInicio = validos.filter((c) => ativoEm(c, vesp)).length;
    const hcFim = validos.filter((c) => ativoEm(c, fim)).length;
    const medio = (hcInicio + hcFim) / 2;
    serie.push({
      mes: ini.toISOString().slice(0, 7), admissoes: adm.length, desligamentos: des.length,
      voluntarios: des.filter(({ c, d }) => voluntaria(c, d)).length, precoces: des.filter(({ c, d }) => precoce(c, d)).length, hcInicio, hcFim,
      turnover: medio > 0 ? Math.round(((adm.length + des.length) / 2 / medio) * 1000) / 10 : null,
    });
  }
  const inicioPeriodo = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - (meses - 1), 1));
  const desPeriodo = saidasEntre(inicioPeriodo, hoje);
  const admPeriodo = entradasEntre(inicioPeriodo, hoje);
  const hcMedioPeriodo = serie.reduce((s, m) => s + (m.hcInicio + m.hcFim) / 2, 0) / serie.length;
  const totais = {
    headcountAtual: validos.filter((c) => ativoEm(c, hoje)).length,
    admissoes: admPeriodo.length, desligamentos: desPeriodo.length,
    voluntarios: desPeriodo.filter(({ c, d }) => voluntaria(c, d)).length, precoces: desPeriodo.filter(({ c, d }) => precoce(c, d)).length,
    turnoverMedioMensal: serie.filter((m) => m.turnover != null).length ? Math.round((serie.reduce((s, m) => s + (m.turnover ?? 0), 0) / serie.filter((m) => m.turnover != null).length) * 10) / 10 : null,
    turnoverPeriodo: hcMedioPeriodo > 0 ? Math.round(((admPeriodo.length + desPeriodo.length) / 2 / hcMedioPeriodo) * 1000) / 10 : null,
  };

  // Por setor (período).
  const setores = new Map<string, { setor: string; headcount: number; desligamentos: number; voluntarios: number; precoces: number }>();
  for (const c of validos) {
    const k = c.setor?.nome ?? "Sem setor";
    const s = setores.get(k) ?? { setor: k, headcount: 0, desligamentos: 0, voluntarios: 0, precoces: 0 };
    if (ativoEm(c, hoje)) s.headcount++;
    for (const d of saidas(c).filter((x) => x.data >= inicioPeriodo)) { s.desligamentos++; if (voluntaria(c, d)) s.voluntarios++; if (precoce(c, d)) s.precoces++; }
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
