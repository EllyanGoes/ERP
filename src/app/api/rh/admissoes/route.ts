export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { generateSimpleDocNumber } from "@/lib/utils";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { DOCUMENTOS_FUNCIONARIO, DOCUMENTOS_PRESTADOR, TIPOS_CONTRATO, cpfValido, formatarCpf } from "@/lib/rh-admissao-const";
import { vincularCandidaturaAdmissao } from "@/lib/rh-recrutamento";
import { PROCESSO_ADMISSAO, colaboradorPorCpf, gerarTarefasAdmissao, sincronizarTarefasAdmissao } from "@/lib/rh-admissao";

// GET /api/rh/admissoes — lista c/ progresso dos documentos e do checklist.
export async function GET() {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const lista = await prisma.rhAdmissao.findMany({
    orderBy: [{ dataPrevistaInicio: "desc" }, { numero: "desc" }], take: 500,
    select: {
      id: true, numero: true, nome: true, status: true, tipoContrato: true, tipoColaborador: true, dataPrevistaInicio: true, dataInicio: true, recontratacao: true, asoExcecaoMotivo: true,
      colaboradorId: true, cargo: { select: { nome: true } }, documentos: { select: { obrigatorio: true, status: true } },
    },
  });
  const ids = lista.map((a) => a.id);
  const colabIds = lista.map((a) => a.colaboradorId);
  const [tarefas, asos] = await Promise.all([
    ids.length ? prismaSemEscopo.rhTarefa.findMany({ where: { processoTipo: PROCESSO_ADMISSAO, processoId: { in: ids } }, select: { processoId: true, concluidaEm: true, prazo: true } }) : [],
    colabIds.length ? prismaSemEscopo.sstAso.findMany({ where: { colaboradorId: { in: colabIds }, tipo: "ADMISSIONAL", resultado: { not: "INAPTO" } }, select: { colaboradorId: true, data: true } }) : [],
  ]);
  const agora = new Date();
  const data = lista.map(({ documentos, ...a }) => {
    const ts = tarefas.filter((t) => t.processoId === a.id);
    const obrig = documentos.filter((d) => d.obrigatorio);
    return {
      ...a,
      docs: { total: obrig.length, ok: obrig.filter((d) => d.status !== "PENDENTE").length },
      asoApto: asos.some((x) => x.colaboradorId === a.colaboradorId && x.data.getTime() >= a.dataPrevistaInicio.getTime() - 120 * 86_400_000),
      checklist: { total: ts.length, feitas: ts.filter((t) => t.concluidaEm).length, atrasadas: ts.filter((t) => !t.concluidaEm && t.prazo < agora).length },
    };
  });
  return NextResponse.json({ data });
}

