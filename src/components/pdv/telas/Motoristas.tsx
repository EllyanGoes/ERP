"use client";

// PDV › Motoristas e caminhões: quem está em rota, carregando ou livre, e o cadastro
// dos caminhões (placa, tipo e capacidade). A capacidade em UN é o que a tela Criar
// carga usa para avisar quando passa do limite. O cadastro do motorista fica no ERP.
import { useCallback, useEffect, useState } from "react";
import type { CargaPdv } from "@/lib/pdv/tipos-expedicao";
import { cn, parseDecimal } from "@/lib/utils";
import Popup from "../Popup";
import { pedir } from "../Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "../estilos";
import { num, TH } from "../expedicao/comum";

type Caminhao = { id: string; placa: string; tipo: string | null; capacidadeUn: number | null; capacidadeKg: number | null; motorista: { id: string; nome: string } | null; ativo: boolean };
type Painel = { motoristas: { id: string; nome: string; usaApp: boolean }[]; cargas: CargaPdv[] };
const SIT = { NA_RUA: ["Em rota", "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200"], CARREGADA: ["Carregada", "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100"], MONTADA: ["Carga montada", "bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200"] } as const;

export default function Motoristas() {
  const [p, setP] = useState<Painel | null>(null);
  const [cs, setCs] = useState<Caminhao[] | null>(null);
  const [erro, setErro] = useState("");
  const [editar, setEditar] = useState<Caminhao | "novo" | null>(null);
  const carregar = useCallback(async () => {
    const [a, b] = await Promise.all([pedir<Painel>("/api/pdv/expedicao?dias=0"), pedir<Caminhao[]>("/api/pdv/caminhoes")]);
    if (a.ok) setP(a.data); else setErro(a.erro);
    if (b.ok) setCs(b.data); else setErro(b.erro);
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  const agora = (motoristaId: string) => p?.cargas.find((c) => c.motorista.id === motoristaId && c.status !== "ENCERRADA");
  const doCaminhao = (placa: string) => p?.cargas.find((c) => c.placa === placa && c.status !== "ENCERRADA");
  const conta = (s: keyof typeof SIT) => new Set(p?.cargas.filter((c) => c.status === s).map((c) => c.motorista.id)).size;
  return (
    <div className="space-y-4 p-4 pb-10 sm:p-6">
      <h1 className="text-2xl font-bold">Motoristas e caminhões</h1>
      {erro && <p role="alert" className="rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        {([["Em rota agora", conta("NA_RUA")], ["Carregando ou montada", conta("MONTADA") + conta("CARREGADA")], ["Livres", (p?.motoristas.length ?? 0) - new Set(p?.cargas.filter((c) => c.status !== "ENCERRADA").map((c) => c.motorista.id)).size]] as const).map(([r, n]) => <div key={r} className="rounded-xl border border-border bg-card px-4 py-3"><p className="text-sm text-muted-foreground">{r}</p><p className="text-2xl font-bold tabular-nums">{p ? Math.max(0, n) : "…"}</p></div>)}
      </div>
      <div className="flex flex-wrap items-center gap-2"><h2 className="flex-1 text-base font-bold">Motoristas</h2><a href="/comercial/motoristas" target="_blank" rel="noopener" className={SECUNDARIO}>Cadastrar motorista no ERP</a></div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[720px] text-left text-sm">
        <thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Motorista</th><th className={TH}>App</th><th className={TH}>Agora</th><th className={TH}>Caminhão de costume</th></tr></thead>
        <tbody className="divide-y divide-border">
          {p?.motoristas.length === 0 && <tr><td colSpan={4} className="px-3 py-8 text-center text-muted-foreground">Nenhum motorista ativo.</td></tr>}
          {p?.motoristas.map((m) => { const c = agora(m.id), s = c ? SIT[c.status as keyof typeof SIT] : null; return (
            <tr key={m.id}><th scope="row" className="px-3 py-2.5 font-semibold">{m.nome}</th>
              <td className="px-3 py-2.5"><span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold", m.usaApp ? "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200" : "bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200")}>{m.usaApp ? "Com acesso" : "Sem acesso"}</span></td>
              <td className="px-3 py-2.5">{s ? <><span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold", s[1])}>{s[0]}</span> <span className="text-muted-foreground">{c!.numero}{c!.status === "NA_RUA" ? ` · ${c!.entregas.filter((e) => e.status === "ENTREGUE").length} de ${c!.entregas.length}` : ""}</span></> : <span className="text-muted-foreground">Livre</span>}</td>
              <td className="px-3 py-2.5 text-muted-foreground">{cs?.filter((x) => x.motorista?.id === m.id).map((x) => x.placa).join(", ") || "—"}</td></tr>); })}
        </tbody></table></div>
      <p className="text-sm text-muted-foreground">O acesso ao app do motorista (CPF e senha) é dado em Configuração do PDV › Acesso aos aplicativos.</p>
      <div className="flex flex-wrap items-center gap-2"><h2 className="flex-1 text-base font-bold">Caminhões</h2><button type="button" className={PRIMARIO} onClick={() => setEditar("novo")}>Novo caminhão</button></div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[720px] text-left text-sm">
        <thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Placa</th><th className={TH}>Tipo</th><th className={cn(TH, "text-right")}>Capacidade</th><th className={TH}>Motorista de costume</th><th className={TH}>Situação</th><th className={cn(TH, "text-right")}>Ação</th></tr></thead>
        <tbody className="divide-y divide-border">
          {cs?.length === 0 && <tr><td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">Nenhum caminhão cadastrado. Cadastre para escolher na hora de criar a carga.</td></tr>}
          {cs?.map((c) => { const k = doCaminhao(c.placa), s = k ? SIT[k.status as keyof typeof SIT] : null; return (
            <tr key={c.id} className={cn(!c.ativo && "opacity-60")}><th scope="row" className="px-3 py-2.5 font-semibold">{c.placa}</th><td className="px-3 py-2.5">{c.tipo ?? "—"}</td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{c.capacidadeUn ? `${num(c.capacidadeUn)} UN` : "—"}{c.capacidadeKg ? ` · ${num(c.capacidadeKg / 1000)} t` : ""}</td>
              <td className="px-3 py-2.5">{c.motorista?.nome ?? "—"}</td>
              <td className="px-3 py-2.5">{!c.ativo ? <span className="text-muted-foreground">Inativo</span> : s ? <><span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold", s[1])}>{s[0]}</span> <span className="text-muted-foreground">{k!.numero}</span></> : <span className="text-muted-foreground">No pátio</span>}</td>
              <td className="px-3 py-1.5 text-right"><button type="button" className={SECUNDARIO} onClick={() => setEditar(c)}>Editar</button></td></tr>); })}
        </tbody></table></div>
      {editar && <EditarCaminhao c={editar === "novo" ? null : editar} motoristas={p?.motoristas ?? []} fechar={() => setEditar(null)} feito={() => { setEditar(null); void carregar(); }} />}
    </div>
  );
}

function EditarCaminhao({ c, motoristas, fechar, feito }: { c: Caminhao | null; motoristas: { id: string; nome: string }[]; fechar: () => void; feito: () => void }) {
  const [placa, setPlaca] = useState(c?.placa ?? "");
  const [tipo, setTipo] = useState(c?.tipo ?? "");
  const [un, setUn] = useState(c?.capacidadeUn ? String(c.capacidadeUn).replace(".", ",") : "");
  const [t, setT] = useState(c?.capacidadeKg ? String(c.capacidadeKg / 1000).replace(".", ",") : "");
  const [mot, setMot] = useState(c?.motorista?.id ?? "");
  const [ativo, setAtivo] = useState(c?.ativo ?? true);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  async function salvar() {
    setIndo(true); setErro("");
    const corpo = { placa, tipo: tipo.trim() || null, capacidadeUn: un ? parseDecimal(un) || null : null, capacidadeKg: t ? (parseDecimal(t) || 0) * 1000 || null : null, motoristaId: mot || null, ativo };
    const r = c ? await pedir(`/api/pdv/caminhoes/${c.id}`, corpo, "PATCH") : await pedir("/api/pdv/caminhoes", corpo);
    if (!r.ok) { setIndo(false); setErro(r.erro); return; }
    feito();
  }
  return (
    <Popup titulo={c ? `Editar ${c.placa}` : "Novo caminhão"} fechar={fechar}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-sm font-semibold">Placa<input value={placa} maxLength={10} onChange={(e) => setPlaca(e.target.value.toUpperCase())} className={cn(CAMPO, "h-11 font-normal uppercase")} /></label>
          <label className="block space-y-1 text-sm font-semibold">Tipo<input value={tipo} maxLength={40} placeholder="Truck, Toco, 3/4" onChange={(e) => setTipo(e.target.value)} className={cn(CAMPO, "h-11 font-normal")} /></label>
          <label className="block space-y-1 text-sm font-semibold">Capacidade em UN<input inputMode="decimal" value={un} placeholder="8.000" onChange={(e) => setUn(e.target.value.replace(/[^0-9.,]/g, ""))} className={cn(CAMPO, "h-11 font-normal")} /></label>
          <label className="block space-y-1 text-sm font-semibold">Capacidade em toneladas<input inputMode="decimal" value={t} placeholder="14" onChange={(e) => setT(e.target.value.replace(/[^0-9.,]/g, ""))} className={cn(CAMPO, "h-11 font-normal")} /></label>
          <label className="block space-y-1 text-sm font-semibold sm:col-span-2">Motorista de costume<select value={mot} onChange={(e) => setMot(e.target.value)} className={cn(CAMPO, "h-11 font-normal")}><option value="">Nenhum</option>{motoristas.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></label>
        </div>
        {c && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} className="h-5 w-5 accent-blue-700" />Ativo (aparece ao criar carga)</label>}
        {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Cancelar</button><button type="button" disabled={indo || placa.trim().length < 5} className={PRIMARIO} onClick={() => void salvar()}>{indo ? "Salvando…" : "Salvar"}</button></div>
      </div>
    </Popup>
  );
}
