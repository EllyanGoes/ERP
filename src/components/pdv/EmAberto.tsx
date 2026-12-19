"use client";

// Clientes › Em aberto: quem comprou a combinar e o acerto que junta os pedidos
// numa cobrança, só do que foi entregue.
import { useCallback, useEffect, useState } from "react";
import DatePicker from "@/components/shared/DatePicker";
import SelectMenu from "@/components/shared/SelectMenu";
import { printComprovanteDialog } from "@/lib/print-pedido";
import { cn, formatBRL } from "@/lib/utils";
import { pedir, Pilula } from "./Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

type Devedor = { clienteId: string; cliente: string; fone: string | null; pedidos: number; total: number; entregue: number; desde: string; dias: number };
type Titulo = { id: string; numero: string; pedido: string; data: string; dias: number; saldo: number; entregue: number; documento: string; naEntrega: boolean };
const dia = (d: string) => d.split("-").reverse().join("/");
const TH = "px-4 py-2 font-semibold";
const FORMAS = ["Boleto", "Pix", "Transferência", "Dinheiro", "Cheque"];

export default function EmAberto({ podeAcertar }: { podeAcertar: boolean }) {
  const [lista, setLista] = useState<Devedor[] | null>(null);
  const [q, setQ] = useState("");
  const [tempo, setTempo] = useState("");
  const [sel, setSel] = useState<Devedor | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const carregar = useCallback(async () => { const r = await pedir<Devedor[]>("/api/pdv/acerto"); if (r.ok) { setLista(r.data); setErro(""); } else setErro(r.erro); }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  if (sel) return <Acerto c={sel} pode={podeAcertar} voltar={() => setSel(null)} feito={(m) => { setSel(null); setAviso(m); void carregar(); }} />;
  const ver = (lista ?? []).filter((c) => c.cliente.toLowerCase().includes(q.trim().toLowerCase()) && (!tempo || c.dias >= Number(tempo)));
  const soma = (k: "total" | "entregue" | "pedidos") => ver.reduce((s, c) => s + c[k], 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cliente" aria-label="Buscar cliente" className={cn(CAMPO, "h-11 max-w-xs text-sm")} />
        <SelectMenu value={tempo} title="Há quanto tempo" className="w-52" triggerClassName="h-11 rounded-lg" onChange={setTempo} options={[{ value: "", label: "Qualquer tempo" }, { value: "15", label: "Há mais de 15 dias" }, { value: "30", label: "Há mais de 30 dias" }, { value: "60", label: "Há mais de 60 dias" }]} /></div>
      {aviso && <p role="status" className="rounded-lg bg-green-100 px-4 py-3 text-sm text-green-900 dark:bg-green-500/20 dark:text-green-100">{aviso}</p>}
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!lista && !erro && <p className="text-sm text-muted-foreground">Carregando…</p>}
      {lista && ver.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{lista.length ? "Nenhum cliente com esse filtro." : "Ninguém comprou a combinar, ou já está tudo acertado."}</p>}
      {ver.length > 0 && <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[760px] text-left text-sm">
        <thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Cliente</th><th className={cn(TH, "text-right")}>Pedidos</th><th className={TH}>Mais antigo</th><th className={cn(TH, "text-right")}>Em aberto</th><th className={cn(TH, "text-right")}>Já entregue</th><th className={cn(TH, "text-right")}>Ação</th></tr></thead>
        <tbody className="divide-y divide-border">{ver.map((c) => <tr key={c.clienteId}><td className="px-4 py-2 font-semibold">{c.cliente}</td><td className="px-4 py-2 text-right tabular-nums">{c.pedidos}</td><td className="px-4 py-2">{dia(c.desde)} {c.dias > 30 ? <Pilula cor="amarelo">{c.dias} dias</Pilula> : <span className="text-muted-foreground">({c.dias === 0 ? "hoje" : `${c.dias} ${c.dias === 1 ? "dia" : "dias"}`})</span>}</td><td className="px-4 py-2 text-right font-semibold tabular-nums">{formatBRL(c.total)}</td><td className="px-4 py-2 text-right tabular-nums">{formatBRL(c.entregue)}</td><td className="px-4 py-1.5 text-right"><button type="button" className={cn(SECUNDARIO, "min-h-10")} onClick={() => { setAviso(""); setSel(c); }}>{podeAcertar ? "Fazer acerto" : "Ver pedidos"}</button></td></tr>)}</tbody>
        <tfoot className="border-t border-border bg-muted font-bold"><tr><td className="px-4 py-2">{ver.length} {ver.length === 1 ? "cliente" : "clientes"}</td><td className="px-4 py-2 text-right tabular-nums">{soma("pedidos")}</td><td /><td className="px-4 py-2 text-right tabular-nums">{formatBRL(soma("total"))}</td><td className="px-4 py-2 text-right tabular-nums">{formatBRL(soma("entregue"))}</td><td /></tr></tfoot></table></div>}
    </div>
  );
}

