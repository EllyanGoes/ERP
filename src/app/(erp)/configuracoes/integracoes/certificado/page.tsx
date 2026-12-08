"use client";

// Certificado digital A1 (e-CNPJ) da empresa ativa — sela os PDFs assinados
// eletronicamente. O arquivo e a senha vão cifrados p/ o cofre do servidor e
// nunca voltam para a tela.
import { useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertTriangle, CheckCircle2, Loader2, ShieldCheck, Upload } from "lucide-react";

type Cert = { id: string; titular: string; documento: string | null; emissor: string | null; validoDe: string; validoAte: string; enviadoPor: string | null; createdAt: string };
const fmtCnpj = (v: string | null) => { const d = (v ?? "").replace(/\D/g, ""); return d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : (v ?? "—"); };
const fmt = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

export default function CertificadoPage() {
  const [cert, setCert] = useState<Cert | null>(null);
  const [empresa, setEmpresa] = useState<{ razaoSocial: string; cnpj: string } | null>(null);
  const [cofre, setCofre] = useState(true);
  const [carregando, setCarregando] = useState(true);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [senha, setSenha] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");

  const carregar = useCallback(() => {
    setCarregando(true);
    fetch("/api/configuracoes/certificado").then((r) => r.json()).then((j) => { setCert(j.data ?? null); setEmpresa(j.empresa ?? null); setCofre(j.cofre !== false); if (j.error) setErro(j.error); }).finally(() => setCarregando(false));
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  async function enviar() {
    if (!arquivo || !senha) { setErro("Escolha o arquivo e informe a senha."); return; }
    setSalvando(true); setErro(""); setAviso("");
    const fd = new FormData(); fd.set("arquivo", arquivo); fd.set("senha", senha);
    const r = await fetch("/api/configuracoes/certificado", { method: "POST", body: fd });
    const j = await r.json().catch(() => ({}));
    setSalvando(false); setSenha("");
    if (!r.ok) { setErro(j.error || "Erro ao enviar"); return; }
    setArquivo(null); setAviso(j.aviso ?? ""); carregar();
  }

  const dias = cert ? Math.ceil((new Date(cert.validoAte).getTime() - Date.now()) / 86_400_000) : 0;
  return (
    <div>
      <PageHeader title="Certificado digital A1" breadcrumbs={[{ label: "Configurações" }, { label: "Integrações", href: "/configuracoes/integracoes" }, { label: "Certificado A1" }]}
        subtitle={empresa ? `${empresa.razaoSocial} · CNPJ ${fmtCnpj(empresa.cnpj)}` : undefined} />
      <div className="px-8 pb-8 max-w-2xl space-y-4">
        <p className="text-sm text-muted-foreground">Com o certificado, todo termo assinado na tela sai com o selo digital ICP-Brasil da empresa: qualquer alteração no PDF invalida o selo, conferível no leitor de PDF ou em validar.iti.gov.br. O arquivo e a senha ficam cifrados no servidor e não aparecem mais em lugar nenhum.</p>
        {!cofre && <p className="flex items-center gap-2 text-sm text-danger"><AlertTriangle className="w-4 h-4" /> O cofre de senhas não está configurado no servidor — o certificado não pode ser gravado.</p>}
        {carregando ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</p> : cert ? (
          <div className="rounded-xl border border-border bg-card p-4 space-y-1 text-sm">
            <p className="flex items-center gap-2 font-medium text-foreground"><ShieldCheck className="w-4 h-4 text-success" /> {cert.titular}</p>
            <p className="text-muted-foreground">CNPJ {fmtCnpj(cert.documento)} · emitido por {cert.emissor ?? "—"}</p>
            <p className={dias <= 30 ? "text-warning" : "text-muted-foreground"}>Válido de {fmt(cert.validoDe)} até <b>{fmt(cert.validoAte)}</b> ({dias} dias){dias <= 30 ? " — renove e envie o novo." : ""}</p>
            <p className="text-xs text-muted-foreground">Enviado por {cert.enviadoPor ?? "—"} em {fmt(cert.createdAt)}</p>
          </div>
        ) : <p className="text-sm text-warning">Nenhum certificado enviado para esta empresa — os termos assinados saem sem selo ICP-Brasil.</p>}

        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <p className="text-sm font-medium text-foreground">{cert ? "Substituir certificado" : "Enviar certificado"}</p>
          <div className="space-y-1.5"><Label>Arquivo .pfx / .p12</Label>
            <Input type="file" accept=".pfx,.p12,application/x-pkcs12" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} /></div>
          <div className="space-y-1.5"><Label>Senha do certificado</Label>
            <Input type="password" autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} /></div>
          {erro && <p className="text-sm text-danger">{erro}</p>}
          {aviso && <p className="flex items-center gap-2 text-sm text-warning"><AlertTriangle className="w-4 h-4" /> {aviso}</p>}
          <Button onClick={enviar} disabled={salvando || !cofre || !arquivo || !senha} className="gap-1.5">{salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Enviar</Button>
          {!salvando && !erro && cert && !arquivo && <p className="flex items-center gap-1.5 text-xs text-success"><CheckCircle2 className="w-3.5 h-3.5" /> Certificado ativo.</p>}
        </div>
      </div>
    </div>
  );
}
