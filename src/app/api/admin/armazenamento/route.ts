export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

import { NextRequest, NextResponse } from "next/server";
import { list } from "@vercel/blob";
import { prismaSemEscopo } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";

// GET /api/admin/armazenamento[?atualizar=1] — quanto o ERP ocupa, por tipo de
// dado: banco (Postgres, por tabela agrupada em módulos), arquivos (Vercel Blob,
// por prefixo do pathname) e documentos do GED guardados no Google Drive.
// Só ADMIN. Resultado em cache de memória por 10 min (o list do Blob tem custo).

// ── Mapa de tipos ─────────────────────────────────────────────────────────────
// Banco e arquivos usam o MESMO vocabulário de grupos, para a barra combinada.
// Ordem importa: a 1ª regra que casar vence (ex.: EmpresaFiscal antes de Empresa).

const BACKUPS = "Backups de correções";

const REGRAS_TABELA: Array<[RegExp, string]> = [
  [/^Sst/i, "SST"],
  [/^(Manut|AtivoCriticidade|AtivoRegime|FechamentoMtbf)/i, "Manutenção"],
  [/^Processo/i, "Processos Externos"],
  [/^Contrato/i, "Contratos"],
  [/^(NotaFiscal|DocumentoFiscal|EmpresaFiscal|SerieFiscal|Inutilizacao|GrupoTributacao|OperacaoFiscal|RegraTributacao|Fiscal)/i, "Fiscal"],
  [/^(Documento|EmpresaDrive)/i, "Documentos (GED)"],
  [/^Lixeira/i, "Lixeira"],
  [/^Dexion/i, "Integração Dexion"],
  [/^Invest/i, "Investimentos"],
  [/^(Projeto|Tarefa|AnexoTarefa)/i, "Projetos"],
  [/^(Lead|EtapaLead|Funil|Campanha|Concorrente|SiteRastreado|Tracking|Metrica|LancamentoManualMetrica)/i, "Marketing / IC"],
  [/^(Colaborador|Folha|Diaria|Horario|Setor|Rh)/i, "RH"],
  [/^(Ordem|ItemOrdemProducao|OrdemProducao|Apontamento|Pcp|CentroTrabalho|FluxoProducao|ItemCargaVeiculo|EtapaVeiculo|EstadoWip|ParametroCusteio|ConsumoBiomassa|Engenharia|PlanoMestre|MetaProducao)/i, "Produção (PCP)"],
  [/^(LancamentoContabil|PartidaContabil|ContaContabil|DRESecao|FechamentoContabil|Imobilizado|Depreciacao|CentroCusto|GrupoCentroCusto)/i, "Contabilidade"],
  [/^(ContaPagar|ContaReceber|AnexoTitulo|Compensacao|Banco|ContaBancaria|AdministradoraCartao|Maquineta|TaxaMaquineta|Natureza|LancamentoFinanceiro|ImportacaoOFX|LinhaOFX|Recorrencia|IntegracaoPagamento|FormaPagamento|CondicaoPagamento|Parcelamento|Encontro|Movimento)/i, "Financeiro"],
  [/^(PedidoCompra|Cotacao|AnexoCotacao|Necessidade|ConferenciaCompra|Fornecedor|ProdutoFornecedor|CompraStatusLog|AprovacaoSC|TipoOperacao)/i, "Compras / Suprimentos"],
  [/^(PedidoVenda|Minuta|Cliente|Devolucao|CreditoCliente|Motorista|Vendedor|TabelaPreco)/i, "Vendas"],
  [/^(Item|Produto|Estoque|Movimentacao|LocalEstoque|EnderecoEstoque|Inventario|LoteMovimentacao|Requisicao|TipoProduto|Unidade)/i, "Estoque"],
  [/^(Notificacao|Usuario|Perfil|Permissao|Sessao|Configuracao|Empresa|Filial|Sequencia|Aprovacao|SolicitacaoExclusao|SupportTicket|_prisma_migrations)/i, "Sistema"],
];

function grupoTabela(nome: string): string {
  if (/^_bkp_/i.test(nome)) return BACKUPS;
  for (const [re, g] of REGRAS_TABELA) if (re.test(nome)) return g;
  return "Outros";
}

