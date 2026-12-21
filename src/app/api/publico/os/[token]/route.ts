export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { STATUS_PREENCHIVEL, dadosOSPublica, executantesDaOrdem, ordemPorLinkToken } from "@/lib/manutencao/os-publica";
import { ErroOS, pendenciasEncerramento, recalcularCustoOrdem, transicionarOrdem } from "@/lib/manutencao/ordem";
import { avisarValidadoresOS } from "@/lib/manutencao/avisos-os";
import { normalizarDecimal } from "@/lib/utils";

// GET /api/publico/os/[token] — dados da página pública da OS (link enviado por
// WhatsApp). SEM sessão de propósito (liberado no middleware): o token aleatório
// de 32 hex é a "chave" do link. Sem custos/valores e só nome curto das pessoas
// (ver lib/manutencao/os-publica.ts).
export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const data = await dadosOSPublica(params.token);
  if (!data) return NextResponse.json({ error: "Link inválido ou expirado." }, { status: 404 });
  return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
}

// POST /api/publico/os/[token] — o mecânico PREENCHE a OS pelo link, sem login.
// Toda ação diz quem está fazendo: `executanteId` (responsável/equipe da OS — lista
// de executantesDaOrdem) ou `nome` livre (≤ 80, sem vínculo com Colaborador).
//   { acao: "iniciar" }                               → cronômetro (agora); 1º põe a OS em execução
//   { acao: "parar", apontamentoId }                  → fecha o cronômetro (agora)
//   { acao: "manual", inicio, fim, observacao? }      → lança horas (≤ 24h, não no futuro)
//   { acao: "responder", linhaId, resposta?, executado? } → checklist / serviço feito
//   { acao: "estado", para: "PROGRESSO" | "ESPERA", tipoEspera?, motivo? } → botões de Estado (mexem no cronômetro)
//   { acao: "material", itemId, quantidade, servicoId? } → item usado (produto cadastrado; não baixa estoque — PCM requisita)
//   { acao: "material-remover", materialId }          → tira item que ele mesmo informou
//   { acao: "relato", texto }                         → "serviço executado" dele (vazio apaga)
//   { acao: "falha", descricao?, sintomaId, causaId } → registro de falha (OS corretiva)
//   { acao: "encerrar", fimParada?, observacao?, horas?: { inicio, fim } } → horas = quando a OS não tem nenhuma     → ENCERRA (PCM valida e conclui no ERP)
// Só enquanto a OS está aberta (nada depois de encerrada). Mesmas regras da tela
// interna (pendenciasEncerramento, faixa do checklist, cronômetro único).
// O autor fica registrado como "<Nome> (link)" em apontamentos e eventos.
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const base = await ordemPorLinkToken(params.token);
  if (!base) return NextResponse.json({ error: "Link inválido ou expirado." }, { status: 404 });
  const db = prismaSemEscopo;
  const os = await db.manutOrdem.findUnique({
    where: { id: base.id },
    select: { id: true, numero: true, status: true, iniciadaEm: true, observacaoTecnica: true, equipe: { select: { custoHora: true } } },
  });
  if (!os) return NextResponse.json({ error: "Link inválido ou expirado." }, { status: 404 });
  if (!STATUS_PREENCHIVEL.includes(os.status)) {
    return NextResponse.json({ error: "Esta OS já foi encerrada — não dá mais para alterar pelo link. Fale com o PCM." }, { status: 422 });
  }
  const b = await req.json().catch(() => ({}));

  // Quem está preenchendo
  let colab: { id: string; nome: string } | null = null;
  let nomeExec = "";
  if (b.executanteId) {
    const permitidos = await executantesDaOrdem(os.id);
    if (!permitidos.some((p) => p.id === b.executanteId)) return NextResponse.json({ error: "Escolha seu nome na lista." }, { status: 400 });
    colab = await db.colaborador.findUnique({ where: { id: String(b.executanteId) }, select: { id: true, nome: true } });
    nomeExec = colab?.nome ?? "";
  } else {
    nomeExec = String(b.nome ?? "").trim().replace(/\s+/g, " ");
    if (nomeExec.length > 80) return NextResponse.json({ error: "Nome muito longo (máx. 80 caracteres)." }, { status: 400 });
  }
  if (!nomeExec) return NextResponse.json({ error: "Diga quem você é antes de preencher." }, { status: 400 });
  const autor = `${nomeExec} (link)`;
  const observacao = typeof b.observacao === "string" ? b.observacao.trim().slice(0, 1000) || null : null;
  const custoHora = os.equipe?.custoHora != null ? Number(os.equipe.custoHora) : null;
  const doExecutante = colab ? { colaboradorId: colab.id } : { colaboradorId: null, nome: nomeExec };

  /** Horas lançadas à mão: fim depois do início, ≤ 24h, não no futuro, sem sobrepor as dele. */
  async function validarHoras(i: unknown, f: unknown): Promise<{ inicio: Date; fim: Date } | { erro: string; status: number }> {
    const inicio = i ? new Date(String(i)) : null;
    const fim = f ? new Date(String(f)) : null;
    if (!inicio || !fim || isNaN(+inicio) || isNaN(+fim) || fim <= inicio) return { erro: "Informe início e fim (fim depois do início).", status: 400 };
    if (+fim - +inicio > 24 * 3_600_000) return { erro: "Período maior que 24h — lance um dia de cada vez.", status: 400 };
    if (+fim > Date.now() + 5 * 60_000) return { erro: "O fim não pode ser no futuro.", status: 400 };
    const existentes = await db.manutApontamento.findMany({ where: { ordemId: os!.id, ...doExecutante }, select: { inicio: true, fim: true } });
    if (existentes.some((e) => inicio < (e.fim ?? new Date()) && e.inicio < fim)) return { erro: "Você já tem horas lançadas nesse horário nesta OS.", status: 422 };
    return { inicio, fim };
  }

  try {
    switch (b.acao) {
      case "iniciar": {
        const aberto = await db.manutApontamento.findFirst({
          where: { ordemId: os.id, fim: null, ...(colab ? { colaboradorId: colab.id } : { colaboradorId: null, nome: nomeExec }) },
        });
        if (aberto) return NextResponse.json({ error: "Seu cronômetro já está rodando nesta OS." }, { status: 422 });
        await db.manutApontamento.create({ data: { ordemId: os.id, colaboradorId: colab?.id ?? null, nome: nomeExec, inicio: new Date(), custoHora, criadoPor: autor } });
        if (["ABERTA", "PLANEJADA", "PAUSADA"].includes(os.status)) {
          await db.manutOrdem.update({ where: { id: os.id }, data: { status: "EM_EXECUCAO", iniciadaEm: os.iniciadaEm ?? new Date() } });
          await db.manutOrdemEvento.create({ data: { ordemId: os.id, tipo: "INICIAR", detalhe: `cronômetro de ${nomeExec}`, usuario: autor } });
        }
        await recalcularCustoOrdem(os.id);
        break;
      }
      case "parar": {
        const ap = await db.manutApontamento.findFirst({ where: { id: String(b.apontamentoId ?? ""), ordemId: os.id, fim: null } });
        if (!ap) return NextResponse.json({ error: "Cronômetro não encontrado (já foi parado?)." }, { status: 404 });
        await db.manutApontamento.update({ where: { id: ap.id }, data: { fim: new Date() } });
        await recalcularCustoOrdem(os.id);
        break;
      }
      case "manual": {
        const v = await validarHoras(b.inicio, b.fim);
        if ("erro" in v) return NextResponse.json({ error: v.erro }, { status: v.status });
        const { inicio, fim } = v;
        await db.manutApontamento.create({ data: { ordemId: os.id, colaboradorId: colab?.id ?? null, nome: nomeExec, inicio, fim, custoHora, observacao, criadoPor: autor } });
        await recalcularCustoOrdem(os.id);
        break;
      }
      case "responder": {
        const linha = await db.manutOrdemServico.findFirst({ where: { id: String(b.linhaId ?? ""), ordemId: os.id } });
        if (!linha) return NextResponse.json({ error: "Atividade não encontrada." }, { status: 404 });
        if (linha.tipoResposta === "NENHUMA") {
          await db.manutOrdemServico.update({ where: { id: linha.id }, data: { executado: !!b.executado } });
          break;
        }
        const bruta = b.resposta == null ? "" : String(b.resposta).trim().slice(0, 500);
        let conforme: boolean | null = null;
        let resposta: string | null = bruta || null;
        if (resposta && linha.tipoResposta === "OK_NOK") {
          if (resposta !== "OK" && resposta !== "NOK") return NextResponse.json({ error: "Resposta inválida." }, { status: 400 });
          conforme = resposta === "OK";
        }
        if (resposta && linha.tipoResposta === "NUMERO") {
          const v = Number(normalizarDecimal(resposta));
          if (!Number.isFinite(v)) return NextResponse.json({ error: "Informe um número." }, { status: 400 });
          resposta = String(v);
          const min = linha.faixaMin != null ? Number(linha.faixaMin) : -Infinity;
          const max = linha.faixaMax != null ? Number(linha.faixaMax) : Infinity;
          conforme = v >= min && v <= max;
        }
        await db.manutOrdemServico.update({ where: { id: linha.id }, data: { resposta, conforme, executado: !!resposta } });
        break;
      }
      case "estado": {
        // Botões de Estado do link. Em progresso = inicia/retoma a OS E o cronômetro de quem
        // tocou; Em espera = para os cronômetros (ninguém trabalhando) e põe a OS em espera
        // com o motivo. "Feito" é a ação "encerrar"; voltar a "Aberta" é só no ERP (PCM).
        const para = String(b.para ?? "");
        if (para === "PROGRESSO") {
          if (["ABERTA", "PLANEJADA"].includes(os.status)) await transicionarOrdem(os.id, "iniciar", { usuario: autor }, db);
          else if (["PAUSADA", "AGUARDANDO_MATERIAL", "AGUARDANDO_TERCEIRO"].includes(os.status)) await transicionarOrdem(os.id, "retomar", { usuario: autor }, db);
          const rodando = await db.manutApontamento.findFirst({ where: { ordemId: os.id, fim: null, ...doExecutante }, select: { id: true } });
          if (!rodando) await db.manutApontamento.create({ data: { ordemId: os.id, colaboradorId: colab?.id ?? null, nome: nomeExec, inicio: new Date(), custoHora, criadoPor: autor } });
          await recalcularCustoOrdem(os.id);
          break;
        }
        if (para === "ESPERA") {
          const motivo = String(b.motivo ?? "").trim().slice(0, 500);
          if (!motivo) return NextResponse.json({ error: "Diga o motivo da espera." }, { status: 400 });
          const tipo = String(b.tipoEspera ?? "PAUSA");
          const acao = tipo === "MATERIAL" ? "aguardar_material" : tipo === "TERCEIRO" ? "aguardar_terceiro" : os.status === "EM_EXECUCAO" ? "pausar" : "aguardar_material";
          const destino = acao === "pausar" ? "PAUSADA" : acao === "aguardar_terceiro" ? "AGUARDANDO_TERCEIRO" : "AGUARDANDO_MATERIAL";
          await db.manutApontamento.updateMany({ where: { ordemId: os.id, fim: null }, data: { fim: new Date() } });
          if (os.status !== destino) await transicionarOrdem(os.id, acao, { usuario: autor, motivo: `${motivo} (${nomeExec})` }, db);
          await recalcularCustoOrdem(os.id);
          break;
        }
        return NextResponse.json({ error: "Estado inválido." }, { status: 400 });
      }
      case "material": {
        // Item que o mecânico usou/vai usar — só registro (origem INFORMADO): não baixa estoque;
        // o PCM confere e requisita no ERP.
        // Só produto cadastrado (vira linha de requisição do almoxarifado).
        const item = b.itemId ? await db.item.findFirst({ where: { id: String(b.itemId), ativo: true }, select: { id: true, descricao: true, unidade: { select: { sigla: true } } } }) : null;
        if (!item) return NextResponse.json({ error: "Escolha o item na lista de produtos cadastrados." }, { status: 400 });
        const quantidade = Number(String(b.quantidade ?? "").replace(",", "."));
        if (!Number.isFinite(quantidade) || quantidade <= 0 || quantidade > 1e6) return NextResponse.json({ error: "Informe a quantidade." }, { status: 400 });
        const descricao = item.descricao;
        const unidade = item.unidade?.sigla ?? null;
        const servicoId = b.servicoId ? String(b.servicoId) : null;
        if (servicoId && !(await db.manutOrdemServico.findFirst({ where: { id: servicoId, ordemId: os.id }, select: { id: true } }))) {
          return NextResponse.json({ error: "Atividade não encontrada." }, { status: 404 });
        }
        await db.manutOrdemMaterial.create({ data: { ordemId: os.id, itemId: item.id, descricao, quantidade, unidade, servicoId, origem: "INFORMADO", informadoPor: autor } });
        await db.manutOrdemEvento.create({ data: { ordemId: os.id, tipo: "MATERIAL", detalhe: `informou ${quantidade} ${unidade ?? ""} ${descricao}`.replace(/\s+/g, " "), usuario: autor } });
        break;
      }
      case "material-remover": {
        const m = await db.manutOrdemMaterial.findFirst({ where: { id: String(b.materialId ?? ""), ordemId: os.id, origem: "INFORMADO", informadoPor: autor }, select: { id: true } });
        if (!m) return NextResponse.json({ error: "Só dá para tirar item que você mesmo informou." }, { status: 404 });
        await db.manutOrdemMaterial.delete({ where: { id: m.id } });
        break;
      }
      case "relato": {
        // "Serviço executado" — um texto por executante nesta OS (vazio apaga o dele).
        const texto = String(b.texto ?? "").trim().slice(0, 4000);
        const meu = await db.manutOrdemRelato.findFirst({
          where: { ordemId: os.id, ...(colab ? { colaboradorId: colab.id } : { colaboradorId: null, nome: nomeExec }) },
          select: { id: true },
        });
        if (!texto) { if (meu) await db.manutOrdemRelato.delete({ where: { id: meu.id } }); break; }
        if (meu) await db.manutOrdemRelato.update({ where: { id: meu.id }, data: { texto } });
        else await db.manutOrdemRelato.create({ data: { ordemId: os.id, colaboradorId: colab?.id ?? null, nome: nomeExec, texto } });
        break;
      }
      case "falha": {
        const [sintoma, causa] = await Promise.all([
          db.manutCatalogo.findFirst({ where: { id: String(b.sintomaId ?? ""), tipo: "SINTOMA", ativo: true }, select: { id: true, descricao: true } }),
          db.manutCatalogo.findFirst({ where: { id: String(b.causaId ?? ""), tipo: "CAUSA", ativo: true }, select: { id: true, descricao: true } }),
        ]);
        if (!sintoma || !causa) return NextResponse.json({ error: "Escolha o defeito (sintoma) e a causa." }, { status: 400 });
        const descricao = String(b.descricao ?? "").trim().slice(0, 500) || sintoma.descricao;
        const ult = await db.manutOrdemServico.aggregate({ where: { ordemId: os.id }, _max: { seq: true } });
        await db.manutOrdemServico.create({
          data: { ordemId: os.id, seq: (ult._max.seq ?? 0) + 1, descricao, sintomaId: sintoma.id, causaId: causa.id, executado: true },
        });
        break;
      }
      case "encerrar": {
        const fimParada = b.fimParada ? new Date(b.fimParada) : null;
        if (fimParada && (isNaN(+fimParada) || +fimParada > Date.now() + 5 * 60_000)) {
          return NextResponse.json({ error: "Horário de volta da máquina inválido." }, { status: 400 });
        }
        // Cronômetros de quem está encerrando fecham sozinhos; os de outros contam como pendência.
        // Confere ANTES de mexer em qualquer coisa — se faltar algo, nada muda.
        const meus = { ordemId: os.id, fim: null, ...(colab ? { colaboradorId: colab.id } : { colaboradorId: null, nome: nomeExec }) };
        const [abertos, meusAbertos] = await Promise.all([
          db.manutApontamento.count({ where: { ordemId: os.id, fim: null } }),
          db.manutApontamento.count({ where: meus }),
        ]);
        // Sem horas na OS: a tela pede início/fim e elas entram junto do encerramento.
        let horas: { inicio: Date; fim: Date } | null = null;
        if (b.horas?.inicio || b.horas?.fim) {
          const v = await validarHoras(b.horas.inicio, b.horas.fim);
          if ("erro" in v) return NextResponse.json({ error: v.erro }, { status: v.status });
          horas = v;
        }
        const pend = (await pendenciasEncerramento(os.id, db)).filter((p) => {
          if (p.startsWith("Há apontamento de mão de obra em andamento")) return abertos > meusAbertos;
          if (p.startsWith("Informe quando o ativo voltou")) return !fimParada;
          if (p.startsWith("Aponte as horas")) return !horas;
          return true;
        });
        if (pend.length) return NextResponse.json({ error: pend.join(" ") }, { status: 422 });
        if (horas) {
          await db.manutApontamento.create({ data: { ordemId: os.id, colaboradorId: colab?.id ?? null, nome: nomeExec, inicio: horas.inicio, fim: horas.fim, custoHora, criadoPor: autor } });
        }
        await db.manutApontamento.updateMany({ where: meus, data: { fim: new Date() } });
        await recalcularCustoOrdem(os.id);
        await transicionarOrdem(os.id, "encerrar", { usuario: autor, fimParada }, db);
        if (observacao) {
          const obs = os.observacaoTecnica ? `${os.observacaoTecnica}\n${nomeExec}: ${observacao}` : `${nomeExec}: ${observacao}`;
          await db.manutOrdem.update({ where: { id: os.id }, data: { observacaoTecnica: obs } });
        }
        await avisarValidadoresOS(os.id, os.numero, null, nomeExec);
        break;
      }
      default:
        return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof ErroOS) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
  return NextResponse.json({ ok: true });
}
