"use client";

// Configuração fiscal da EMPRESA ATIVA (EmpresaFiscal 1:1): regime/CRT,
// provedor, ambiente, tokens (mascarados), CSC, DF-e. Módulo Fiscal é a camada
// oficial ISOLADA do gerencial — nada aqui toca estoque/financeiro/contábil.

import { useState, useEffect, useCallback } from "react";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import SelectMenu from "@/components/shared/SelectMenu";
import { Loader2, Save, PlugZap, RefreshCw, ShieldCheck } from "lucide-react";

type Empresa = { id: string; razaoSocial: string; cnpj: string; ie: string | null; cidade: string | null; estado: string | null };
type Config = {
  crt: number;
  regimeApuracao: string | null;
  cnaePrincipal: string | null;
  codigoMunicipioIBGE: string | null;
  provedor: string;
  ambiente: string;
  tokenHomologacao: string | null;
  tokenProducao: string | null;
  provedorEmpresaRef: string | null;
  cscId: string | null;
  cscToken: string | null;
  certificadoValidade: string | null;
  certificadoStatus: string | null;
  ultimoNsu: string;
  manifestacaoAutomatica: boolean;
  emiteIbsCbs: boolean;
  nuvemClientId: string | null;
  nuvemClientSecret: string | null;
  ultimoNsuNuvem: string;
};

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export default function ConfiguracaoFiscalPage() {
  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [testando, setTestando] = useState<string | null>(null);
  const [sincronizando, setSincronizando] = useState(false);

  const [f, setF] = useState<Config>({
    crt: 3, regimeApuracao: null, cnaePrincipal: null, codigoMunicipioIBGE: null,
    provedor: "FOCUS_NFE", ambiente: "HOMOLOGACAO", tokenHomologacao: null, tokenProducao: null,
    provedorEmpresaRef: null, cscId: null, cscToken: null, certificadoValidade: null,
    certificadoStatus: null, ultimoNsu: "0", manifestacaoAutomatica: true, emiteIbsCbs: false,
    nuvemClientId: null, nuvemClientSecret: null, ultimoNsuNuvem: "0",
  });
  const set = (patch: Partial<Config>) => setF((prev) => ({ ...prev, ...patch }));

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/fiscal/config");
    const data = await res.json();
    setEmpresa(data.empresa ?? null);
    if (data.config) setF((prev) => ({ ...prev, ...data.config }));
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function salvar() {
    setSaving(true); setMsg(null);
    try {
      const res = await fetch("/api/fiscal/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(f),
      });
      const json = await res.json();
      if (!res.ok) { setMsg({ tipo: "erro", texto: json.error || "Erro ao salvar" }); return; }
      setF((prev) => ({ ...prev, ...json }));
      setMsg({ tipo: "ok", texto: "Configuração salva" });
    } catch {
      setMsg({ tipo: "erro", texto: "Erro de conexão" });
    } finally {
      setSaving(false);
    }
  }

  async function testar(provedor: string) {
    setTestando(provedor); setMsg(null);
    try {
      const res = await fetch("/api/fiscal/config/testar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provedor }) });
      const json = await res.json();
      setMsg(json.ok
        ? { tipo: "ok", texto: json.detalhe }
        : { tipo: "erro", texto: json.error || json.detalhe || "Falha no teste" });
    } catch {
      setMsg({ tipo: "erro", texto: "Erro de conexão" });
    } finally {
      setTestando(null);
    }
  }

  async function sincronizar() {
    setSincronizando(true); setMsg(null);
    try {
      const res = await fetch("/api/fiscal/config/sincronizar", { method: "POST" });
      const json = await res.json();
      if (!res.ok) { setMsg({ tipo: "erro", texto: json.error || "Falha ao sincronizar" }); return; }
      setMsg({ tipo: "ok", texto: `Empresa sincronizada no provedor (ref ${json.provedorEmpresaRef}). ${json.aviso ?? ""}` });
      await load();
    } catch {
      setMsg({ tipo: "erro", texto: "Erro de conexão" });
    } finally {
      setSincronizando(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Configuração Fiscal"
        breadcrumbs={[{ label: "Fiscal" }, { label: "Configuração" }]}
        action={
          <Button onClick={salvar} disabled={saving || loading}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Save className="w-4 h-4 mr-1" />}
            Salvar
          </Button>
        }
      />

      <div className="px-8 pb-8 max-w-3xl space-y-4">
        {msg && (
          <p className={`text-sm rounded-lg px-3 py-2 border ${msg.tipo === "ok" ? "text-emerald-700 bg-emerald-500/10 border-emerald-500/30" : "text-danger bg-danger/10 border-danger/30"}`}>
            {msg.texto}
          </p>
        )}

        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <>
            {empresa && (
              <div className="border border-border rounded-xl p-4 bg-muted/40 text-sm">
                <p className="font-medium text-foreground">{empresa.razaoSocial}</p>
                <p className="text-muted-foreground">CNPJ {empresa.cnpj}{empresa.ie ? ` · IE ${empresa.ie}` : ""}{empresa.cidade ? ` · ${empresa.cidade}/${empresa.estado}` : ""}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  A configuração fiscal vale para a empresa ativa. Troque de empresa no seletor para configurar as demais.
                </p>
              </div>
            )}

            <div className="border border-border rounded-xl p-5 bg-card space-y-4">
              <h3 className="font-semibold text-sm">Regime tributário</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="CRT (Código de Regime Tributário)">
                  <SelectMenu value={String(f.crt)} onChange={(v) => set({ crt: Number(v) })} options={[
                    { value: "1", label: "1 — Simples Nacional" }, { value: "2", label: "2 — Simples Nacional (excesso de sublimite)" },
                    { value: "3", label: "3 — Regime Normal" }, { value: "4", label: "4 — MEI" }]} />
                </Field>
                <Field label="Regime de apuração (informativo)">
                  <SelectMenu value={f.regimeApuracao ?? ""} onChange={(v) => set({ regimeApuracao: v || null })} options={[
                    { value: "", label: "—" }, { value: "LUCRO_REAL", label: "Lucro Real" },
                    { value: "LUCRO_PRESUMIDO", label: "Lucro Presumido" }, { value: "SIMPLES", label: "Simples Nacional" }]} />
                </Field>
                <Field label="CNAE principal">
                  <Input value={f.cnaePrincipal ?? ""} onChange={(e) => set({ cnaePrincipal: e.target.value || null })} placeholder="0000-0/00" />
                </Field>
                <Field label="Código IBGE do município (cMunFG)" hint="7 dígitos — obrigatório para emitir">
                  <Input value={f.codigoMunicipioIBGE ?? ""} onChange={(e) => set({ codigoMunicipioIBGE: e.target.value || null })} placeholder="4108304" />
                </Field>
              </div>
            </div>

            <div className="border border-border rounded-xl p-5 bg-card space-y-4">
              <h3 className="font-semibold text-sm">Provedores</h3>
              <p className="text-xs text-muted-foreground -mt-2">
                Período de teste: preencha a Focus NFe e a Nuvem Fiscal — as duas consultam as notas recebidas em paralelo e a tela
                Notas Recebidas mostra quem trouxe cada nota e quem chegou antes. Ciência/manifestação vão pelo provedor principal.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Provedor principal" hint="Usado para manifestar e (depois) emitir">
                  <SelectMenu value={f.provedor} onChange={(v) => set({ provedor: v })} options={[{ value: "FOCUS_NFE", label: "Focus NFe" }, { value: "NUVEM_FISCAL", label: "Nuvem Fiscal" }]} />
                </Field>
                <Field label="Ambiente" hint="Por empresa — vale para os dois provedores">
                  <SelectMenu value={f.ambiente} onChange={(v) => set({ ambiente: v })} options={[{ value: "HOMOLOGACAO", label: "Homologação (testes)" }, { value: "PRODUCAO", label: "Produção" }]} />
                </Field>
              </div>
            </div>

            <div className="border border-border rounded-xl p-5 bg-card space-y-4">
              <h3 className="font-semibold text-sm">Focus NFe</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Token de homologação" hint="Secret — exibido mascarado; digite para substituir">
                  <Input value={f.tokenHomologacao ?? ""} onChange={(e) => set({ tokenHomologacao: e.target.value })} placeholder="não configurado" />
                </Field>
                <Field label="Token de produção" hint="Secret — exibido mascarado; digite para substituir">
                  <Input value={f.tokenProducao ?? ""} onChange={(e) => set({ tokenProducao: e.target.value })} placeholder="não configurado" />
                </Field>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button variant="outline" size="sm" onClick={() => testar("FOCUS_NFE")} disabled={!!testando}>
                  {testando === "FOCUS_NFE" ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <PlugZap className="w-4 h-4 mr-1" />}
                  Testar conexão
                </Button>
                <Button variant="outline" size="sm" onClick={sincronizar} disabled={sincronizando}>
                  {sincronizando ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <RefreshCw className="w-4 h-4 mr-1" />}
                  Sincronizar empresa na Focus
                </Button>
                {f.provedorEmpresaRef && (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground self-center">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /> registrada na Focus (ref {f.provedorEmpresaRef})
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                O certificado A1 fica hospedado na Focus. Os tokens aparecem no painel da Focus, na empresa cadastrada. Cursor das notas recebidas: {f.ultimoNsu}
              </p>
            </div>

            <div className="border border-border rounded-xl p-5 bg-card space-y-4">
              <h3 className="font-semibold text-sm">Nuvem Fiscal</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Client ID">
                  <Input value={f.nuvemClientId ?? ""} onChange={(e) => set({ nuvemClientId: e.target.value || null })} placeholder="não configurado" />
                </Field>
                <Field label="Client Secret" hint="Secret — exibido mascarado; digite para substituir">
                  <Input value={f.nuvemClientSecret ?? ""} onChange={(e) => set({ nuvemClientSecret: e.target.value })} placeholder="não configurado" />
                </Field>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button variant="outline" size="sm" onClick={() => testar("NUVEM_FISCAL")} disabled={!!testando}>
                  {testando === "NUVEM_FISCAL" ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <PlugZap className="w-4 h-4 mr-1" />}
                  Testar conexão
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                As credenciais ficam no painel da Nuvem Fiscal (Conta → Credenciais da API). Cadastre a empresa e envie o certificado A1
                pelo painel deles. Homologação usa o sandbox da Nuvem. Salve antes de testar. Cursor das notas recebidas: {f.ultimoNsuNuvem}
              </p>
            </div>

            <div className="border border-border rounded-xl p-5 bg-card space-y-4">
              <h3 className="font-semibold text-sm">NFC-e e notas recebidas</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="CSC — ID (NFC-e)">
                  <Input value={f.cscId ?? ""} onChange={(e) => set({ cscId: e.target.value || null })} placeholder="000001" />
                </Field>
                <Field label="CSC — Token (NFC-e)" hint="Secret — exibido mascarado; digite para substituir">
                  <Input value={f.cscToken ?? ""} onChange={(e) => set({ cscToken: e.target.value })} placeholder="não configurado" />
                </Field>
              </div>
              <div className="flex items-center gap-2">
                <input id="f-manif" type="checkbox" className="rounded" checked={f.manifestacaoAutomatica}
                  onChange={(e) => set({ manifestacaoAutomatica: e.target.checked })} />
                <Label htmlFor="f-manif" className="cursor-pointer">
                  Ciência automática das notas destinadas (libera o XML completo na Distribuição DF-e)
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <input id="f-ibscbs" type="checkbox" className="rounded" checked={f.emiteIbsCbs}
                  onChange={(e) => set({ emiteIbsCbs: e.target.checked })} />
                <Label htmlFor="f-ibscbs" className="cursor-pointer">
                  Destacar IBS/CBS (reforma tributária, NT 2025.002 — obrigatório p/ regime normal a partir de ago/2026)
                </Label>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