// Prefixos reais do código (grep uploadBlob/put/salvarArquivoDocumento).
const REGRAS_ARQUIVO: Array<[string, string, string]> = [
  // [prefixo, grupo, rótulo do tipo de arquivo]
  ["documentos/", "Documentos (GED)", "Arquivos do GED"],
  ["compras/nf/", "Compras / Suprimentos", "NF de compra (anexos)"],
  ["cotacoes/", "Compras / Suprimentos", "Propostas de cotação"],
  ["fiscal/entrada/", "Fiscal", "XML de NF-e recebidas"],
  ["fiscal/saida/", "Fiscal", "XML/DANFE de NF-e emitidas"],
  ["fiscal/cte/", "Fiscal", "XML de CT-e"],
  ["fiscal/", "Fiscal", "Outros arquivos fiscais"],
  ["rh/folhas/", "RH", "PDFs de folha de pagamento"],
  ["rh/diaristas/", "RH", "Arquivos de diárias"],
  ["rh/", "RH", "Outros arquivos de RH"],
  ["titulos/pagar/", "Financeiro", "Anexos de contas a pagar"],
  ["titulos/receber/", "Financeiro", "Anexos de contas a receber"],
  ["projetos/", "Projetos", "Anexos de tarefas"],
  ["ordens-producao/", "Produção (PCP)", "Anexos de OP"],
  ["pcm/", "Manutenção", "Planta (mapa)"],
  ["suporte/", "Sistema", "Anexos de suporte"],
];

function tipoArquivo(pathname: string): { grupo: string; tipo: string } {
  for (const [pre, grupo, tipo] of REGRAS_ARQUIVO) if (pathname.startsWith(pre)) return { grupo, tipo };
  const seg = pathname.includes("/") ? pathname.split("/")[0] : "(raiz)";
  return { grupo: "Outros", tipo: `${seg}/` };
}

// ── Tipos de resposta ─────────────────────────────────────────────────────────

type Tabela = { nome: string; bytes: number; dados: number; indices: number; linhas: number };
type GrupoBanco = { grupo: string; bytes: number; dados: number; indices: number; linhas: number; tabelas: Tabela[] };
type TipoArquivo = { tipo: string; bytes: number; quantidade: number };
type GrupoArquivo = { grupo: string; bytes: number; quantidade: number; tipos: TipoArquivo[]; maiores: Array<{ pathname: string; size: number }> };
type Categoria = { grupo: string; bytes: number; banco: number; arquivos: number; drive: number };

type Resultado = {
  geradoEm: string;
  total: number;
  categorias: Categoria[];
  banco: { total: number; grupos: GrupoBanco[]; backups: GrupoBanco };
  arquivos: { total: number; quantidade: number; parcial: boolean; erro: string | null; grupos: GrupoArquivo[] };
  drive: { bytes: number; quantidade: number };
};

let cache: { em: number; data: Resultado } | null = null;
const TTL_MS = 10 * 60 * 1000;

// ── Coleta ────────────────────────────────────────────────────────────────────

async function coletarBanco() {
  const [[{ total }], linhas] = await Promise.all([
    prismaSemEscopo.$queryRaw<Array<{ total: bigint }>>`SELECT pg_database_size(current_database())::bigint AS total`,
    prismaSemEscopo.$queryRaw<Array<{ nome: string; total: bigint; dados: bigint; indices: bigint; linhas: bigint }>>`
      SELECT c.relname AS nome,
             pg_total_relation_size(c.oid)::bigint AS total,
             pg_relation_size(c.oid)::bigint AS dados,
             pg_indexes_size(c.oid)::bigint AS indices,
             GREATEST(COALESCE(s.n_live_tup, 0), c.reltuples::bigint, 0)::bigint AS linhas
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')`,
  ]);

  const mapa = new Map<string, GrupoBanco>();
  for (const r of linhas) {
    const t: Tabela = { nome: r.nome, bytes: Number(r.total), dados: Number(r.dados), indices: Number(r.indices), linhas: Number(r.linhas) };
    const g = grupoTabela(r.nome);
    const acc = mapa.get(g) ?? { grupo: g, bytes: 0, dados: 0, indices: 0, linhas: 0, tabelas: [] };
    acc.bytes += t.bytes; acc.dados += t.dados; acc.indices += t.indices; acc.linhas += t.linhas;
    acc.tabelas.push(t);
    mapa.set(g, acc);
  }
  for (const g of Array.from(mapa.values())) g.tabelas.sort((a, b) => b.bytes - a.bytes);
  const backups = mapa.get(BACKUPS) ?? { grupo: BACKUPS, bytes: 0, dados: 0, indices: 0, linhas: 0, tabelas: [] };
  mapa.delete(BACKUPS);
  const grupos = Array.from(mapa.values()).sort((a, b) => b.bytes - a.bytes);
  return { total: Number(total), grupos, backups };
}

