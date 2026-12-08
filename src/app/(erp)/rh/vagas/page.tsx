"use client";

// Vagas (docs/rh-ciclo-vida-prd.md 6.2): abertas a partir da requisição aprovada;
// publicadas aparecem na página pública /vagas.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { useSession } from "@/lib/session-context";
import { cn } from "@/lib/utils";
import { STATUS_VAGA } from "@/lib/rh-recrutamento-const";
import { ExternalLink, Globe, Loader2, Plus } from "lucide-react";

type Vaga = {
  id: string; numero: string; titulo: string; quantidade: number; status: string; publicada: boolean; slug: string; abertaEm: string; fechadaEm: string | null; cidade: string | null;
  cargo: { nome: string } | null; requisicao: { numero: string } | null; funil: { total: number; andamento: number; contratados: number };
};
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
const COR: Record<string, string> = { ABERTA: "bg-info/10 text-info", PAUSADA: "bg-warning/10 text-warning", PREENCHIDA: "bg-success/10 text-success", CANCELADA: "bg-muted text-muted-foreground" };

export default function VagasPage() {
  useTabTitle("RH — Vagas");
  const router = useRouter();
  const { user } = useSession();
  const [itens, setItens] = useState<Vaga[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = usePersistedState("rh-vagas:status", "ATIVAS");
  const [nova, setNova] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [erro, setErro] = useState("");

  const load = useCallback(async () => {
    const j = await fetch("/api/rh/vagas").then((r) => r.json()).catch(() => ({}));
    setItens(j.data ?? []); setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function criar() {
    setErro("");
    const r = await fetch("/api/rh/vagas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ titulo }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error || "Erro"); return; }
    router.push(`/rh/vagas/${j.data.id}?editar=1`);
  }

  const filtrados = itens.filter((v) => status === "TODAS" || (status === "ATIVAS" ? v.status === "ABERTA" || v.status === "PAUSADA" : v.status === status));
  const admin = user?.perfil === "ADMIN";

  return (
    <div>
      <PageHeader title="Vagas" subtitle="Funil de seleção por vaga — publique para receber candidaturas pela página /vagas" breadcrumbs={[{ label: "Gestão de Pessoas" }, { label: "Vagas" }]}
        action={<div className="flex items-center gap-2">
          <a href="/vagas" target="_blank" rel="noreferrer"><Button variant="outline" className="gap-1.5"><Globe className="w-4 h-4" /> Página pública</Button></a>
          <Link href="/rh/requisicoes?novo=1" data-sem-popup><Button variant="outline">Nova requisição</Button></Link>
          {admin && <Button onClick={() => { setTitulo(""); setErro(""); setNova(true); }} className="gap-1.5" title="Vaga sem requisição (banco de talentos contínuo) — só administrador"><Plus className="w-4 h-4" /> Vaga avulsa</Button>}
        </div>} />
      <div className="px-8 pb-8 space-y-4">
        <SelectMenu value={status} onChange={setStatus} className="w-48" options={[
          { value: "ATIVAS", label: "Abertas e pausadas" }, { value: "PREENCHIDA", label: "Preenchidas" }, { value: "CANCELADA", label: "Canceladas" }, { value: "TODAS", label: "Todas" },
        ]} />
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          {loading ? <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
            : filtrados.length === 0 ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">{itens.length ? "Nada neste filtro." : "Nenhuma vaga. Abra pela requisição aprovada."}</p> : (
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground"><tr>
                <th className="text-left px-4 py-2 font-semibold">Nº</th><th className="text-left px-3 py-2 font-semibold">Vaga</th><th className="text-right px-3 py-2 font-semibold">Qtd</th>
                <th className="text-right px-3 py-2 font-semibold">No funil</th><th className="text-right px-3 py-2 font-semibold">Contratados</th><th className="text-left px-3 py-2 font-semibold">Aberta em</th>
                <th className="text-left px-3 py-2 font-semibold">Situação</th><th className="w-10" />
              </tr></thead>
              <tbody>{filtrados.map((v) => (
                <tr key={v.id} className="border-t border-border/60 hover:bg-muted/40 cursor-pointer" onClick={(e) => { if ((e.target as HTMLElement).closest("a, button")) return; router.push(`/rh/vagas/${v.id}`); }}>
                  <td className="px-4 py-2 font-mono text-xs"><Link href={`/rh/vagas/${v.id}`} data-sem-popup className="text-muted-foreground hover:text-info">{v.numero}</Link></td>
                  <td className="px-3 py-2"><span className="font-medium">{v.titulo}</span><span className="block text-[11px] text-muted-foreground">{v.cargo?.nome ?? "sem cargo"}{v.requisicao ? ` · ${v.requisicao.numero}` : " · sem requisição"}{v.cidade ? ` · ${v.cidade}` : ""}</span></td>
                  <td className="px-3 py-2 text-right tabular-nums">{v.quantidade}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{v.funil.andamento}<span className="text-muted-foreground text-xs"> / {v.funil.total}</span></td>
                  <td className={cn("px-3 py-2 text-right tabular-nums", v.funil.contratados >= v.quantidade && "text-success font-medium")}>{v.funil.contratados}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{fmt(v.abertaEm)}</td>
                  <td className="px-3 py-2"><span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium", COR[v.status])}>{STATUS_VAGA[v.status] ?? v.status}</span>
                    {v.publicada && <span className="ml-1.5 inline-flex items-center gap-0.5 text-[11px] text-success"><Globe className="w-3 h-3" />publicada</span>}</td>
                  <td className="px-3 py-2">{v.publicada && <a href={`/vagas/${v.slug}`} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-info" title="Abrir página pública"><ExternalLink className="w-4 h-4" /></a>}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </div>
      <Dialog open={nova} onOpenChange={setNova}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Vaga avulsa (sem requisição)</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground">Para banco de talentos contínuo (ex.: "Cadastro reserva — produção"). Vagas com contratação certa passam pela requisição.</p>
          <div><Label>Título público</Label><Input value={titulo} onChange={(e) => setTitulo(e.target.value)} autoFocus /></div>
          {erro && <p className="text-sm text-danger">{erro}</p>}
          <DialogFooter><Button variant="outline" onClick={() => setNova(false)}>Voltar</Button><Button disabled={!titulo.trim()} onClick={criar}>Criar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
