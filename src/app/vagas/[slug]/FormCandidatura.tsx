"use client";

// Formulário público de candidatura: dados mínimos, currículo opcional (PDF/foto)
// e aceite do termo LGPD. Campo "site" escondido é o honeypot anti-robô.
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CheckCircle2, Loader2, Paperclip } from "lucide-react";
import { MAX_MB_CURRICULO, RETENCAO_MESES } from "@/lib/rh-recrutamento-const";

export default function FormCandidatura({ slug, empresa }: { slug: string; empresa: string }) {
  const ref = useRef<HTMLFormElement>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!ref.current) return;
    setErro("");
    if (arquivo && arquivo.size > MAX_MB_CURRICULO * 1024 * 1024) { setErro(`O currículo pode ter até ${MAX_MB_CURRICULO} MB.`); return; }
    const fd = new FormData(ref.current);
    if (arquivo) fd.set("file", arquivo); else fd.delete("file");
    setEnviando(true);
    const r = await fetch(`/api/publico/vagas/${slug}`, { method: "POST", body: fd }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setEnviando(false);
    if (!r || !r.ok) { setErro(j.error || "Não foi possível enviar. Verifique a conexão e tente de novo."); return; }
    setOk(true);
  }

  if (ok) return (
    <div className="rounded-2xl border border-success/40 bg-success/10 p-6 text-center">
      <CheckCircle2 className="w-8 h-8 text-success mx-auto mb-2" />
      <p className="font-semibold">Candidatura enviada!</p>
      <p className="text-sm text-muted-foreground mt-1">Recebemos seus dados. Se o seu perfil seguir no processo, entraremos em contato pelo telefone informado.</p>
    </div>
  );

  return (
    <form ref={ref} onSubmit={enviar} className="space-y-3 rounded-2xl border border-border bg-card p-5">
      <div><Label>Nome completo *</Label><Input name="nome" required autoComplete="name" /></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><Label>Telefone / WhatsApp *</Label><Input name="telefone" required inputMode="tel" autoComplete="tel" placeholder="(00) 00000-0000" /></div>
        <div><Label>E-mail</Label><Input name="email" type="email" autoComplete="email" /></div>
        <div><Label>Cidade *</Label><Input name="cidade" required autoComplete="address-level2" /></div>
        <div><Label>Bairro</Label><Input name="bairro" /></div>
        <div><Label>CPF</Label><Input name="cpf" inputMode="numeric" placeholder="000.000.000-00" /></div>
        <div><Label>Pretensão salarial</Label><Input name="pretensao" inputMode="decimal" placeholder="R$" /></div>
      </div>
      <div><Label>Conte um pouco da sua experiência</Label><Textarea name="mensagem" rows={3} maxLength={2000} /></div>
      <div>
        <Label>Currículo (PDF ou foto, opcional)</Label>
        <label className="mt-1 flex items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2.5 text-sm text-muted-foreground cursor-pointer hover:border-primary/50">
          <Paperclip className="w-4 h-4" /> {arquivo ? arquivo.name : "Escolher arquivo"}
          <input type="file" className="hidden" accept=".pdf,image/*" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
        </label>
      </div>
      {/* honeypot */}
      <div aria-hidden className="absolute -left-[9999px] w-px h-px overflow-hidden"><label>Site<input name="site" tabIndex={-1} autoComplete="off" /></label></div>
      <label className="flex items-start gap-2 text-xs text-muted-foreground leading-relaxed">
        <input type="checkbox" name="consentimento" required className="mt-0.5" />
        <span>Autorizo a {empresa} e as empresas do grupo a usarem meus dados para processos seletivos, guardados por {RETENCAO_MESES} meses a partir do último contato. Posso pedir a exclusão a qualquer momento ao RH.</span>
      </label>
      {erro && <p className="text-sm text-danger">{erro}</p>}
      <Button type="submit" disabled={enviando} className="w-full">{enviando ? <><Loader2 className="w-4 h-4 animate-spin mr-1" /> Enviando…</> : "Enviar candidatura"}</Button>
    </form>
  );
}