async function coletarArquivos() {
  const MAX_PAGINAS = 20;
  const mapa = new Map<string, GrupoArquivo>();
  let total = 0, quantidade = 0, parcial = false, erro: string | null = null;

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return { total, quantidade, parcial, erro: "Vercel Blob não configurado neste ambiente (BLOB_READ_WRITE_TOKEN).", grupos: [] };
  }
  try {
    let cursor: string | undefined;
    for (let pagina = 0; ; pagina++) {
      if (pagina >= MAX_PAGINAS) { parcial = true; break; }
      const res = await list({ limit: 1000, cursor });
      for (const b of res.blobs) {
        const { grupo, tipo } = tipoArquivo(b.pathname);
        const g = mapa.get(grupo) ?? { grupo, bytes: 0, quantidade: 0, tipos: [], maiores: [] };
        g.bytes += b.size; g.quantidade += 1;
        const t = g.tipos.find((x) => x.tipo === tipo);
        if (t) { t.bytes += b.size; t.quantidade += 1; } else g.tipos.push({ tipo, bytes: b.size, quantidade: 1 });
        g.maiores.push({ pathname: b.pathname, size: b.size });
        if (g.maiores.length > 20) { g.maiores.sort((a, c) => c.size - a.size); g.maiores.length = 5; }
        mapa.set(grupo, g);
        total += b.size; quantidade += 1;
      }
      if (!res.hasMore || !res.cursor) break;
      cursor = res.cursor;
    }
  } catch (e) {
    erro = `Falha ao listar o Blob: ${e instanceof Error ? e.message : String(e)}`;
    parcial = true;
  }
  const grupos = Array.from(mapa.values()).sort((a, b) => b.bytes - a.bytes);
  for (const g of grupos) {
    g.tipos.sort((a, b) => b.bytes - a.bytes);
    g.maiores = g.maiores.sort((a, b) => b.size - a.size).slice(0, 5);
  }
  return { total, quantidade, parcial, erro, grupos };
}

async function coletarDrive() {
  const r = await prismaSemEscopo.documentoVersao.aggregate({
    where: { provider: "DRIVE" },
    _sum: { tamanho: true },
    _count: { _all: true },
  });
  return { bytes: Number(r._sum.tamanho ?? 0), quantidade: r._count._all };
}

async function gerar(): Promise<Resultado> {
  const [banco, arquivos, drive] = await Promise.all([coletarBanco(), coletarArquivos(), coletarDrive()]);

  // Barra combinada: mesmo grupo no banco + arquivos (+ Drive no GED).
  const cat = new Map<string, Categoria>();
  const somar = (grupo: string, campo: "banco" | "arquivos" | "drive", v: number) => {
    if (!v) return;
    const c = cat.get(grupo) ?? { grupo, bytes: 0, banco: 0, arquivos: 0, drive: 0 };
    c[campo] += v; c.bytes += v;
    cat.set(grupo, c);
  };
  for (const g of banco.grupos) somar(g.grupo, "banco", g.bytes);
  somar(BACKUPS, "banco", banco.backups.bytes);
  for (const g of arquivos.grupos) somar(g.grupo, "arquivos", g.bytes);
  somar("Documentos (GED)", "drive", drive.bytes);
  // pg_database_size inclui catálogos/TOAST de sistema que não aparecem por tabela.
  const somaTabelas = banco.grupos.reduce((s, g) => s + g.bytes, 0) + banco.backups.bytes;
  somar("Sistema", "banco", Math.max(0, banco.total - somaTabelas));

  const categorias = Array.from(cat.values()).sort((a, b) => b.bytes - a.bytes);
  return {
    geradoEm: new Date().toISOString(),
    total: banco.total + arquivos.total + drive.bytes,
    categorias,
    banco,
    arquivos,
    drive,
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const forcar = req.nextUrl.searchParams.get("atualizar") === "1";
  if (!forcar && cache && Date.now() - cache.em < TTL_MS) {
    return NextResponse.json({ data: cache.data, cache: true });
  }
  try {
    const data = await gerar();
    cache = { em: Date.now(), data };
    return NextResponse.json({ data, cache: false });
  } catch (e) {
    return NextResponse.json({ error: `Erro ao medir o armazenamento: ${e instanceof Error ? e.message : String(e)}` }, { status: 500 });
  }
}
