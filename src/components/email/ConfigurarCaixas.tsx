"use client";

// Configuração das caixas de e-mail (só ADMIN): servidor, senha (cifrada, nunca
// volta à tela), assinatura e quais usuários do ERP enxergam cada caixa.
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { Plus, CheckCircle2, XCircle, Loader2, Trash2 } from "lucide-react";

type Caixa = {
  id: string; nome: string; email: string; usuario: string; temSenha: boolean; imapHost: string; imapPorta: number;
  smtpHost: string; smtpPorta: number; assinatura: string | null; usuariosIds: string[]; ativo: boolean;
};
type Usuario = { id: string; nome: string; email: string };
type Form = Omit<Caixa, "id" | "temSenha"> & { id?: string; senha: string; temSenha?: boolean };
type Teste = { imap: { ok: boolean; erro?: string; mensagens?: number; naoLidas?: number }; smtp: { ok: boolean; erro?: string } };

const vazio = (): Form => ({ nome: "", email: "", usuario: "", senha: "", imapHost: "", imapPorta: 993, smtpHost: "", smtpPorta: 465, assinatura: "", usuariosIds: [], ativo: true });

export default function ConfigurarCaixas({ onClose }: { onClose: () => void }) {
  const [caixas, setCaixas] = useState<Caixa[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [teste, setTeste] = useState<Teste | null>(null);
  const [testando, setTestando] = useState(false);
  const [filtroUsu, setFiltroUsu] = useState("");
  const [cofre, setCofre] = useState(true);

  async function carregar(selecionar?: string) {
    const r = await fetch("/api/email/caixas").then((x) => x.json());
    setCaixas(r.data ?? []); setCofre(r.cofre !== false);
    const alvo = (r.data ?? []).find((c: Caixa) => c.id === (selecionar ?? form?.id));
    if (alvo) setForm({ ...alvo, senha: "", assinatura: alvo.assinatura ?? "" });
    else if (!form) setForm(r.data?.[0] ? { ...r.data[0], senha: "", assinatura: r.data[0].assinatura ?? "" } : vazio());
  }
  useEffect(() => {
    carregar();
    fetch("/api/usuarios").then((x) => x.json()).then((r) => setUsuarios(r.data ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  async function salvar() {
    if (!form) return;
    setSalvando(true); setErro(null); setTeste(null);
    const { id, temSenha, ...dados } = form;
    const body = { ...dados, senha: dados.senha || undefined };
    const r = await fetch(id ? `/api/email/caixas/${id}` : "/api/email/caixas", {
      method: id ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }).then((x) => x.json()).catch(() => ({ error: "Falha de rede" }));
    setSalvando(false);
    if (r.error) { setErro(r.error); return; }
    await carregar(r.data.id);
    if (form.senha || r.data.temSenha) testar(r.data.id);
  }

  async function testar(id = form?.id) {
    if (!id) return;
    setTestando(true); setTeste(null);
    const r = await fetch(`/api/email/caixas/${id}/testar`, { method: "POST" }).then((x) => x.json()).catch(() => null);
    setTestando(false); setTeste(r);
  }

  async function excluir() {
    if (!form?.id || !window.confirm(`Remover a caixa ${form.email} do ERP? Os e-mails continuam no servidor.`)) return;
    await fetch(`/api/email/caixas/${form.id}`, { method: "DELETE" });
    setForm(null); setTeste(null);
    const r = await fetch("/api/email/caixas").then((x) => x.json());
    setCaixas(r.data ?? []);
    setForm(r.data?.[0] ? { ...r.data[0], senha: "", assinatura: r.data[0].assinatura ?? "" } : vazio());
  }

  const usuFiltrados = usuarios.filter((u) => !filtroUsu || `${u.nome} ${u.email}`.toLowerCase().includes(filtroUsu.toLowerCase()));

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[min(60rem,calc(100vw-2rem))] sm:max-w-none">
        <DialogHeader><DialogTitle>Caixas de e-mail</DialogTitle></DialogHeader>
        <div className="flex gap-4">
          <div className="w-52 shrink-0 space-y-1">
            {caixas.map((c) => (
              <button key={c.id} onClick={() => { setForm({ ...c, senha: "", assinatura: c.assinatura ?? "" }); setTeste(null); setErro(null); }}
                className={cn("w-full rounded-md px-2 py-1.5 text-left text-sm", form?.id === c.id ? "bg-primary/10 text-primary" : "hover:bg-muted")}>
                <span className="block truncate font-medium">{c.nome}</span>
                <span className="block truncate text-xs text-muted-foreground">{c.email}</span>
                {!c.temSenha && <span className="text-[11px] text-warning">sem senha</span>}
                {!c.ativo && <span className="text-[11px] text-muted-foreground"> · inativa</span>}
              </button>
            ))}
            <Button variant="outline" size="sm" className="w-full" onClick={() => { setForm(vazio()); setTeste(null); setErro(null); }}><Plus className="mr-1 h-4 w-4" />Nova caixa</Button>
          </div>

          {form && (
            <div className="min-w-0 flex-1 space-y-3 text-sm">
              {!cofre && (
                <p className="rounded-md bg-warning/15 px-3 py-2 text-xs text-warning">
                  O cofre de senhas não está ativo no servidor (variável PROCESSOS_CRED_KEY). Sem ele a senha não é gravada — configure a variável na Vercel e faça um novo deploy.
                </p>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1"><span className="text-xs text-muted-foreground">Nome de exibição</span>
                  <Input value={form.nome} onChange={(e) => set("nome", e.target.value)} placeholder="Financeiro DyFlow" /></label>
                <label className="space-y-1"><span className="text-xs text-muted-foreground">E-mail</span>
                  <Input value={form.email} disabled={!!form.id} onChange={(e) => {
                    const v = e.target.value.trim(); const dom = v.split("@")[1];
                    setForm((f) => f && ({ ...f, email: v, usuario: f.usuario && f.usuario !== f.email ? f.usuario : v,
                      ...(dom ? { imapHost: f.imapHost || `mail.${dom}`, smtpHost: f.smtpHost || `mail.${dom}` } : {}) }));
                  }} placeholder="financeiro@dyflow.com.br" /></label>
                <label className="space-y-1"><span className="text-xs text-muted-foreground">Usuário (login)</span>
                  <Input value={form.usuario} onChange={(e) => set("usuario", e.target.value)} /></label>
                <label className="space-y-1"><span className="text-xs text-muted-foreground">Senha {form.temSenha && "(em branco = mantém a atual)"}</span>
                  <Input type="password" autoComplete="new-password" value={form.senha} onChange={(e) => set("senha", e.target.value)} placeholder={form.temSenha ? "••••••••" : "Senha da caixa"} /></label>
                <div className="flex gap-2">
                  <label className="flex-1 space-y-1"><span className="text-xs text-muted-foreground">Servidor IMAP (leitura)</span>
                    <Input value={form.imapHost} onChange={(e) => set("imapHost", e.target.value)} placeholder="mail.dyflow.com.br" /></label>
                  <label className="w-20 space-y-1"><span className="text-xs text-muted-foreground">Porta</span>
                    <Input type="number" value={form.imapPorta} onChange={(e) => set("imapPorta", Number(e.target.value))} /></label>
                </div>
                <div className="flex gap-2">
                  <label className="flex-1 space-y-1"><span className="text-xs text-muted-foreground">Servidor SMTP (envio)</span>
                    <Input value={form.smtpHost} onChange={(e) => set("smtpHost", e.target.value)} placeholder="mail.dyflow.com.br" /></label>
                  <label className="w-20 space-y-1"><span className="text-xs text-muted-foreground">Porta</span>
                    <Input type="number" value={form.smtpPorta} onChange={(e) => set("smtpPorta", Number(e.target.value))} /></label>
                </div>
              </div>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Assinatura (vai no fim das mensagens enviadas)</span>
                <Textarea rows={3} value={form.assinatura ?? ""} onChange={(e) => set("assinatura", e.target.value)} /></label>

              <div>
                <div className="mb-1 flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Quem pode ver esta caixa ({form.usuariosIds.length})</span>
                  <Input value={filtroUsu} onChange={(e) => setFiltroUsu(e.target.value)} placeholder="Filtrar usuários" className="ml-auto h-7 w-48 text-xs" />
                </div>
                <div className="grid max-h-40 grid-cols-2 gap-x-3 overflow-y-auto rounded-md border border-border p-2">
                  {usuFiltrados.map((u) => (
                    <label key={u.id} className="flex items-center gap-2 py-0.5 text-sm">
                      <input type="checkbox" checked={form.usuariosIds.includes(u.id)}
                        onChange={(e) => set("usuariosIds", e.target.checked ? [...form.usuariosIds, u.id] : form.usuariosIds.filter((x) => x !== u.id))} />
                      <span className="truncate">{u.nome}</span><span className="truncate text-xs text-muted-foreground">{u.email}</span>
                    </label>
                  ))}
                </div>
              </div>
              {form.id && (
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.ativo} onChange={(e) => set("ativo", e.target.checked)} />Caixa ativa</label>
              )}

              {(teste || testando) && (
                <div className="space-y-1 rounded-md border border-border p-2 text-xs">
                  {testando ? <span><Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" />Testando conexão…</span> : teste && <>
                    <div className="flex items-center gap-1.5">{teste.imap.ok ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <XCircle className="h-3.5 w-3.5 text-danger" />}
                      Leitura (IMAP): {teste.imap.ok ? `ok — ${teste.imap.mensagens} mensagens, ${teste.imap.naoLidas} não lidas na entrada` : teste.imap.erro}</div>
                    <div className="flex items-center gap-1.5">{teste.smtp.ok ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <XCircle className="h-3.5 w-3.5 text-danger" />}
                      Envio (SMTP): {teste.smtp.ok ? "ok" : teste.smtp.erro}</div>
                  </>}
                </div>
              )}
              {erro && <p className="rounded-md bg-danger/10 px-3 py-2 text-xs text-danger">{erro}</p>}

              <div className="flex items-center gap-2 pt-1">
                {form.id && <Button variant="ghost" size="sm" className="text-danger" onClick={excluir}><Trash2 className="mr-1 h-4 w-4" />Remover</Button>}
                <span className="flex-1" />
                {form.id && form.temSenha && <Button variant="outline" size="sm" onClick={() => testar()} disabled={testando}>Testar conexão</Button>}
                <Button size="sm" onClick={salvar} disabled={salvando || !form.nome || !form.email}>{salvando && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Salvar</Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
