"use client";
import TitulosKanban from "@/components/financeiro/TitulosKanban";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { usePersistedState } from "@/lib/use-persisted-state";
import { buscarJsonComCache } from "@/lib/cache-json";
import AvisoDuplicidadeFornecedor, { useDuplicidadeFornecedor } from "@/components/suprimentos/AvisoDuplicidadeFornecedor";

import { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { useParams, useRouter } from "next/navigation";

function maskCpfCnpj(value: string, tipo: string): string {
  const d = value.replace(/\D/g, "");
  if (tipo === "FISICA") {
    if (d.length <= 3)  return d;
    if (d.length <= 6)  return `${d.slice(0,3)}.${d.slice(3)}`;
    if (d.length <= 9)  return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6)}`;
    return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}-${d.slice(9,11)}`;
  } else {
    if (d.length <= 2)  return d;
    if (d.length <= 5)  return `${d.slice(0,2)}.${d.slice(2)}`;
    if (d.length <= 8)  return `${d.slice(0,2)}.${d.slice(2,5)}.${d.slice(5)}`;
    if (d.length <= 12) return `${d.slice(0,2)}.${d.slice(2,5)}.${d.slice(5,8)}/${d.slice(8)}`;
    return `${d.slice(0,2)}.${d.slice(2,5)}.${d.slice(5,8)}/${d.slice(8,12)}-${d.slice(12,14)}`;
  }
}
import Link from "next/link";
import PageHeader from "@/components/shared/PageHeader";
import DocumentosDaEntidade from "@/components/documentos/DocumentosDaEntidade";
import ContratosDaEntidade from "@/components/contratos/ContratosDaEntidade";
import EscClose from "@/components/shared/EscClose";
import { Autoria } from "@/components/shared/Autoria";
import { lookupParceiro, type ParceiroLookup } from "@/lib/parceiro-lookup";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Edit, Save, X, ExternalLink, Trash2, AlertTriangle, Plus, Loader2, Pencil, Check, Star, MoreHorizontal } from "lucide-react";
import { formatBRL, formatDate, decimalToNumber } from "@/lib/utils";
import { useTabTitle, useTabsContext } from "@/lib/tabs-context";
import { cn } from "@/lib/utils";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import DatePicker from "@/components/shared/DatePicker";
import FiltroPeriodo from "@/components/shared/FiltroPeriodo";
import CompraPopup, { type CompraPopupAlvo } from "@/components/compras/CompraPopup";
import DocumentoViewer from "@/components/fiscal/DocumentoViewer";
import ContaPagarDetalhePopup from "@/components/financeiro/ContaPagarDetalhePopup";
import ProdutoResumoDialog from "@/components/suprimentos/ProdutoResumoDialog";

type FornecedorContato = {
  id: string;
  nome: string;
  cargo: string | null;
  telefone: string | null;
  ramal: string | null;
  email: string | null;
  principal: boolean;
};

type Fornecedor = {
  id: string;
  tipoPessoa: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  cpfCnpj: string;
  ie: string | null;
  email: string | null;
  telefone: string | null;
  celular: string | null;
  contato: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  estado: string | null;
  ativo: boolean;
  observacoes: string | null;
  criadoPor?: string | null;
  atualizadoPor?: string | null;
  contatos: FornecedorContato[];
  produtos: Array<{
    id: string;
    codigoFornecedor: string | null;
    precoUltimo: unknown;
    prazoEntregaDias: number | null;
    especificacao: string | null;
    tempoResuprimento: number | null;
    classificacao: string | null;
    percentual: unknown;
    dataUltimaCompra: string | null;
    indiceFinanceiro: string | null;
    qtdeUltimaCompra: unknown;
    unidade: string | null;
    ultimaQtdeDev: unknown;
    item: { id: string; codigo: string; descricao: string };
  }>;
  pedidosCompra: Array<{
    id: string;
    numero: string;
    status: string;
    valorTotal: unknown;
    createdAt: string;
  }>;
  documentosEntrada: Array<{
    id: string;
    numero: string;
    numeroNF: string | null;
    status: string;
    dtEmissao: string | null;
    vrTotal: unknown;
    createdAt: string;
    pedido: { id: string; numero: string } | null;
    itens: Array<{ id: string; vlrTotal: unknown }>;
  }>;
  compras?: Array<{ id: string; compra: string; data: string; status: string; financeiro: string | null; valor: number; entrada: { id: string; numero: string; nf: string | null; status: string } | null; href: string; numeroCompra?: string | null; empresaId?: string | null }>;
  notas?: Array<{ id: string; chave: string; numero: string; tipoDocumento: string; dataEmissao: string | null; valorTotal: number | null; situacaoSefaz: string | null; manifestacao: string; statusVinculo: string }>;
  resumo?: { compras12m: number; valor12m: number; ultimaCompra: string | null; notas12m: number; cpAberto: number; temNotasDoCnpj: boolean };
  contasPagar: Array<{
    id: string;
    numero: string;
    descricao: string;
    parcelaNumero?: number | null;
    parcelaTotal?: number | null;
    status: string;
    dataVencimento: string | null;
    valorOriginal: unknown;
    valorPago: unknown;
  }>;
  contaContabil: { codigo: string; nome: string } | null;
};

const STATUS_LABELS: Record<string, string> = {
  RASCUNHO:    "Rascunho",
  ENVIADO:     "Enviado",
  CONFIRMADO:  "Confirmado",
  EM_TRANSITO: "Em Trânsito",
  RECEBIDO:    "Recebido",
  CANCELADO:   "Cancelado",
};

const STATUS_COLOR: Record<string, string> = {
  RASCUNHO:    "bg-muted text-muted-foreground",
  ENVIADO:     "bg-info/15 text-info",
  CONFIRMADO:  "bg-indigo-100 dark:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300",
  EM_TRANSITO: "bg-warning/15 text-warning",
  RECEBIDO:    "bg-success/15 text-success",
  CANCELADO:   "bg-danger/15 text-danger",
};

// Documentos de Entrada (conferências de compra)
const DOC_STATUS_LABELS: Record<string, string> = {
  PENDENTE:       "Pendente",
  EM_CONFERENCIA: "Em Conferência",
  CONCLUIDA:      "Concluída",
  DIVERGENCIA:    "Divergência",
};

const DOC_STATUS_COLOR: Record<string, string> = {
  PENDENTE:       "bg-warning/15 text-warning",
  EM_CONFERENCIA: "bg-info/15 text-info",
  CONCLUIDA:      "bg-success/15 text-success",
  DIVERGENCIA:    "bg-danger/15 text-danger",
};

function calcDocTotal(doc: { vrTotal: unknown; itens: Array<{ vlrTotal: unknown }> }): number {
  const vr = decimalToNumber(doc.vrTotal);
  if (vr > 0) return vr;
  return doc.itens.reduce((s, i) => s + decimalToNumber(i.vlrTotal), 0);
}

// Contas a Pagar (status financeiro)
const CONTA_STATUS_LABELS: Record<string, string> = {
  ABERTA:    "Aberta",
  PAGA:      "Paga",
  VENCIDA:   "Vencida",
  CANCELADA: "Cancelada",
  PARCIAL:   "Parcial",
};

const CONTA_STATUS_COLOR: Record<string, string> = {
  ABERTA:    "bg-info/15 text-info",
  PAGA:      "bg-success/15 text-success",
  VENCIDA:   "bg-danger/15 text-danger",
  CANCELADA: "bg-muted text-muted-foreground",
  PARCIAL:   "bg-warning/15 text-warning",
};

type PageTab = "dados" | "produtos" | "compras" | "notas" | "contatos" | "contas" | "razao" | "arquivos" | "contratos";

