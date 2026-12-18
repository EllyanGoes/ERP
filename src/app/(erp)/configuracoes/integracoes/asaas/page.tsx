"use client";

// Integração Asaas por empresa: chave de API, conta que representa o saldo na
// Asaas (baixa automática), NFS-e (serviço municipal + impostos) e o webhook.
import { useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import SelectMenu from "@/components/shared/SelectMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn, normalizarDecimal } from "@/lib/utils";
import { usePersistedState } from "@/lib/use-persisted-state";
import { Loader2, Save, Eye, EyeOff, CheckCircle2, AlertCircle, Landmark, PlugZap, Webhook, Search } from "lucide-react";

const MASCARA = "••••••••";

type Impostos = { retainIss: boolean; iss: number; pis: number; cofins: number; csll: number; inss: number; ir: number };
type Config = {
  contaBancariaId: string | null; diasAntecedencia: number; emitirNfse: boolean;
  servicos: ServicoNfse[]; jurosMes: number; multa: number;
  descricaoServico: string; observacoesNfse: string; impostos: Impostos; cobrarContratos: boolean;
};
type Empresa = {
  empresaId: string; empresaNome: string; cnpj: string; ativo: boolean; ambiente: string;
  apiKey: string; temChave: boolean; webhookRegistrado: boolean; config: Config; contas: { id: string; nome: string }[];
};
type Teste = { saldo: number; conta: { nome: string | null; cpfCnpj: string | null } | null; fiscal: { configurado: boolean; inscricaoMunicipal?: string | null; simplesNacional?: boolean; cnae?: string | null; credencialPrefeitura?: boolean } };
type Servico = { id: string; descricao: string; iss: number | null };
type ServicoNfse = { id: string | null; codigo: string | null; nome: string; iss: number; padrao: boolean };

export default function IntegracaoAsaasPage() {
  const [lista, setLista] = useState<Empresa[]>([]);
  const [sel, setSel] = useState("");
  const [loading, setLoading] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [verChave, setVerChave] = useState(false);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [teste, setTeste] = useState<Teste | null>(null);
  const [testando, setTestando] = useState(false);
  const [registrando, setRegistrando] = useState(false);
  const [buscaServico, setBuscaServico] = useState("");
  const [servicos, setServicos] = useState<Servico[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [aba, setAba] = usePersistedState<"conexao" | "cobranca" | "nfse">("config:asaas:aba", "conexao");

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const j = await fetch("/api/configuracoes/integracoes/asaas").then((r) => r.json());
      const d: Empresa[] = j.data ?? [];
      setLista(d);
      // Começa pela AD Tech (primeira a usar), senão a primeira com Asaas ativo.
      setSel((s) => s || d.find((e) => e.empresaId === "emp_adtech")?.empresaId || d.find((e) => e.ativo)?.empresaId || d[0]?.empresaId || "");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const emp = lista.find((e) => e.empresaId === sel) ?? null;
  const setEmp = (patch: Partial<Empresa>) => setLista((l) => l.map((e) => (e.empresaId === sel ? { ...e, ...patch } : e)));
  const setCfg = (patch: Partial<Config>) => emp && setEmp({ config: { ...emp.config, ...patch } });
  const setImp = (patch: Partial<Impostos>) => emp && setCfg({ impostos: { ...emp.config.impostos, ...patch } });

  async function salvar() {
    if (!emp) return;
    setSalvando(true); setMsg(null);
    try {
      const r = await fetch("/api/configuracoes/integracoes/asaas", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empresaId: emp.empresaId, ambiente: emp.ambiente, ativo: emp.ativo, apiKey: emp.apiKey, config: emp.config }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ tipo: "erro", texto: j.error ?? "Erro ao salvar" }); return; }
      setEmp({ apiKey: j.data.temChave ? MASCARA : "", temChave: j.data.temChave });
      setVerChave(false);
      setMsg({ tipo: "ok", texto: "Configuração salva." });
    } finally { setSalvando(false); }
  }

  async function testar() {
    if (!emp) return;
    setTestando(true); setMsg(null); setTeste(null);
    try {
      const r = await fetch("/api/configuracoes/integracoes/asaas/testar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ empresaId: emp.empresaId }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setMsg({ tipo: "erro", texto: j.error ?? "Falha no teste" });
      else setTeste(j.data);
    } finally { setTestando(false); }
  }

  async function registrarWebhook() {
    if (!emp) return;
    setRegistrando(true); setMsg(null);
    try {
      const r = await fetch("/api/configuracoes/integracoes/asaas/webhook", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ empresaId: emp.empresaId }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ tipo: "erro", texto: j.error ?? "Falha ao registrar o webhook" }); return; }
      setEmp({ webhookRegistrado: true });
      setMsg({ tipo: "ok", texto: `Webhook registrado: ${j.data.url}` });
    } finally { setRegistrando(false); }
  }

  async function buscarServicos() {
    if (!emp) return;
    setBuscando(true); setMsg(null);
    try {
      const r = await fetch(`/api/configuracoes/integracoes/asaas/servicos?empresaId=${emp.empresaId}&q=${encodeURIComponent(buscaServico)}`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ tipo: "erro", texto: j.error ?? "Falha ao buscar serviços" }); setServicos(null); return; }
      setServicos(j.data);
    } finally { setBuscando(false); }
  }

  const num = (v: number) => (v ? String(v).replace(".", ",") : "");
  const lerNum = (s: string) => { const n = Number(normalizarDecimal(s)); return isFinite(n) ? n : 0; };
  const secao = "bg-card rounded-2xl border border-border p-5 space-y-4";
  const titulo = (icone: React.ReactNode, t: string, sub: string) => (
    <div className="flex items-center gap-3">
      <div className="w-9 h-9 rounded-xl bg-info/10 border border-info/20 flex items-center justify-center">{icone}</div>
      <div><p className="font-semibold text-foreground text-sm">{t}</p><p className="text-xs text-muted-foreground">{sub}</p></div>
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Asaas — cobranças e NFS-e"
        breadcrumbs={[{ label: "Configurações" }, { label: "Integrações", href: "/configuracoes/integracoes" }, { label: "Asaas" }]}
        subtitle="Cobrança automática dos contratos (PIX, boleto ou cartão à escolha do cliente), NFS-e e e-mail ao cliente"
      />
      <div className="px-8 pb-10 max-w-3xl space-y-5">
        {loading ? (
          <div className="text-muted-foreground flex items-center gap-2 text-sm pt-2"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</div>
        ) : !emp ? (
          <p className="text-sm text-muted-foreground">Nenhuma empresa ativa.</p>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground uppercase tracking-wide">Empresa</Label>
              <ComboboxWithCreate
                value={sel}
                onChange={(v) => { setSel(v); setMsg(null); setTeste(null); setServicos(null); setVerChave(false); }}
                allowNone={false}
                triggerClassName="h-10 rounded-lg"
                options={lista.map((e) => ({ value: e.empresaId, label: `${e.empresaNome}${e.ativo ? " — ativo" : ""}` }))}
              />
            </div>

            <div className="flex items-center gap-1 border-b border-border">
              {([["conexao", "Conexão"], ["cobranca", "Cobrança"], ["nfse", "Nota fiscal (NFS-e)"]] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setAba(k)}
                  className={cn("-mb-px border-b-2 px-3 py-2 text-sm transition-colors", aba === k ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
                  {l}
                  {k === "nfse" && emp.config.emitirNfse && emp.config.servicos.length === 0 && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-warning align-middle" />}
                  {k === "conexao" && !emp.temChave && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-warning align-middle" />}
                </button>
              ))}
            </div>

            {/* Conexão */}
            {aba === "conexao" && (<>
            <div className={secao}>
              {titulo(<PlugZap className="w-4 h-4 text-info" />, "Conexão", `Conta Asaas de ${emp.empresaNome} (${emp.cnpj})`)}
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Ambiente</Label>
                  <SelectMenu value={emp.ambiente} onChange={(v) => setEmp({ ambiente: v })} triggerClassName="h-10"
                    options={[{ value: "PRODUCAO", label: "Produção" }, { value: "SANDBOX", label: "Sandbox (teste)" }]} />
                </div>
                <div className="col-span-2 space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Chave de API</Label>
                  <div className="relative">
                    <Input
                      type={verChave ? "text" : "password"}
                      value={emp.apiKey}
                      onChange={(e) => setEmp({ apiKey: e.target.value })}
                      onFocus={() => { if (emp.apiKey === MASCARA) { setEmp({ apiKey: "" }); setVerChave(true); } }}
                      onBlur={() => { if (!emp.apiKey && emp.temChave) setEmp({ apiKey: MASCARA }); }}
                      placeholder={emp.temChave ? "Chave salva — cole outra para trocar" : "Cole a chave ($aact_…) gerada na Asaas"}
                      className="pr-10 font-mono text-xs"
                      autoComplete="off"
                    />
                    <button type="button" onClick={() => setVerChave((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground">
                      {verChave ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">Asaas → Integrações → Chaves de API. Fica cifrada no servidor e nunca é exibida depois de salva.</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={testar} disabled={!emp.temChave || testando} className="gap-1.5">
                  {testando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlugZap className="w-3.5 h-3.5" />} Testar conexão
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={registrarWebhook} disabled={!emp.temChave || registrando} className="gap-1.5"
                  title="Cadastra na Asaas o endereço deste ERP para receber pagamentos e notas">
                  {registrando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Webhook className="w-3.5 h-3.5" />}
                  {emp.webhookRegistrado ? "Registrar webhook de novo" : "Registrar webhook"}
                </Button>
                <span className={cn("text-xs", emp.webhookRegistrado ? "text-success" : "text-warning")}>
                  {emp.webhookRegistrado ? "Webhook registrado — pagamentos baixam sozinhos" : "Sem webhook: pagamentos não baixam sozinhos"}
                </span>
              </div>
              {teste && (
                <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs space-y-0.5">
                  <p className="text-success flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5" /> Conectado{teste.conta?.nome ? ` — ${teste.conta.nome}${teste.conta.cpfCnpj ? ` (${teste.conta.cpfCnpj})` : ""}` : ""} · saldo {teste.saldo.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p>
                  {teste.fiscal.configurado ? (
                    <p className={teste.fiscal.credencialPrefeitura ? "text-muted-foreground" : "text-warning"}>
                      NFS-e: inscrição municipal {teste.fiscal.inscricaoMunicipal || "—"}{teste.fiscal.cnae ? ` · CNAE ${teste.fiscal.cnae}` : ""}{teste.fiscal.simplesNacional ? " · Simples Nacional" : ""}
                      {teste.fiscal.credencialPrefeitura ? "" : " · falta enviar o certificado/senha da prefeitura no painel da Asaas"}
                    </p>
                  ) : (
                    <p className="text-warning">NFS-e ainda não configurada na Asaas (Notas Fiscais → Configurações) — a cobrança funciona, a nota não.</p>
                  )}
                </div>
              )}
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input type="checkbox" checked={emp.ativo} onChange={(e) => setEmp({ ativo: e.target.checked })} className="w-4 h-4 accent-emerald-600" />
              <span className="text-sm text-foreground font-medium">Integração ativa para {emp.empresaNome}
                <span className="block text-[11px] text-muted-foreground font-normal">Ativa: o ERP gera e envia cobranças e baixa os pagamentos. Desligada: nada sai.</span></span>
            </label>

            </>)}

            {/* Cobrança */}
            {aba === "cobranca" && (<>
            <div className="rounded-xl border border-info/30 bg-info/10 px-4 py-3 text-xs text-foreground leading-relaxed space-y-1">
              <p><strong>Como funciona:</strong> todo dia o ERP olha os <strong>contratos de receita vigentes</strong> da empresa, gera a parcela no Contas a Receber no dia de emissão da assinatura (ou {emp.config.diasAntecedencia} dias antes do vencimento, se ela não tiver dia) e manda a cobrança para a Asaas, com a NFS-e emitida junto. A Asaas envia a fatura (PIX, boleto ou cartão) e a nota para o e-mail do cliente.</p>
              <p>Quando o cliente paga, a Asaas avisa o ERP e o título é <strong>baixado sozinho</strong> na conta escolhida abaixo, pelo valor líquido, com a tarifa da Asaas como taxa.</p>
            </div>

            <div className={secao}>
              {titulo(<Landmark className="w-4 h-4 text-info" />, "Cobrança", "Onde o dinheiro cai no ERP e quando a cobrança sai")}
              <div className="grid grid-cols-3 gap-4">
                <div className="col-span-2 space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Conta bancária que representa o saldo na Asaas</Label>
                  <ComboboxWithCreate
                    value={emp.config.contaBancariaId ?? ""}
                    onChange={(v) => setCfg({ contaBancariaId: v || null })}
                    allowNone noneLabel="Escolha a conta"
                    triggerClassName="h-10 rounded-lg"
                    options={emp.contas.map((c) => ({ value: c.id, label: c.nome }))}
                  />
                  {emp.contas.length === 0 && (
                    <p className="text-[11px] text-warning">{emp.empresaNome} não tem conta bancária. Crie uma conta &quot;Asaas&quot; em Financeiro → Bancos e Contas (com a empresa ativa) e volte aqui.</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Gerar cobrança antes do vencimento</Label>
                  <div className="flex items-center gap-2">
                    <Input value={String(emp.config.diasAntecedencia)} onChange={(e) => setCfg({ diasAntecedencia: Math.max(0, Math.round(lerNum(e.target.value))) })} className="w-20 text-right" inputMode="numeric" />
                    <span className="text-xs text-muted-foreground">dias</span>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Juros por atraso (% ao mês)</Label>
                  <Input defaultValue={num(emp.config.jurosMes)} key={`${sel}-juros`} onBlur={(e) => setCfg({ jurosMes: lerNum(e.target.value) })} className="w-24 text-right" inputMode="decimal" placeholder="0" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Multa por atraso (%)</Label>
                  <Input defaultValue={num(emp.config.multa)} key={`${sel}-multa`} onBlur={(e) => setCfg({ multa: lerNum(e.target.value) })} className="w-24 text-right" inputMode="decimal" placeholder="0" />
                </div>
                <p className="text-[11px] text-muted-foreground self-end">Padrão das cobranças automáticas; a cobrança avulsa pode mudar.</p>
              </div>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input type="checkbox" checked={emp.config.cobrarContratos} onChange={(e) => setCfg({ cobrarContratos: e.target.checked })} className="w-4 h-4 accent-emerald-600" />
                <span className="text-sm text-foreground">Cobrar os contratos de receita automaticamente
                  <span className="block text-[11px] text-muted-foreground">Desligado, só sai cobrança pelo botão &quot;Enviar cobrança&quot; no título.</span></span>
              </label>
            </div>

            </>)}

            {/* NFS-e */}
            {aba === "nfse" && (
            <div className={secao}>
              {titulo(<Search className="w-4 h-4 text-info" />, "Nota fiscal de serviço (NFS-e)", "Emitida junto com a cobrança e enviada ao cliente pela Asaas")}
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input type="checkbox" checked={emp.config.emitirNfse} onChange={(e) => setCfg({ emitirNfse: e.target.checked })} className="w-4 h-4 accent-emerald-600" />
                <span className="text-sm text-foreground">Emitir NFS-e junto com cada cobrança</span>
              </label>
              {emp.config.emitirNfse && (
                <>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Serviços da nota</Label>
                    <p className="text-[11px] text-muted-foreground">Os mesmos de Asaas → Notas Fiscais → Configurações → Serviços. Cada assinatura ou cobrança escolhe o seu; sem escolha vale o padrão.</p>
                    {emp.config.servicos.length > 0 && (
                      <div className="rounded-lg border border-border divide-y divide-border">
                        {emp.config.servicos.map((sv, idx) => (
                          <div key={`${sv.id ?? sv.codigo}-${idx}`} className="flex items-center gap-2 px-3 py-2 text-sm">
                            <button type="button" title={sv.padrao ? "Serviço padrão" : "Tornar padrão"}
                              onClick={() => setCfg({ servicos: emp.config.servicos.map((x, k) => ({ ...x, padrao: k === idx })) })}
                              className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium", sv.padrao ? "border-success/40 bg-success/15 text-success" : "border-border text-muted-foreground hover:bg-muted")}>
                              {sv.padrao ? "padrão" : "tornar padrão"}
                            </button>
                            <span className="flex-1 min-w-0 truncate" title={sv.nome}>{sv.nome || sv.codigo}</span>
                            <span className="text-[10px] uppercase text-muted-foreground">ISS %</span>
                            <Input className="h-7 w-16 text-right text-xs" inputMode="decimal" defaultValue={num(sv.iss)} key={`${sel}-iss-${idx}-${sv.id ?? sv.codigo}`}
                              onBlur={(e) => setCfg({ servicos: emp.config.servicos.map((x, k) => (k === idx ? { ...x, iss: lerNum(e.target.value) } : x)) })} />
                            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground"
                              onClick={() => { const rest = emp.config.servicos.filter((_, k) => k !== idx); setCfg({ servicos: rest.map((x, k) => ({ ...x, padrao: rest.some((y) => y.padrao) ? x.padrao : k === 0 })) }); }}>Remover</Button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <Input value={buscaServico} onChange={(e) => setBuscaServico(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); buscarServicos(); } }}
                        placeholder="Adicionar: buscar na lista da prefeitura (ex.: suporte, licenciamento, 01.07)" />
                      <Button type="button" variant="outline" onClick={buscarServicos} disabled={!emp.temChave || buscando} className="gap-1.5">
                        {buscando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Buscar
                      </Button>
                    </div>
                    {servicos && (
                      <div className="max-h-56 overflow-y-auto rounded-lg border border-border divide-y divide-border">
                        {servicos.length === 0 ? (
                          <p className="px-3 py-2 text-xs text-muted-foreground">Nada encontrado. Se a prefeitura emite pelo Portal Nacional, informe o código do serviço abaixo.</p>
                        ) : servicos.map((x) => (
                          <button key={x.id} type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-muted"
                            onClick={() => {
                              if (!emp.config.servicos.some((y) => y.id === x.id)) {
                                setCfg({ servicos: [...emp.config.servicos, { id: x.id, codigo: null, nome: x.descricao, iss: x.iss ?? 0, padrao: emp.config.servicos.length === 0 }] });
                              }
                              setServicos(null); setBuscaServico("");
                            }}>
                            {x.descricao}{x.iss != null ? <span className="text-xs text-muted-foreground"> · ISS da prefeitura {String(x.iss).replace(".", ",")}%</span> : null}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground shrink-0">ou adicionar pelo código:</span>
                      <Input className="h-8 w-40 text-xs" placeholder="ex.: 01.05" onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        const v = (e.target as HTMLInputElement).value.trim();
                        if (v && !emp.config.servicos.some((y) => y.codigo === v)) setCfg({ servicos: [...emp.config.servicos, { id: null, codigo: v, nome: v, iss: 0, padrao: emp.config.servicos.length === 0 }] });
                        (e.target as HTMLInputElement).value = "";
                      }} />
                    </div>
                    {emp.config.servicos.length === 0 && <p className="text-[11px] text-warning">Sem serviço a nota não sai — adicione pelo menos um.</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Descrição do serviço na nota</Label>
                    <Textarea rows={2} value={emp.config.descricaoServico} onChange={(e) => setCfg({ descricaoServico: e.target.value })} />
                    <p className="text-[11px] text-muted-foreground">Padrão para cobranças sem texto próprio (cada assinatura pode ter o seu). Use {"{titulo}"}, {"{competencia}"} (ex.: Novembro de 2026), {"{competencia_mm}"} (11/2026), {"{contrato}"} e {"{cliente}"}.</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Observações da nota (opcional)</Label>
                    <Textarea rows={2} value={emp.config.observacoesNfse} onChange={(e) => setCfg({ observacoesNfse: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Retenções federais (%) — o ISS fica em cada serviço</Label>
                    <div className="grid grid-cols-5 gap-2">
                      {(["pis", "cofins", "csll", "inss", "ir"] as const).map((k) => (
                        <div key={k} className="space-y-0.5">
                          <span className="text-[10px] uppercase text-muted-foreground">{k}</span>
                          <Input className="h-8 text-right text-xs" inputMode="decimal" defaultValue={num(emp.config.impostos[k])} key={`${sel}-${k}`}
                            onBlur={(e) => setImp({ [k]: lerNum(e.target.value) } as Partial<Impostos>)} />
                        </div>
                      ))}
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer pt-1">
                      <input type="checkbox" checked={emp.config.impostos.retainIss} onChange={(e) => setImp({ retainIss: e.target.checked })} className="w-4 h-4 accent-emerald-600" />
                      <span className="text-xs text-foreground">ISS retido pelo tomador</span>
                    </label>
                    <p className="text-[11px] text-muted-foreground">Confirme as alíquotas com o contador — no Simples Nacional normalmente só o ISS é informado.</p>
                  </div>
                </>
              )}
            </div>
            )}

            {msg && (
              <div className={cn("flex items-start gap-2 rounded-lg px-3 py-2 text-sm", msg.tipo === "ok" ? "bg-success/10 text-success" : "bg-danger/10 text-danger")}>
                {msg.tipo === "ok" ? <CheckCircle2 className="w-4 h-4 mt-0.5" /> : <AlertCircle className="w-4 h-4 mt-0.5" />} <span className="break-all">{msg.texto}</span>
              </div>
            )}
            <div className="flex justify-end">
              <Button onClick={salvar} disabled={salvando} className="gap-1.5">
                {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Salvar
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
