// Menu lateral (módulos → seções → telas). Fonte única: o Sidebar desenha a
// partir daqui e o buscador (⌘K, route-registry) inclui sozinho toda tela que
// estiver aqui — tela nova entra só neste arquivo (+ modules.ts p/ permissão).
import {
  LayoutDashboard,
  Users,
  UserRound,
  ShoppingCart,
  Package,
  Warehouse,
  TrendingUp,
  TrendingDown,
  BarChart3,
  FileBarChart2,
  FileText,
  FileSignature,
  Gavel,
  Building2,
  Truck,
  Lock,
  ClipboardList,
  ClipboardCheck,
  PackageSearch,
  ShoppingBag,
  CreditCard,
  Settings2,
  Settings,
  CircleDot,
  Tag,
  Ruler,
  MapPin,
  ArrowLeftRight,
  CalendarDays,
  Banknote,
  PieChart,
  UserCog,
  ShieldCheck,
  HardHat,
  Stethoscope,
  CalendarCheck,
  GraduationCap,
  Cog,
  Siren,
  GitBranch,
  UserCheck,
  Plug,
  Factory,
  Workflow,
  Boxes,
  FlaskConical,
  Calculator,
  Wrench,
  Users2,
  Layers,
  Activity,
  Fuel,
  Clock,
  Star,
  Route,
  Landmark,
  Wallet,
  FolderTree,
  Repeat,
  CalendarClock,
  FileCheck2,
  Monitor,
  Receipt,
  Hash,
  Scale,
  Megaphone,
  Target,
  Map as MapIcon,
  Trash2,
  HardDrive,
  KeyRound,
  Filter,
  UserPlus,
  Globe,
  Link2,
  Globe2,
  FolderKanban,
  Kanban,
  ListTodo,
  FileArchive,
  LineChart,
  Inbox,
  Send,
  MessageSquareText,
  UserMinus,
  FilePlus2,
  BriefcaseBusiness,
  Contact,
  Hourglass,
  Briefcase,
  ListChecks as ListChecksIcon,

  MessageCircle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface NavItem {
  href: string;
  label: string;
  icon?: LucideIcon;
  soon?: boolean;
  /** Quando true, só fica ativo na rota exata (não em sub-rotas). Usado quando
   *  o href é prefixo de outros itens do menu (ex.: /marketing). */
  exact?: boolean;
  /** Abre fora do ERP, em outra aba (ex.: o Balcão). */
  novaAba?: boolean;
  /** Só aparece para quem tem uma destas permissões. Sem isto, vale o módulo. */
  permissoes?: string[];
}

export interface SubSection {
  kind: "Gerencial (ERP)" | "Contador (Dexion)" | "Conciliação" | "Cadastros" | "Processos" | "Estoque" | "Fluxo de Compras" | "Almoxarifado" | "Relatórios" | "Sistema" | "Comercial" | "Compras" | "Financeiro" | "Configurações" | "Aprovações" | "Manutenção" | "Geral" | "Produção" | "Estrutura" | "Planejamento/Apontamento" | "Outros" | "Inteligência Comercial" | "Funis & Leads" | "Asaas" | "Pagamentos" | "Contratação e desligamento" | "Venda no balcão" | "Consultas";
  items: NavItem[];
}

export interface Module {
  id: string;
  label: string;
  icon: LucideIcon;
  sections: SubSection[];
}

type UsuarioDoMenu = { perfil: string; modulos: string[] } | null | undefined;

/** Permissão exata ou por nível ("pdv" libera "pdv.caixa.ver"), como no servidor. */
export function temChave(user: UsuarioDoMenu, chave: string): boolean {
  return !!user && (user.perfil === "ADMIN" || user.modulos.some((m) => m === "*" || m === chave || chave.startsWith(m + ".")));
}

export const itemVisivel = (item: NavItem, user: UsuarioDoMenu) => !item.permissoes || item.permissoes.some((p) => temChave(user, p));

// ── Data ──────────────────────────────────────────────────────────────────────

export const mainModules: Module[] = [
  {
    // id "empresa" mantido (permissões); o módulo reúne os cadastros do sistema.
    id: "empresa",
    label: "Cadastros",
    icon: Building2,
    sections: [
      {
        kind: "Geral",
        items: [
          { href: "/empresa/filiais",        label: "Filiais",        icon: GitBranch },
          { href: "/empresa/colaboradores",  label: "Colaboradores",  icon: UserCheck },
          { href: "/empresa/setores",        label: "Setores",        icon: Layers },
          { href: "/clientes",               label: "Clientes",       icon: Users },
        ],
      },
      {
        kind: "Estoque",
        items: [
          { href: "/suprimentos/produtos",       label: "Produtos",           icon: Package },
          { href: "/suprimentos/unidades",       label: "Unidades de Medida", icon: Ruler },
        ],
      },
      {
        kind: "Compras",
        items: [
          { href: "/suprimentos/fornecedores",        label: "Fornecedores",        icon: Truck },
          { href: "/suprimentos/condicoes-pagamento", label: "Cond. de Pagamento",  icon: CalendarDays },
          { href: "/suprimentos/tipos-operacao",      label: "Tipos de Op. (TES)",  icon: ArrowLeftRight },
          { href: "/suprimentos/formas-pagamento",    label: "Formas de Pagamento", icon: CreditCard },
        ],
      },
      {
        kind: "Financeiro",
        items: [
          { href: "/empresa/centros-custo", label: "Centros de Custo", icon: CircleDot },
        ],
      },
    ],
  },
  {
    id: "marketing",
    label: "Marketing",
    icon: Megaphone,
    sections: [
      {
        kind: "Geral",
        items: [
          { href: "/marketing", label: "Painel de Marketing", icon: Megaphone, exact: true },
        ],
      },
      {
        kind: "Funis & Leads",
        items: [
          { href: "/marketing/funis",     label: "Funis",            icon: Filter },
          { href: "/marketing/campanhas", label: "Campanhas",        icon: Megaphone },
          { href: "/marketing/leads",     label: "Leads",            icon: UserPlus },
          { href: "/marketing/sites",     label: "Sites Rastreados", icon: Globe },
          { href: "/marketing/canais",    label: "Canais",           icon: Link2 },
        ],
      },
      {
        kind: "Inteligência Comercial" as SubSection["kind"],
        items: [
          { href: "/marketing/inteligencia-comercial",                 label: "Competidores",     icon: Target, exact: true },
          { href: "/marketing/inteligencia-comercial/relatorio-precos", label: "Preço de Mercado", icon: BarChart3 },
          { href: "/marketing/inteligencia-comercial/mapa",            label: "Geomarketing",     icon: MapIcon },
        ],
      },
    ],
  },
  {
    id: "pdv",
    label: "PDV",
    icon: Monitor,
    sections: [
      // As 4 etapas da venda de balcão, na ordem em que o pedido anda (docs/pdv-prd.md).
      { kind: "Venda no balcão", items: [
        { href: "/balcao", label: "Pedido de Venda (PDV)", icon: Monitor, novaAba: true, permissoes: ["pdv.vendas.inserir"] },
        { href: "/pdv", label: "Frente de caixa", icon: Receipt, exact: true, permissoes: ["pdv.caixa.ver"] },
        { href: "/pdv/expedicao", label: "Expedição", icon: Truck, permissoes: ["pdv.expedicao.ver"] },
        { href: "/pdv/fechamento", label: "Fechamento", icon: Lock, permissoes: ["pdv.caixa.inserir", "pdv.fechamentos.ver"] },
      ]},
      { kind: "Consultas", items: [
        { href: "/pdv/clientes", label: "Clientes", icon: Users, permissoes: ["pdv.clientes.ver"] },
        { href: "/pdv/estoque", label: "Estoque", icon: PackageSearch, permissoes: ["pdv.estoque.ver"] },
        { href: "/pdv/whatsapp", label: "WhatsApp", icon: MessageCircle, permissoes: ["pdv.whatsapp.ver"] },
      ]},
      { kind: "Relatórios", items: [
        { href: "/pdv/resumo", label: "Resumo da loja", icon: BarChart3, permissoes: ["pdv.fechamentos.ver"] },
      ]},
      { kind: "Configurações", items: [
        { href: "/pdv/balcao", label: "Configuração do PDV", icon: Settings, permissoes: ["pdv.configuracao.ver"] },
      ]},
    ],
  },
  {
    id: "comercial",
    label: "Faturamento",
    icon: ShoppingCart,
    sections: [
      { kind: "Cadastros", items: [
        { href: "/comercial/tabelas-preco",    label: "Tabelas de Preço",    icon: Tag },
        { href: "/comercial/produtos-venda",   label: "Produtos para Venda", icon: Package },
        { href: "/clientes",                   label: "Clientes",            icon: Users },
        { href: "/comercial/vendedores",       label: "Vendedores",          icon: UserRound },
        { href: "/comercial/motoristas",       label: "Motoristas",          icon: Truck },
      ]},
      { kind: "Processos", items: [
        { href: "/pedidos-venda",          label: "Pedidos de Venda", icon: ShoppingCart },
        { href: "/comercial/saldo-clientes", label: "Saldos", icon: PackageSearch },
        { href: "/comercial/minutas",      label: "Minutas",          icon: Truck },
        { href: "/comercial/agenda-entregas", label: "Agenda de Entregas", icon: Route },
        { href: "/comodato",               label: "Comodato",         icon: Package },
      ]},
      { kind: "Relatórios" as SubSection["kind"], items: [
        { href: "/comercial/relatorios/faturamento", label: "Faturamento", icon: BarChart3 },
        { href: "/comercial/relatorios/faturamento-diario", label: "Resumo Diário", icon: FileText },
        { href: "/comercial/relatorios/materiais", label: "Materiais Vendidos", icon: Package },
      ]},
    ],
  },
  {
    id: "almoxarifado",
    label: "Estoque",
    icon: Warehouse,
    sections: [
      {
        kind: "Estoque",
        items: [
          { href: "/suprimentos/locais-estoque",           label: "Locais de Estoque",   icon: MapPin },
          { href: "/suprimentos/estoque",                  label: "Posição de Estoque",  icon: PackageSearch },
          { href: "/suprimentos/movimentacoes",            label: "Movimentações",       icon: ArrowLeftRight },
          { href: "/suprimentos/requisicoes-materiais",    label: "Req/Dev de Materiais", icon: ClipboardList },
          { href: "/suprimentos/combustivel",              label: "Combustível",         icon: Fuel },
          { href: "/suprimentos/inventarios-materiais",    label: "Inventário",          icon: ClipboardCheck },
          { href: "/suprimentos/estoque-terceiros",        label: "Estoque de Terceiros", icon: PackageSearch },
        ],
      },
      {
        kind: "Relatórios",
        items: [
          { href: "/suprimentos/relatorios/movimentacoes", label: "Entradas e Saídas",    icon: FileBarChart2 },
          { href: "/suprimentos/relatorios/curva-abc",     label: "Curva ABC",           icon: PieChart },
          { href: "/suprimentos/relatorios/imd",           label: "IMD — Demandas",      icon: BarChart3 },
          { href: "/suprimentos/relatorios/consumo",       label: "Análise de Consumo",  icon: Activity },
        ],
      },
    ],
  },
  {
    id: "compras",
    label: "Compras",
    icon: ShoppingBag,
    sections: [
      // Minhas Aprovações saiu daqui: é o botão 👍 no canto superior direito
      // (components/layout/AprovacoesButton) e segue no ⌘K (route-registry).
      {
        kind: "Processos",
        items: [
          // Compra é um processo só (página /compras/compra/PC-xxxx com abas por etapa):
          // listas de Pedidos e Doc. Entrada saíram do menu e seguem no ⌘K (route-registry).
          { href: "/compras/acompanhamento",     label: "Fluxo de Compras",      icon: Kanban },
        ],
      },
      {
        kind: "Relatórios" as SubSection["kind"],
        items: [
          { href: "/compras/relatorios/spend", label: "SPEND", icon: BarChart3 },
          { href: "/compras/relatorios/sla",   label: "SLA",   icon: Clock },
          { href: "/compras/relatorios/otd",   label: "OTD",   icon: Truck },
        ],
      },
    ],
  },
  {
    id: "financeiro",
    label: "Financeiro",
    icon: BarChart3,
    sections: [
      {
        kind: "Cadastros",
        items: [
          { href: "/financeiro/contas",       label: "Contas",           icon: Wallet },
          { href: "/financeiro/bancos",       label: "Bancos",           icon: Landmark },
          { href: "/financeiro/cartoes",      label: "Cartões",          icon: CreditCard },
          { href: "/financeiro/naturezas",    label: "Naturezas Financeiras", icon: ArrowLeftRight },
        ],
      },
      {
        kind: "Processos",
        items: [
          { href: "/contas-receber",       label: "Contas a Receber",  icon: TrendingUp },
          { href: "/contas-pagar",         label: "Contas a Pagar",    icon: TrendingDown },
          { href: "/financeiro/parcelamentos", label: "Parcelamentos", icon: Layers },
          { href: "/financeiro/encontro-de-contas", label: "Compensação Pagar/Receber", icon: ArrowLeftRight },
        ],
      },
      // Asaas: cobrança (boleto/Pix/cartão) + NFS-e, avulsa ou recorrente.
      {
        kind: "Asaas",
        items: [
          { href: "/financeiro/cobrancas-asaas", label: "Cobranças", icon: Receipt },
          { href: "/financeiro/assinaturas", label: "Assinaturas", icon: Repeat },
          { href: "/financeiro/notas-asaas", label: "Notas fiscais", icon: FileText },
          { href: "/configuracoes/integracoes/asaas", label: "Configuração Asaas", icon: Settings },
        ],
      },
      // "Outros": processos que ficam para o futuro — fora do fluxo do dia a dia.
      {
        kind: "Outros",
        items: [
          { href: "/financeiro/agenda",    label: "Agenda Financeira", icon: CalendarClock },
          { href: "/financeiro/recorrencias", label: "Recorrências",   icon: Repeat },
          { href: "/financeiro/conciliacao", label: "Conciliação (OFX)", icon: FileCheck2 },
        ],
      },
      {
        kind: "Relatórios",
        items: [
          { href: "/fluxo-caixa", label: "Fluxo de Caixa", icon: BarChart3 },
        ],
      },
    ],
  },
  {
    id: "contabilidade",
    label: "Contabilidade",
    icon: Calculator,
    // Duas contabilidades: a GERENCIAL nasce das operações do ERP; a OFICIAL é
    // a do contador (Dexion). Não batem por natureza — a ponte é a Conciliação.
    sections: [
      {
        kind: "Gerencial (ERP)",
        items: [
          { href: "/contabilidade/plano-contas", label: "Plano de Contas", icon: FolderTree },
          { href: "/contabilidade/lancamentos", label: "Diário Contábil", icon: BarChart3 },
          { href: "/contabilidade/razao", label: "Razão", icon: FolderTree },
          { href: "/contabilidade/balancete", label: "Balancete", icon: Calculator },
          { href: "/contabilidade/balanco", label: "Balanço Patrimonial", icon: Calculator },
          { href: "/contabilidade/dre", label: "DRE", icon: BarChart3 },
          { href: "/contabilidade/cpv", label: "CPV", icon: Calculator },
          { href: "/contabilidade/imobilizado", label: "Imobilizado", icon: Calculator },
          { href: "/contabilidade/fechamento", label: "Encerramento do Exercício", icon: CalendarClock },
          { href: "/contabilidade/diagnostico", label: "Diagnóstico", icon: Activity },
        ],
      },
      {
        kind: "Contador (Dexion)",
        items: [
          { href: "/contabilidade/contador/balancete", label: "Balancete do contador", icon: Calculator },
          { href: "/contabilidade/contador/razao", label: "Razão do contador", icon: FolderTree },
          { href: "/contabilidade/contador/dre", label: "DRE do contador", icon: BarChart3 },
          { href: "/contabilidade/contador/balanco", label: "Balanço do contador", icon: Calculator },
        ],
      },
      {
        kind: "Conciliação",
        items: [
          { href: "/contabilidade/conciliacao", label: "Comparativo ERP × Dexion", icon: Activity },
          { href: "/contabilidade/integracao-dexion", label: "Conexão com o Dexion", icon: Plug },
        ],
      },
    ],
  },
  {
    id: "fiscal",
    label: "Fiscal",
    icon: Receipt,
    sections: [
      {
        kind: "Processos",
        items: [
          { href: "/fiscal/notas", label: "Notas Emitidas", icon: Send },
          { href: "/fiscal/entrada", label: "Notas Recebidas", icon: Inbox },
          { href: "/fiscal/cte", label: "CT-e", icon: Truck },
        ],
      },
      {
        kind: "Relatórios",
        items: [
          { href: "/fiscal/relatorios/mensal", label: "Resumo Mensal", icon: BarChart3 },
        ],
      },
      {
        kind: "Cadastros",
        items: [
          { href: "/fiscal/cadastros/configuracao",      label: "Configuração Fiscal",  icon: Settings2 },
          { href: "/fiscal/cadastros/series",            label: "Séries Fiscais",       icon: Hash },
          { href: "/fiscal/cadastros/grupos-tributacao", label: "Grupos de Tributação", icon: FolderTree },
          { href: "/fiscal/cadastros/operacoes",         label: "Operações Fiscais",    icon: FileText },
          { href: "/fiscal/cadastros/regras",            label: "Regras de Tributação", icon: Scale },
        ],
      },
    ],
  },
  {
    id: "rh",
    label: "Gestão de Pessoas",
    icon: Users2,
    sections: [
      {
        kind: "Cadastros",
        items: [
          { href: "/empresa/colaboradores", label: "Colaboradores", icon: UserCog },
          { href: "/rh/horarios", label: "Horários de Trabalho", icon: CalendarDays },
          { href: "/rh/cargos", label: "Cargos", icon: Briefcase },
          { href: "/rh/checklists", label: "Checklists (admissão/desligamento)", icon: ListChecksIcon },
        ],
      },
      {
        kind: "Pagamentos",
        items: [
          { href: "/rh/folhas", label: "Folhas de Pagamento", icon: FileText },
          { href: "/rh/diaristas", label: "Diárias", icon: CalendarDays },
          { href: "/rh/diaristas/pagamentos", label: "Pagamento de Diárias", icon: Banknote },
        ],
      },
      {
        kind: "Contratação e desligamento",
        items: [
          { href: "/rh/requisicoes", label: "Requisições de vaga", icon: FilePlus2 },
          { href: "/rh/vagas", label: "Vagas e seleção", icon: BriefcaseBusiness },
          { href: "/rh/candidatos", label: "Banco de talentos", icon: Contact },
          { href: "/rh/admissoes", label: "Admissões", icon: UserPlus },
          { href: "/rh/experiencia", label: "Experiência (45/90 dias)", icon: Hourglass },
          { href: "/rh/desligamentos", label: "Desligamentos", icon: UserMinus },
        ],
      },
      {
        kind: "Relatórios",
        items: [
          { href: "/rh/indicadores", label: "Turnover e motivos de saída", icon: LineChart },
          { href: "/rh/relatorios", label: "Folha & Diárias", icon: BarChart3 },
        ],
      },
    ],
  },
  {
    id: "sst",
    label: "Saúde e Segurança",
    icon: ShieldCheck,
    sections: [
      {
        kind: "Geral",
        items: [
          { href: "/sst", label: "Painel de conformidade", icon: LayoutDashboard, exact: true },
          { href: "/sst/colaboradores", label: "Colaboradores", icon: UserCog },
        ],
      },
      {
        kind: "Processos",
        items: [
          { href: "/sst/epis", label: "EPIs e entregas", icon: HardHat },
          { href: "/sst/saude", label: "ASO e exames", icon: Stethoscope },
          { href: "/sst/agendamentos", label: "Agendamento de exames", icon: CalendarCheck },
          { href: "/sst/obrigacoes", label: "Obrigações (PGR, PCMSO…)", icon: FileCheck2 },
          { href: "/sst/treinamentos", label: "Treinamentos", icon: GraduationCap },
          { href: "/sst/dds", label: "DDS (Diálogo Diário)", icon: MessageSquareText },
          { href: "/sst/maquinas", label: "Máquinas (NR-12)", icon: Cog },
          { href: "/sst/incidentes", label: "Incidentes e CAT", icon: Siren },
          { href: "/sst/inspecoes", label: "Inspeções", icon: ClipboardCheck },
          { href: "/sst/cipa", label: "CIPA", icon: Users2 },
        ],
      },
      {
        kind: "Relatórios",
        items: [
          { href: "/sst/indicadores", label: "Indicadores (TF/TG)", icon: BarChart3 },
          { href: "/sst/esocial", label: "Pré-eSocial (CAT/ASO)", icon: FileText },
        ],
      },
      {
        kind: "Configurações",
        items: [
          { href: "/sst/configuracoes", label: "Funções e requisitos", icon: Settings2 },
          { href: "/sst/medicos", label: "Médicos examinadores", icon: Stethoscope },
        ],
      },
    ],
  },
  {
    id: "contratos",
    label: "Contratos",
    icon: FileSignature,
    sections: [
      {
        kind: "Geral",
        items: [
          { href: "/contratos", label: "Painel", icon: LayoutDashboard, exact: true },
          { href: "/contratos/lista", label: "Contratos", icon: FileSignature },
        ],
      },
    ],
  },
  {
    id: "processos",
    label: "Processos",
    icon: Gavel,
    sections: [
      {
        kind: "Geral",
        items: [
          { href: "/processos", label: "Painel", icon: LayoutDashboard, exact: true },
          { href: "/processos/lista", label: "Processos", icon: Gavel },
          { href: "/processos/agenda", label: "Agenda de prazos", icon: CalendarClock },
          { href: "/processos/roteiros", label: "Roteiros por tipo", icon: Route },
        ],
      },
      {
        kind: "Relatórios",
        items: [
          { href: "/processos/relatorios/provisoes", label: "Provisões (CPC 25)", icon: FileBarChart2 },
        ],
      },
    ],
  },
  {
    // Mapa de Áreas: satélite/relevo 3D + polígonos (imóveis, jazidas, APP…).
    // Módulo próprio (não dentro de Processos): as áreas servem a processos,
    // contratos, jazidas/licenças e fábrica — permissão "mapa" em modules.ts.
    id: "mapa",
    label: "Mapa de Áreas",
    icon: Globe2,
    sections: [
      {
        kind: "Geral",
        items: [
          { href: "/mapa", label: "Mapa de Áreas", icon: Globe2, exact: true },
        ],
      },
    ],
  },
  {
    id: "pcm",
    label: "PCM",
    icon: Wrench,
    sections: [
      {
        kind: "Cadastros" as SubSection["kind"],
        items: [
          { href: "/pcm/ativos",          label: "Ativos",           icon: Factory },
          { href: "/pcm/planos/cadastro", label: "Planos de Manut.", icon: CalendarClock },
          { href: "/pcm/configuracoes",   label: "Configurações",    icon: Settings2 },
        ],
      },
      {
        kind: "Processos" as SubSection["kind"],
        items: [
          { href: "/pcm",                 label: "Painel",           icon: LayoutDashboard, exact: true },
          { href: "/pcm/mapa",            label: "Mapa da planta",   icon: MapIcon },
          { href: "/pcm/os",              label: "Ordens de Serviço", icon: Wrench },
          { href: "/pcm/quadro-os",       label: "Setor x OS",       icon: Kanban },
          { href: "/pcm/backlog",         label: "Backlog",          icon: Users },
        ],
      },
      {
        kind: "Relatórios" as SubSection["kind"],
        items: [
          { href: "/pcm/relatorios",      label: "Custos e falhas",  icon: BarChart3 },
          { href: "/pcm/indicadores",     label: "Indicadores",      icon: Activity },
          { href: "/pcm/planos",          label: "Aderência dos planos", icon: CalendarCheck },
        ],
      },
    ],
  },
  {
    id: "pcp",
    label: "PCP",
    icon: Factory,
    sections: [
      {
        kind: "Estrutura" as SubSection["kind"],
        items: [
          { href: "/pcp/centros-trabalho", label: "Centros de Trabalho",  icon: Boxes },
          { href: "/pcp/estados-wip",      label: "Estados de WIP",       icon: Layers },
          { href: "/pcp/fluxos",           label: "Fluxos de Produção",   icon: Workflow },
          { href: "/pcp/engenharia",       label: "Engenharia do Produto", icon: FlaskConical },
          { href: "/pcp/cargas-movimentacao", label: "Cargas de Movimentação", icon: Truck },
        ],
      },
      {
        kind: "Planejamento/Apontamento" as SubSection["kind"],
        items: [
          { href: "/pcp/ordens",           label: "Ordens de Produção",   icon: ClipboardList },
        ],
      },
      {
        kind: "Relatórios" as SubSection["kind"],
        items: [
          { href: "/pcp/relatorios/producao", label: "Produção", icon: TrendingUp },
        ],
      },
      {
        kind: "Outros" as SubSection["kind"],
        items: [
          { href: "/pcp/planejamento",     label: "Planejamento (MPS/MRP)", icon: Calculator },
        ],
      },
    ],
  },
  {
    id: "projetos",
    label: "Projetos",
    icon: FolderKanban,
    sections: [
      {
        kind: "Geral",
        items: [
          { href: "/projetos/caixa-de-entrada", label: "Caixa de Entrada", icon: Inbox },
          { href: "/projetos/minhas-tarefas", label: "Minhas Tarefas", icon: ListTodo },
          { href: "/projetos/agenda", label: "Agenda", icon: CalendarDays },
          { href: "/projetos/equipe", label: "Carga da equipe", icon: Users },
          { href: "/projetos", label: "Meus Projetos", icon: FolderKanban, exact: true },
        ],
      },
    ],
  },
  {
    id: "investimentos",
    label: "Investimentos",
    icon: LineChart,
    sections: [
      {
        kind: "Geral",
        items: [
          { href: "/investimentos", label: "Carteira B3", icon: LineChart },
        ],
      },
    ],
  },
  {
    id: "documentos",
    label: "Documentos",
    icon: FileArchive,
    sections: [
      {
        kind: "Geral",
        items: [
          { href: "/documentos", label: "Acervo", icon: FileArchive, exact: true },
          { href: "/documentos/recentes", label: "Recentes", icon: Clock },
          { href: "/documentos/com-estrela", label: "Com estrela", icon: Star },
          { href: "/documentos/vencimentos", label: "Vencimentos", icon: CalendarClock },
        ],
      },
    ],
  },
];

// Administração vive dentro de Configurações: a seção "Sistema" (admin) só é
// renderizada para quem tem acesso ao módulo admin (filtro no render).
export const configModule: Module = {
  id: "configuracoes",
  label: "Configurações",
  icon: Settings2,
  sections: [
    {
      kind: "Configurações",
      items: [
        { href: "/configuracoes/aprovacoes",   label: "Aprovações",   icon: Settings2 },
        { href: "/configuracoes/integracoes",  label: "Integrações",  icon: Plug },
      ],
    },
    {
      kind: "Sistema",
      items: [
        { href: "/admin/usuarios",    label: "Usuários",             icon: UserCog },
        { href: "/admin/perfis",      label: "Perfis de Acesso",     icon: ShieldCheck },
        { href: "/admin/empresas",    label: "Empresas do Grupo",    icon: Building2 },
        { href: "/admin/consolidado", label: "Consolidado do Grupo", icon: Building2 },
        { href: "/admin/lixeira",     label: "Lixeira",              icon: Trash2 },
        { href: "/admin/armazenamento", label: "Armazenamento",      icon: HardDrive },
        { href: "/admin/certificados", label: "Certificados digitais", icon: KeyRound },
      ],
    },
  ],
};

export const allModules = [...mainModules, configModule];