function Acerto({ c, pode, voltar, feito }: { c: Devedor; pode: boolean; voltar: () => void; feito: (m: string) => void }) {
  const [ts, setTs] = useState<Titulo[] | null>(null);
  const [marc, setMarc] = useState<Record<string, boolean>>({});
  const [venc, setVenc] = useState("");
  const [forma, setForma] = useState("");
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  useEffect(() => { void pedir<Titulo[]>(`/api/pdv/acerto?clienteId=${encodeURIComponent(c.clienteId)}`).then((r) => { if (r.ok) { setTs(r.data); setMarc(Object.fromEntries(r.data.filter((t) => t.entregue > 0).map((t) => [t.id, true]))); } else setErro(r.erro); }); }, [c.clienteId]);
  const s = (k: "saldo" | "entregue", so = false) => Math.round((ts ?? []).filter((t) => !so || marc[t.id]).reduce((x, t) => x + t[k], 0) * 100) / 100;
  const cobrar = s("entregue", true), falta = Math.round((s("saldo") - s("entregue")) * 100) / 100;
  const extrato = () => printComprovanteDialog(`Extrato de ${c.cliente}`, [...(ts ?? []).map((t): [string, string] => [`${t.pedido} ${dia(t.data)}${t.entregue < t.saldo ? " (falta entregar)" : ""}`, formatBRL(t.saldo)]), null, { forte: ["Em aberto", formatBRL(s("saldo"))] }, { forte: ["Ja entregue", formatBRL(s("entregue"))] }]);
  async function gerar() {
    setIndo(true); setErro("");
    const r = await pedir<{ numero: string; total: number }>("/api/pdv/acerto", { clienteId: c.clienteId, titulos: (ts ?? []).filter((t) => marc[t.id]).map((t) => t.id), vencimento: venc, forma: forma || null });
    setIndo(false);
    if (r.ok) feito(`Acerto ${r.data.numero} de ${c.cliente}: ${formatBRL(r.data.total)} com vencimento em ${dia(venc)}${forma ? `, ${forma}` : ""}. Os títulos estão no Contas a Receber.`); else setErro(r.erro);
  }
  const quadro = (r: string, v: number, forte = false) => <div className={cn("rounded-xl border border-border px-4 py-3", forte ? "bg-blue-50 dark:bg-blue-500/10" : "bg-card")}><dt className="text-sm text-muted-foreground">{r}</dt><dd className="text-2xl font-bold tabular-nums">{formatBRL(v)}</dd></div>;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3"><h3 className="flex-1 text-lg font-bold">Acerto: {c.cliente}</h3><button type="button" className={SECUNDARIO} onClick={voltar}>Voltar</button></div>
      {!ts && !erro && <p className="text-sm text-muted-foreground">Carregando…</p>}
      {ts && <>
        <dl className="grid gap-3 sm:grid-cols-3">{quadro("Em aberto", s("saldo"))}{quadro("Falta entregar", falta)}{quadro("Já entregue, pode cobrar", s("entregue"), true)}</dl>
        <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Cobrar</th><th className={TH}>Pedido</th><th className={TH}>Data</th><th className={TH}>Entrega</th><th className={cn(TH, "text-right")}>Em aberto</th><th className={cn(TH, "text-right")}>Falta entregar</th><th className={cn(TH, "text-right")}>Cobrar agora</th></tr></thead>
          <tbody className="divide-y divide-border">{ts.map((t) => <tr key={t.id}><td className="px-4 py-2"><input type="checkbox" aria-label={`Cobrar ${t.pedido}`} disabled={!pode || t.entregue <= 0} checked={!!marc[t.id]} onChange={(e) => setMarc((m) => ({ ...m, [t.id]: e.target.checked }))} className="h-5 w-5 align-middle" /></td><td className="px-4 py-2 font-semibold">{t.pedido}<span className="block text-xs font-normal text-muted-foreground">{t.documento === "NFE" ? "NF-e" : "Controle interno"}{t.naEntrega ? " · era para receber na entrega" : ""}</span></td><td className="px-4 py-2 tabular-nums">{dia(t.data)}</td>
            <td className="px-4 py-2"><Pilula cor={t.entregue <= 0 ? "cinza" : t.entregue < t.saldo - 0.005 ? "amarelo" : "verde"}>{t.entregue <= 0 ? "Nada entregue" : t.entregue < t.saldo - 0.005 ? "Entregue em parte" : "Tudo entregue"}</Pilula></td><td className="px-4 py-2 text-right tabular-nums">{formatBRL(t.saldo)}</td><td className="px-4 py-2 text-right tabular-nums text-muted-foreground">{formatBRL(t.saldo - t.entregue)}</td><td className="px-4 py-2 text-right font-semibold tabular-nums">{formatBRL(marc[t.id] ? t.entregue : 0)}</td></tr>)}</tbody></table></div>
        {pode && <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
          <div className="space-y-1 text-sm font-semibold"><span>Vencimento *</span><DatePicker value={venc} onChange={setVenc} className="w-44" /></div>
          <div className="space-y-1 text-sm font-semibold"><span>Forma de pagamento</span><SelectMenu value={forma} title="Forma" placeholder="Escolha" triggerClassName="h-10 w-52 rounded-lg" onChange={setForma} options={FORMAS.map((f) => ({ value: f, label: f }))} /></div>
          <button type="button" className={SECUNDARIO} onClick={extrato}>Ver extrato</button><div className="flex-1" />
          <button type="button" disabled={indo || !venc || cobrar <= 0} className={PRIMARIO} onClick={() => void gerar()}>{indo ? "Gerando…" : `Gerar uma cobrança de ${formatBRL(cobrar)}`}</button>
          {falta > 0 && <p className="w-full text-sm text-muted-foreground">Os {formatBRL(falta)} que faltam entregar continuam em aberto, para um próximo acerto.</p>}
        </div>}
      </>}
      {erro && <p role="alert" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">{erro}</p>}
    </div>
  );
}
