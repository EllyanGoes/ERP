"use client";

// DDS — Diálogo Diário de Segurança: registros (tema, ministrante,
// participantes, lista de presença assinada e fotos) e o banco de temas.
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import PageHeader from "@/components/shared/PageHeader";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { Camera, FileCheck2, Loader2, MessageSquareText, Pencil, Plus, Power, Printer, Search, Trash2 } from "lucide-react";
import DdsDialog, { TemaDdsDialog, type AbaDds, type DdsColab, type DdsTema } from "@/components/sst/DdsDialog";
import { AcoesLinha, DocLink, fmtData } from "@/components/sst/comum";

type Registro = {
  id: string; numero: string; data: string; horaInicio: string | null; duracaoMin: number | null; tema: string; ministrante: string | null; local: string | null;
  listaPresencaDocumentoId: string | null; participantes: { colaboradorId: string; colaborador: { nome: string } }[]; fotos: { id: string }[];
};
type Tema = DdsTema & { _count: { dds: number }; ultimoUso: string | null };

/** DDS realizado há mais de 1 dia sem a lista assinada anexada. */
const LISTA_DIAS = 1;
const listaPendente = (r: Registro) => !r.listaPresencaDocumentoId && (Date.now() - new Date(r.data).getTime()) / 86_400_000 >= LISTA_DIAS + 1;

export default function SstDdsPage() {
  return <Suspense fallback={<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}><Dds /></Suspense>;
}

