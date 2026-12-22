export type Acao = "ver" | "inserir" | "editar" | "excluir";

export type RecursoDef = {
  key: string;
  label: string;
  acoes: Acao[];
};

export type ModuloDef = {
  key: string;
  label: string;
  group: string;
  recursos: RecursoDef[];
};

export const MODULOS: ModuloDef[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    group: "Geral",
    recursos: [
      { key: "dashboard", label: "Dashboard", acoes: ["ver"] },
    ],
  },
  {
    key: "empresa",
    label: "Cadastros",
    group: "Cadastros",
    recursos: [
      // Empresa
      { key: "filiais",             label: "Filiais",             acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "colaboradores",       label: "Colaboradores",       acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "setores",             label: "Setores",             acoes: ["ver", "inserir", "editar", "excluir"] },
      // Comercial
      { key: "clientes",            label: "Clientes",            acoes: ["ver", "inserir", "editar", "excluir"] },
      // Almoxarifado
      { key: "produtos",            label: "Produtos",            acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "tipos-produto",       label: "Tipos de Produto",    acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "unidades",            label: "Unidades de Medida",  acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "locais-estoque",      label: "Locais de Estoque",   acoes: ["ver", "inserir", "editar", "excluir"] },
      // Compras
      { key: "fornecedores",        label: "Fornecedores",        acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "condicoes-pagamento", label: "Cond. de Pagamento",  acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "tipos-operacao",      label: "Tipos de Op. (TES)",  acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "formas-pagamento",    label: "Formas de Pagamento", acoes: ["ver", "inserir", "editar", "excluir"] },
      // Financeiro
      { key: "centros-custo",       label: "Centros de Custo",    acoes: ["ver", "inserir", "editar", "excluir"] },
    ],
  },
  {
    key: "marketing",
    label: "Marketing",
    group: "Marketing",
    recursos: [
      { key: "painel",       label: "Painel de Marketing",        acoes: ["ver"] },
      { key: "concorrentes", label: "Competidores (IC)",          acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "geomarketing", label: "Geomarketing",               acoes: ["ver"] },
      { key: "funis",        label: "Funis de Marketing",         acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "campanhas",    label: "Campanhas",                  acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "leads",        label: "Leads",                      acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "sites",        label: "Sites Rastreados",           acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "canais",       label: "Canais da empresa",          acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "precos-mercado", label: "Preço de Mercado (IC)",    acoes: ["ver"] },
    ],
  },
  {
    // Balcão (funciona sem internet) + Caixa — docs/pdv-prd.md. Não depende do
    // módulo Faturamento.
    key: "pdv",
    label: "PDV",
    group: "PDV",
    recursos: [
      { key: "vendas",       label: "Balcão (emitir pedido)",      acoes: ["inserir"] },
      { key: "caixa",        label: "Caixa (receber pagamento)",   acoes: ["ver", "inserir"] },
      { key: "expedicao",    label: "Expedição (dar saída no depósito/entrega)", acoes: ["ver", "editar"] },
      { key: "estoquista",   label: "App do estoquista (carregar, retirada, entrada, inventário)", acoes: ["inserir"] },
      { key: "motorista",    label: "App do motorista (as cargas dele)", acoes: ["inserir"] },
      { key: "gerente",      label: "Gerente (alterar ou cancelar depois da nota ou da entrega, aprovar inventário)", acoes: ["editar"] },
      { key: "estorno",      label: "Estornar venda do caixa",     acoes: ["inserir"] },
      { key: "fechamentos",  label: "Resumo da loja e fechamentos", acoes: ["ver"] },
      { key: "clientes",     label: "Clientes (ficha e cadastro rápido)", acoes: ["ver", "inserir", "excluir"] },
      { key: "estoque",      label: "Consulta de estoque",         acoes: ["ver"] },
      { key: "desconto",     label: "Desconto acima do limite",    acoes: ["inserir"] },
      { key: "creditos",     label: "Crédito de clientes",         acoes: ["ver", "inserir", "excluir"] },
      { key: "configuracao", label: "Padrões e aparelhos",         acoes: ["ver", "editar"] },
      { key: "whatsapp",     label: "WhatsApp (espelho)",          acoes: ["ver", "editar"] },
    ],
  },
  {
    key: "comercial",
    label: "Faturamento",
    group: "Faturamento",
    recursos: [
      { key: "pedidos-venda",   label: "Pedidos de Venda",    acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "minutas",         label: "Minutas",             acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "saldo-clientes",  label: "Saldos de Clientes",  acoes: ["ver"] },
      { key: "agenda-entregas", label: "Agenda de Entregas",  acoes: ["ver", "editar"] },
      { key: "comodato",        label: "Comodato",            acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "tabelas-preco",   label: "Tabelas de Preço",    acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "produtos-venda",  label: "Produtos para Venda", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "vendedores",      label: "Vendedores",          acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "motoristas",      label: "Motoristas",          acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "relatorios",      label: "Relatórios de Faturamento", acoes: ["ver"] },
    ],
  },
  {
    key: "almoxarifado",
    label: "Almoxarifado",
    group: "Suprimentos",
    recursos: [
      { key: "estoque",             label: "Posição de Estoque",    acoes: ["ver"] },
      { key: "movimentacoes",       label: "Movimentações",         acoes: ["ver", "inserir"] },
      { key: "requisicoes",         label: "Req/Dev de Materiais",  acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "combustivel",         label: "Combustível",           acoes: ["ver", "inserir", "excluir"] },
      { key: "inventarios",         label: "Inventário",            acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "estoque-terceiros",   label: "Estoque de Terceiros",  acoes: ["ver"] },
      { key: "relatorios",          label: "Relatórios de Estoque", acoes: ["ver"] },
    ],
  },
  {
    key: "compras",
    label: "Compras",
    group: "Suprimentos",
    recursos: [
      { key: "acompanhamento", label: "Acompanhamento de Compras", acoes: ["ver"] },
      { key: "solicitacoes",  label: "Solicitação de Compras", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "cotacoes",      label: "Cotação de Compras",     acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "pedidos-compra", label: "Pedido de Compras",     acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "conferencias",  label: "Documento de Entrada",   acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "aprovacoes",    label: "Aprovações",             acoes: ["ver", "editar"] },
      { key: "relatorios",    label: "Relatórios (SPEND/SLA/OTD)", acoes: ["ver"] },
    ],
  },
  {
    key: "financeiro",
    label: "Financeiro",
    group: "Financeiro",
    recursos: [
      { key: "contas-bancarias", label: "Contas Bancárias", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "bancos",           label: "Bancos",           acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "contas-receber",   label: "Contas a Receber", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "contas-pagar",     label: "Contas a Pagar",   acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "agenda-financeira", label: "Agenda Financeira", acoes: ["ver", "editar"] },
      { key: "parcelamentos",    label: "Parcelamentos",    acoes: ["ver"] },
      { key: "recorrencias",     label: "Recorrências",     acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "conciliacao-ofx",  label: "Conciliação (OFX)", acoes: ["ver", "inserir", "editar"] },
      { key: "fluxo-caixa",      label: "Fluxo de Caixa",   acoes: ["ver"] },
      { key: "cartoes",          label: "Cartões (Maquinetas)", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "naturezas",        label: "Naturezas Financeiras", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "encontro-contas",  label: "Encontro de Contas", acoes: ["ver", "inserir", "editar", "excluir"] },
    ],
  },
  {
    key: "contabilidade",
    label: "Contabilidade",
    group: "Contabilidade",
    recursos: [
      { key: "plano-contas", label: "Plano de Contas Contábil", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "lancamentos",  label: "Diário Contábil",          acoes: ["ver", "inserir"] },
      { key: "custeio",      label: "Custeio (CIF/MOD)",        acoes: ["ver", "editar"] },
      { key: "razao",        label: "Razão",                    acoes: ["ver"] },
      { key: "balancete",    label: "Balancete",                acoes: ["ver"] },
      { key: "dre",          label: "DRE",                      acoes: ["ver"] },
      { key: "balanco",      label: "Balanço Patrimonial",      acoes: ["ver"] },
      { key: "imobilizado",  label: "Imobilizado",              acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "integracao-dexion", label: "Integração Dexion (contador)", acoes: ["ver", "editar"] },
      { key: "cpv",          label: "CPV",                      acoes: ["ver"] },
      { key: "fechamento",   label: "Encerramento do Exercício", acoes: ["ver", "editar"] },
      { key: "diagnostico",  label: "Diagnóstico",              acoes: ["ver"] },
    ],
  },
  {
    // Módulo Fiscal — camada oficial de prestação de contas, ISOLADA dos
    // módulos gerenciais (docs/fiscal-prd.md): NF não movimenta estoque,
    // financeiro nem contabilidade; vínculos com pedidos são manuais.
    key: "fiscal",
    label: "Fiscal",
    group: "Fiscal",
    recursos: [
      { key: "configuracao",      label: "Configuração Fiscal",   acoes: ["ver", "editar"] },
      { key: "series",            label: "Séries Fiscais",        acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "grupos-tributacao", label: "Grupos de Tributação",  acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "operacoes",         label: "Operações Fiscais",     acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "regras",            label: "Regras de Tributação",  acoes: ["ver", "inserir", "editar", "excluir"] },
      // F1/F2 (emissor e consultores) — permissões já previstas
      { key: "emissao",           label: "Emissão de NF",         acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "saida",             label: "Consultor de Saída",    acoes: ["ver", "editar"] },
      { key: "entrada",           label: "Consultor de Entrada",  acoes: ["ver", "editar"] },
    ],
  },
  {
    key: "pcm",
    label: "PCM (Manutenção)",
    group: "PCM",
    recursos: [
      { key: "dashboard",    label: "Dashboard PCM",          acoes: ["ver"] },
      { key: "solicitacoes", label: "Solicitações (triagem)", acoes: ["ver", "inserir", "editar"] },
      { key: "ativos",       label: "Ativos",                 acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "ordens",       label: "Ordens de Serviço (execução)", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "validacao",    label: "Validar / concluir / cancelar OS", acoes: ["editar"] },
      { key: "planos",       label: "Planos de Manutenção",   acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "configuracoes", label: "Configurações (tipos, catálogo, equipes)", acoes: ["ver", "editar"] },
      { key: "indicadores",  label: "Indicadores (MTBF, MTTR, disponibilidade, confiabilidade)", acoes: ["ver"] },
    ],
  },
  {
    key: "pcp",
    label: "PCP",
    group: "Produção",
    recursos: [
      { key: "dashboard",        label: "Dashboard do PCP",      acoes: ["ver"] },
      { key: "ordens",           label: "Ordens de Produção",   acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "operacoes",        label: "Operações (fila)",      acoes: ["ver", "editar"] },
      { key: "planejamento",     label: "Planejamento (MPS/MRP)", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "sequenciamento",   label: "Sequenciamento (forno)", acoes: ["ver"] },
      { key: "ajuda",            label: "Como usar o PCP",       acoes: ["ver"] },
      { key: "engenharia",       label: "Engenharia do Produto", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "fluxos",           label: "Fluxos de Produção",   acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "centros-trabalho", label: "Centros de Trabalho",  acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "chao",             label: "Chão de Fábrica",      acoes: ["ver", "editar"] },
      { key: "estados-wip",      label: "Estados de WIP",       acoes: ["ver", "inserir", "editar", "excluir"] },
    ],
  },
  {
    key: "rh",
    label: "Gestão de Pessoas",
    group: "RH",
    recursos: [
      { key: "folhas", label: "Folhas de Pagamento", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "diaristas", label: "Diárias", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "horarios", label: "Horários de Trabalho", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "cargos", label: "Cargos", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "requisicoes", label: "Requisições de vaga", acoes: ["ver", "inserir", "editar"] },
      { key: "vagas", label: "Vagas e seleção", acoes: ["ver", "inserir", "editar"] },
      { key: "candidatos", label: "Banco de talentos", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "admissoes", label: "Admissões e onboarding", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "experiencia", label: "Contrato de experiência", acoes: ["ver", "editar"] },
      { key: "desligamentos", label: "Desligamentos e entrevista", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "indicadores", label: "Turnover e motivos de saída", acoes: ["ver"] },
      { key: "relatorios", label: "Relatórios (Folha & Diárias)", acoes: ["ver"] },
    ],
  },
  {
    key: "projetos",
    label: "Projetos",
    group: "Projetos",
    recursos: [
      { key: "projetos", label: "Projetos (quadros)", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "tarefas",  label: "Tarefas",            acoes: ["ver", "inserir", "editar", "excluir"] },
    ],
  },
  {
    key: "email",
    label: "E-mail",
    group: "E-mail",
    recursos: [
      { key: "caixas", label: "Caixas de e-mail (acesso por caixa)", acoes: ["ver"] },
    ],
  },
  {
    key: "investimentos",
    label: "Investimentos",
    group: "Investimentos",
    recursos: [
      { key: "carteira", label: "Carteira (B3)", acoes: ["ver", "inserir", "editar", "excluir"] },
    ],
  },
  {
    key: "sst",
    label: "Saúde e Segurança",
    group: "RH",
    recursos: [
      { key: "painel",         label: "Painel de conformidade", acoes: ["ver"] },
      { key: "colaboradores",  label: "Ficha SST do colaborador", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "epis",           label: "EPIs e entregas",          acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "saude",          label: "ASO e exames",             acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "agendamentos",   label: "Agendamento de exames",    acoes: ["ver", "inserir", "editar"] },
      { key: "obrigacoes",     label: "Obrigações documentais",   acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "treinamentos",   label: "Treinamentos",             acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "dds",            label: "DDS (Diálogo Diário)",     acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "maquinas",       label: "Máquinas (NR-12)",         acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "incidentes",     label: "Incidentes e CAT",         acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "inspecoes",      label: "Inspeções",                acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "cipa",           label: "CIPA",                     acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "indicadores",    label: "Indicadores e eSocial",    acoes: ["ver", "inserir", "editar"] },
      { key: "configuracoes",  label: "Funções e requisitos",     acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "medicos",        label: "Médicos examinadores",     acoes: ["ver", "inserir", "editar", "excluir"] },
    ],
  },
  {
    key: "contratos",
    label: "Contratos",
    group: "Documentos",
    recursos: [
      { key: "painel",        label: "Painel de contratos",        acoes: ["ver"] },
      { key: "lista",         label: "Contratos (cadastro)",       acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "aditivos",      label: "Aditivos e ações",           acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "alertas",       label: "Receber alertas",            acoes: ["ver"] },
    ],
  },
  {
    key: "processos",
    label: "Processos externos",
    group: "Documentos",
    recursos: [
      { key: "painel",         label: "Painel de processos",           acoes: ["ver"] },
      { key: "lista",          label: "Processos (cadastro e andamentos)", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "confidenciais",  label: "Ver processos confidenciais",   acoes: ["ver"] },
      { key: "credenciais",    label: "Cofre de acessos (ver/copiar senhas de portal)", acoes: ["ver"] },
      { key: "relatorios",     label: "Relatório de provisões (CPC 25)", acoes: ["ver"] },
    ],
  },
  {
    // Mapa de Áreas — visão satélite/relevo e polígonos (imóveis, jazidas, APP…).
    key: "mapa",
    label: "Mapa de Áreas",
    group: "Documentos",
    recursos: [
      { key: "areas",   label: "Áreas (polígonos)", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "camadas", label: "Camadas",           acoes: ["ver", "inserir", "editar", "excluir"] },
    ],
  },
  {
    key: "documentos",
    label: "Documentos",
    group: "Documentos",
    recursos: [
      { key: "documentos", label: "Documentos",            acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "categorias", label: "Pastas",                acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "relatorios", label: "Vencimentos/Relatórios", acoes: ["ver"] },
    ],
  },
  {
    key: "admin",
    label: "Administração",
    group: "Sistema",
    recursos: [
      { key: "usuarios", label: "Usuários", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "perfis",   label: "Perfis de Acesso", acoes: ["ver", "inserir", "editar", "excluir"] },
      { key: "lixeira",  label: "Lixeira de Documentos", acoes: ["ver", "editar"] },
    ],
  },
];

export const MODULO_GROUPS = Array.from(new Set(MODULOS.map((m) => m.group)));

/** Todas as permissões de um módulo: "comercial.clientes.ver", etc. */
export function getModuloPermissoes(modKey: string): string[] {
  const mod = MODULOS.find((m) => m.key === modKey);
  if (!mod) return [];
  return mod.recursos.flatMap((r) => r.acoes.map((a) => `${modKey}.${r.key}.${a}`));
}

/** Todas as permissões do sistema */
export function getAllPermissoes(): string[] {
  return MODULOS.flatMap((m) => getModuloPermissoes(m.key));
}

/** Label amigável para uma chave de permissão "modulo.recurso.acao" */
export function getPermissaoLabel(perm: string): string {
  const [modKey, recursoKey, acao] = perm.split(".");
  const mod = MODULOS.find((m) => m.key === modKey);
  if (!mod) return perm;
  const recurso = mod.recursos.find((r) => r.key === recursoKey);
  if (!recurso) return perm;
  const acaoLabel: Record<string, string> = { ver: "Ver", inserir: "Inserir", editar: "Editar", excluir: "Excluir" };
  return `${mod.label} → ${recurso.label} → ${acaoLabel[acao] ?? acao}`;
}