// POST { cpf, nome, telefone?, email?, cargoId?, setorId?, tipoContrato, salario?, dataPrevistaInicio, horarioId?, experienciaDias1?, experienciaDias2?, gestorId?, observacoes? }
// Cria (ou reaproveita, na recontratação) o colaborador em pré-admissão, os documentos e o checklist.
export async function POST(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const nome = String(b.nome ?? "").trim();
  const contrato = TIPOS_CONTRATO[String(b.tipoContrato ?? "")];
  if (!nome) return NextResponse.json({ error: "Informe o nome." }, { status: 400 });
  if (!cpfValido(String(b.cpf ?? ""))) return NextResponse.json({ error: "CPF inválido." }, { status: 400 });
  if (!contrato) return NextResponse.json({ error: "Escolha o tipo de contrato." }, { status: 400 });
  if (!b.dataPrevistaInicio) return NextResponse.json({ error: "Informe a data prevista de início." }, { status: 400 });
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const cargo = b.cargoId ? await prisma.rhCargo.findUnique({ where: { id: b.cargoId } }) : null;
  if (contrato.funcionario && !cargo) return NextResponse.json({ error: "Escolha o cargo." }, { status: 400 });
  const d1 = contrato.experiencia ? Number(b.experienciaDias1 ?? cargo?.experienciaDias1 ?? 45) : 0;
  const d2 = contrato.experiencia ? Number(b.experienciaDias2 ?? cargo?.experienciaDias2 ?? 45) : 0;
  if (contrato.experiencia && (d1 <= 0 || d2 < 0 || d1 + d2 > 90)) return NextResponse.json({ error: "Experiência: até 90 dias no total (CLT art. 445)." }, { status: 400 });

  const existente = await colaboradorPorCpf(b.cpf);
  if (existente?.ativo) return NextResponse.json({ error: `${existente.nome} já é colaborador ativo.` }, { status: 409 });
  if (existente?.rhAdmissoes.length) return NextResponse.json({ error: `Já existe a admissão ${existente.rhAdmissoes[0].numero} em andamento para este CPF.` }, { status: 409 });
  const ultimo = existente?.rhDesligamentos[0];
  if (ultimo && !ultimo.elegivelRecontratacao && !b.confirmarNaoElegivel) {
    return NextResponse.json({ error: `Marcado como NÃO elegível à recontratação no ${ultimo.numero}${ultimo.motivoNaoElegivel ? ` (${ultimo.motivoNaoElegivel})` : ""}. Confirme para seguir.`, naoElegivel: true }, { status: 409 });
  }

  const tipoColaborador = contrato.funcionario ? "FUNCIONARIO" : "PRESTADOR";
  const setorId = b.setorId || cargo?.setorId || null;
  const dataPrevistaInicio = new Date(b.dataPrevistaInicio);
  const numero = generateSimpleDocNumber("ADM", await proximaSequenciaDaEmpresa(empresaId, "ADM"));
  const docs = contrato.funcionario ? DOCUMENTOS_FUNCIONARIO : DOCUMENTOS_PRESTADOR;

  const adm = await prismaSemEscopo.$transaction(async (tx) => {
    // Pré-admissão: inativo e sem data de admissão até concluir.
    const colaboradorId = existente
      ? existente.id
      : (await tx.colaborador.create({
          data: {
            nome, cpf: formatarCpf(b.cpf), telefone: String(b.telefone ?? "").trim() || null, email: String(b.email ?? "").trim() || null,
            ativo: false, tipoColaborador, setorId, cargoId: cargo?.id ?? null, cargo: cargo?.nome ?? null,
            observacoes: `Pré-admissão ${numero}`, empresas: { connect: { id: empresaId } },
          },
          select: { id: true },
        })).id;
    const a = await tx.rhAdmissao.create({
      data: {
        empresaId, numero, colaboradorId, recontratacao: !!existente, nome, cpf: formatarCpf(b.cpf),
        cargoId: cargo?.id ?? null, setorId, sstFuncaoId: cargo?.sstFuncaoId ?? null, tipoColaborador, tipoContrato: b.tipoContrato,
        salario: b.salario ? Number(b.salario) : null, dataPrevistaInicio, horarioId: b.horarioId || null,
        experienciaDias1: d1, experienciaDias2: d2, gestorId: b.gestorId || null, observacoes: String(b.observacoes ?? "").trim() || null,
        escolaridade: b.escolaridade || null, valeTransporte: typeof b.valeTransporte === "boolean" ? b.valeTransporte : null,
        numeroCalcado: String(b.numeroCalcado ?? "").trim() || null, primeiroEmprego: typeof b.primeiroEmprego === "boolean" ? b.primeiroEmprego : null,
        criadoPor: auth.session.nome,
        documentos: { create: docs.map((d, i) => ({ ...d, ordem: i })) },
      },
      select: { id: true, numero: true, empresaId: true, colaboradorId: true, dataPrevistaInicio: true },
    });
    await gerarTarefasAdmissao(tx, a, contrato.funcionario);
    return a;
  });
  await sincronizarTarefasAdmissao(adm.id);
  // Veio do recrutamento (proposta aceita): candidatura → CONTRATADO e fecha a vaga se completou.
  if (b.candidaturaId) await vincularCandidaturaAdmissao(String(b.candidaturaId), adm.id, adm.colaboradorId, auth.session.nome).catch((e) => console.error("[admissao] candidatura:", e));
  return NextResponse.json({ data: { id: adm.id, numero: adm.numero } }, { status: 201 });
}