// Situação da compra (pedido do processo SC→CT→PC→DE).
const COMPRA_STATUS: Record<string, { label: string; cls: string }> = {
  AGUARDANDO_APROVACAO: { label: "Aguardando aprovação", cls: "bg-warning/15 text-warning" },
  AGUARDANDO_PAGAMENTO: { label: "Aguardando pagamento", cls: "bg-warning/15 text-warning" },
  EM_TRANSITO: { label: "Em trânsito", cls: "bg-info/15 text-info" },
  CONFIRMADO: { label: "Confirmado", cls: "bg-info/15 text-info" },
  RECEBIDO: { label: "Recebido", cls: "bg-success/15 text-success" },
  CANCELADO: { label: "Cancelada", cls: "bg-danger/15 text-danger" },
  RASCUNHO: { label: "Rascunho", cls: "bg-muted text-muted-foreground" },
  ENVIADO: { label: "Enviado", cls: "bg-info/15 text-info" },
  AVULSA: { label: "Entrada sem pedido", cls: "bg-muted text-muted-foreground" },
};
const FIN_STATUS: Record<string, string> = { NAO_FATURADO: "Não faturado", A_PAGAR: "A pagar", PARCIAL: "Pago parcial", PAGO: "Pago" };

type ProdutoItem = { id: string; codigo: string; descricao: string };

const EMPTY_CONTATO = { nome: "", cargo: "", telefone: "", ramal: "", email: "", principal: false };
const EMPTY_PRODUTO = {
  itemId: "",
  codigoFornecedor: "",
  prazoEntregaDias: "",
  especificacao: "",
  tempoResuprimento: "",
  classificacao: "",
  percentual: "",
  dataUltimaCompra: "",
  precoUltimo: "",
  indiceFinanceiro: "",
  qtdeUltimaCompra: "",
  unidade: "",
  ultimaQtdeDev: "",
};

