"use client";

// Gestão de combustível: lançamentos de abastecimento (posto à vista/faturado e
// tanque próprio) — uma linha por lançamento (cupom/nota/pagamento), expandindo
// os veículos/máquinas abastecidos —
// faturas dos postos e indicadores (consumo por veículo, custo por centro,
// preço por litro por posto).
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Fuel, Plus, Trash2, Loader2, Receipt, ChevronRight } from "lucide-react";
import PageHeader from "@/components/shared/PageHeader";
import CreateDrawer from "@/components/shared/CreateDrawer";
import FiltroPeriodo from "@/components/shared/FiltroPeriodo";
import DatePicker from "@/components/shared/DatePicker";
import SelectMenu from "@/components/shared/SelectMenu";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import AbastecimentoForm, { type FormData } from "@/components/combustivel/AbastecimentoForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePersistedState } from "@/lib/use-persisted-state";
import { buscarJsonComCache, invalidarJson } from "@/lib/cache-json";
import { cn, formatBRL, formatDate } from "@/lib/utils";

type Veiculo = {
  id: string; veiculo: string | null; litros: string | null; valor: string; leitura: string | null; motorista: string | null;
  ativo: { id: string; tag: string; nome: string } | null;
  centroCusto: { id: string; codigo: string; nome: string } | null;
};
type Linha = {
  id: string; numero: string; data: string; origem: "POSTO" | "TANQUE"; combustivel: string | null;
  litros: string | null; valor: string; documento: string | null; observacoes: string | null;
  pagamento: "AVISTA" | "FATURA"; dexionLancamento: number | null;
  fornecedor: { id: string; razaoSocial: string; nomeFantasia: string | null } | null;
  item: { id: string; descricao: string } | null;
  centroCusto: { id: string; codigo: string; nome: string } | null;
  itens: Veiculo[];
  contaPagar: { id: string; numero: string; status: string } | null;
  requisicao: { id: string; numero: string } | null;
};
type Ind = {
  meses: string[]; total: number; litros: number; abastecimentos: number; veiculosAbastecidos: number;
  veiculos: { nome: string; ativo: boolean; abastecimentos: number; litros: number; valor: number; precoLitro: number | null; rendimento: number | null; semLitros: number }[];
  centros: { nome: string; meses: Record<string, number>; total: number }[];
  postos: { nome: string; litros: number; valor: number; precoMedio: number | null; meses: Record<string, number | null> }[];
};

const n = (v: unknown) => (v == null ? 0 : Number(v));
const L = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const nomeMes = (m: string) => { const [a, mm] = m.split("-"); return `${["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"][Number(mm) - 1]}/${a.slice(2)}`; };
const tabCls = (on: boolean) => cn("px-3.5 py-2 text-sm border-b-2 -mb-px", on ? "border-primary text-foreground font-semibold" : "border-transparent text-muted-foreground hover:text-foreground");
const th = "px-3 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap";
const thN = th.replace("text-left", "text-right");
const td = "px-3 py-1.5 whitespace-nowrap";
const tdN = "px-3 py-1.5 text-right tabular-nums whitespace-nowrap";
const nomeVeiculo = (v: Veiculo) => (v.ativo ? `${v.ativo.tag} ${v.ativo.nome}` : v.veiculo ?? "—");
const curtoVeiculo = (v: Veiculo) => (v.ativo ? v.ativo.tag : v.veiculo ?? "—");
/** Resumo dos veículos do lançamento ("CMM-0003, EMP-0005, Strada +2"). */
const resumoVeiculos = (r: Linha) => {
  if (r.itens.length === 1) return nomeVeiculo(r.itens[0]);
  const n = r.itens.map(curtoVeiculo);
  return n.length <= 3 ? n.join(", ") : `${n.slice(0, 3).join(", ")} +${n.length - 3}`;
};
const centrosDe = (r: Linha) => Array.from(new Set(r.itens.map((i) => i.centroCusto?.codigo).filter(Boolean)));
const precoL = (valor: number, litros: number) => (litros > 0 ? (valor / litros).toFixed(3).replace(".", ",") : "—");

