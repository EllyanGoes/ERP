/**
 * route-registry.ts
 *
 * Single source of truth for route metadata:
 *  - label, group, section, icon
 *  - icon background colour (matching Sidebar kindStyle)
 *
 * Imported by CommandPalette (search) and TabBar (tab icons).
 * Toda tela do menu lateral (lib/nav-menu) entra aqui sozinha — as entradas
 * manuais abaixo só servem p/ refinar rótulo/ícone/keywords ou p/ telas fora do menu.
 */

import {
  LayoutDashboard,
  HardDrive,
  FolderKanban, Kanban, ListTodo, FileArchive,
  GitBranch, UserCheck, Layers, Users,
  Package, Tag, Ruler, MapPin,
  Truck, CalendarDays, CreditCard, CircleDot,
  ShoppingCart, Route,
  PackageSearch, ArrowLeftRight, ClipboardList, ClipboardCheck,
  FileBarChart2, PieChart, BarChart3, Activity,
  ThumbsUp, FileSearch, FilePlus, PackageCheck,
  TrendingUp, TrendingDown,
  UserCog, ShieldCheck,
  Settings2, Plug,
  Building2, Clock,
  Wrench, Inbox, Database, MessageCircle, Workflow, Boxes, FlaskConical, ListChecks, Calculator, BookOpen,
  Landmark, Wallet, FolderTree, Repeat, CalendarClock, FileCheck2,
  Megaphone, Target, Map as MapIcon,
  Receipt, Hash, Scale,
  Filter, UserPlus, Globe, Globe2, LineChart,
  QrCode,
  Fuel,
  History,
  Mail,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { allModules } from "@/lib/nav-menu";

// ── Icon colours (mirrors Sidebar kindStyle) ──────────────────────────────────
export type IconColor = {
  bg:      string; // e.g. "bg-rose-50"
  text:    string; // e.g. "text-rose-600"
  selBg:   string; // darker variant for selected/active state
  selText: string;
};

// Chips de ícone por seção. Cada hue ganha variante dark: (fundo translúcido +
// texto mais claro) p/ legibilidade no escuro; no claro fica como antes.
export const SECTION_COLORS: Record<string, IconColor> = {
  "Relatórios":       { bg: "bg-rose-50 dark:bg-rose-500/15",       text: "text-rose-600 dark:text-rose-400",       selBg: "bg-rose-100 dark:bg-rose-500/25",       selText: "text-rose-700 dark:text-rose-300"    },
  "Estoque":          { bg: "bg-emerald-50 dark:bg-emerald-500/15", text: "text-emerald-600 dark:text-emerald-400", selBg: "bg-emerald-100 dark:bg-emerald-500/25", selText: "text-emerald-700 dark:text-emerald-300" },
  "Fluxo de Compras": { bg: "bg-amber-50 dark:bg-amber-500/15",     text: "text-amber-600 dark:text-amber-400",     selBg: "bg-amber-100 dark:bg-amber-500/25",     selText: "text-amber-700 dark:text-amber-300"   },
  "Aprovações":       { bg: "bg-emerald-50 dark:bg-emerald-500/15", text: "text-emerald-600 dark:text-emerald-400", selBg: "bg-emerald-100 dark:bg-emerald-500/25", selText: "text-emerald-700 dark:text-emerald-300" },
  "Processos":        { bg: "bg-blue-50 dark:bg-blue-500/15",       text: "text-blue-600 dark:text-blue-400",       selBg: "bg-blue-100 dark:bg-blue-500/25",       selText: "text-blue-700 dark:text-blue-300"    },
  "Geral":            { bg: "bg-blue-50 dark:bg-blue-500/15",       text: "text-blue-600 dark:text-blue-400",       selBg: "bg-blue-100 dark:bg-blue-500/25",       selText: "text-blue-700 dark:text-blue-300"    },
  "Almoxarifado":     { bg: "bg-emerald-50 dark:bg-emerald-500/15", text: "text-emerald-600 dark:text-emerald-400", selBg: "bg-emerald-100 dark:bg-emerald-500/25", selText: "text-emerald-700 dark:text-emerald-300" },
  "Sistema":          { bg: "bg-slate-100 dark:bg-slate-500/15",    text: "text-slate-500 dark:text-slate-400",     selBg: "bg-slate-200 dark:bg-slate-500/25",     selText: "text-slate-600 dark:text-slate-300"   },
  "Configurações":    { bg: "bg-violet-50 dark:bg-violet-500/15",   text: "text-violet-600 dark:text-violet-400",   selBg: "bg-violet-100 dark:bg-violet-500/25",   selText: "text-violet-700 dark:text-violet-300"  },
  "Manutenção":       { bg: "bg-orange-50 dark:bg-orange-500/15",   text: "text-orange-600 dark:text-orange-400",   selBg: "bg-orange-100 dark:bg-orange-500/25",   selText: "text-orange-700 dark:text-orange-300"  },
  "Faturamento":        { bg: "bg-blue-50 dark:bg-blue-500/15",     text: "text-blue-600 dark:text-blue-400",       selBg: "bg-blue-100 dark:bg-blue-500/25",       selText: "text-blue-700 dark:text-blue-300"    },
  "Financeiro":       { bg: "bg-teal-50 dark:bg-teal-500/15",       text: "text-teal-600 dark:text-teal-400",       selBg: "bg-teal-100 dark:bg-teal-500/25",       selText: "text-teal-700 dark:text-teal-300"    },
  "Compras":            { bg: "bg-amber-50 dark:bg-amber-500/15",   text: "text-amber-600 dark:text-amber-400",     selBg: "bg-amber-100 dark:bg-amber-500/25",     selText: "text-amber-700 dark:text-amber-300"   },
  "Cadastros":          { bg: "bg-violet-50 dark:bg-violet-500/15", text: "text-violet-600 dark:text-violet-400",   selBg: "bg-violet-100 dark:bg-violet-500/25",   selText: "text-violet-700 dark:text-violet-300"  },
  "Relatórios Compras": { bg: "bg-rose-50 dark:bg-rose-500/15",     text: "text-rose-600 dark:text-rose-400",       selBg: "bg-rose-100 dark:bg-rose-500/25",       selText: "text-rose-700 dark:text-rose-300"    },
  "Produção":           { bg: "bg-cyan-50 dark:bg-cyan-500/15",     text: "text-cyan-600 dark:text-cyan-400",       selBg: "bg-cyan-100 dark:bg-cyan-500/25",       selText: "text-cyan-700 dark:text-cyan-300"     },
  "Inteligência Comercial": { bg: "bg-fuchsia-50 dark:bg-fuchsia-500/15", text: "text-fuchsia-600 dark:text-fuchsia-400", selBg: "bg-fuchsia-100 dark:bg-fuchsia-500/25", selText: "text-fuchsia-700 dark:text-fuchsia-300" },
  "Funis & Leads":          { bg: "bg-pink-50 dark:bg-pink-500/15",       text: "text-pink-600 dark:text-pink-400",       selBg: "bg-pink-100 dark:bg-pink-500/25",       selText: "text-pink-700 dark:text-pink-300"     },
  "Pagamentos":             { bg: "bg-emerald-50 dark:bg-emerald-500/15", text: "text-emerald-600 dark:text-emerald-400", selBg: "bg-emerald-100 dark:bg-emerald-500/25", selText: "text-emerald-700 dark:text-emerald-300" },
  "Contratação e desligamento": { bg: "bg-blue-50 dark:bg-blue-500/15",   text: "text-blue-600 dark:text-blue-400",       selBg: "bg-blue-100 dark:bg-blue-500/25",       selText: "text-blue-700 dark:text-blue-300"    },
};

export const DEFAULT_COLOR: IconColor = {
  bg: "bg-muted", text: "text-muted-foreground", selBg: "bg-muted", selText: "text-foreground",
};

// ── Route type ────────────────────────────────────────────────────────────────
export type RouteEntry = {
  href:      string;
  label:     string;
  group:     string;
  section:   string;
  icon:      LucideIcon;
  keywords?: string;
};

// ── Registry ──────────────────────────────────────────────────────────────────
const ROTAS_MANUAIS: RouteEntry[] = [
  { href: "/inicio",                               label: "Início",                  group: "Início",         section: "Geral",            icon: LayoutDashboard, keywords: "boas-vindas home inicio" },
  { href: "/atualizacoes",                         label: "Histórico de atualizações", group: "Início",       section: "Geral",            icon: History, keywords: "atualizações novidades changelog versão release notas o que mudou correções" },
  { href: "/",                                     label: "Dashboard",               group: "Início",         section: "Geral",            icon: LayoutDashboard },

  { href: "/empresa/filiais",                      label: "Filiais",                 group: "Cadastros",      section: "Geral",            icon: GitBranch },
  { href: "/empresa/colaboradores",                label: "Colaboradores",           group: "Cadastros",      section: "Geral",            icon: UserCheck },
  { href: "/empresa/setores",                      label: "Setores",                 group: "Cadastros",      section: "Geral",            icon: Layers },
  { href: "/clientes",                             label: "Clientes",                group: "Cadastros",      section: "Geral",            icon: Users },

  { href: "/suprimentos/produtos",                 label: "Produtos",                group: "Cadastros",      section: "Almoxarifado",     icon: Package },
  { href: "/suprimentos/unidades",                 label: "Unidades de Medida",      group: "Cadastros",      section: "Almoxarifado",     icon: Ruler },
  { href: "/suprimentos/locais-estoque",           label: "Locais de Estoque",       group: "Almoxarifado",   section: "Estoque",          icon: MapPin },

  { href: "/suprimentos/fornecedores",             label: "Fornecedores",            group: "Cadastros",      section: "Compras",          icon: Truck },
  { href: "/suprimentos/condicoes-pagamento",      label: "Condições de Pagamento",  group: "Cadastros",      section: "Compras",          icon: CalendarDays },
  { href: "/suprimentos/formas-pagamento",         label: "Formas de Pagamento",     group: "Cadastros",      section: "Compras",          icon: CreditCard },
  { href: "/empresa/centros-custo",                label: "Centros de Custo",        group: "Cadastros",      section: "Financeiro",       icon: CircleDot },

  { href: "/marketing",                            label: "Painel de Marketing",     group: "Marketing",        section: "Geral",            icon: Megaphone,      keywords: "marketing campanha campanhas lead leads divulgação publicidade" },
  { href: "/marketing/inteligencia-comercial",      label: "Competidores",            group: "Marketing",        section: "Inteligência Comercial", icon: Target,  keywords: "inteligencia comercial ic concorrente concorrentes competidor competidores mercado preço precos fornecedor revendedor" },
  { href: "/marketing/inteligencia-comercial/relatorio-precos", label: "Preço de Mercado", group: "Marketing",   section: "Inteligência Comercial", icon: BarChart3, keywords: "preço médio mercado concorrente competidor competidores relatório comparativo ic inteligencia comercial precos" },
  { href: "/marketing/inteligencia-comercial/mapa", label: "Geomarketing",            group: "Marketing",        section: "Inteligência Comercial", icon: MapIcon, keywords: "geomarketing mapa concorrentes competidor competidores localização leaflet ic inteligencia comercial" },
  { href: "/marketing/funis",                       label: "Funis",                   group: "Marketing",        section: "Funis & Leads",    icon: Filter,         keywords: "funil funis funnel funnelytics canvas jornada conversão aquisição" },
  { href: "/marketing/campanhas",                   label: "Campanhas",               group: "Marketing",        section: "Funis & Leads",    icon: Megaphone,      keywords: "campanha campanhas utm anúncio ads meta google tiktok tráfego" },
  { href: "/marketing/leads",                       label: "Leads",                   group: "Marketing",        section: "Funis & Leads",    icon: UserPlus,       keywords: "lead leads crm oportunidade pipeline kanban prospecção contato" },
  { href: "/marketing/sites",                       label: "Sites Rastreados",        group: "Marketing",        section: "Funis & Leads",    icon: Globe,          keywords: "site sites tracking rastreamento snippet analytics pixel visitas" },

  { href: "/comercial/tabelas-preco",              label: "Tabelas de Preço",        group: "Faturamento",      section: "Cadastros",        icon: Tag,            keywords: "tabela preço lista precos" },
  { href: "/comercial/produtos-venda",             label: "Produtos para Venda",     group: "Faturamento",      section: "Cadastros",        icon: Package,        keywords: "produto vendável catálogo" },
  { href: "/comercial/motoristas",                 label: "Motoristas",              group: "Faturamento",      section: "Cadastros",        icon: Truck,          keywords: "motorista cnh cpf entrega" },
  { href: "/pedidos-venda",                        label: "Pedidos de Venda",        group: "Faturamento",      section: "Faturamento",        icon: ShoppingCart },
  { href: "/comercial/saldo-clientes",             label: "Saldos",                  group: "Faturamento",      section: "Faturamento",        icon: PackageSearch,  keywords: "saldo saldos cliente material pago pendente falta entregar entrega minuta agendar" },
  { href: "/comercial/minutas",                    label: "Minutas",                 group: "Faturamento",      section: "Faturamento",        icon: Truck,          keywords: "minuta entrega saída motorista placa" },
  { href: "/comercial/agenda-entregas",            label: "Agenda de Entregas",      group: "Faturamento",      section: "Faturamento",        icon: Route,          keywords: "agenda entregas roteiro roteirização minutas calendário" },
  { href: "/comodato",                             label: "Comodato",                group: "Faturamento",      section: "Faturamento",        icon: Package,        keywords: "comodato vasilhame retornável saldo cliente" },
  { href: "/comercial/relatorios/faturamento",     label: "Faturamento",             group: "Faturamento",      section: "Relatórios",       icon: BarChart3,      keywords: "faturamento volume faturado vendas receita relatório" },

  { href: "/suprimentos/estoque",                  label: "Posição de Estoque",      group: "Almoxarifado",   section: "Estoque",          icon: PackageSearch },
  { href: "/suprimentos/movimentacoes",            label: "Movimentações",           group: "Almoxarifado",   section: "Estoque",          icon: ArrowLeftRight },
  { href: "/suprimentos/estoque-terceiros",        label: "Estoque de Terceiros",    group: "Almoxarifado",   section: "Estoque",          icon: PackageSearch,  keywords: "terceiros guarda armazenagem cliente dono proprietario" },
  { href: "/suprimentos/requisicoes-materiais",    label: "Req/Dev de Materiais",    group: "Almoxarifado",   section: "Estoque",          icon: ClipboardList,  keywords: "requisição devolução materiais" },
  { href: "/suprimentos/combustivel",              label: "Combustível",             group: "Almoxarifado",   section: "Estoque",          icon: Fuel,           keywords: "combustível diesel gasolina abastecimento posto tanque frota consumo km litro" },
  { href: "/suprimentos/inventarios-materiais",    label: "Inventário",              group: "Almoxarifado",   section: "Estoque",          icon: ClipboardCheck },

  { href: "/suprimentos/relatorios/movimentacoes",  label: "Entradas e Saídas",       group: "Almoxarifado",   section: "Relatórios",       icon: FileBarChart2 },
  { href: "/suprimentos/relatorios/curva-abc",      label: "Curva ABC",               group: "Almoxarifado",   section: "Relatórios",       icon: PieChart },
  { href: "/suprimentos/relatorios/imd",            label: "IMD — Demandas",          group: "Almoxarifado",   section: "Relatórios",       icon: BarChart3,      keywords: "imd demandas" },
  { href: "/suprimentos/relatorios/consumo",        label: "Análise de Consumo",      group: "Almoxarifado",   section: "Relatórios",       icon: Activity },
  { href: "/suprimentos/relatorios/caracterizacao", label: "Caracterização",          group: "Almoxarifado",   section: "Relatórios",       icon: FileBarChart2,  keywords: "caracterização produtos laudo" },

  { href: "/aprovacoes",                           label: "Minhas Aprovações",       group: "Compras",        section: "Aprovações",       icon: ThumbsUp },
  { href: "/compras/acompanhamento",               label: "Fluxo de Compras",  group: "Compras",      section: "Processos", icon: Kanban,         keywords: "acompanhamento quadro kanban fluxo processo compra follow-up SC CT PC DE andamento" },
  { href: "/compras/necessidades",                 label: "Solicitação de Compras",  group: "Compras",        section: "Processos",         icon: ClipboardList,  keywords: "SC necessidade" },
  { href: "/suprimentos/cotacoes",                 label: "Cotação de Compras",      group: "Compras",        section: "Processos",         icon: FileSearch,     keywords: "CT cotação" },
  { href: "/suprimentos/pedidos-compra",           label: "Pedido de Compras",       group: "Compras",        section: "Processos",         icon: FilePlus,       keywords: "PC pedido" },
  { href: "/suprimentos/conferencias",             label: "Doc. de Entrada",         group: "Compras",        section: "Processos",         icon: PackageCheck,   keywords: "DE conferência entrada NF nota fiscal" },

  { href: "/compras/relatorios/spend",             label: "SPEND",                   group: "Compras",        section: "Relatórios Compras", icon: BarChart3,   keywords: "spend gastos fornecedor" },
  { href: "/compras/relatorios/sla",               label: "SLA",                     group: "Compras",        section: "Relatórios Compras", icon: Clock,       keywords: "sla prazo nível serviço" },
  { href: "/compras/relatorios/otd",               label: "OTD",                     group: "Compras",        section: "Relatórios Compras", icon: Truck,       keywords: "otd entrega prazo" },

  { href: "/financeiro/contas",                    label: "Contas",                  group: "Financeiro",     section: "Financeiro",       icon: Wallet,         keywords: "conta banco saldo caixa extrato transferência dinheiro" },
  { href: "/financeiro/bancos",                    label: "Bancos",                  group: "Financeiro",     section: "Financeiro",       icon: Landmark,       keywords: "banco febraban" },
  { href: "/financeiro/naturezas",                 label: "Naturezas Financeiras",   group: "Financeiro",     section: "Financeiro",       icon: ArrowLeftRight, keywords: "natureza financeira entrada saida fluxo caixa grupo subgrupo classificação título" },
  { href: "/contabilidade/plano-contas",           label: "Plano de Contas Contábil", group: "Contabilidade",  section: "Cadastros",    icon: Calculator,     keywords: "contabilidade plano contas contábil ativo passivo patrimonio resultado devedora credora razão balancete" },
  { href: "/contabilidade/imobilizado",            label: "Imobilizado",              group: "Contabilidade",  section: "Cadastros",    icon: Calculator,     keywords: "contabilidade imobilizado ativo não circulante depreciação bem patrimônio vida útil" },
  { href: "/contabilidade/lancamentos",            label: "Diário Contábil",          group: "Contabilidade",  section: "Processos",    icon: Calculator,     keywords: "contabilidade diário lançamentos partidas dobradas débito crédito razão" },
  { href: "/contabilidade/fechamento",             label: "Encerramento do Exercício", group: "Contabilidade",  section: "Processos",    icon: Calculator,     keywords: "contabilidade fechamento encerramento exercício período resultado lucro prejuízo trava patrimônio líquido" },
  { href: "/contabilidade/cpv",                    label: "CPV",                      group: "Contabilidade",  section: "Processos",    icon: Calculator,     keywords: "cpv custo produtos vendidos contabilidade custeio cif mod taxa indireto biomassa energia combustível folha mão de obra acabado pep absorção" },
  { href: "/contabilidade/razao",                  label: "Razão",                    group: "Contabilidade",  section: "Relatórios",    icon: Calculator,     keywords: "contabilidade razão livro razao extrato conta auxiliar cliente fornecedor saldo" },
  { href: "/contabilidade/balancete",              label: "Balancete",                group: "Contabilidade",  section: "Relatórios",    icon: Calculator,     keywords: "contabilidade balancete verificação saldo débito crédito conta" },
  { href: "/contabilidade/dre",                    label: "DRE",                      group: "Contabilidade",  section: "Gerencial (ERP)",    icon: Calculator,     keywords: "contabilidade gerencial dre demonstração resultado receita custo despesa lucro prejuízo" },
  { href: "/contabilidade/balanco",                label: "Balanço Patrimonial",      group: "Contabilidade",  section: "Relatórios",    icon: Calculator,     keywords: "contabilidade balanço patrimonial ativo passivo patrimonio liquido posição" },
  { href: "/contas-receber",                       label: "Contas a Receber",        group: "Financeiro",     section: "Financeiro",       icon: TrendingUp },
  { href: "/contas-pagar",                         label: "Contas a Pagar",          group: "Financeiro",     section: "Financeiro",       icon: TrendingDown },
  { href: "/financeiro/cobrancas-asaas",           label: "Cobranças Asaas",         group: "Financeiro",     section: "Financeiro",       icon: Receipt,       keywords: "asaas cobrança boleto pix cartão nfs-e nota de serviço fatura contrato recorrente recebimento" },
  { href: "/financeiro/assinaturas",               label: "Assinaturas",             group: "Financeiro",     section: "Financeiro",       icon: Receipt,       keywords: "assinatura recorrente saas mensalidade contrato asaas boleto nfs-e manutenção" },
  { href: "/financeiro/notas-asaas",               label: "Notas fiscais Asaas",     group: "Financeiro",     section: "Financeiro",       icon: Receipt,       keywords: "nota fiscal nfs-e nfse asaas emitida rejeitada erro prefeitura portal nacional pdf xml serviço" },
  { href: "/financeiro/parcelamentos",             label: "Parcelamentos",           group: "Financeiro",     section: "Financeiro",       icon: Layers,        keywords: "parcelamento parcela grupo contas a pagar acompanhamento vencida quitado saldo" },
  { href: "/financeiro/agenda",                    label: "Agenda Financeira",       group: "Financeiro",     section: "Financeiro",       icon: CalendarClock, keywords: "agenda vencimento baixa lote a vencer" },
  { href: "/financeiro/recorrencias",              label: "Recorrências",            group: "Financeiro",     section: "Financeiro",       icon: Repeat,        keywords: "recorrência recorrente mensal aluguel salário fixa" },
  { href: "/financeiro/conciliacao",               label: "Conciliação (OFX)",       group: "Financeiro",     section: "Financeiro",       icon: FileCheck2,    keywords: "conciliação ofx extrato banco importar conciliar" },
  { href: "/fluxo-caixa",                          label: "Fluxo de Caixa",          group: "Financeiro",     section: "Financeiro",       icon: BarChart3 },

  { href: "/fiscal/cadastros/configuracao",        label: "Configuração Fiscal",     group: "Fiscal",         section: "Cadastros",        icon: Settings2, keywords: "fiscal configuração crt regime tributário provedor focus nfe token ambiente homologação produção certificado csc nfce ibs cbs" },
  { href: "/fiscal/cadastros/series",              label: "Séries Fiscais",          group: "Fiscal",         section: "Cadastros",        icon: Hash, keywords: "fiscal série numeração nota fiscal nfe nfce modelo ambiente próximo número" },
  { href: "/fiscal/cadastros/grupos-tributacao",   label: "Grupos de Tributação",    group: "Fiscal",         section: "Cadastros",        icon: FolderTree, keywords: "fiscal grupo tributação gaveta fiscal produto família st" },
  { href: "/fiscal/cadastros/operacoes",           label: "Operações Fiscais",       group: "Fiscal",         section: "Cadastros",        icon: Receipt, keywords: "fiscal operação natureza operação natop venda devolução remessa transferência bonificação" },
  { href: "/fiscal/cadastros/regras",              label: "Regras de Tributação",    group: "Fiscal",         section: "Cadastros",        icon: Scale, keywords: "fiscal regra tributação cfop cst csosn icms ipi pis cofins alíquota st mva cclasstrib ibs cbs" },

  { href: "/rh/folhas",                            label: "Folhas de Pagamento",     group: "Gestão de Pessoas", section: "Pagamentos",        icon: Users, keywords: "folha pagamento salário rh gestão de pessoas holerite inss fgts irrf colaborador" },
  { href: "/rh/diaristas",                         label: "Diárias",                 group: "Gestão de Pessoas", section: "Pagamentos",        icon: Users, keywords: "diária diarista diárias lançamento rh gestão de pessoas pagamento mão de obra produção fábrica turno" },
  { href: "/rh/diaristas/pagamentos",              label: "Pagamento de Diárias",    group: "Gestão de Pessoas", section: "Pagamentos",        icon: Users, keywords: "pagamento diária diarista acumulado por pessoa pagar rh gestão de pessoas caixa banco" },
  { href: "/rh/horarios",                          label: "Horários de Trabalho",    group: "Gestão de Pessoas", section: "Cadastros",        icon: Users, keywords: "horário escala trabalho turno jornada expediente rh gestão de pessoas" },
  { href: "/rh/relatorios",                        label: "Folha & Diárias (Relatório)", group: "Gestão de Pessoas", section: "Relatórios",   icon: BarChart3, keywords: "relatório gráfico folha pagamento diárias custo pessoal rh mensal por dia" },

  // ── Projetos ──
  { href: "/projetos",                             label: "Meus Projetos",           group: "Projetos",       section: "Geral",            icon: FolderKanban, keywords: "projetos quadro kanban board tarefas trello gestão projeto" },
  { href: "/projetos/minhas-tarefas",              label: "Minhas Tarefas",          group: "Projetos",       section: "Geral",            icon: ListTodo, keywords: "minhas tarefas pendentes atrasadas prazo hoje semana projeto kanban" },
  { href: "/projetos/agenda",                      label: "Agenda",                  group: "Projetos",       section: "Geral",            icon: CalendarDays, keywords: "agenda prazos datas finais calendario mac google ics assinar feed" },
  { href: "/investimentos",                        label: "Carteira B3",             group: "Investimentos",  section: "Geral",            icon: LineChart, keywords: "investimentos carteira b3 ações fii bolsa cotações proventos dividendos" },
  { href: "/email",                                label: "E-mail",                  group: "E-mail",         section: "Geral",            icon: Mail, keywords: "email e-mail caixa de entrada webmail mensagens imap financeiro@ responder" },

  // ── Mapa de Áreas ──
  { href: "/mapa",                                 label: "Mapa de Áreas",           group: "Mapa de Áreas",  section: "Geral",            icon: Globe2, keywords: "mapa satélite google earth polígono área hectare ha imóvel fazenda terreno jazida argila licença app reserva legal sigef incra car kml kmz shapefile geojson relevo 3d medir régua" },

  // ── Documentos ──
  { href: "/documentos",                           label: "Documentos (Acervo)",     group: "Documentos",     section: "Geral",            icon: FileArchive, keywords: "documentos ged certidão licença alvará contrato apólice seguro procuração drive arquivo acervo pastas enviar upload" },
  { href: "/documentos/recentes",                  label: "Documentos recentes",     group: "Documentos",     section: "Geral",            icon: FileArchive, keywords: "documentos recentes abertos últimos ged" },
  { href: "/documentos/com-estrela",               label: "Documentos com estrela",  group: "Documentos",     section: "Geral",            icon: FileArchive, keywords: "documentos estrela favoritos marcados ged" },
  { href: "/documentos/vencimentos",               label: "Vencimentos de Documentos", group: "Documentos",   section: "Geral",            icon: FileArchive, keywords: "vencimento validade certidão vencida renovar documentos agenda" },

  { href: "/admin/usuarios",                       label: "Usuários",                group: "Administração",  section: "Sistema",          icon: UserCog },
  { href: "/admin/perfis",                         label: "Perfis de Acesso",        group: "Administração",  section: "Sistema",          icon: ShieldCheck },
  { href: "/admin/empresas",                       label: "Empresas do Grupo",       group: "Administração",  section: "Sistema",          icon: Building2,      keywords: "empresas grupo multiempresa cadastro cnpj" },
  { href: "/admin/consolidado",                    label: "Consolidado do Grupo",    group: "Administração",  section: "Sistema",          icon: Building2,      keywords: "consolidado grupo multiempresa empresas intragrupo" },
  { href: "/admin/armazenamento",                  label: "Armazenamento",           group: "Administração",  section: "Sistema",          icon: HardDrive,      keywords: "armazenamento espaço disco tamanho banco de dados arquivos blob drive backup storage" },

  { href: "/pcm",                                  label: "Painel da Manutenção",    group: "Manutenção",     section: "Processos",        icon: Wrench,         keywords: "pcm manutenção painel dashboard parados backlog aderência disponibilidade custo" },
  { href: "/pcm/mapa",                             label: "Mapa da planta",          group: "Manutenção",     section: "Processos",        icon: MapIcon,        keywords: "mapa planta fábrica áreas equipamentos status parado em manutenção atenção layout ladrilho" },
  { href: "/pcm/relatorios",                       label: "Custos e falhas da Manutenção", group: "Manutenção", section: "Relatórios",   icon: ClipboardList,  keywords: "custo manutenção por ativo centro de custo pareto falhas sintoma causa horas executante produtividade" },
  { href: "/pcm/indicadores",                      label: "Indicadores de confiabilidade", group: "Manutenção", section: "Relatórios",   icon: Activity,       keywords: "mtbf mttr disponibilidade confiabilidade falhas parada indicadores manutenção ativo saúde tendência" },
  { href: "/pcm/solicitacoes",                     label: "Solicitar manutenção",    group: "Manutenção",     section: "Processos",        icon: Inbox,          keywords: "solicitação serviço ss manutenção máquina parada quebrou defeito pedir conserto" },
  { href: "/pcm/os",                               label: "Ordens de Serviço",       group: "Manutenção",     section: "Processos",        icon: Wrench,         keywords: "pcm os ordem serviço manutenção corretiva preventiva apontamento" },
  { href: "/pcm/quadro-os",                        label: "Setor x OS",              group: "Manutenção",     section: "Processos",        icon: ClipboardList,  keywords: "quadro os equipe pendente kanban responsavel" },
  { href: "/pcm/planos/cadastro",                  label: "Planos de Manutenção",    group: "Manutenção",     section: "Cadastros",        icon: CalendarClock,  keywords: "planos manutencao preventiva checklist horímetro lubrificação inspeção pmp" },
  { href: "/pcm/planos",                           label: "Aderência dos planos",    group: "Manutenção",     section: "Relatórios",       icon: CalendarClock,  keywords: "planos manutencao preventiva execucao aderencia pmp" },
  { href: "/pcm/ativos/etiquetas",                 label: "Etiquetas QR dos ativos", group: "Manutenção",     section: "Cadastros",        icon: QrCode,         keywords: "etiqueta qr code qrcode imprimir máquina ativo tag celular" },
  { href: "/pcm/configuracoes",                    label: "Configurações da Manutenção", group: "Manutenção", section: "Cadastros",        icon: Settings2,      keywords: "tipos os catálogo sintoma causa defeito equipe custo hora medidor horímetro importar engeman" },

  { href: "/pcp/centros-trabalho",                 label: "Centros de Trabalho",     group: "PCP",            section: "Estrutura",        icon: Boxes,          keywords: "pcp centro trabalho recurso forno secagem" },
  { href: "/pcp/estados-wip",                      label: "Estados de WIP",          group: "PCP",            section: "Estrutura",        icon: Layers,         keywords: "pcp wip estado fase úmido seco queimado acabado produto em processo" },
  { href: "/pcp/fluxos",                           label: "Fluxos de Produção",      group: "PCP",            section: "Estrutura",        icon: Workflow,       keywords: "pcp produção fluxo roteiro editor n8n" },
  { href: "/pcp/engenharia",                       label: "Engenharia do Produto",   group: "PCP",            section: "Estrutura",        icon: FlaskConical,   keywords: "pcp engenharia estrutura bom insumo embalagem produto" },
  { href: "/pcp/chao",                             label: "Fluxo de Trabalho",       group: "PCP",            section: "Planejamento/Apontamento",     icon: Workflow,       keywords: "pcp fluxo de trabalho chão fábrica produção apontamento react flow" },
  { href: "/pcp/ordens",                           label: "Ordens de Produção",      group: "PCP",            section: "Planejamento/Apontamento",     icon: ClipboardList,  keywords: "pcp ordem produção op apontamento etapa" },
  { href: "/pcp/operacoes",                        label: "Operações (fila)",        group: "PCP",            section: "Planejamento/Apontamento",     icon: ListChecks,     keywords: "pcp operação fila chão etapa centro trabalho apontar" },
  { href: "/pcp/planejamento",                     label: "Planejamento (MPS/MRP)",  group: "PCP",            section: "Planejamento/Apontamento",     icon: Calculator,     keywords: "pcp mps mrp planejamento demanda necessidade insumo plano mestre" },
  { href: "/pcp/relatorios/producao",              label: "Relatório de Produção",   group: "PCP",            section: "Relatórios",       icon: TrendingUp,     keywords: "pcp relatório produção área entregue apontado peças perda" },
  { href: "/pcp/sequenciamento",                   label: "Sequenciamento (forno)",  group: "PCP",            section: "Outros",           icon: CalendarClock,  keywords: "pcp sequenciamento forno gargalo cronograma capacidade finita programação" },

  { href: "/configuracoes/aprovacoes",             label: "Aprovações",              group: "Configurações",  section: "Configurações",    icon: Settings2 },
  { href: "/configuracoes/integracoes",            label: "Integrações",             group: "Configurações",  section: "Configurações",    icon: Plug },
  { href: "/configuracoes/integracoes/telegram",   label: "Integração Telegram",     group: "Configurações",  section: "Configurações",    icon: MessageCircle,  keywords: "telegram notificação bot" },
  { href: "/configuracoes/integracoes/whatsapp",   label: "Integração WhatsApp",     group: "Configurações",  section: "Configurações",    icon: MessageCircle,  keywords: "whatsapp notificação mensagem" },
  { href: "/configuracoes/integracoes/asaas",      label: "Integração Asaas",        group: "Configurações",  section: "Configurações",    icon: Receipt,        keywords: "asaas cobrança boleto pix cartão nfs-e nota de serviço recorrente contrato webhook ad tech" },
  { href: "/configuracoes/integracoes/focus-nfe",  label: "Integração Focus NFe",    group: "Configurações",  section: "Configurações",    icon: Receipt,        keywords: "focus nfe nota fiscal sefaz fiscal master token webhook emissão provedor" },
];

// Telas do menu que não têm entrada manual: herdam rótulo, ícone, módulo e seção do menu.
const ROTAS_DO_MENU: RouteEntry[] = allModules.flatMap((mod) => mod.sections.flatMap((sec) => sec.items
  .filter((it) => !it.soon && !ROTAS_MANUAIS.some((r) => r.href === it.href))
  .map((it) => ({ href: it.href, label: it.label, group: mod.label, section: sec.kind, icon: it.icon ?? mod.icon, keywords: `${mod.label} ${sec.kind}`.toLowerCase() }))));

export const ROUTES: RouteEntry[] = [...ROTAS_MANUAIS, ...ROTAS_DO_MENU];

// ── Lookup helpers ────────────────────────────────────────────────────────────

/** Exact-match then longest-prefix match */
export function findRoute(href: string): RouteEntry | undefined {
  const exact = ROUTES.find((r) => r.href === href);
  if (exact) return exact;
  // longest prefix (e.g. /suprimentos/produtos/[id] → /suprimentos/produtos)
  return ROUTES
    .filter((r) => href.startsWith(r.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

export function routeColor(section: string): IconColor {
  return SECTION_COLORS[section] ?? DEFAULT_COLOR;
}

/** Empresa module uses Building2 as the "parent" icon for sub-pages */
export const EMPRESA_ICON = Building2;
