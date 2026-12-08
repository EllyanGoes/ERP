"use client";

// Contrato de experiência: marcos vencidos e dos próximos dias, com a decisão em
// linha (efetivar, prorrogar — só no 1º marco —, encerrar). RH vê todos; o gestor, os seus.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import DatePicker from "@/components/shared/DatePicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { DECISOES_EXPERIENCIA } from "@/lib/rh-admissao-const";
import { Loader2 } from "lucide-react";

type Marco = {
  id: string; marco: number; venceEm: string; decisao: string | null; decididoPor: string | null; decididoEm: string | null; observacao: string | null; desligamentoId: string | null;
  colaborador: { id: string; nome: string; ativo: boolean; cargo: string | null; setor: { nome: string } | null; cargoCadastro: { nome: string } | null };
  admissao: { id: string; numero: string; dataInicio: string | null; experienciaDias1: number; experienciaDias2: number } | null;
};
type Decisao = "EFETIVAR" | "PRORROGAR" | "ENCERRAR";

const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");

export default function ExperienciaPage() {
  useTabTitle("RH — Experiência");
  const [dias, setDias] = usePersistedState("rh-exp:dias", "60");
  const [mostrarDecididos, setMostrarDecididos] = usePersistedState("rh-exp:decididos", "NAO");
  const [itens, setItens] = useState<Marco[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState("");
  const [dlg, setDlg] = useState<{ m: Marco; decisao: Decisao } | null>(null);
  const [obs, setObs] = useState("");
  const [diasProrrog, setDiasProrrog] = useState("");
  const [termino, setTermino] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetch(`/api/rh/experiencia?dias=${dias}${mostrarDecididos === "SIM" ? "&decididos=1" : ""}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setErro(j.error || "Erro ao carregar");
    setItens(j.data ?? []); setLoading(false);
  }, [dias, mostrarDecididos]);
  useEffect(() => { load(); }, [load]);

  function abrir(m: Marco, decisao: Decisao) {
    setObs(""); setErro("");
    setDiasProrrog(String(Math.max(0, 90 - (m.admissao?.experienciaDias1 ?? 45))));
    setTermino(m.venceEm.slice(0, 10));
    setDlg({ m, decisao });
  }
  async function confirmar() {
    if (!dlg) return;
    setOcupado(true); setErro("");
    const r = await fetch("/api/rh/experiencia", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: dlg.m.id, decisao: dlg.decisao, observacao: obs, diasProrrogacao: diasProrrog, dataTermino: termino }),
    });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setErro(j.error || "Erro"); return; }
    setDlg(null); load();
  }

  const agora = Date.now();
  return (
    <div>
      <PageHeader title="Contrato de experiência" subtitle="Marcos a decidir — sem decisão até o vencimento, o contrato vira indeterminado (CLT art. 451)"
        breadcrumbs={[{ label: "Gestão de Pessoas" }, { label: "Experiência" }]} />
      <div className="px-8 pb-8 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <SelectMenu value={dias} onChange={setDias} className="w-48" options={[{ value: "30", label: "Próximos 30 dias" }, { value: "60", label: "Próximos 60 dias" }, { value: "120", label: "Próximos 120 dias" }]} />
          <SelectMenu value={mostrarDecididos} onChange={setMostrarDecididos} className="w-56" options={[{ value: "NAO", label: "Só pendentes" }, { value: "SIM", label: "Pendentes + decididos (90 dias)" }]} />
        </div>
        {erro && !dlg && <p className="text-sm text-danger">{erro}</p>}
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          {loading ? <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
            : itens.length === 0 ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">Nenhum marco no período.</p> : (
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground"><tr>
                <th className="text-left px-4 py-2 font-semibold">Colaborador</th><th className="text-left px-3 py-2 font-semibold">Admissão</th><th className="text-left px-3 py-2 font-semibold">Marco</th>
                <th className="text-left px-3 py-2 font-semibold">Vence</th><th className="text-left px-3 py-2 font-semibold">Decisão</th><th className="w-72" />
              </tr></thead>
              <tbody>{itens.map((m) => {
                const d = Math.ceil((new Date(m.venceEm).getTime() - agora) / 86_400_000);
                return (
                  <tr key={m.id} className="border-t border-border/60">
                    <td className="px-4 py-2"><Link href={`/empresa/colaboradores/${m.colaborador.id}`} className="font-medium text-foreground hover:text-info">{m.colaborador.nome}</Link>
                      <span className="block text-[11px] text-muted-foreground">{m.colaborador.cargoCadastro?.nome ?? m.colaborador.cargo ?? "—"} · {m.colaborador.setor?.nome ?? "sem setor"}</span></td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{m.admissao ? <Link href={`/rh/admissoes/${m.admissao.id}`} className="hover:text-info">{m.admissao.numero}</Link> : "—"}<span className="block">início {fmt(m.admissao?.dataInicio)}</span></td>
                    <td className="px-3 py-2">{m.marco}º</td>
                    <td className={cn("px-3 py-2 text-xs whitespace-nowrap", !m.decisao && (d < 0 ? "text-danger font-medium" : d <= 5 ? "text-warning font-medium" : "text-muted-foreground"))}>
                      {fmt(m.venceEm)}{!m.decisao && <span className="block text-[11px]">{d < 0 ? `venceu há ${-d}d` : d === 0 ? "hoje" : `em ${d}d`}</span>}</td>
                    <td className="px-3 py-2 text-xs">{m.decisao ? <>{DECISOES_EXPERIENCIA[m.decisao] ?? m.decisao}<span className="block text-[11px] text-muted-foreground">{m.decididoPor} {fmt(m.decididoEm)}</span>
                      {m.desligamentoId && <Link href={`/rh/desligamentos/${m.desligamentoId}`} className="text-info hover:underline">desligamento</Link>}</> : <span className="text-warning">pendente</span>}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{!m.decisao && m.colaborador.ativo && <>
                      <Button size="sm" className="h-7 text-xs" onClick={() => abrir(m, "EFETIVAR")}>Efetivar</Button>
                      {m.marco === 1 && <Button size="sm" variant="outline" className="h-7 text-xs ml-1.5" onClick={() => abrir(m, "PRORROGAR")}>Prorrogar</Button>}
                      <Button size="sm" variant="ghost" className="h-7 text-xs ml-1.5 text-danger" onClick={() => abrir(m, "ENCERRAR")}>Encerrar</Button>
                    </>}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          )}
        </div>
      </div>

      <Dialog open={!!dlg} onOpenChange={(o) => !o && setDlg(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{dlg?.decisao === "EFETIVAR" ? "Efetivar" : dlg?.decisao === "PRORROGAR" ? "Prorrogar a experiência" : "Encerrar o contrato de experiência"} — {dlg?.m.colaborador.nome}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            {dlg?.decisao === "EFETIVAR" && <p className="text-sm text-muted-foreground">O contrato segue por prazo indeterminado{dlg.m.marco === 1 ? " e o 2º marco deixa de existir" : ""}.</p>}
            {dlg?.decisao === "PRORROGAR" && <div>
              <Label>Prorrogar por (dias)</Label><Input type="number" value={diasProrrog} onChange={(e) => setDiasProrrog(e.target.value)} />
              <p className="text-[11px] text-muted-foreground mt-1">Uma única prorrogação; total até 90 dias (1º período: {dlg.m.admissao?.experienciaDias1 ?? 45} dias).</p>
            </div>}
            {dlg?.decisao === "ENCERRAR" && <div>
              <Label>Término</Label><DatePicker value={termino} onChange={setTermino} />
              <p className="text-[11px] text-muted-foreground mt-1">Abre o desligamento "Término da experiência" (sem aviso prévio) com o checklist e o prazo da rescisão.</p>
            </div>}
            <div><Label>Observação</Label><Textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></div>
            {erro && <p className="text-sm text-danger">{erro}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDlg(null)}>Voltar</Button>
            <Button variant={dlg?.decisao === "ENCERRAR" ? "destructive" : "default"} disabled={ocupado} onClick={confirmar}>Confirmar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