export default function CombustivelPage() {
  const [aba, setAba] = usePersistedState<"lista" | "faturar" | "indicadores">("combustivel:aba", "lista");
  const [de, setDe] = usePersistedState<string>("combustivel:de", "");
  const [ate, setAte] = usePersistedState<string>("combustivel:ate", "");
  const [origem, setOrigem] = usePersistedState<string>("combustivel:origem", "");
  const [busca, setBusca] = usePersistedState<string>("combustivel:busca", "");
  const [rows, setRows] = useState<Linha[] | null>(null);
  const [ind, setInd] = useState<Ind | null>(null);
  const [novo, setNovo] = useState(false);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState<Record<string, boolean>>({});

  const qs = `de=${de}&ate=${ate}`;
  const carregar = useCallback(() => {
    buscarJsonComCache<{ data: Linha[] }>(`/api/combustivel/abastecimentos?${qs}`, (j) => setRows(j.data ?? []));
    buscarJsonComCache<Ind>(`/api/combustivel/indicadores?${qs}`, (j) => setInd(j));
  }, [qs]);
  useEffect(() => { carregar(); }, [carregar]);
  const recarregar = () => { invalidarJson("/api/combustivel"); carregar(); };

  const q = busca.trim().toLowerCase();
  const lista = useMemo(() => (rows ?? []).filter((r) => {
    if (origem && r.origem !== origem) return false;
    if (!q) return true;
    return [r.numero, r.fornecedor?.nomeFantasia, r.fornecedor?.razaoSocial, r.documento, r.contaPagar?.numero, r.observacoes,
      ...r.itens.flatMap((i) => [i.veiculo, i.ativo?.tag, i.ativo?.nome, i.motorista])]
      .filter(Boolean).join(" ").toLowerCase().includes(q);
  }), [rows, origem, q]);
  const aFaturar = (rows ?? []).filter((r) => r.origem === "POSTO" && r.pagamento === "FATURA" && !r.contaPagar);
  const tot = lista.reduce((s, r) => s + n(r.valor), 0);
  const lit = lista.reduce((s, r) => s + n(r.litros), 0);

  const nVeic = lista.reduce((s, r) => s + r.itens.length, 0);

  async function excluir(r: Linha) {
    setErro("");
    if (!window.confirm(`Excluir o lançamento ${r.numero} (${r.itens.length} veículo(s), ${formatBRL(n(r.valor))})?`)) return;
    const res = await fetch(`/api/combustivel/abastecimentos/${r.id}`, { method: "DELETE" }).catch(() => null);
    if (!res || !res.ok) return setErro((res ? (await res.json().catch(() => ({}))).error : null) ?? "Falha ao excluir.");
    recarregar();
  }

  return (
    <div>
      <PageHeader
        title="Combustível"
        breadcrumbs={[{ label: "Estoque" }, { label: "Combustível" }]}
        action={<Button onClick={() => setNovo(true)}><Plus className="w-4 h-4 mr-1.5" /> Novo lançamento</Button>}
      />
      <div className="px-8 space-y-4 pb-10">
        <div className="flex flex-wrap items-center gap-2">
          <FiltroPeriodo rotulo="Data" de={de} ate={ate} onChange={(a, b) => { setDe(a); setAte(b); }} triggerClassName="h-9" />
          <div className="w-44"><SelectMenu value={origem} onChange={setOrigem} options={[{ value: "", label: "Posto e tanque" }, { value: "POSTO", label: "Só postos" }, { value: "TANQUE", label: "Só tanque próprio" }]} /></div>
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Veículo, posto, motorista, nº…" className="h-9 w-64" />
          <div className="ml-auto flex flex-wrap gap-x-5 text-sm text-muted-foreground">
            <span>Lançamentos <b className="text-foreground tabular-nums">{lista.length}</b></span>
            <span>Veículos <b className="text-foreground tabular-nums">{nVeic}</b></span>
            <span>Litros <b className="text-foreground tabular-nums">{L(lit)}</b></span>
            <span>Total <b className="text-foreground tabular-nums">{formatBRL(tot)}</b></span>
            {lit > 0 && <span>Médio <b className="text-foreground tabular-nums">{formatBRL(tot / lit)}/L</b></span>}
          </div>
        </div>

        <nav className="flex border-b border-border">
          <button className={tabCls(aba === "lista")} onClick={() => setAba("lista")}>Lançamentos</button>
          <button className={tabCls(aba === "faturar")} onClick={() => setAba("faturar")}>A faturar {aFaturar.length > 0 && <span className="ml-1 text-xs text-warning">{aFaturar.length}</span>}</button>
          <button className={tabCls(aba === "indicadores")} onClick={() => setAba("indicadores")}>Indicadores</button>
        </nav>
        {erro && <p className="text-sm text-danger">{erro}</p>}

        {aba === "lista" && (
          rows === null ? <Carregando /> : (
            <div className="rounded-xl border border-border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted border-b border-border"><tr>
                  <th className="w-7" /><th className={th}>Nº</th><th className={th}>Data</th><th className={th}>Origem</th><th className={th}>Posto</th>
                  <th className={th}>Veículos / máquinas</th><th className={thN}>Litros</th><th className={thN}>Valor</th><th className={thN}>R$/L</th>
                  <th className={th}>Centro</th><th className={th}>Título</th><th className={th}></th>
                </tr></thead>
                <tbody>
                  {lista.length === 0 && <tr><td colSpan={12} className="px-3 py-10 text-center text-muted-foreground">Nenhum lançamento no filtro.</td></tr>}
                  {lista.map((r) => {
                    const abre = !!aberto[r.id];
                    const cs = centrosDe(r);
                    return (
                      <Fragment key={r.id}>
                        <tr className="border-b border-border last:border-0 hover:bg-muted/50 cursor-pointer" onClick={() => setAberto((x) => ({ ...x, [r.id]: !abre }))}>
                          <td className="pl-3 py-1.5 text-muted-foreground"><ChevronRight className={cn("w-4 h-4 transition-transform", abre && "rotate-90")} /></td>
                          <td className={cn(td, "font-mono text-xs")}>{r.numero}</td>
                          <td className={td}>{formatDate(r.data)}</td>
                          <td className={td}>{r.origem === "TANQUE" ? <span className="text-info">Tanque</span> : r.pagamento === "FATURA" ? "Posto · faturado" : "Posto · à vista"}</td>
                          <td className={cn(td, "max-w-[180px] truncate")}>{r.fornecedor?.nomeFantasia || r.fornecedor?.razaoSocial || (r.requisicao ? <span className="font-mono text-xs">{r.requisicao.numero}</span> : "—")}</td>
                          <td className={cn(td, "max-w-[300px] truncate")} title={r.itens.map(nomeVeiculo).join("\n")}>
                            {r.itens.length > 1 && <span className="mr-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded bg-muted px-1 text-[11px] font-medium tabular-nums">{r.itens.length}</span>}
                            {resumoVeiculos(r)}
                          </td>
                          <td className={tdN}>{r.litros ? L(n(r.litros)) : "—"}</td>
                          <td className={tdN}>{formatBRL(n(r.valor))}</td>
                          <td className={tdN}>{r.litros ? precoL(n(r.valor), n(r.litros)) : "—"}</td>
                          <td className={td} title={cs.join(", ")}>{cs.length > 1 ? <span className="text-muted-foreground">{cs.length} centros</span> : cs[0] ?? "—"}</td>
                          <td className={td} onClick={(e) => e.stopPropagation()}>{r.contaPagar ? <Link href={`/contas-pagar?abrir=${r.contaPagar.id}`} className="font-mono text-xs text-info hover:underline">{r.contaPagar.numero}</Link> : r.pagamento === "FATURA" ? <span className="text-xs text-warning">a faturar</span> : "—"}</td>
                          <td className={td} onClick={(e) => e.stopPropagation()}><button title="Excluir lançamento" onClick={() => excluir(r)} className="text-muted-foreground hover:text-danger"><Trash2 className="w-4 h-4" /></button></td>
                        </tr>
                        {abre && (
                          <tr className="border-b border-border bg-muted/30">
                            <td />
                            <td colSpan={11} className="px-3 py-2">
                              <table className="w-full text-sm">
                                <thead><tr className="text-[11px] uppercase tracking-wide text-muted-foreground">
                                  <th className="py-1 pr-3 text-left font-medium">Veículo / máquina</th><th className="py-1 px-3 text-right font-medium">Litros</th>
                                  <th className="py-1 px-3 text-right font-medium">Valor</th><th className="py-1 px-3 text-right font-medium">R$/L</th>
                                  <th className="py-1 px-3 text-right font-medium">Leitura</th><th className="py-1 px-3 text-left font-medium">Motorista</th><th className="py-1 px-3 text-left font-medium">Centro</th>
                                </tr></thead>
                                <tbody>{r.itens.map((v) => (
                                  <tr key={v.id} className="border-t border-border/60">
                                    <td className="py-1 pr-3">{v.ativo ? <><span className="font-mono text-xs">{v.ativo.tag}</span> {v.ativo.nome}</> : v.veiculo}</td>
                                    <td className="py-1 px-3 text-right tabular-nums">{v.litros ? L(n(v.litros)) : "—"}</td>
                                    <td className="py-1 px-3 text-right tabular-nums">{formatBRL(n(v.valor))}</td>
                                    <td className="py-1 px-3 text-right tabular-nums">{v.litros ? precoL(n(v.valor), n(v.litros)) : "—"}</td>
                                    <td className="py-1 px-3 text-right tabular-nums">{v.leitura ? L(n(v.leitura)) : "—"}</td>
                                    <td className="py-1 px-3">{v.motorista ?? "—"}</td>
                                    <td className="py-1 px-3">{v.centroCusto ? `${v.centroCusto.codigo} ${v.centroCusto.nome}` : "—"}</td>
                                  </tr>
                                ))}</tbody>
                              </table>
                              {(r.documento || r.observacoes) && (
                                <p className="mt-1.5 text-xs text-muted-foreground">{r.documento ? <>Cupom/nota <b>{r.documento}</b>{r.observacoes ? " · " : ""}</> : null}{r.observacoes}</p>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}

        {aba === "faturar" && <AFaturar linhas={aFaturar} onFeito={recarregar} />}
        {aba === "indicadores" && (ind ? <Indicadores ind={ind} /> : <Carregando />)}
      </div>

      <CreateDrawer open={novo} onOpenChange={setNovo} title="Novo lançamento de abastecimento" width="xl" onCreated={recarregar}>
        <AbastecimentoForm onCriado={() => { setNovo(false); recarregar(); }} onCancelar={() => setNovo(false)} />
      </CreateDrawer>
    </div>
  );
}

function Carregando() { return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>; }

function AFaturar({ linhas, onFeito }: { linhas: Linha[]; onFeito: () => void }) {
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [venc, setVenc] = useState(new Date().toISOString().slice(0, 10));
  const [doc, setDoc] = useState("");
  const [fd, setFd] = useState<FormData | null>(null);
  const [jaPago, setJaPago] = useState(false);
  const [forma, setForma] = useState("Pix");
  const [conta, setConta] = useState("");
  const [msg, setMsg] = useState(""); const [salvando, setSalvando] = useState(false);
  useEffect(() => { buscarJsonComCache<FormData>("/api/combustivel/form-data", setFd); }, []);
  const porPosto = new Map<string, Linha[]>();
  for (const l of linhas) { const k = l.fornecedor?.id ?? "-"; porPosto.set(k, [...(porPosto.get(k) ?? []), l]); }
  const ids = Object.keys(sel).filter((k) => sel[k]);
  const escolhidos = linhas.filter((l) => sel[l.id]);
  const postosSel = new Set(escolhidos.map((l) => l.fornecedor?.id));
  const total = escolhidos.reduce((s, l) => s + n(l.valor), 0);

  async function gerar() {
    setMsg("");
    if (postosSel.size > 1) return setMsg("Selecione abastecimentos de um único posto.");
    if (jaPago && !conta) return setMsg("Escolha a conta do pagamento.");
    setSalvando(true);
    const r = await fetch("/api/combustivel/faturas", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, vencimento: venc, documento: doc, pagar: jaPago ? { forma, contaBancariaId: conta, data: venc } : null }) }).catch(() => null);
    setSalvando(false);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) return setMsg(j.error ?? "Falha ao gerar a fatura.");
    setSel({}); setMsg(`Fatura gerada: ${j.data?.numero} (${formatBRL(j.data?.total ?? 0)}).`); onFeito();
  }

  if (linhas.length === 0) return <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">Nenhum lançamento faturado aguardando fatura.</div>;
  return (
    <div className="space-y-4">
      {Array.from(porPosto.entries()).map(([k, ls]) => (
        <div key={k} className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="flex items-center gap-3 px-4 py-2 bg-muted border-b border-border text-sm">
            <input type="checkbox" checked={ls.every((l) => sel[l.id])} onChange={(e) => setSel((s) => ({ ...s, ...Object.fromEntries(ls.map((l) => [l.id, e.target.checked])) }))} />
            <b>{ls[0].fornecedor?.nomeFantasia || ls[0].fornecedor?.razaoSocial}</b>
            <span className="text-muted-foreground">{ls.length} lançamento(s) · {formatBRL(ls.reduce((s, l) => s + n(l.valor), 0))}</span>
          </div>
          <table className="w-full text-sm"><tbody>
            {ls.map((l) => (
              <tr key={l.id} className="border-b border-border last:border-0">
                <td className={cn(td, "w-8")}><input type="checkbox" checked={!!sel[l.id]} onChange={(e) => setSel((s) => ({ ...s, [l.id]: e.target.checked }))} /></td>
                <td className={cn(td, "font-mono text-xs")}>{l.numero}</td><td className={td}>{formatDate(l.data)}</td>
                <td className={cn(td, "max-w-[360px] truncate")} title={l.itens.map(nomeVeiculo).join("\n")}>{resumoVeiculos(l)}</td>
                <td className={tdN}>{l.litros ? `${L(n(l.litros))} L` : "—"}</td><td className={tdN}>{formatBRL(n(l.valor))}</td>
                <td className={td}>{l.documento ?? ""}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      ))}
      {ids.length > 0 && (
        <div className="sticky bottom-4 rounded-xl border border-border bg-card shadow-lg p-4 flex flex-wrap items-end gap-3">
          <div className="text-sm"><Receipt className="inline w-4 h-4 mr-1" /> {ids.length} selecionado(s) · <b>{formatBRL(total)}</b></div>
          <div className="w-40"><span className="text-xs text-muted-foreground">Vencimento</span><DatePicker value={venc} onChange={(x) => setVenc(x || venc)} /></div>
          <div className="w-40"><span className="text-xs text-muted-foreground">Nº da fatura</span><Input value={doc} onChange={(e) => setDoc(e.target.value)} /></div>
          <label className="flex items-center gap-2 text-sm h-9"><input type="checkbox" checked={jaPago} onChange={(e) => setJaPago(e.target.checked)} /> Já paga</label>
          {jaPago && fd && <>
            <div className="w-40"><SelectMenu value={forma} options={fd.formas.map((f) => ({ value: f.nome, label: f.nome }))} onChange={setForma} /></div>
            <div className="w-56"><ComboboxWithCreate options={fd.contas.map((c) => ({ value: c.id, label: c.nome }))} value={conta} onChange={setConta} allowNone={false} placeholder="Conta…" /></div>
          </>}
          <Button onClick={gerar} disabled={salvando} className="ml-auto">{salvando ? "Gerando…" : "Gerar fatura"}</Button>
        </div>
      )}
      {msg && <p className="text-sm text-muted-foreground">{msg}</p>}
    </div>
  );
}

function Indicadores({ ind }: { ind: Ind }) {
  const maxV = Math.max(1, ...ind.veiculos.map((v) => v.valor));
  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card overflow-x-auto">
        <h3 className="px-4 py-2.5 text-sm font-semibold border-b border-border flex items-center gap-2"><Fuel className="w-4 h-4" /> Consumo por veículo / máquina</h3>
        <table className="w-full text-sm">
          <thead className="bg-muted border-b border-border"><tr>
            <th className={th}>Veículo / máquina</th><th className={thN}>Abastec.</th><th className={thN}>Litros</th><th className={thN}>Valor</th>
            <th className={thN}>R$/L</th><th className={thN} title="(última leitura − primeira) ÷ litros após o 1º abastecimento">km/L ou h/L</th><th className={th}></th>
          </tr></thead>
          <tbody>{ind.veiculos.map((v) => (
            <tr key={v.nome} className="border-b border-border last:border-0">
              <td className={cn(td, "max-w-[320px] truncate")} title={v.nome}>{v.nome}{!v.ativo && <span className="ml-1 text-[10px] text-muted-foreground">(digitado)</span>}</td>
              <td className={tdN}>{v.abastecimentos}</td><td className={tdN}>{L(v.litros)}{v.semLitros > 0 && <span className="text-[10px] text-muted-foreground" title="abastecimentos sem litros informados"> +{v.semLitros}?</span>}</td>
              <td className={tdN}>{formatBRL(v.valor)}</td><td className={tdN}>{v.precoLitro?.toFixed(3).replace(".", ",") ?? "—"}</td>
              <td className={tdN}>{v.rendimento?.toLocaleString("pt-BR") ?? <span className="text-muted-foreground" title="informe a leitura em 2+ abastecimentos">—</span>}</td>
              <td className="px-3 py-1.5 w-40"><div className="h-1.5 rounded bg-info/70" style={{ width: `${(v.valor / maxV) * 100}%` }} /></td>
            </tr>
          ))}</tbody>
        </table>
      </section>
      <section className="rounded-xl border border-border bg-card overflow-x-auto">
        <h3 className="px-4 py-2.5 text-sm font-semibold border-b border-border">Custo por centro de custo</h3>
        <table className="w-full text-sm">
          <thead className="bg-muted border-b border-border"><tr><th className={th}>Centro</th>{ind.meses.map((m) => <th key={m} className={thN}>{nomeMes(m)}</th>)}<th className={thN}>Total</th></tr></thead>
          <tbody>{ind.centros.map((c) => (
            <tr key={c.nome} className="border-b border-border last:border-0"><td className={td}>{c.nome}</td>
              {ind.meses.map((m) => <td key={m} className={tdN}>{c.meses[m] ? formatBRL(c.meses[m]) : "—"}</td>)}<td className={cn(tdN, "font-semibold")}>{formatBRL(c.total)}</td></tr>
          ))}</tbody>
        </table>
      </section>
      <section className="rounded-xl border border-border bg-card overflow-x-auto">
        <h3 className="px-4 py-2.5 text-sm font-semibold border-b border-border">Preço por litro por posto</h3>
        <table className="w-full text-sm">
          <thead className="bg-muted border-b border-border"><tr><th className={th}>Posto</th><th className={thN}>Litros</th><th className={thN}>Valor</th><th className={thN}>Médio R$/L</th>{ind.meses.map((m) => <th key={m} className={thN}>{nomeMes(m)}</th>)}</tr></thead>
          <tbody>{ind.postos.map((p) => (
            <tr key={p.nome} className="border-b border-border last:border-0"><td className={td}>{p.nome}</td><td className={tdN}>{L(p.litros)}</td><td className={tdN}>{formatBRL(p.valor)}</td>
              <td className={cn(tdN, "font-semibold")}>{p.precoMedio?.toFixed(3).replace(".", ",") ?? "—"}</td>
              {ind.meses.map((m) => <td key={m} className={tdN}>{p.meses[m]?.toFixed(3).replace(".", ",") ?? "—"}</td>)}</tr>
          ))}</tbody>
        </table>
        {ind.postos.length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">Sem abastecimentos em posto com litros informados.</p>}
      </section>
    </div>
  );
}
