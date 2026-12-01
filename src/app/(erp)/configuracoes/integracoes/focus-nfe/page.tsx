"use client";

// Integração fiscal (só administradores): credenciais GLOBAIS da conta Focus
// (token principal + secret do webhook, na tabela Configuracao) e, por empresa
// do grupo, o cadastro AUTOMÁTICO na Focus (dados do ERP + certificado A1 +
// recursos + série/numeração, que devolve os tokens de emissão), além das
// credenciais da Nuvem Fiscal (teste em paralelo). O módulo Fiscal só usa —
// quem tem acesso a ele não vê nem troca tokens.

import { useState, useEffect, useCallback } from "react";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  Loader2, Save, Receipt, ExternalLink, ShieldCheck, ShieldAlert,
  CheckCircle2, XCircle, RefreshCcw, Settings2, Upload, PlugZap,
} from "lucide-react";

type EmpresaStatus = {
  id: string; razaoSocial: string; cnpj: string; configurada: boolean; ambiente: string | null;
  temTokenHomologacao: boolean; temTokenProducao: boolean; sincronizada: boolean;
  certificadoStatus: string | null; certificadoValidade: string | null;
};

function Check({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs", ok ? "text-emerald-600" : "text-muted-foreground")}>
      {ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
      {label}
    </span>
  );
}

export default function FocusNfeIntegracaoPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [masterToken, setMasterToken] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [empresas, setEmpresas] = useState<EmpresaStatus[]>([]);
  const [aberta, setAberta] = useState<EmpresaStatus | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, status] = await Promise.all([
        fetch("/api/configuracoes/integracoes").then((r) => r.json()),
        fetch("/api/configuracoes/integracoes/focus-nfe").then((r) => r.json()),
      ]);
      setMasterToken(cfg.fiscal_master_token ?? "");
      setWebhookSecret(cfg.fiscal_webhook_secret ?? "");
      setEmpresas(Array.isArray(status.empresas) ? status.empresas : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function salvar() {
    setSaving(true); setMsg(null);
    try {
      const res = await fetch("/api/configuracoes/integracoes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fiscal_master_token: masterToken.trim() || null, fiscal_webhook_secret: webhookSecret.trim() || null }),
      });
      const json = await res.json();
      if (!res.ok) { setMsg({ tipo: "erro", texto: json.error || "Erro ao salvar" }); return; }
      setMsg({ tipo: "ok", texto: "Credenciais salvas" });
      await load();
    } catch {
      setMsg({ tipo: "erro", texto: "Erro de conexão" });
    } finally {
      setSaving(false);
    }
  }

  function gerarSecret() {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    setWebhookSecret(Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""));
  }

  return (
    <div>
      <PageHeader
        title="Focus NFe"
        breadcrumbs={[{ label: "Configurações" }, { label: "Integrações" }, { label: "Focus NFe" }]}
        subtitle="Emissão e consulta de documentos fiscais — credenciais (só administradores)"
        action={
          <Button onClick={salvar} disabled={saving || loading}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Save className="w-4 h-4 mr-1" />}
            Salvar
          </Button>
        }
      />

      <div className="px-8 pb-8 max-w-3xl space-y-4">
        {msg && (
          <p className={cn("text-sm rounded-lg px-3 py-2 border", msg.tipo === "ok"
            ? "text-emerald-700 bg-emerald-500/10 border-emerald-500/30"
            : "text-danger bg-danger/10 border-danger/30")}>
            {msg.texto}
          </p>
        )}

        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <>
            <div className="border border-border rounded-xl p-5 bg-card space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-violet-50 dark:bg-violet-500/15 border border-violet-100 flex items-center justify-center">
                  <Receipt className="w-5 h-5 text-violet-600 dark:text-violet-400" />
                </div>
                <div>
                  <h3 className="font-semibold text-sm">Credenciais da conta</h3>
                  <p className="text-xs text-muted-foreground">
                    Uma conta Focus NFe atende todos os CNPJs do grupo —{" "}
                    <a href="https://app.focusnfe.com.br" target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-0.5">
                      painel da Focus <ExternalLink className="w-3 h-3" />
                    </a>
                  </p>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Token principal (master) de produção</Label>
                <Input value={masterToken} onChange={(e) => setMasterToken(e.target.value)} placeholder="não configurado" autoComplete="off" />
                <p className="text-xs text-muted-foreground">Secret — exibido mascarado. Cadastra e atualiza as empresas na Focus e devolve os tokens de emissão de cada CNPJ.</p>
              </div>
              <div className="space-y-1.5">
                <Label>Secret do webhook</Label>
                <div className="flex gap-2">
                  <Input value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} placeholder="não configurado" autoComplete="off" />
                  <Button type="button" variant="outline" size="sm" className="shrink-0 h-9" onClick={gerarSecret}>
                    <RefreshCcw className="w-3.5 h-3.5 mr-1" /> Gerar
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">Protege o retorno automático das notas emitidas (<code>/api/webhooks/fiscal/focus-nfe</code>).</p>
              </div>
            </div>

            <div className="border border-border rounded-xl bg-card overflow-hidden">
              <div className="px-5 py-4 border-b border-border">
                <h3 className="font-semibold text-sm">Empresas do grupo</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Clique em Configurar para cadastrar a empresa na Focus a partir do cadastro do ERP (com o certificado A1),
                  ligar os recursos (emissão, notas recebidas) e gerenciar tokens e ambiente.
                </p>
              </div>
              <div className="divide-y divide-border">
                {empresas.map((e) => (
                  <div key={e.id} className="px-5 py-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{e.razaoSocial}</p>
                        <p className="text-xs text-muted-foreground">CNPJ {e.cnpj}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {e.configurada && (
                          <span className={cn("text-[10px] font-medium px-2 py-0.5 rounded-full border",
                            e.ambiente === "PRODUCAO" ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30" : "bg-amber-500/10 text-amber-600 border-amber-500/30")}>
                            {e.ambiente === "PRODUCAO" ? "Produção" : "Homologação"}
                          </span>
                        )}
                        <Button size="sm" variant="outline" onClick={() => setAberta(e)}><Settings2 className="w-3.5 h-3.5 mr-1" /> Configurar</Button>
                      </div>
                    </div>
                    {e.configurada && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
                        <Check ok={e.sincronizada} label="cadastrada na Focus" />
                        <Check ok={e.temTokenHomologacao} label="token homologação" />
                        <Check ok={e.temTokenProducao} label="token produção" />
                        <span className={cn("inline-flex items-center gap-1 text-xs",
                          e.certificadoStatus === "OK" ? "text-emerald-600" : e.certificadoStatus ? "text-amber-600" : "text-muted-foreground")}>
                          {e.certificadoStatus === "OK" ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                          certificado {e.certificadoStatus?.toLowerCase() ?? "não informado"}
                          {e.certificadoValidade && ` (até ${new Date(e.certificadoValidade).toLocaleDateString("pt-BR")})`}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
      <EmpresaDialog empresa={aberta} onFechar={() => { setAberta(null); load(); }} />
    </div>
  );
}

type Detalhe = {
  empresa: { razaoSocial: string; cnpj: string; ie: string | null; cidade: string | null; estado: string | null };
  cadastroIncompleto: string[]; masterConfigurado: boolean; erroFocus: string | null;
  focus: null | {
    id: number; nome: string; certificadoValidoAte: string | null; certificadoCnpj: string | null; recursos: Record<string, boolean>;
    serieNfeProducao: string | null; proximoNumeroNfeProducao: string | null; serieNfeHomologacao: string | null; proximoNumeroNfeHomologacao: string | null;
  };
  credenciais: null | {
    provedor: string; ambiente: string; tokenHomologacao: string | null; tokenProducao: string | null;
    nuvemClientId: string | null; nuvemClientSecret: string | null;
  };
};

const RECURSOS: { k: string; label: string; dica: string }[] = [
  { k: "habilita_nfe", label: "Emitir NF-e (modelo 55)", dica: "Notas de venda/remessa" },
  { k: "habilita_manifestacao", label: "Notas recebidas (NF-e)", dica: "Consulta na SEFAZ + manifestação" },
  { k: "habilita_manifestacao_cte", label: "CT-e recebidos", dica: "Conhecimentos de transporte contra o CNPJ (tela Fiscal → CT-e)" },
  { k: "habilita_nfce", label: "Emitir NFC-e (cupom)", dica: "Venda ao consumidor (precisa do CSC)" },
  { k: "habilita_nfse", label: "Emitir NFS-e", dica: "Nota de serviço da prefeitura" },
];

function EmpresaDialog({ empresa, onFechar }: { empresa: EmpresaStatus | null; onFechar: () => void }) {
  const [d, setD] = useState<Detalhe | null>(null);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [recursos, setRecursos] = useState<Record<string, boolean>>({});
  const [cert, setCert] = useState<{ nome: string; base64: string } | null>(null);
  const [senha, setSenha] = useState("");
  const [num, setNum] = useState({ serie_producao: "", proximo_numero_producao: "", serie_homologacao: "", proximo_numero_homologacao: "" });
  const [cred, setCred] = useState({ provedor: "FOCUS_NFE", ambiente: "HOMOLOGACAO", tokenHomologacao: "", tokenProducao: "", nuvemClientId: "", nuvemClientSecret: "" });

  const carregar = useCallback(async (id: string) => {
    setD(null); setErro("");
    const r = await fetch(`/api/configuracoes/integracoes/focus-nfe/${id}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error ?? "Falha ao carregar."); return; }
    setD(j);
    setRecursos(j.focus?.recursos ?? { habilita_nfe: true, habilita_manifestacao: true });
    setNum({
      serie_producao: j.focus?.serieNfeProducao ?? "", proximo_numero_producao: j.focus?.proximoNumeroNfeProducao ?? "",
      serie_homologacao: j.focus?.serieNfeHomologacao ?? "", proximo_numero_homologacao: j.focus?.proximoNumeroNfeHomologacao ?? "",
    });
    const c = j.credenciais;
    setCred({ provedor: c?.provedor ?? "FOCUS_NFE", ambiente: c?.ambiente ?? "HOMOLOGACAO", tokenHomologacao: c?.tokenHomologacao ?? "", tokenProducao: c?.tokenProducao ?? "", nuvemClientId: c?.nuvemClientId ?? "", nuvemClientSecret: c?.nuvemClientSecret ?? "" });
  }, []);
  useEffect(() => { if (empresa) { setOk(""); setCert(null); setSenha(""); carregar(empresa.id); } }, [empresa, carregar]);

  async function lerCert(f: File | undefined) {
    if (!f) return;
    const buf = new Uint8Array(await f.arrayBuffer());
    let bin = ""; for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
    setCert({ nome: f.name, base64: btoa(bin) });
  }

  async function enviarFocus() {
    if (!empresa) return;
    setBusy("focus"); setErro(""); setOk("");
    const r = await fetch(`/api/configuracoes/integracoes/focus-nfe/${empresa.id}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ habilita: recursos, ...(cert ? { certificadoBase64: cert.base64, senhaCertificado: senha } : {}), ...num }),
    });
    const j = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) { setErro(j.error ?? "Falha ao enviar para a Focus."); return; }
    setOk(j.criada ? "Empresa cadastrada na Focus — tokens de emissão gravados no ERP." : "Cadastro atualizado na Focus — tokens e certificado sincronizados.");
    setCert(null); setSenha("");
    carregar(empresa.id);
  }

  async function salvarCred() {
    if (!empresa) return;
    setBusy("cred"); setErro(""); setOk("");
    const r = await fetch(`/api/configuracoes/integracoes/focus-nfe/${empresa.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cred) });
    const j = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) { setErro(j.error ?? "Falha ao salvar."); return; }
    setOk("Credenciais salvas.");
    carregar(empresa.id);
  }

  async function testar(provedor: string) {
    if (!empresa) return;
    setBusy(provedor); setErro(""); setOk("");
    const r = await fetch(`/api/configuracoes/integracoes/focus-nfe/${empresa.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "testar", provedor }) });
    const j = await r.json().catch(() => ({}));
    setBusy(null);
    if (j.ok) setOk(j.detalhe); else setErro(j.detalhe ?? j.error ?? "Falha no teste.");
  }

  const f = d?.focus;
  return (
    <Dialog open={!!empresa} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{empresa?.razaoSocial} — integração fiscal</DialogTitle></DialogHeader>
        {!d && !erro && <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
        {erro && <p className="text-sm text-danger bg-danger/10 rounded-lg px-3 py-2">{erro}</p>}
        {ok && <p className="text-sm text-emerald-700 bg-emerald-500/10 rounded-lg px-3 py-2">{ok}</p>}
        {d && (
          <div className="space-y-4">
            <section className="rounded-lg border border-border p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold">1. Cadastro na Focus NFe</h4>
                {f ? <span className="text-xs text-emerald-600">Cadastrada (id {f.id})</span> : <span className="text-xs text-muted-foreground">Ainda não cadastrada</span>}
              </div>
              {!d.masterConfigurado && <p className="text-xs text-warning">Salve o token principal da conta antes (no topo da página).</p>}
              {d.erroFocus && <p className="text-xs text-danger">{d.erroFocus}</p>}
              {d.cadastroIncompleto.length > 0 && <p className="text-xs text-warning">Endereço incompleto no cadastro da empresa (Admin → Empresas do Grupo): {d.cadastroIncompleto.join(", ")}.</p>}
              <p className="text-xs text-muted-foreground">
                Os dados (razão social, IE, endereço, regime) saem do cadastro da empresa no ERP.
                {f && <> Certificado: {f.certificadoValidoAte ? `válido até ${new Date(f.certificadoValidoAte).toLocaleDateString("pt-BR")}` : "não enviado"}{f.certificadoCnpj && f.certificadoCnpj !== d.empresa.cnpj.replace(/\D/g, "") ? " — ATENÇÃO: o certificado é de outro CNPJ" : ""}.</>}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Certificado A1 (.pfx) {f ? "— só para trocar" : ""}</Label>
                  <label className="flex items-center gap-2 h-9 px-3 rounded-md border border-input text-sm cursor-pointer hover:bg-muted/40">
                    <Upload className="w-3.5 h-3.5 text-muted-foreground" />
                    <span className="truncate">{cert?.nome ?? "Escolher arquivo…"}</span>
                    <input type="file" accept=".pfx,.p12" className="hidden" onChange={(e) => lerCert(e.target.files?.[0])} />
                  </label>
                </div>
                <div className="space-y-1.5">
                  <Label>Senha do certificado</Label>
                  <Input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} disabled={!cert} autoComplete="new-password" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Recursos ligados</Label>
                <p className="text-xs text-muted-foreground -mt-1">Ao ligar NF-e ou CT-e recebidos, o recebimento começa em 01/01/2025 (a Focus não deixa mudar essa data depois).</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {RECURSOS.map((r) => (
                    <label key={r.k} className="flex items-start gap-2 text-sm rounded-md border border-border px-3 py-2 cursor-pointer">
                      <input type="checkbox" className="rounded mt-0.5" checked={!!recursos[r.k]} onChange={(e) => setRecursos({ ...recursos, [r.k]: e.target.checked })} />
                      <span><span className="text-foreground">{r.label}</span><span className="block text-xs text-muted-foreground">{r.dica}</span></span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Numeração da NF-e</Label>
                <p className="text-xs text-muted-foreground -mt-1">Se a empresa já emite por outro sistema, continue a mesma série a partir do próximo número livre (ou use outra série) — número repetido é rejeitado pela SEFAZ.</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <Input value={num.serie_producao} onChange={(e) => setNum({ ...num, serie_producao: e.target.value })} placeholder="Série (produção)" />
                  <Input value={num.proximo_numero_producao} onChange={(e) => setNum({ ...num, proximo_numero_producao: e.target.value })} placeholder="Próximo nº (produção)" />
                  <Input value={num.serie_homologacao} onChange={(e) => setNum({ ...num, serie_homologacao: e.target.value })} placeholder="Série (homologação)" />
                  <Input value={num.proximo_numero_homologacao} onChange={(e) => setNum({ ...num, proximo_numero_homologacao: e.target.value })} placeholder="Próximo nº (homolog.)" />
                </div>
              </div>
              <div className="flex justify-end">
                <Button onClick={enviarFocus} disabled={!!busy || !d.masterConfigurado || (!f && !cert)}>
                  {busy === "focus" ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Upload className="w-4 h-4 mr-1" />}
                  {f ? "Atualizar na Focus" : "Cadastrar na Focus"}
                </Button>
              </div>
            </section>

            <section className="rounded-lg border border-border p-4 space-y-3">
              <h4 className="text-sm font-semibold">2. Uso no ERP</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5"><Label>Ambiente</Label>
                  <SelectMenu value={cred.ambiente} onChange={(v) => setCred({ ...cred, ambiente: v })} options={[{ value: "HOMOLOGACAO", label: "Homologação (testes, sem valor fiscal)" }, { value: "PRODUCAO", label: "Produção" }]} />
                </div>
                <div className="space-y-1.5"><Label>Provedor principal</Label>
                  <SelectMenu value={cred.provedor} onChange={(v) => setCred({ ...cred, provedor: v })} options={[{ value: "FOCUS_NFE", label: "Focus NFe" }, { value: "NUVEM_FISCAL", label: "Nuvem Fiscal" }]} />
                </div>
                <div className="space-y-1.5"><Label>Token Focus — homologação</Label><Input value={cred.tokenHomologacao} onChange={(e) => setCred({ ...cred, tokenHomologacao: e.target.value })} placeholder="preenchido pelo cadastro" /></div>
                <div className="space-y-1.5"><Label>Token Focus — produção</Label><Input value={cred.tokenProducao} onChange={(e) => setCred({ ...cred, tokenProducao: e.target.value })} placeholder="preenchido pelo cadastro" /></div>
                <div className="space-y-1.5"><Label>Nuvem Fiscal — Client ID</Label><Input value={cred.nuvemClientId} onChange={(e) => setCred({ ...cred, nuvemClientId: e.target.value })} placeholder="não configurado" /></div>
                <div className="space-y-1.5"><Label>Nuvem Fiscal — Client Secret</Label><Input value={cred.nuvemClientSecret} onChange={(e) => setCred({ ...cred, nuvemClientSecret: e.target.value })} placeholder="não configurado" /></div>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => testar("FOCUS_NFE")} disabled={!!busy}>{busy === "FOCUS_NFE" ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <PlugZap className="w-4 h-4 mr-1" />} Testar Focus</Button>
                <Button variant="outline" size="sm" onClick={() => testar("NUVEM_FISCAL")} disabled={!!busy}>{busy === "NUVEM_FISCAL" ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <PlugZap className="w-4 h-4 mr-1" />} Testar Nuvem</Button>
                <Button size="sm" onClick={salvarCred} disabled={!!busy}>{busy === "cred" ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Save className="w-4 h-4 mr-1" />} Salvar</Button>
              </div>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
