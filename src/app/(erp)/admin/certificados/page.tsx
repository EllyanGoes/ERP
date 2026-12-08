"use client";

// Gerenciador de certificados digitais (A1) — SÓ ADMIN. Todos os certificados
// do grupo num lugar: validade, qual sela os documentos de cada empresa,
// download do .pfx e senha (reconfirmando a senha do ERP) e log de acessos.
import { useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { AlertTriangle, Copy, Download, Eye, History, KeyRound, Loader2, Plus, ShieldCheck, ShieldOff } from "lucide-react";

type Acesso = { id: string; usuarioNome: string; acao: string; ip: string | null; criadoEm: string };
type Cert = {
  id: string; empresaId: string; titular: string; documento: string | null; emissor: string | null; serial: string | null; validoDe: string; validoAte: string;
  ativo: boolean; descricao: string | null; enviadoPor: string | null; createdAt: string; acessos: Acesso[];
};
type Empresa = { id: string; razaoSocial: string; nomeFantasia: string | null; cnpj: string };

const fmtDoc = (v: string | null) => {
  const d = (v ?? "").replace(/\D/g, "");
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  return v ?? "—";
};
const fmt = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const fmtHora = (iso: string) => new Date(iso).toLocaleString("pt-BR");
const diasAte = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
const ACAO: Record<string, string> = { ENVIOU: "enviou", BAIXOU: "baixou o .pfx", VIU_SENHA: "viu a senha", SENHA_ERRADA: "errou a senha do ERP", ATIVOU: "passou a usar p/ selar", DESATIVOU: "deixou de usar p/ selar" };

function Validade({ ate }: { ate: string }) {
  const d = diasAte(ate);
  const cls = d < 0 ? "border-danger/30 bg-danger/5 text-danger" : d <= 30 ? "border-warning/30 bg-warning/10 text-warning" : "border-success/30 bg-success/5 text-success";
  return <span className={cn("inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] whitespace-nowrap", cls)}>{d < 0 ? `vencido há ${-d} dia(s)` : d === 0 ? "vence hoje" : `vence em ${d} dia(s)`}</span>;
}

export default function CertificadosPage() {
  const [certs, setCerts] = useState<Cert[]>([]);
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [cofre, setCofre] = useState(true);
  const [carregando, setCarregando] = useState(true);
  const [erroGeral, setErroGeral] = useState("");
  const [novo, setNovo] = useState(false);
  const [revelar, setRevelar] = useState<{ cert: Cert; o: "senha" | "arquivo" } | null>(null);
  const [historico, setHistorico] = useState<Cert | null>(null);

  const carregar = useCallback(() => {
    setCarregando(true);
    fetch("/api/admin/certificados").then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErroGeral(j.error || "Sem acesso."); return; }
      setCerts(j.data ?? []); setEmpresas(j.empresas ?? []); setCofre(j.cofre !== false);
    }).finally(() => setCarregando(false));
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  async function usarParaSelo(c: Cert, ativo: boolean) {
    const r = await fetch(`/api/admin/certificados/${c.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ativo }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErroGeral(j.error || "Erro"); return; }
    carregar();
  }

  const nomeEmp = (id: string) => { const e = empresas.find((x) => x.id === id); return e ? (e.nomeFantasia || e.razaoSocial) : id; };
  const vencendo = certs.filter((c) => c.ativo && diasAte(c.validoAte) <= 30);

  return (
    <div>
      <PageHeader title="Certificados digitais" breadcrumbs={[{ label: "Configurações" }, { label: "Sistema" }, { label: "Certificados digitais" }]}
        subtitle="Certificados A1 do grupo — só administradores veem esta tela"
        action={<Button onClick={() => setNovo(true)} disabled={!cofre} className="gap-1.5"><Plus className="w-4 h-4" /> Enviar certificado</Button>} />
      <div className="px-8 pb-8 space-y-3">
        {!cofre && <p className="flex items-center gap-2 text-sm text-danger"><AlertTriangle className="w-4 h-4" /> O cofre de senhas não está configurado no servidor — não dá para gravar certificados.</p>}
        {erroGeral && <p className="text-sm text-danger">{erroGeral}</p>}
        {vencendo.length > 0 && (
          <p className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning"><AlertTriangle className="w-4 h-4 shrink-0" />
            {vencendo.map((c) => `${nomeEmp(c.empresaId)} (${diasAte(c.validoAte) < 0 ? "vencido" : `${diasAte(c.validoAte)} dias`})`).join(" · ")} — renove e envie o novo.</p>
        )}
        <p className="text-xs text-muted-foreground">O certificado <b>em uso</b> de cada empresa sela os documentos assinados eletronicamente (termos de EPI). Os demais ficam guardados para consulta. Baixar o .pfx ou ver a senha pede a sua senha do ERP e fica registrado.</p>

        {carregando ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</p> : certs.length === 0 ? (
          <p className="text-sm text-muted-foreground italic">Nenhum certificado guardado.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground bg-muted/50"><tr>
                <th className="text-left px-4 py-2 font-semibold">Empresa</th><th className="text-left px-3 py-2 font-semibold">Titular</th><th className="text-left px-3 py-2 font-semibold">Emissor</th>
                <th className="text-left px-3 py-2 font-semibold">Validade</th><th className="text-left px-3 py-2 font-semibold">Uso</th><th className="px-3 py-2"></th>
              </tr></thead>
              <tbody>
                {certs.map((c) => (
                  <tr key={c.id} className={cn("border-t border-border/60 align-top", !c.ativo && "opacity-80")}>
                    <td className="px-4 py-2.5 text-foreground">{nomeEmp(c.empresaId)}</td>
                    <td className="px-3 py-2.5"><p className="text-foreground font-medium">{c.titular}</p>
                      <p className="text-xs text-muted-foreground">{fmtDoc(c.documento)}{c.descricao ? ` · ${c.descricao}` : ""}</p></td>
                    <td className="px-3 py-2.5 text-muted-foreground text-xs">{c.emissor ?? "—"}<br />série {c.serial?.slice(0, 16) ?? "—"}</td>
                    <td className="px-3 py-2.5"><p className="text-foreground whitespace-nowrap">{fmt(c.validoDe)} – {fmt(c.validoAte)}</p><Validade ate={c.validoAte} /></td>
                    <td className="px-3 py-2.5">{c.ativo
                      ? <span className="inline-flex items-center gap-1 text-xs text-success"><ShieldCheck className="w-3.5 h-3.5" /> em uso (selo)</span>
                      : <span className="text-xs text-muted-foreground">guardado</span>}
                      <p className="text-[11px] text-muted-foreground mt-0.5">enviado por {c.enviadoPor ?? "—"} em {fmt(c.createdAt)}</p></td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Button size="sm" variant="outline" className="gap-1" onClick={() => setRevelar({ cert: c, o: "arquivo" })}><Download className="w-3.5 h-3.5" /> .pfx</Button>
                        <Button size="sm" variant="outline" className="gap-1" onClick={() => setRevelar({ cert: c, o: "senha" })}><Eye className="w-3.5 h-3.5" /> Senha</Button>
                        <Button size="sm" variant="outline" className="gap-1" onClick={() => setHistorico(c)}><History className="w-3.5 h-3.5" /> Acessos</Button>
                        {c.ativo
                          ? <Button size="sm" variant="outline" className="gap-1" onClick={() => usarParaSelo(c, false)}><ShieldOff className="w-3.5 h-3.5" /> Parar de usar</Button>
                          : diasAte(c.validoAte) >= 0 && <Button size="sm" variant="outline" className="gap-1" onClick={() => usarParaSelo(c, true)}><ShieldCheck className="w-3.5 h-3.5" /> Usar p/ selar</Button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <NovoCertificado aberto={novo} empresas={empresas} onClose={() => setNovo(false)} onSalvo={() => { setNovo(false); carregar(); }} />
      <Revelar alvo={revelar} onClose={() => { setRevelar(null); carregar(); }} />
      <Dialog open={!!historico} onOpenChange={(o) => { if (!o) setHistorico(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Acessos — {historico?.titular}</DialogTitle></DialogHeader>
          {historico && (historico.acessos.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum acesso registrado.</p> : (
            <ul className="max-h-[60vh] overflow-y-auto divide-y divide-border text-sm">
              {historico.acessos.map((a) => (
                <li key={a.id} className="py-1.5 flex justify-between gap-3">
                  <span className={cn("text-foreground", a.acao === "SENHA_ERRADA" && "text-danger")}><b>{a.usuarioNome}</b> {ACAO[a.acao] ?? a.acao}</span>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">{fmtHora(a.criadoEm)}{a.ip ? ` · ${a.ip}` : ""}</span>
                </li>
              ))}
            </ul>
          ))}
          <p className="text-[11px] text-muted-foreground">Últimos 30 registros.</p>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NovoCertificado({ aberto, empresas, onClose, onSalvo }: { aberto: boolean; empresas: Empresa[]; onClose: () => void; onSalvo: () => void }) {
  const [empresaId, setEmpresaId] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [senha, setSenha] = useState("");
  const [descricao, setDescricao] = useState("");
  const [ativar, setAtivar] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  useEffect(() => { if (aberto) { setArquivo(null); setSenha(""); setDescricao(""); setAtivar(true); setErro(""); setAviso(""); } }, [aberto]);

  async function enviar() {
    if (!empresaId || !arquivo || !senha) { setErro("Escolha a empresa, o arquivo e informe a senha."); return; }
    setSalvando(true); setErro("");
    const fd = new FormData();
    fd.set("empresaId", empresaId); fd.set("arquivo", arquivo); fd.set("senha", senha); fd.set("descricao", descricao); fd.set("ativar", ativar ? "1" : "0");
    const r = await fetch("/api/admin/certificados", { method: "POST", body: fd });
    const j = await r.json().catch(() => ({}));
    setSalvando(false); setSenha("");
    if (!r.ok) { setErro(j.error || "Erro ao enviar"); return; }
    if (j.aviso) { setAviso(j.aviso); return; }
    onSalvo();
  }
  return (
    <Dialog open={aberto} onOpenChange={(o) => { if (!o) { if (aviso) onSalvo(); else onClose(); } }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Enviar certificado A1</DialogTitle></DialogHeader>
        {aviso ? (
          <><p className="flex items-start gap-2 text-sm text-warning"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> Certificado gravado. {aviso}</p>
            <DialogFooter><Button onClick={onSalvo}>Ok</Button></DialogFooter></>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Empresa</Label>
              <SelectMenu value={empresaId} onChange={setEmpresaId} placeholder="Escolha…" options={empresas.map((e) => ({ value: e.id, label: e.nomeFantasia || e.razaoSocial }))} /></div>
            <div className="space-y-1.5"><Label>Arquivo .pfx / .p12</Label><Input type="file" accept=".pfx,.p12,application/x-pkcs12" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} /></div>
            <div className="space-y-1.5"><Label>Senha do certificado</Label><Input type="password" autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Descrição (opcional)</Label><Input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="ex.: renovação 2027, e-CPF do sócio" /></div>
            <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer"><input type="checkbox" checked={ativar} onChange={(e) => setAtivar(e.target.checked)} /> Usar para selar os documentos desta empresa</label>
            {erro && <p className="text-sm text-danger">{erro}</p>}
            <DialogFooter><Button variant="outline" onClick={onClose}>Cancelar</Button>
              <Button onClick={enviar} disabled={salvando} className="gap-1.5">{salvando && <Loader2 className="w-4 h-4 animate-spin" />} Enviar</Button></DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Revelar({ alvo, onClose }: { alvo: { cert: Cert; o: "senha" | "arquivo" } | null; onClose: () => void }) {
  const [senhaErp, setSenhaErp] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [senhaCert, setSenhaCert] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => { setSenhaErp(""); setErro(""); setSenhaCert(null); setCopiado(false); }, [alvo]);
  // A senha revelada some da tela depois de 60 s.
  useEffect(() => { if (!senhaCert) return; const t = setTimeout(() => setSenhaCert(null), 60_000); return () => clearTimeout(t); }, [senhaCert]);

  async function confirmar() {
    if (!alvo) return;
    setOcupado(true); setErro("");
    const r = await fetch(`/api/admin/certificados/${alvo.cert.id}/revelar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ senhaUsuario: senhaErp, o: alvo.o }) });
    const j = await r.json().catch(() => ({}));
    setOcupado(false); setSenhaErp("");
    if (!r.ok) { setErro(j.error || "Erro"); return; }
    if (alvo.o === "senha") { setSenhaCert(j.senha); return; }
    const bin = atob(j.arquivo), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/x-pkcs12" }));
    const a = document.createElement("a"); a.href = url; a.download = j.nome; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onClose();
  }
  return (
    <Dialog open={!!alvo} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><KeyRound className="w-5 h-5 text-primary" /> {alvo?.o === "arquivo" ? "Baixar o .pfx" : "Ver a senha"} — {alvo?.cert.titular}</DialogTitle></DialogHeader>
        {senhaCert ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2"><Input readOnly value={senhaCert} className="font-mono" />
              <Button variant="outline" size="sm" className="gap-1" onClick={() => { navigator.clipboard.writeText(senhaCert).then(() => setCopiado(true)); }}><Copy className="w-3.5 h-3.5" /> {copiado ? "Copiada" : "Copiar"}</Button></div>
            <p className="text-xs text-muted-foreground">Some da tela em 60 segundos. O acesso ficou registrado.</p>
            <DialogFooter><Button onClick={onClose}>Fechar</Button></DialogFooter>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Confirme a <b>sua senha do ERP</b>. O acesso fica registrado no histórico do certificado.</p>
            <Input type="password" autoFocus autoComplete="current-password" value={senhaErp} onChange={(e) => setSenhaErp(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && senhaErp) confirmar(); }} />
            {erro && <p className="text-sm text-danger">{erro}</p>}
            <DialogFooter><Button variant="outline" onClick={onClose}>Cancelar</Button>
              <Button onClick={confirmar} disabled={ocupado || !senhaErp} className="gap-1.5">{ocupado && <Loader2 className="w-4 h-4 animate-spin" />} Confirmar</Button></DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