export default function FornecedorDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { tabs, closeTab } = useTabsContext();
  const [fornecedor, setFornecedor] = useState<Fornecedor | null>(null);
  // Aba interna lembrada por usuário: sair e voltar ao fornecedor reabre a mesma aba.
  const [activeTab, setActiveTab] = usePersistedState<PageTab>("suprimentos:fornecedor:aba", "dados");
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState<Partial<Fornecedor>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  // Vínculo: este fornecedor também é cliente? (mesmo CPF/CNPJ)
  const [clienteVinculo, setClienteVinculo] = useState<ParceiroLookup | null>(null);

  // ── Product linking ─────────────────────────────────────────────────
  const [prodList, setProdList] = useState<ProdutoItem[]>([]);
  const [showAddProd, setShowAddProd] = useState(false);
  const [addProd, setAddProd] = useState({ ...EMPTY_PRODUTO });
  const [addProdSaving, setAddProdSaving] = useState(false);
  const [addProdError, setAddProdError] = useState("");

  // ── Contact management ───────────────────────────────────────────────
  const [showAddContato, setShowAddContato] = useState(false);
  const [addContato, setAddContato] = useState({ ...EMPTY_CONTATO });
  const [addContatoSaving, setAddContatoSaving] = useState(false);
  const [addContatoError, setAddContatoError] = useState("");
  const [editingContatoId, setEditingContatoId] = useState<string | null>(null);
  const [editContatoForm, setEditContatoForm] = useState<Partial<FornecedorContato>>({});
  const [editContatoSaving, setEditContatoSaving] = useState(false);

  // ── Pop-ups de detalhe das abas (abrem aqui mesmo; "Abrir em aba" leva à tela) ──
  const [compraAberta, setCompraAberta] = useState<CompraPopupAlvo | null>(null);
  const [notaAberta, setNotaAberta] = useState<{ tipo: "recebida" | "cte"; ids: string[]; indice: number } | null>(null);
  const [cpAberto, setCpAberto] = useState<string | null>(null);
  const [produtoAberto, setProdutoAberto] = useState<{ id: string; precoUltimo: number | null } | null>(null);
  // Ctrl/Cmd+clique (ou clique do meio) abre a tela completa em vez do pop-up.
  const querTela = (e: React.MouseEvent) => e.metaKey || e.ctrlKey || e.button === 1;

  const load = useCallback(async () => {
    // Cache de leitura: voltar ao fornecedor mostra na hora e revalida em segundo plano.
    const v = await buscarJsonComCache<Fornecedor>(`/api/suprimentos/fornecedores/${id}`, (data) => {
      setFornecedor(data);
      setEditForm(data);
      setLoading(false);
    });
    if (v === null) setError((e) => e || "Erro ao carregar fornecedor");
    setLoading(false);
  }, [id]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const doc = fornecedor?.cpfCnpj;
    if (!doc) { setClienteVinculo(null); return; }
    lookupParceiro(doc, { ignoreFornecedorId: id }).then((r) => setClienteVinculo(r.cliente));
  }, [fornecedor?.cpfCnpj, id]);

  function startEdit() {
    setEditForm({ ...fornecedor });
    setEditMode(true);
  }

  function cancelEdit() {
    setEditForm({ ...fornecedor });
    setEditMode(false);
  }

  async function saveEdit() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/suprimentos/fornecedores/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editForm),
      });
      if (!res.ok) {
        const j = await res.json();
        setError(j.error || "Erro ao salvar");
        return;
      }
      await load();
      setEditMode(false);
    } catch {
      setError("Erro de conexão");
    } finally {
      setSaving(false);
    }
  }

  const [nomeFantasiaEdited, setNomeFantasiaEdited] = useState(false);

  function setField(key: keyof Fornecedor, value: unknown) {
    setEditForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "razaoSocial" && !nomeFantasiaEdited) {
        next.nomeFantasia = value as string;
      }
      return next;
    });
  }

  function setNomeFantasia(value: string) {
    setNomeFantasiaEdited(true);
    setEditForm((prev) => ({ ...prev, nomeFantasia: value }));
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError("");
    try {
      const res = await fetch(`/api/suprimentos/fornecedores/${id}`, { method: "DELETE" });
      const j = await res.json();
      if (!res.ok) { setDeleteError(j.error || "Erro ao excluir"); setDeleting(false); return; }
      const thisTab = tabs.find((t) => t.href === `/suprimentos/fornecedores/${id}`);
      if (thisTab) closeTab(thisTab.id);
      else router.push("/suprimentos/fornecedores");
    } catch {
      setDeleteError("Erro de conexão");
      setDeleting(false);
    }
  }

  // Load product list for the combobox
  useEffect(() => {
    fetch("/api/suprimentos/produtos?limit=9999")
      .then((r) => r.json())
      .then((d) => {
        const items: ProdutoItem[] = (d.data ?? d).map((p: any) => ({
          id: p.id,
          codigo: p.codigo,
          descricao: p.descricao,
        }));
        setProdList(items);
      })
      .catch(() => {});
  }, []);

  async function addProduto() {
    if (!addProd.itemId) { setAddProdError("Selecione um produto"); return; }
    setAddProdSaving(true);
    setAddProdError("");
    try {
      const res = await fetch(`/api/suprimentos/fornecedores/${id}/produtos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(addProd),
      });
      const j = await res.json();
      if (!res.ok) { setAddProdError(j.error || "Erro ao vincular produto"); return; }
      setShowAddProd(false);
      setAddProd({ ...EMPTY_PRODUTO });
      await load();
    } catch {
      setAddProdError("Erro de conexão");
    } finally {
      setAddProdSaving(false);
    }
  }

  async function removeProduto(produtoFornecedorId: string) {
    await fetch(`/api/suprimentos/fornecedores/${id}/produtos?produtoFornecedorId=${produtoFornecedorId}`, {
      method: "DELETE",
    });
    await load();
  }

  // ── Contact handlers ─────────────────────────────────────────────────
  async function saveContato() {
    if (!addContato.nome.trim()) { setAddContatoError("Nome é obrigatório"); return; }
    setAddContatoSaving(true);
    setAddContatoError("");
    try {
      const res = await fetch(`/api/suprimentos/fornecedores/${id}/contatos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(addContato),
      });
      const j = await res.json();
      if (!res.ok) { setAddContatoError(j.error || "Erro ao salvar contato"); return; }
      setShowAddContato(false);
      setAddContato({ ...EMPTY_CONTATO });
      await load();
    } catch {
      setAddContatoError("Erro de conexão");
    } finally {
      setAddContatoSaving(false);
    }
  }

  function startEditContato(c: FornecedorContato) {
    setEditingContatoId(c.id);
    setEditContatoForm({ nome: c.nome, cargo: c.cargo ?? "", telefone: c.telefone ?? "", ramal: c.ramal ?? "", email: c.email ?? "", principal: c.principal });
  }

  async function saveEditContato(contatoId: string) {
    setEditContatoSaving(true);
    try {
      await fetch(`/api/suprimentos/fornecedores/${id}/contatos/${contatoId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editContatoForm),
      });
      setEditingContatoId(null);
      await load();
    } catch {
      // silently ignore
    } finally {
      setEditContatoSaving(false);
    }
  }

  async function deleteContato(contatoId: string) {
    await fetch(`/api/suprimentos/fornecedores/${id}/contatos/${contatoId}`, { method: "DELETE" });
    await load();
  }

  async function setPrincipal(contatoId: string) {
    await fetch(`/api/suprimentos/fornecedores/${id}/contatos/${contatoId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ principal: true }),
    });
    await load();
  }

  useTabTitle(fornecedor ? (fornecedor.nomeFantasia || fornecedor.razaoSocial) : null);

  if (loading) return <div className="px-8 pt-8 text-muted-foreground">Carregando...</div>;
  if (!fornecedor) return <div className="px-8 pt-8 text-red-500">{error || "Fornecedor não encontrado"}</div>;

  const pageTabs: { key: PageTab; label: string; count?: number }[] = [
    { key: "dados",     label: "Dados Cadastrais" },
    { key: "contatos",  label: "Contatos",         count: fornecedor.contatos?.length ?? 0 },
    { key: "produtos",  label: "Produtos",          count: fornecedor.produtos?.length ?? 0 },
    { key: "compras",   label: "Compras", count: fornecedor.compras?.length ?? 0 },
    { key: "notas",     label: "Notas fiscais", count: fornecedor.notas?.length ?? 0 },
    { key: "contas",    label: "Contas a Pagar", count: fornecedor.contasPagar?.length ?? 0 },
    { key: "razao",     label: "Conta razão" },
    { key: "arquivos",  label: "Documentos (GED)" },
    { key: "contratos", label: "Contratos" },
  ];

  return (
    <div>
      <PageHeader
        title={fornecedor.nomeFantasia || fornecedor.razaoSocial}
        breadcrumbs={[
          { label: "Suprimentos" },
          { label: "Fornecedores", href: "/suprimentos/fornecedores" },
          { label: fornecedor.razaoSocial },
        ]}
        action={
          <div className="flex items-center gap-2">
            {clienteVinculo && (
              <Link href={`/clientes/${clienteVinculo.id}`}
                className="rounded-full border border-indigo-300 bg-indigo-50 dark:bg-indigo-500/15 px-3 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:bg-indigo-500/25"
                title="Mesmo CPF/CNPJ cadastrado como cliente">
                Também é cliente ↗
              </Link>
            )}
            <span
              className={cn(
                "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium",
                fornecedor.ativo ? "bg-success/15 text-success" : "bg-danger/15 text-danger"
              )}
            >
              {fornecedor.ativo ? "Ativo" : "Inativo"}
            </span>
            {editMode ? (
              <>
                <Button size="sm" onClick={saveEdit} disabled={saving}>
                  <Save className="w-4 h-4 mr-1" />
                  {saving ? "Salvando..." : "Salvar"}
                </Button>
                <Button size="sm" variant="outline" onClick={cancelEdit}>
                  <X className="w-4 h-4 mr-1" />
                  Cancelar
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" variant="outline" onClick={startEdit}>
                  <Edit className="w-4 h-4 mr-1" />
                  Editar
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => { setDeleteConfirm(true); setDeleteError(""); }}
                  className="text-danger border-danger/30 hover:bg-danger/10 hover:border-red-300"
                >
                  <Trash2 className="w-4 h-4 mr-1" />
                  Apagar
                </Button>
              </>
            )}
          </div>
        }
      />

      <div className="px-8 pb-8">
        {error && (
          <div className="mb-4 bg-danger/10 border border-danger/30 text-danger px-4 py-3 rounded-lg text-sm">{error}</div>
        )}

        {/* ── Tab bar ──────────────────────────────────────────────────── */}
        <div className="flex border-b border-border mb-6 gap-1">
          {pageTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={cn(
                "flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors",
                activeTab === t.key
                  ? "border-blue-600 text-info"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
              )}
            >
              {t.label}
              {t.count !== undefined && (
                <span
                  className={cn(
                    "text-xs px-1.5 py-0.5 rounded-full font-semibold",
                    activeTab === t.key
                      ? "bg-info/15 text-info"
                      : "bg-muted text-muted-foreground"
                  )}
                >
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* ── Dados Cadastrais ─────────────────────────────────────────── */}
        {activeTab === "dados" && (
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,56rem)_20rem] gap-6 items-start">
          <div className="space-y-6">
            {/* Identificação */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Identificação</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {editMode ? (
                  <>
                    <div className="space-y-1.5">
                      <Label>Tipo de Pessoa <span className="text-red-500">*</span></Label>
                      <Select
                        value={editForm.tipoPessoa as string}
                        onValueChange={(v) => setField("tipoPessoa", v)}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="JURIDICA">Pessoa Jurídica</SelectItem>
                          <SelectItem value="FISICA">Pessoa Física</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>{editForm.tipoPessoa === "FISICA" ? "CPF" : "CNPJ"}</Label>
                      <Input
                        value={editForm.cpfCnpj ?? ""}
                        onChange={(e) => setField("cpfCnpj", maskCpfCnpj(e.target.value, editForm.tipoPessoa as string))}
                        placeholder={editForm.tipoPessoa === "FISICA" ? "000.000.000-00" : "00.000.000/0000-00"}
                        maxLength={editForm.tipoPessoa === "FISICA" ? 14 : 18}
                      />
                    </div>
                    <div className="md:col-span-2"><AvisoEdicao doc={editForm.cpfCnpj ?? ""} nome={editForm.razaoSocial ?? ""} id={fornecedor.id} /></div>
                    <div className="space-y-1.5 md:col-span-2">
                      <Label>Razão Social <span className="text-red-500">*</span></Label>
                      <Input value={editForm.razaoSocial ?? ""} onChange={(e) => setField("razaoSocial", e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Nome Fantasia</Label>
                      <Input value={editForm.nomeFantasia ?? ""} onChange={(e) => setNomeFantasia(e.target.value)} placeholder="Auto-preenchido com a Razão Social" />
                    </div>
                    <div className="space-y-1.5">
                      <Label>IE</Label>
                      <Input value={editForm.ie ?? ""} onChange={(e) => setField("ie", e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Status</Label>
                      <Select
                        value={editForm.ativo ? "true" : "false"}
                        onValueChange={(v) => setField("ativo", v === "true")}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="true">Ativo</SelectItem>
                          <SelectItem value="false">Inativo</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </>
                ) : (
                  <>
                    <InfoRow label="Tipo" value={fornecedor.tipoPessoa === "JURIDICA" ? "Pessoa Jurídica" : "Pessoa Física"} />
                    <InfoRow label="CPF/CNPJ" value={fornecedor.cpfCnpj} mono />
                    <InfoRow label="Razão Social" value={fornecedor.razaoSocial} />
                    <InfoRow label="Nome Fantasia" value={fornecedor.nomeFantasia} />
                    <InfoRow label="IE" value={fornecedor.ie} />
                    <InfoRow label="Conta Contábil" value={fornecedor.contaContabil ? `${fornecedor.contaContabil.codigo} — ${fornecedor.contaContabil.nome}` : null} mono />
                  </>
                )}
              </CardContent>
            </Card>

            {/* Contato */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Contato</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {editMode ? (
                  <>
                    <div className="space-y-1.5">
                      <Label>E-mail</Label>
                      <Input type="email" value={editForm.email ?? ""} onChange={(e) => setField("email", e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Telefone</Label>
                      <Input value={editForm.telefone ?? ""} onChange={(e) => setField("telefone", e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Celular</Label>
                      <Input value={editForm.celular ?? ""} onChange={(e) => setField("celular", e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Pessoa de Contato</Label>
                      <Input value={editForm.contato ?? ""} onChange={(e) => setField("contato", e.target.value)} />
                    </div>
                  </>
                ) : (
                  <>
                    <InfoRow label="E-mail" value={fornecedor.email} />
                    <InfoRow label="Telefone" value={fornecedor.telefone} />
                    <InfoRow label="Celular" value={fornecedor.celular} />
                    <InfoRow label="Contato" value={fornecedor.contato} />
                  </>
                )}
              </CardContent>
            </Card>

            {/* Endereço */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Endereço</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {editMode ? (
                  <>
                    <div className="space-y-1.5">
                      <Label>CEP</Label>
                      <Input value={editForm.cep ?? ""} onChange={(e) => setField("cep", e.target.value)} />
                    </div>
                    <div className="space-y-1.5 md:col-span-2">
                      <Label>Logradouro</Label>
                      <Input value={editForm.logradouro ?? ""} onChange={(e) => setField("logradouro", e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Número</Label>
                      <Input value={editForm.numero ?? ""} onChange={(e) => setField("numero", e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Complemento</Label>
                      <Input value={editForm.complemento ?? ""} onChange={(e) => setField("complemento", e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Bairro</Label>
                      <Input value={editForm.bairro ?? ""} onChange={(e) => setField("bairro", e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Cidade</Label>
                      <Input value={editForm.cidade ?? ""} onChange={(e) => setField("cidade", e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Estado (UF)</Label>
                      <Input value={editForm.estado ?? ""} onChange={(e) => setField("estado", e.target.value)} maxLength={2} />
                    </div>
                  </>
                ) : (
                  <>
                    <InfoRow label="CEP" value={fornecedor.cep} />
                    <InfoRow label="Logradouro" value={fornecedor.logradouro} />
                    <InfoRow label="Número" value={fornecedor.numero} />
                    <InfoRow label="Complemento" value={fornecedor.complemento} />
                    <InfoRow label="Bairro" value={fornecedor.bairro} />
                    <InfoRow label="Cidade" value={fornecedor.cidade} />
                    <InfoRow label="Estado" value={fornecedor.estado} />
                  </>
                )}
              </CardContent>
            </Card>

            {/* Observações */}
            {editMode ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Observações</CardTitle>
                </CardHeader>
                <CardContent>
                  <Textarea
                    value={editForm.observacoes ?? ""}
                    onChange={(e) => setField("observacoes", e.target.value)}
                    rows={3}
                  />
                </CardContent>
              </Card>
            ) : fornecedor.observacoes ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Observações</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-foreground whitespace-pre-wrap">{fornecedor.observacoes}</p>
                </CardContent>
              </Card>
            ) : null}

            <Autoria criadoPor={fornecedor.criadoPor} atualizadoPor={fornecedor.atualizadoPor} />
          </div>
          <ResumoFornecedor f={fornecedor} onCompletado={load} irPara={setActiveTab} />
          </div>
        )}

        {/* ── Contatos ─────────────────────────────────────────────────── */}
        {activeTab === "contatos" && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <Button
                size="sm"
                onClick={() => { setAddContatoError(""); setAddContato({ ...EMPTY_CONTATO }); setShowAddContato(true); }}
              >
                <Plus className="w-4 h-4 mr-1" />Adicionar Contato
              </Button>
            </div>

            {/* Add contato modal */}
            {showAddContato && typeof window !== "undefined" && createPortal(
              <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4">
                <EscClose onClose={() => setShowAddContato(false)} />
                <div className="bg-card rounded-2xl shadow-xl p-6 w-full max-w-lg space-y-5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-foreground text-base">Adicionar Contato</h3>
                    <button type="button" onClick={() => setShowAddContato(false)} className="text-muted-foreground hover:text-muted-foreground transition-colors">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  {addContatoError && (
                    <p className="text-sm text-danger bg-danger/10 px-3 py-2 rounded-lg">{addContatoError}</p>
                  )}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="col-span-2 space-y-1.5">
                      <Label>Nome <span className="text-red-500">*</span></Label>
                      <Input value={addContato.nome} onChange={(e) => setAddContato((p) => ({ ...p, nome: e.target.value }))} placeholder="Nome completo" />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Cargo</Label>
                      <Input value={addContato.cargo} onChange={(e) => setAddContato((p) => ({ ...p, cargo: e.target.value }))} placeholder="Ex: Gerente Comercial" />
                    </div>
                    <div className="space-y-1.5">
                      <Label>E-mail</Label>
                      <Input type="email" value={addContato.email} onChange={(e) => setAddContato((p) => ({ ...p, email: e.target.value }))} placeholder="email@exemplo.com" />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Telefone</Label>
                      <Input value={addContato.telefone} onChange={(e) => setAddContato((p) => ({ ...p, telefone: e.target.value }))} placeholder="(11) 0000-0000" />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Ramal</Label>
                      <Input value={addContato.ramal} onChange={(e) => setAddContato((p) => ({ ...p, ramal: e.target.value }))} placeholder="Ex: 123" />
                    </div>
                    <div className="col-span-2 flex items-center gap-2">
                      <input
                        type="checkbox"
                        id="add-principal"
                        checked={addContato.principal}
                        onChange={(e) => setAddContato((p) => ({ ...p, principal: e.target.checked }))}
                        className="w-4 h-4 rounded border-border text-info"
                      />
                      <label htmlFor="add-principal" className="text-sm text-foreground">Contato principal</label>
                    </div>
                  </div>
                  <div className="flex gap-2 justify-end pt-1">
                    <Button size="sm" variant="outline" onClick={() => setShowAddContato(false)} disabled={addContatoSaving}>Cancelar</Button>
                    <Button size="sm" onClick={saveContato} disabled={addContatoSaving}>
                      {addContatoSaving && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
                      Salvar
                    </Button>
                  </div>
                </div>
              </div>,
              document.body
            )}

            <Card className="py-0 gap-0">
              <CardContent className="p-0">
                {!fornecedor.contatos?.length ? (
                  <div className="text-center py-16 text-muted-foreground text-sm">
                    Nenhum contato cadastrado para este fornecedor
                  </div>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="bg-muted border-b border-border">
                      <tr>
                        <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">Nome</th>
                        <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">Cargo</th>
                        <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">Telefone</th>
                        <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">Ramal</th>
                        <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">E-mail</th>
                        <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">Principal</th>
                        <th className="w-16" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {fornecedor.contatos.map((c) => {
                        const isEditing = editingContatoId === c.id;
                        if (isEditing) {
                          return (
                            <tr key={c.id} className="bg-info/10">
                              <td className="px-4 py-2">
                                <Input
                                  className="h-7 text-sm"
                                  value={editContatoForm.nome ?? ""}
                                  onChange={(e) => setEditContatoForm((p) => ({ ...p, nome: e.target.value }))}
                                />
                              </td>
                              <td className="px-4 py-2">
                                <Input
                                  className="h-7 text-sm"
                                  value={(editContatoForm.cargo as string) ?? ""}
                                  onChange={(e) => setEditContatoForm((p) => ({ ...p, cargo: e.target.value }))}
                                />
                              </td>
                              <td className="px-4 py-2">
                                <Input
                                  className="h-7 text-sm"
                                  value={(editContatoForm.telefone as string) ?? ""}
                                  onChange={(e) => setEditContatoForm((p) => ({ ...p, telefone: e.target.value }))}
                                />
                              </td>
                              <td className="px-4 py-2">
                                <Input
                                  className="h-7 text-sm"
                                  value={(editContatoForm.ramal as string) ?? ""}
                                  onChange={(e) => setEditContatoForm((p) => ({ ...p, ramal: e.target.value }))}
                                />
                              </td>
                              <td className="px-4 py-2">
                                <Input
                                  className="h-7 text-sm"
                                  value={(editContatoForm.email as string) ?? ""}
                                  onChange={(e) => setEditContatoForm((p) => ({ ...p, email: e.target.value }))}
                                />
                              </td>
                              <td className="px-4 py-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={editContatoForm.principal ?? false}
                                  onChange={(e) => setEditContatoForm((p) => ({ ...p, principal: e.target.checked }))}
                                  className="w-4 h-4 rounded border-border text-info"
                                />
                              </td>
                              <td className="px-4 py-2 flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => saveEditContato(c.id)}
                                  disabled={editContatoSaving}
                                  className="text-success hover:text-success transition-colors"
                                >
                                  {editContatoSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingContatoId(null)}
                                  className="text-muted-foreground hover:text-muted-foreground transition-colors"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        }
                        return (
                          <tr key={c.id} className="hover:bg-muted">
                            <td className="px-4 py-3 font-medium text-foreground">{c.nome}</td>
                            <td className="px-4 py-3 text-muted-foreground">{c.cargo || "—"}</td>
                            <td className="px-4 py-3 text-muted-foreground">{c.telefone || "—"}</td>
                            <td className="px-4 py-3 text-muted-foreground">{c.ramal || "—"}</td>
                            <td className="px-4 py-3 text-muted-foreground">{c.email || "—"}</td>
                            <td className="px-4 py-3 text-center">
                              {c.principal ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-warning/15 text-warning">
                                  <Star className="w-3 h-3" />Principal
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setPrincipal(c.id)}
                                  className="text-xs text-muted-foreground/60 hover:text-amber-500 transition-colors"
                                  title="Definir como principal"
                                >
                                  <Star className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                            <td className="px-4 py-3 flex items-center gap-1 justify-center">
                              <button
                                type="button"
                                onClick={() => startEditContato(c)}
                                className="text-muted-foreground/60 hover:text-blue-500 transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteContato(c.id)}
                                className="text-muted-foreground/60 hover:text-red-500 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── Produtos ─────────────────────────────────────────────────── */}
        {activeTab === "produtos" && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <Button size="sm" onClick={() => { setAddProdError(""); setAddProd({ ...EMPTY_PRODUTO }); setShowAddProd(true); }}>
                <Plus className="w-4 h-4 mr-1" />Vincular Produto
              </Button>
            </div>

            {/* Product link dialog */}
            {showAddProd && typeof window !== "undefined" && createPortal(
              <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4">
                <EscClose onClose={() => setShowAddProd(false)} />
                <div className="bg-card rounded-2xl shadow-xl p-6 w-full max-w-xl space-y-5 max-h-[90vh] overflow-y-auto">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-foreground text-base">Vincular Produto</h3>
                    <button type="button" onClick={() => setShowAddProd(false)} className="text-muted-foreground hover:text-muted-foreground transition-colors">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  {addProdError && (
                    <p className="text-sm text-danger bg-danger/10 px-3 py-2 rounded-lg">{addProdError}</p>
                  )}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="col-span-2 space-y-1.5">
                      <Label>Produto <span className="text-red-500">*</span></Label>
                      {(() => {
                        const linkedIds = (fornecedor?.produtos ?? []).map((p) => p.item.id);
                        const linkedOpts = prodList
                          .filter((p) => linkedIds.includes(p.id))
                          .map((p) => ({ value: p.id, label: `${p.codigo} – ${p.descricao}` }));
                        const availableOpts = prodList
                          .filter((p) => !linkedIds.includes(p.id))
                          .map((p) => ({ value: p.id, label: `${p.codigo} – ${p.descricao}` }));
                        return (
                          <ComboboxWithCreate
                            options={[...linkedOpts, ...availableOpts]}
                            disabledValues={linkedIds}
                            value={addProd.itemId}
                            onChange={(v) => setAddProd((prev) => ({ ...prev, itemId: v }))}
                            allowNone={false}
                            placeholder="Selecionar produto..."
                            createHref="/suprimentos/produtos/novo"
                            createParam="descricao"
                            createLabel="produto"
                          />
                        );
                      })()}
                    </div>
                    <div className="space-y-1.5">
                      <Label>Código Fornecedor</Label>
                      <Input value={addProd.codigoFornecedor} onChange={(e) => setAddProd((p) => ({ ...p, codigoFornecedor: e.target.value }))} placeholder="Cód. interno do fornecedor" />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Prazo de Entrega (dias)</Label>
                      <Input type="number" value={addProd.prazoEntregaDias} onChange={(e) => setAddProd((p) => ({ ...p, prazoEntregaDias: e.target.value }))} placeholder="Ex: 7" />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Especificação</Label>
                      <Input value={addProd.especificacao} onChange={(e) => setAddProd((p) => ({ ...p, especificacao: e.target.value }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Data Última Compra</Label>
                      <DatePicker value={addProd.dataUltimaCompra} onChange={(v) => setAddProd((p) => ({ ...p, dataUltimaCompra: v }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Valor Últ. Compra (R$)</Label>
                      <Input type="number" step="0.01" value={addProd.precoUltimo ?? ""} onChange={(e) => setAddProd((p) => ({ ...p, precoUltimo: e.target.value }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Qtde Últ. Compra</Label>
                      <Input type="number" step="0.001" value={addProd.qtdeUltimaCompra} onChange={(e) => setAddProd((p) => ({ ...p, qtdeUltimaCompra: e.target.value }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Unidade</Label>
                      <Input value={addProd.unidade} onChange={(e) => setAddProd((p) => ({ ...p, unidade: e.target.value }))} placeholder="Ex: UN, KG, CX" />
                    </div>
                  </div>
                  <div className="flex gap-2 justify-end pt-1">
                    <Button size="sm" variant="outline" onClick={() => setShowAddProd(false)} disabled={addProdSaving}>Cancelar</Button>
                    <Button size="sm" onClick={addProduto} disabled={addProdSaving}>
                      {addProdSaving && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
                      Salvar
                    </Button>
                  </div>
                </div>
              </div>,
              document.body
            )}

            <Card className="py-0 gap-0">
              <CardContent className="p-0 overflow-x-auto">
                {!fornecedor.produtos?.length ? (
                  <div className="text-center py-16 text-muted-foreground text-sm">
                    Nenhum produto vinculado a este fornecedor
                  </div>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="bg-muted border-b border-border text-xs text-muted-foreground uppercase tracking-wide">
                      <tr>
                        <th className="text-left px-4 py-2.5 font-medium">Material</th>
                        <th className="text-left px-4 py-2.5 font-medium">Unidade</th>
                        <th className="text-right px-4 py-2.5 font-medium">Último preço</th>
                        <th className="text-left px-4 py-2.5 font-medium">Última compra</th>
                        <th className="text-right px-4 py-2.5 font-medium">Prazo de entrega</th>
                        <th className="w-12" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {fornecedor.produtos.map((p) => (
                        <tr key={p.id} className="hover:bg-muted cursor-pointer" onClick={(e) => {
                          if ((e.target as HTMLElement).closest("button, a, [role=menu]")) return;
                          if (querTela(e)) router.push(`/suprimentos/produtos/${p.item.id}`);
                          else setProdutoAberto({ id: p.item.id, precoUltimo: p.precoUltimo != null ? decimalToNumber(p.precoUltimo) : null });
                        }}>
                          <td className="px-4 py-2 max-w-0 w-full">
                            <div className="flex items-baseline gap-2 min-w-0">
                              <span className="font-mono text-xs text-info whitespace-nowrap">{p.item.codigo}</span>
                              <span className="text-foreground truncate" title={p.item.descricao}>{p.item.descricao}{p.especificacao ? <span className="text-muted-foreground text-xs"> · {p.especificacao}</span> : null}</span>
                            </div>
                          </td>
                          <td className="px-4 py-2 text-muted-foreground">{p.unidade || "—"}</td>
                          <td className="px-4 py-2 text-right font-medium whitespace-nowrap">{p.precoUltimo != null ? formatBRL(decimalToNumber(p.precoUltimo)) : <span className="text-muted-foreground/60">—</span>}</td>
                          <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">
                            {p.dataUltimaCompra ? formatDate(p.dataUltimaCompra) : <span className="text-muted-foreground/60">—</span>}
                            {p.qtdeUltimaCompra != null && <span className="text-xs"> · {decimalToNumber(p.qtdeUltimaCompra).toLocaleString("pt-BR")}{p.unidade ? ` ${p.unidade}` : ""}</span>}
                          </td>
                          <td className="px-4 py-2 text-right text-muted-foreground">{p.prazoEntregaDias != null ? `${p.prazoEntregaDias} d` : <span className="text-muted-foreground/60">—</span>}</td>
                          <td className="px-2 py-2 text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger render={<button type="button" className="h-6 w-6 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted" aria-label="Ações" />}>
                                <MoreHorizontal className="w-4 h-4" />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => router.push(`/suprimentos/produtos/${p.item.id}`)}>
                                  <ExternalLink className="w-3.5 h-3.5 mr-2" />Abrir em aba
                                </DropdownMenuItem>
                                <DropdownMenuItem className="text-danger focus:text-danger focus:bg-danger/10" onClick={() => removeProduto(p.id)}>
                                  <Trash2 className="w-3.5 h-3.5 mr-2" />Desvincular do fornecedor
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── Compras (processo SC→CT→PC→DE) ───────────────────────────── */}
        {activeTab === "compras" && (
          <div className="w-full">
            <Card className="py-0 gap-0">
              <CardContent className="p-0 overflow-x-auto">
                {!fornecedor.compras?.length ? (
                  <div className="text-center py-16 text-muted-foreground text-sm">Nenhuma compra com este fornecedor</div>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="bg-muted border-b border-border text-xs text-muted-foreground uppercase tracking-wide">
                      <tr>
                        <th className="text-left px-4 py-2.5 font-medium">Compra</th><th className="text-left px-4 py-2.5 font-medium">Data</th>
                        <th className="text-left px-4 py-2.5 font-medium">Situação</th><th className="text-left px-4 py-2.5 font-medium">Entrada / NF</th>
                        <th className="text-left px-4 py-2.5 font-medium">Financeiro</th><th className="text-right px-4 py-2.5 font-medium">Valor</th><th className="w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {fornecedor.compras.map((c) => {
                        const st = COMPRA_STATUS[c.status] ?? { label: c.status, cls: "bg-muted text-muted-foreground" };
                        return (
                          <tr key={c.id} className="hover:bg-muted cursor-pointer" title={c.numeroCompra ? "Ver a compra (Ctrl/Cmd+clique abre em aba)" : undefined} onClick={(e) => {
                            if (c.numeroCompra && !querTela(e)) setCompraAberta({ numero: c.numeroCompra, empresa: c.empresaId ?? null, ...(c.status === "AVULSA" ? { aba: "entrada", doc: c.id } : {}) });
                            else router.push(c.href);
                          }}>
                            <td className="px-4 py-2 font-mono text-xs font-semibold text-foreground">{c.compra}</td>
                            <td className="px-4 py-2 text-muted-foreground">{formatDate(c.data)}</td>
                            <td className="px-4 py-2"><span className={cn("inline-flex px-2 py-0.5 rounded-full text-xs font-medium", st.cls)}>{st.label}</span></td>
                            <td className="px-4 py-2 text-xs text-muted-foreground">{c.entrada ? <>{c.entrada.numero}{c.entrada.nf ? ` · NF ${c.entrada.nf}` : ""} · {DOC_STATUS_LABELS[c.entrada.status] ?? c.entrada.status}</> : "—"}</td>
                            <td className="px-4 py-2 text-xs text-muted-foreground">{c.financeiro ? FIN_STATUS[c.financeiro] ?? c.financeiro : "—"}</td>
                            <td className="px-4 py-2 text-right font-medium tabular-nums">{c.valor ? formatBRL(c.valor) : "—"}</td>
                            <td className="px-4 py-2"><ExternalLink className="w-3.5 h-3.5 text-muted-foreground/60" /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── Notas fiscais (arquivo fiscal) ───────────────────────────── */}
        {activeTab === "notas" && (
          <div className="w-full">
            <Card className="py-0 gap-0">
              <CardContent className="p-0 overflow-x-auto">
                {!fornecedor.notas?.length ? (
                  <div className="text-center py-16 text-muted-foreground text-sm">
                    Nenhuma NF-e deste fornecedor no arquivo fiscal{!fornecedor.cpfCnpj ? " — o cadastro está sem CNPJ (use “Completar pelas NF-e” na lista de fornecedores)" : ""}.
                  </div>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="bg-muted border-b border-border text-xs text-muted-foreground uppercase tracking-wide">
                      <tr>
                        <th className="text-left px-4 py-2.5 font-medium">Emissão</th><th className="text-left px-4 py-2.5 font-medium">Documento</th>
                        <th className="text-left px-4 py-2.5 font-medium">Situação</th><th className="text-left px-4 py-2.5 font-medium">Manifestação</th>
                        <th className="text-left px-4 py-2.5 font-medium">Compra</th><th className="text-right px-4 py-2.5 font-medium">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {fornecedor.notas.map((n) => (
                        <tr key={n.id} className="hover:bg-muted cursor-pointer" onClick={(e) => {
                          const cte = n.tipoDocumento === "CTE";
                          if (querTela(e)) { router.push(cte ? "/fiscal/cte" : `/fiscal/entrada?chave=${n.chave}`); return; }
                          // Navega (‹ ›) só entre documentos do mesmo tipo (NF-e ou CT-e).
                          const ids = fornecedor.notas!.filter((x) => (x.tipoDocumento === "CTE") === cte).map((x) => x.id);
                          setNotaAberta({ tipo: cte ? "cte" : "recebida", ids, indice: ids.indexOf(n.id) });
                        }} title={n.chave}>
                          <td className="px-4 py-2 text-muted-foreground">{n.dataEmissao ? formatDate(n.dataEmissao) : "—"}</td>
                          <td className="px-4 py-2 font-medium">{n.tipoDocumento === "CTE" ? "CT-e" : "NF-e"} {n.numero}</td>
                          <td className="px-4 py-2 text-xs">{n.situacaoSefaz === "CANCELADA" ? <span className="text-danger">Cancelada</span> : "Autorizada"}</td>
                          <td className="px-4 py-2 text-xs text-muted-foreground">{{ PENDENTE: "Pendente", CIENCIA: "Ciência", CONFIRMADA: "Confirmada", DESCONHECIMENTO: "Desconhecida", NAO_REALIZADA: "Não realizada" }[n.manifestacao] ?? n.manifestacao}</td>
                          <td className="px-4 py-2 text-xs text-muted-foreground">{{ NOVA: "Sem vínculo", VINCULADA: "Vinculada", IGNORADA: "Não é compra" }[n.statusVinculo] ?? n.statusVinculo}</td>
                          <td className="px-4 py-2 text-right font-medium tabular-nums">{n.valorTotal != null ? formatBRL(n.valorTotal) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── Contas a Pagar ────────────────────────────────────────────── */}
        {activeTab === "arquivos" && (
          <DocumentosDaEntidade tipo="fornecedor" id={fornecedor.id} popup />
        )}

        {activeTab === "contratos" && (
          <ContratosDaEntidade id={fornecedor.id} popup />
        )}

        {activeTab === "razao" && <RazaoFornecedor fornecedorId={fornecedor.id} />}

        {activeTab === "contas" && (
          <ContasPagarFornecedor contas={fornecedor.contasPagar ?? []} abrir={(cpId, e) => {
            if (e && querTela(e)) router.push(`/contas-pagar?abrir=${cpId}`);
            else setCpAberto(cpId);
          }} />
        )}
      </div>

      {/* ── Pop-ups de detalhe (a ficha fica onde estava; ao fechar, a aba recarrega) ── */}
      {compraAberta && <CompraPopup alvo={compraAberta} onClose={() => { setCompraAberta(null); load(); }} />}
      {notaAberta && (
        <DocumentoViewer
          tipo={notaAberta.tipo}
          ids={notaAberta.ids}
          indice={notaAberta.indice}
          onIndice={(i) => setNotaAberta((a) => (a ? { ...a, indice: i } : a))}
          onFechar={() => setNotaAberta(null)}
          onAlterado={load}
          acoesExtras={(d) => (
            <Button variant="ghost" size="sm" onClick={() => {
              setNotaAberta(null);
              router.push(notaAberta.tipo === "cte" ? "/fiscal/cte" : `/fiscal/entrada${d.chave ? `?chave=${d.chave}` : ""}`);
            }}>
              <ExternalLink className="w-4 h-4 mr-1" /> Abrir em aba
            </Button>
          )}
        />
      )}
      {cpAberto && <ContaPagarDetalhePopup id={cpAberto} onClose={() => { setCpAberto(null); load(); }} onAlterado={load} />}
      {produtoAberto && (
        <ProdutoResumoDialog
          id={produtoAberto.id}
          fornecedorId={fornecedor.id}
          fornecedorNome={fornecedor.nomeFantasia || fornecedor.razaoSocial}
          precoUltimoCadastro={produtoAberto.precoUltimo}
          onClose={() => setProdutoAberto(null)}
        />
      )}

      {/* ── Delete confirmation modal ─────────────────────────────────────── */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <EscClose onClose={() => { if (!deleting) { setDeleteConfirm(false); setDeleteError(""); } }} />
          <div className="bg-card rounded-2xl shadow-xl border border-border w-full max-w-md mx-4 p-6">
            <div className="flex items-start gap-4">
              <div className="flex-shrink-0 w-10 h-10 rounded-full bg-danger/15 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-danger" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-semibold text-foreground">Excluir fornecedor</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Tem certeza que deseja excluir <strong>{fornecedor.nomeFantasia || fornecedor.razaoSocial}</strong>?
                  Esta ação não pode ser desfeita.
                </p>
                {deleteError && (
                  <p className="mt-3 text-sm text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2">
                    {deleteError}
                  </p>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <Button
                variant="outline"
                size="sm"
                onClick={() => { setDeleteConfirm(false); setDeleteError(""); }}
                disabled={deleting}
              >
                Cancelar
              </Button>
              <Button
                size="sm"
                onClick={handleDelete}
                disabled={deleting}
                className="bg-red-600 hover:bg-red-700 text-white border-0"
              >
                <Trash2 className="w-4 h-4 mr-1" />
                {deleting ? "Excluindo..." : "Excluir definitivamente"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function InfoRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
}) {
  return (
    <div>
      <p className="text-xs text-muted-foreground mb-0.5">{label}</p>
      <p className={cn("text-sm text-foreground", mono && "font-mono")}>{value || "—"}</p>
    </div>
  );
}

// Quadro lateral: movimento com o fornecedor e completar o cadastro pela NF-e.
function ResumoFornecedor({ f, onCompletado, irPara }: { f: Fornecedor; onCompletado: () => void; irPara: (t: PageTab) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const r = f.resumo;
  const faltam = [!f.cpfCnpj && "CNPJ", !f.ie && "IE", !f.logradouro && "endereço", !f.cidade && "cidade", !f.cep && "CEP", !f.telefone && "telefone"].filter(Boolean) as string[];
  async function completar() {
    setBusy(true); setMsg("");
    const res = await fetch("/api/suprimentos/fornecedores/conciliar-nfe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acoes: [{ tipo: "completar", fornecedorId: f.id, cnpj: f.cpfCnpj }] }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg(j.error ?? "Falha."); return; }
    setMsg(j.data?.falhas?.[0] ?? "Cadastro completado com os dados da NF-e.");
    onCompletado();
  }
  const Linha = ({ rot, val, aba }: { rot: string; val: string; aba?: PageTab }) => (
    <button type="button" disabled={!aba} onClick={() => aba && irPara(aba)} className="w-full flex justify-between gap-3 py-1.5 text-sm text-left disabled:cursor-default enabled:hover:text-info">
      <span className="text-muted-foreground">{rot}</span><span className="font-medium tabular-nums text-foreground">{val}</span>
    </button>
  );
  return (
    <Card className="xl:sticky xl:top-4">
      <CardHeader><CardTitle className="text-base">Resumo (12 meses)</CardTitle></CardHeader>
      <CardContent className="divide-y divide-border">
        <Linha rot="Compras" val={String(r?.compras12m ?? 0)} aba="compras" />
        <Linha rot="Valor comprado" val={formatBRL(r?.valor12m ?? 0)} aba="compras" />
        <Linha rot="Notas recebidas" val={formatBRL(r?.notas12m ?? 0)} aba="notas" />
        <Linha rot="A pagar em aberto" val={formatBRL(r?.cpAberto ?? 0)} aba="contas" />
        <Linha rot="Última compra" val={r?.ultimaCompra ? formatDate(r.ultimaCompra) : "—"} />
        {faltam.length > 0 && (
          <div className="pt-3 space-y-2">
            <p className="text-xs text-warning">Cadastro incompleto: falta {faltam.join(", ")}.</p>
            {f.cpfCnpj && r?.temNotasDoCnpj
              ? <Button size="sm" variant="outline" className="w-full" onClick={completar} disabled={busy}>{busy ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}Completar pela NF-e</Button>
              : <p className="text-xs text-muted-foreground">{f.cpfCnpj ? "Nenhuma NF-e deste CNPJ no arquivo fiscal ainda." : "Sem CNPJ: use “Completar pelas NF-e” na lista de fornecedores para achar pelo nome."}</p>}
            {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AvisoEdicao({ doc, nome, id }: { doc: string; nome: string; id: string }) {
  const { aviso } = useDuplicidadeFornecedor(doc, nome, id);
  return <AvisoDuplicidadeFornecedor aviso={aviso} />;
}

type MovRazao = { lancamentoId: string; numero: string; data: string; historico: string; origemTipo: string | null; contrapartidas: { codigo: string; nome: string }[]; debito: number; credito: number; saldo: number };
type Razao = { conta: { codigo: string; nome: string; natureza: string }; saldoInicial: number; saldoFinal: number; movimentos: MovRazao[]; from: string; to: string };

// Razão da conta contábil do fornecedor (Fornecedores a Pagar → analítica dele).
function RazaoFornecedor({ fornecedorId }: { fornecedorId: string }) {
  const ano = new Date().getFullYear();
  const [de, setDe] = usePersistedState<string>(`fornecedor:razao:de`, `${ano}-01-01`);
  const [ate, setAte] = usePersistedState<string>(`fornecedor:razao:ate`, new Date().toISOString().slice(0, 10));
  const [r, setR] = useState<Razao | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  useEffect(() => {
    setCarregando(true); setAviso(null);
    buscarJsonComCache<{ data: Razao | null; aviso?: string }>(`/api/suprimentos/fornecedores/${fornecedorId}/razao?from=${de}&to=${ate}`, (j) => {
      setR(j.data); setAviso(j.aviso ?? null); setCarregando(false);
    }).then(() => setCarregando(false));
  }, [fornecedorId, de, ate]);
  const totD = r?.movimentos.reduce((s, m) => s + m.debito, 0) ?? 0;
  const totC = r?.movimentos.reduce((s, m) => s + m.credito, 0) ?? 0;
  const fmtSaldo = (v: number) => `${formatBRL(Math.abs(v))} ${v >= 0 ? (r?.conta.natureza === "DEVEDORA" ? "D" : "C") : (r?.conta.natureza === "DEVEDORA" ? "C" : "D")}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <FiltroPeriodo rotulo="Período" obrigatorio de={de} ate={ate} onChange={(d, a) => { setDe(d); setAte(a); }} />
        {r && <>
          <span className="text-muted-foreground">Conta <b className="text-foreground font-mono">{r.conta.codigo}</b> {r.conta.nome}</span>
          <span className="text-muted-foreground">Saldo inicial <b className="text-foreground tabular-nums">{fmtSaldo(r.saldoInicial)}</b></span>
          <span className="text-muted-foreground">Débitos <b className="text-foreground tabular-nums">{formatBRL(totD)}</b></span>
          <span className="text-muted-foreground">Créditos <b className="text-foreground tabular-nums">{formatBRL(totC)}</b></span>
          <span className="text-muted-foreground">Saldo final <b className="text-violet-700 dark:text-violet-300 tabular-nums">{fmtSaldo(r.saldoFinal)}</b></span>
        </>}
      </div>
      {aviso && <p className="text-sm text-muted-foreground">{aviso}</p>}
      <div className="border border-border rounded-xl overflow-auto bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-xs text-muted-foreground uppercase tracking-wide">
            <tr>
              <th className="text-left px-4 py-2.5">Data</th><th className="text-left px-4 py-2.5">Lançamento</th><th className="text-left px-4 py-2.5">Histórico</th>
              <th className="text-left px-4 py-2.5">Contrapartida</th><th className="text-right px-4 py-2.5">Débito</th><th className="text-right px-4 py-2.5">Crédito</th><th className="text-right px-4 py-2.5">Saldo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {carregando && !r && <tr><td colSpan={7} className="py-10 text-center"><Loader2 className="w-5 h-5 animate-spin inline text-muted-foreground" /></td></tr>}
            {r && r.movimentos.length === 0 && <tr><td colSpan={7} className="py-10 text-center text-muted-foreground">Sem movimentos no período.</td></tr>}
            {r?.movimentos.map((m, i) => (
              <tr key={m.lancamentoId + i} className="hover:bg-muted/40">
                <td className="px-4 py-2 whitespace-nowrap text-muted-foreground">{new Date(m.data).toLocaleDateString("pt-BR", { timeZone: "UTC" })}</td>
                <td className="px-4 py-2 font-mono text-xs whitespace-nowrap">{m.numero}</td>
                <td className="px-4 py-2 max-w-0 w-full truncate" title={m.historico}>{m.historico}</td>
                <td className="px-4 py-2 text-xs text-muted-foreground whitespace-nowrap">{m.contrapartidas.map((c) => c.nome).join(", ") || "—"}</td>
                <td className="px-4 py-2 text-right tabular-nums whitespace-nowrap">{m.debito ? formatBRL(m.debito) : ""}</td>
                <td className="px-4 py-2 text-right tabular-nums whitespace-nowrap">{m.credito ? formatBRL(m.credito) : ""}</td>
                <td className="px-4 py-2 text-right tabular-nums whitespace-nowrap font-medium">{fmtSaldo(m.saldo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type CpFornecedor = { id: string; numero: string; descricao: string; status: string; dataVencimento: string | null; valorOriginal: unknown; valorPago: unknown; parcelaNumero?: number | null; parcelaTotal?: number | null };

// Contas a Pagar do fornecedor: busca, situação, período de vencimento e
// visualização em lista ou kanban (preferências lembradas por usuário).
function ContasPagarFornecedor({ contas, abrir }: { contas: CpFornecedor[]; abrir: (id: string, e?: React.MouseEvent) => void }) {
  const [view, setView] = usePersistedState<"lista" | "kanban">("fornecedor:cp:view", "lista");
  const [busca, setBusca] = usePersistedState<string>("fornecedor:cp:busca", "");
  const [situacao, setSituacao] = usePersistedState<"todos" | "aberto" | "vencido" | "parcial" | "pago">("fornecedor:cp:situacao", "todos");
  const [de, setDe] = usePersistedState<string>("fornecedor:cp:de", "");
  const [ate, setAte] = usePersistedState<string>("fornecedor:cp:ate", "");
  const hoje = new Date().toISOString().slice(0, 10);
  const q = busca.trim().toLowerCase();
  const lista = contas.filter((c) => {
    const venc = c.dataVencimento ? String(c.dataVencimento).slice(0, 10) : "";
    if (q && !`${c.numero} ${c.descricao}`.toLowerCase().includes(q)) return false;
    if (de && (!venc || venc < de)) return false;
    if (ate && (!venc || venc > ate)) return false;
    const aberto = c.status === "ABERTA" || c.status === "PARCIAL";
    if (situacao === "aberto" && c.status !== "ABERTA") return false;
    if (situacao === "vencido" && !(aberto && venc && venc < hoje)) return false;
    if (situacao === "parcial" && c.status !== "PARCIAL") return false;
    if (situacao === "pago" && c.status !== "PAGA") return false;
    return true;
  }).sort((a, b) => {
    // Mais recentes primeiro (sem vencimento no topo — título novo ainda sem data).
    const va = a.dataVencimento ? String(a.dataVencimento).slice(0, 10) : "9999";
    const vb = b.dataVencimento ? String(b.dataVencimento).slice(0, 10) : "9999";
    return vb.localeCompare(va) || b.numero.localeCompare(a.numero);
  });
  const total = lista.reduce((s, c) => s + decimalToNumber(c.valorOriginal), 0);
  const pago = lista.reduce((s, c) => s + decimalToNumber(c.valorPago), 0);
  const filtrando = !!(q || de || ate || situacao !== "todos");
  const chip = (v: typeof situacao, r: string) => (
    <button key={v} type="button" onClick={() => setSituacao(v)} className={cn("h-full px-2.5 rounded-md", situacao === v ? "bg-muted text-foreground font-medium" : "text-muted-foreground hover:text-foreground")}>{r}</button>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nº, PC ou produto…" className="h-9 w-64 px-3 text-sm border border-border rounded-lg bg-card focus:outline-none focus:ring-2 focus:ring-info/40" />
        <div className="inline-flex items-center gap-0.5 h-9 p-0.5 border border-border rounded-lg bg-card text-sm">
          {chip("todos", "Todos")}{chip("aberto", "Aberta")}{chip("parcial", "Parcial")}{chip("pago", "Paga")}{chip("vencido", "Vencidos")}
        </div>
        <FiltroPeriodo rotulo="Vencimento" de={de} ate={ate} onChange={(d, a) => { setDe(d); setAte(a); }} />
        {filtrando && (
          <button type="button" onClick={() => { setBusca(""); setSituacao("todos"); setDe(""); setAte(""); }} className="h-9 px-2 text-xs text-muted-foreground hover:text-foreground">Limpar</button>
        )}
        <div className="ml-auto inline-flex items-center gap-0.5 h-9 p-0.5 border border-border rounded-lg bg-card text-sm">
          {([["lista", "Lista"], ["kanban", "Kanban"]] as const).map(([v, r]) => (
            <button key={v} type="button" onClick={() => setView(v)} className={cn("h-full px-2.5 rounded-md", view === v ? "bg-muted text-foreground font-medium" : "text-muted-foreground hover:text-foreground")}>{r}</button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
        <span>Títulos <b className="text-foreground tabular-nums">{lista.length}</b></span>
        <span>Total <b className="text-foreground tabular-nums">{formatBRL(total)}</b></span>
        <span>Pago <b className="text-success tabular-nums">{formatBRL(pago)}</b></span>
        <span>Em aberto <b className="text-warning tabular-nums">{formatBRL(total - pago)}</b></span>
      </div>
      {lista.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground text-sm border border-dashed border-border rounded-xl">
          {contas.length ? "Nenhum título com esses filtros" : "Nenhuma conta a pagar para este fornecedor"}
        </div>
      ) : view === "kanban" ? (
        <TitulosKanban
          tipo="pagar"
          agrupar="status"
          mostrarParceiro={false}
          onAbrir={abrir}
          itens={lista.map((c) => ({
            id: c.id, numero: c.numero, fornecedor: null, descricao: c.descricao,
            valor: decimalToNumber(c.valorOriginal), saldo: decimalToNumber(c.valorOriginal) - decimalToNumber(c.valorPago),
            vencimento: c.dataVencimento, status: c.status,
            compra: (c.descricao.match(/PC-\d+/) ?? [null])[0], antecipado: false,
          }))}
        />
      ) : (
        <Card className="py-0 gap-0">
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted border-b border-border">
                <tr>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">Número</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">PC</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">Descrição</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">Parcela</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">Vencimento</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">Status</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">Valor</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">Pago</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lista.map((c) => (
                  <tr key={c.id} className="hover:bg-muted cursor-pointer" title="Ver o título (Ctrl/Cmd+clique abre o Contas a Pagar)" onClick={(e) => abrir(c.id, e)}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-info whitespace-nowrap">{c.numero}</td>
                    <td className="px-4 py-3 font-mono text-xs text-foreground whitespace-nowrap">{(c.descricao.match(/PC-\d+/) ?? ["—"])[0]}</td>
                    {/* O PC vai na coluna própria: a descrição perde o "Compra PC-xxxx — ". */}
                    <td className="px-4 py-3 text-foreground max-w-0 w-full truncate" title={c.descricao}>{c.descricao.replace(/^Compra\s+PC-\d+\s*[—–-]\s*/, "") || c.descricao}</td>
                    <td className="px-4 py-3 text-center text-muted-foreground tabular-nums whitespace-nowrap">{c.parcelaNumero && c.parcelaTotal ? `${c.parcelaNumero}/${c.parcelaTotal}` : "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{c.dataVencimento ? formatDate(c.dataVencimento) : <span className="text-muted-foreground/60">—</span>}</td>
                    <td className="px-4 py-3">
                      <span className={cn("inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium", CONTA_STATUS_COLOR[c.status] ?? "bg-muted text-muted-foreground")}>
                        {CONTA_STATUS_LABELS[c.status] ?? c.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-foreground whitespace-nowrap">{formatBRL(decimalToNumber(c.valorOriginal))}</td>
                    <td className="px-4 py-3 text-right text-success font-medium whitespace-nowrap">{formatBRL(decimalToNumber(c.valorPago))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