function Dds() {
  useTabTitle("SST — DDS");
  const router = useRouter();
  const searchParams = useSearchParams();
  const [aba, setAba] = usePersistedState<"registros" | "temas">("sst-dds:aba", "registros");
  const [busca, setBusca] = usePersistedState("sst-dds:busca", "");
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [temas, setTemas] = useState<Tema[]>([]);
  const [colabs, setColabs] = useState<DdsColab[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    const [d, t, c] = await Promise.all([
      fetch("/api/sst/dds").then((r) => r.json()).catch(() => ({})),
      fetch("/api/sst/dds-temas").then((r) => r.json()).catch(() => ({})),
      fetch("/api/sst/colaboradores").then((r) => r.json()).catch(() => ({})),
    ]);
    setRegistros(d.data ?? []); setTemas(t.data ?? []); setColabs(c.data ?? []); setLoading(false);
  }
  useEffect(() => { load(); }, []);

  // Pop-up do DDS: ?dds=<id> (ou "novo") abre direto.
  const [aberto, setAberto] = useState<string | null>(() => searchParams.get("dds"));
  const [abaDds, setAbaDds] = useState<AbaDds>("dados");
  function abrir(id: string | null, a: AbaDds = "dados") {
    setAbaDds(a); setAberto(id);
    const p = new URLSearchParams(searchParams.toString());
    if (id && id !== "novo") p.set("dds", id); else p.delete("dds");
    router.replace(`/sst/dds${p.size ? `?${p}` : ""}`, { scroll: false });
  }

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return registros;
    return registros.filter((r) => [r.numero, r.tema, r.ministrante ?? "", r.local ?? "", ...r.participantes.map((p) => p.colaborador.nome)].some((x) => x.toLowerCase().includes(q)));
  }, [registros, busca]);

  const mes = useMemo(() => {
    const agora = new Date(); const chave = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}`;
    const doMes = registros.filter((r) => r.data.slice(0, 7) === chave);
    return { qtd: doMes.length, presencas: doMes.reduce((s, r) => s + r.participantes.length, 0), semLista: registros.filter(listaPendente).length };
  }, [registros]);

  // temas
  const [dlgTema, setDlgTema] = useState<{ tema: Tema | null } | null>(null);
  const [delTema, setDelTema] = useState<Tema | null>(null);
  const [delDds, setDelDds] = useState<Registro | null>(null);
  const [saving, setSaving] = useState(false);
  async function excluirTema() {
    if (!delTema) return; setSaving(true);
    await fetch(`/api/sst/dds-temas?id=${delTema.id}`, { method: "DELETE" }).catch(() => {});
    setSaving(false); setDelTema(null); load();
  }
  async function reativarTema(t: Tema) {
    await fetch(`/api/sst/dds-temas?id=${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ativo: !t.ativo }) }).catch(() => {});
    load();
  }
  async function excluirDds() {
    if (!delDds) return; setSaving(true);
    await fetch(`/api/sst/dds?id=${delDds.id}`, { method: "DELETE" }).catch(() => {});
    setSaving(false); setDelDds(null); load();
  }

  return (
    <div>
      <PageHeader title="DDS — Diálogo Diário de Segurança" subtitle="Temas, lista de presença e registro fotográfico" breadcrumbs={[{ label: "SST", href: "/sst" }, { label: "DDS" }]}
        action={<div className="flex gap-2">
          <Button variant="outline" onClick={() => setDlgTema({ tema: null })} className="gap-1.5"><Plus className="w-4 h-4" /> Tema</Button>
          <Button onClick={() => abrir("novo")} className="bg-blue-600 hover:bg-blue-700 gap-1.5"><MessageSquareText className="w-4 h-4" /> Novo DDS</Button>
        </div>} />
      <div className="px-8 pb-8 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg border border-border overflow-hidden text-sm w-fit">
            {([["registros", `Registros (${registros.length})`], ["temas", `Temas (${temas.filter((t) => t.ativo).length})`]] as const).map(([k, l]) => (
              <button key={k} onClick={() => setAba(k)} className={cn("px-3 py-1.5", aba === k ? "bg-info/10 text-info font-medium" : "text-muted-foreground hover:bg-muted")}>{l}</button>
            ))}
          </div>
          {aba === "registros" && (
            <>
              <div className="relative w-72">
                <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar tema, ministrante, participante…" className="pl-8 h-8" />
              </div>
              <p className="ml-auto text-xs text-muted-foreground">
                Este mês: <span className="font-medium text-foreground">{mes.qtd} DDS</span> · {mes.presencas} presenças
                {mes.semLista > 0 && <> · <span className="text-warning font-medium">{mes.semLista} sem lista assinada</span></>}
              </p>
            </>
          )}
        </div>

        {loading ? <div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div> : aba === "registros" ? (
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            {filtrados.length === 0 ? (
              <div className="px-4 py-12 text-center text-sm text-muted-foreground space-y-3">
                <p>{registros.length === 0 ? "Nenhum DDS registrado ainda." : "Nada encontrado."}</p>
                {registros.length === 0 && <Button size="sm" onClick={() => abrir("novo")} className="gap-1.5"><Plus className="w-4 h-4" /> Registrar o primeiro DDS</Button>}
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-muted text-xs text-muted-foreground"><tr>
                  <th className="text-left px-4 py-2 font-semibold">Nº</th><th className="text-left px-3 py-2 font-semibold">Data</th><th className="text-left px-3 py-2 font-semibold">Tema</th>
                  <th className="text-left px-3 py-2 font-semibold">Ministrado por</th><th className="text-left px-3 py-2 font-semibold">Local</th>
                  <th className="text-right px-3 py-2 font-semibold">Participantes</th><th className="text-left px-3 py-2 font-semibold">Lista</th><th className="text-right px-3 py-2 font-semibold">Fotos</th><th className="px-3 py-2"></th>
                </tr></thead>
                <tbody>{filtrados.map((r) => (
                  <tr key={r.id} className="border-t border-border/60 cursor-pointer hover:bg-muted/40" onClick={(e) => {
                    if (!e.currentTarget.contains(e.target as Node) || (e.target as HTMLElement).closest("button, a")) return;
                    abrir(r.id);
                  }}>
                    <td className="px-4 py-2 font-mono text-xs text-muted-foreground whitespace-nowrap">{r.numero}</td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{fmtData(r.data)}{r.horaInicio && <span className="text-[11px]"> · {r.horaInicio}</span>}</td>
                    <td className="px-3 py-2 text-foreground font-medium">{r.tema}</td>
                    <td className="px-3 py-2 text-muted-foreground">{r.ministrante ?? "—"}</td>
                    <td className="px-3 py-2 text-muted-foreground">{r.local ?? "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium" title={r.participantes.map((p) => p.colaborador.nome).join("\n")}>{r.participantes.length}</td>
                    <td className="px-3 py-2">{r.listaPresencaDocumentoId ? <DocLink id={r.listaPresencaDocumentoId} label="assinada" /> : listaPendente(r)
                      ? <button onClick={() => abrir(r.id, "lista")} className="text-xs text-warning hover:underline">pendente</button>
                      : <span className="text-xs text-muted-foreground/60">—</span>}</td>
                    <td className="px-3 py-2 text-right">{r.fotos.length > 0
                      ? <button onClick={() => abrir(r.id, "fotos")} className="inline-flex items-center gap-1 text-xs text-info hover:underline"><Camera className="w-3.5 h-3.5" />{r.fotos.length}</button>
                      : <button onClick={() => abrir(r.id, "fotos")} className="text-xs text-muted-foreground/60 hover:text-info">+ fotos</button>}</td>
                    <td className="px-3 py-2 text-right"><AcoesLinha acoes={[
                      { label: "Lista de presença", icon: <FileCheck2 className="w-4 h-4 mr-2" />, onClick: () => abrir(r.id, "lista") },
                      { label: "Imprimir lista", icon: <Printer className="w-4 h-4 mr-2" />, href: `/sst/dds/${r.id}/lista` },
                      { label: "Fotos", icon: <Camera className="w-4 h-4 mr-2" />, onClick: () => abrir(r.id, "fotos") },
                      { label: "Editar", icon: <Pencil className="w-4 h-4 mr-2" />, onClick: () => abrir(r.id), separadorAntes: true },
                      { label: "Excluir", icon: <Trash2 className="w-4 h-4 mr-2" />, onClick: () => setDelDds(r), danger: true, separadorAntes: true },
                    ]} /></td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground"><tr>
                <th className="text-left px-4 py-2 font-semibold">Tema</th><th className="text-left px-3 py-2 font-semibold">Roteiro</th>
                <th className="text-right px-3 py-2 font-semibold">DDS</th><th className="text-left px-3 py-2 font-semibold">Último uso</th><th className="px-3 py-2"></th>
              </tr></thead>
              <tbody>
                {temas.map((t) => (
                  <tr key={t.id} className={cn("border-t border-border/60", !t.ativo && "opacity-50")}>
                    <td className="px-4 py-2 text-foreground font-medium">{t.titulo}{!t.ativo && <span className="ml-2 text-[11px] text-muted-foreground font-normal">inativo</span>}</td>
                    <td className="px-3 py-2 text-muted-foreground text-xs max-w-md truncate" title={t.conteudo ?? ""}>{t.conteudo?.replace(/\s+/g, " ") || "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t._count.dds}</td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{t.ultimoUso ? fmtData(t.ultimoUso) : "nunca"}</td>
                    <td className="px-3 py-2 text-right"><AcoesLinha acoes={[
                      { label: "Editar", icon: <Pencil className="w-4 h-4 mr-2" />, onClick: () => setDlgTema({ tema: t }) },
                      ...(t.ativo
                        ? [{ label: t._count.dds > 0 ? "Inativar" : "Excluir", icon: t._count.dds > 0 ? <Power className="w-4 h-4 mr-2" /> : <Trash2 className="w-4 h-4 mr-2" />, onClick: () => setDelTema(t), danger: true, separadorAntes: true }]
                        : [{ label: "Reativar", icon: <Power className="w-4 h-4 mr-2" />, onClick: () => reativarTema(t), separadorAntes: true }]),
                    ]} /></td>
                  </tr>
                ))}
                {temas.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-muted-foreground">Nenhum tema. Ex.: Uso de protetor auricular, Bloqueio de máquinas (LOTO), Postura no manuseio de cargas, Ordem e limpeza.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DdsDialog open={aberto !== null} ddsId={aberto && aberto !== "novo" ? aberto : null} abaInicial={abaDds}
        temas={temas} colabs={colabs}
        onFechar={() => abrir(null)} onMudou={load}
        onCriado={(id) => abrir(id, "fotos")}
        onTemaCriado={(t) => setTemas((l) => [...l, { ...t, _count: { dds: 0 }, ultimoUso: null }])} />
      <TemaDdsDialog open={!!dlgTema} onOpenChange={(o) => !o && setDlgTema(null)} tema={dlgTema?.tema ?? null} onSaved={() => load()} />
      <ConfirmDialog open={!!delTema} onOpenChange={(o) => !o && setDelTema(null)}
        title={delTema && delTema._count.dds > 0 ? "Inativar tema?" : "Excluir tema?"}
        description={delTema ? (delTema._count.dds > 0 ? `"${delTema.titulo}" já foi usado em ${delTema._count.dds} DDS — fica inativo (some da escolha, o histórico continua).` : delTema.titulo) : ""}
        onConfirm={excluirTema} loading={saving} confirmLabel={delTema && delTema._count.dds > 0 ? "Inativar" : "Excluir"} />
      <ConfirmDialog open={!!delDds} onOpenChange={(o) => !o && setDelDds(null)} title="Excluir DDS?"
        description={delDds ? `${delDds.numero} — ${delDds.tema}. Vai para a lixeira; a lista e as fotos continuam no GED.` : ""}
        onConfirm={excluirDds} loading={saving} confirmLabel="Excluir" />
    </div>
  );
}
