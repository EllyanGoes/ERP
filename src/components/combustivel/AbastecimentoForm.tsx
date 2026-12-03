"use client";

// Novo lançamento de abastecimento: posto (à vista / faturado) ou tanque
// próprio, com N veículos/máquinas no mesmo cupom/pagamento.
import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import SelectMenu from "@/components/shared/SelectMenu";
import DatePicker from "@/components/shared/DatePicker";
import { cn } from "@/lib/utils";
import { buscarJsonComCache } from "@/lib/cache-json";

export type FormData = {
  postos: { id: string; nome: string }[];
  ativos: { id: string; tag: string; nome: string; tipo: string; centroCustoId: string | null }[];
  itens: { id: string; codigo: string; descricao: string }[];
  centros: { id: string; codigo: string; nome: string }[];
  formas: { nome: string; tipo: string }[];
  contas: { id: string; nome: string; tipo: string }[];
  tanque: { id: string; nome: string } | null;
  saldosTanque: Record<string, number>;
  veiculos: string[];
};

const ROT = "text-xs font-medium text-muted-foreground";
const hoje = () => new Date().toISOString().slice(0, 10);
const numBR = (s: string) => { const t = s.trim(); if (!t) return null; const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); return isFinite(n) ? n : null; };
const chip = (on: boolean) => cn("h-8 px-3 rounded-md text-sm", on ? "bg-foreground text-background font-medium" : "text-muted-foreground hover:text-foreground");

type Linha = { k: number; ativoId: string; veiculo: string; litros: string; valor: string; leitura: string; motorista: string; centroCustoId: string };
let seq = 0;
const novaLinha = (centroCustoId = ""): Linha => ({ k: ++seq, ativoId: "", veiculo: "", litros: "", valor: "", leitura: "", motorista: "", centroCustoId });

export default function AbastecimentoForm({ onCriado, onCancelar }: { onCriado: () => void; onCancelar: () => void }) {
  const [fd, setFd] = useState<FormData | null>(null);
  const [origem, setOrigem] = useState<"POSTO" | "TANQUE">("POSTO");
  const [data, setData] = useState(hoje());
  const [fornecedorId, setFornecedorId] = useState("");
  const [itemId, setItemId] = useState("");
  const [linhas, setLinhas] = useState<Linha[]>(() => [novaLinha()]);
  const [documento, setDocumento] = useState("");
  const [pagamento, setPagamento] = useState<"AVISTA" | "FATURA">("AVISTA");
  const [jaPago, setJaPago] = useState(true);
  const [forma, setForma] = useState("Pix");
  const [conta, setConta] = useState("");
  const [obs, setObs] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => { buscarJsonComCache<FormData>("/api/combustivel/form-data", (j) => { setFd(j); if (!itemId && j.itens[0]) setItemId(j.itens[0].id); }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const alterar = (k: number, campo: Partial<Linha>) => setLinhas((ls) => ls.map((l) => {
    if (l.k !== k) return l;
    const n = { ...l, ...campo };
    // Centro sugerido pelo ativo (o usuário pode trocar).
    if (campo.ativoId && !l.centroCustoId) n.centroCustoId = fd?.ativos.find((x) => x.id === campo.ativoId)?.centroCustoId ?? "";
    return n;
  }));
  // Nova linha herda o centro da anterior (no mesmo cupom costuma ser o mesmo).
  const adicionar = () => setLinhas((ls) => [...ls, novaLinha(ls[ls.length - 1]?.centroCustoId ?? "")]);
  const remover = (k: number) => setLinhas((ls) => (ls.length > 1 ? ls.filter((l) => l.k !== k) : ls));

  const totL = linhas.reduce((s, l) => s + (numBR(l.litros) ?? 0), 0);
  const totV = linhas.reduce((s, l) => s + (numBR(l.valor) ?? 0), 0);
  const saldoTanque = fd && itemId ? fd.saldosTanque[itemId] ?? 0 : 0;
  const opcoesAtivo = useMemo(() => (fd?.ativos ?? []).map((a) => ({ value: a.id, label: `${a.tag} · ${a.nome}` })), [fd]);
  const opcoesCentro = useMemo(() => (fd?.centros ?? []).map((c) => ({ value: c.id, label: `${c.codigo} ${c.nome}` })), [fd]);

  async function salvar() {
    setErro("");
    for (let i = 0; i < linhas.length; i++) {
      const l = linhas[i];
      const pos = linhas.length > 1 ? ` (linha ${i + 1})` : "";
      if (!l.ativoId && !l.veiculo.trim()) return setErro(`Informe o veículo/máquina${pos} — da lista ou digitado.`);
      if (origem === "POSTO" && !((numBR(l.valor) ?? 0) > 0)) return setErro(`Informe o valor${pos}.`);
      if (origem === "TANQUE" && !((numBR(l.litros) ?? 0) > 0)) return setErro(`Informe os litros${pos}.`);
      if (origem === "TANQUE" && !l.centroCustoId) return setErro(`Informe o centro de custo${pos}.`);
    }
    if (origem === "POSTO" && !fornecedorId && pagamento === "FATURA") return setErro("Informe o posto do abastecimento faturado.");
    if (origem === "TANQUE" && totL > saldoTanque) return setErro(`O tanque tem ${saldoTanque.toLocaleString("pt-BR")} L — menos que o lançamento.`);
    if (origem === "POSTO" && pagamento === "AVISTA" && jaPago && !conta) return setErro("Escolha a conta do pagamento.");
    setSalvando(true);
    const r = await fetch("/api/combustivel/abastecimentos", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        data, origem, fornecedorId: origem === "POSTO" ? fornecedorId : null,
        itemId: itemId || null, combustivel: fd?.itens.find((i) => i.id === itemId)?.descricao ?? null,
        itens: linhas.map((l) => ({
          ativoId: l.ativoId || null, veiculo: l.ativoId ? null : l.veiculo || null, litros: numBR(l.litros),
          valor: origem === "POSTO" ? numBR(l.valor) : null, leitura: numBR(l.leitura), motorista: l.motorista, centroCustoId: l.centroCustoId || null,
        })),
        documento, pagamento: origem === "POSTO" ? pagamento : "AVISTA", observacoes: obs,
        pagar: origem === "POSTO" && pagamento === "AVISTA" && jaPago ? { forma, contaBancariaId: conta, data } : null,
      }),
    }).catch(() => null);
    setSalvando(false);
    if (!r || !r.ok) return setErro((r ? (await r.json().catch(() => ({}))).error : null) ?? "Falha ao salvar.");
    onCriado();
  }

  if (!fd) return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  const thc = "px-2 py-1.5 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap";
  return (
    <div className="space-y-4">
      <div className="inline-flex gap-1 rounded-lg border border-border p-0.5">
        <button type="button" className={chip(origem === "POSTO")} onClick={() => setOrigem("POSTO")}>No posto</button>
        <button type="button" className={chip(origem === "TANQUE")} onClick={() => setOrigem("TANQUE")} disabled={!fd.tanque} title={fd.tanque ? undefined : "Sem local de estoque de combustível"}>No tanque próprio</button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1"><Label className={ROT}>Data</Label><DatePicker value={data} onChange={(x) => setData(x || hoje())} /></div>
        {origem === "POSTO" ? (
          <div className="space-y-1"><Label className={ROT}>Posto</Label>
            <ComboboxWithCreate options={fd.postos.map((p) => ({ value: p.id, label: p.nome }))} value={fornecedorId} onChange={setFornecedorId} noneLabel="— não identificado —" placeholder="Selecionar posto…" createHref="/suprimentos/fornecedores/novo" createLabel="fornecedor" />
          </div>
        ) : (
          <div className="space-y-1"><Label className={ROT}>Tanque</Label>
            <div className="h-9 flex items-center text-sm">{fd.tanque?.nome} · <b className="ml-1">{saldoTanque.toLocaleString("pt-BR")} L</b></div>
          </div>
        )}
        <div className="space-y-1"><Label className={ROT}>Combustível</Label>
          <SelectMenu value={itemId} options={fd.itens.map((i) => ({ value: i.id, label: i.descricao }))} onChange={setItemId} placeholder="Combustível…" />
        </div>
        {origem === "POSTO" && <div className="space-y-1"><Label className={ROT}>Nº cupom / nota</Label><Input value={documento} onChange={(e) => setDocumento(e.target.value)} /></div>}
      </div>

      <div className="rounded-lg border border-border">
        <div className="flex items-center justify-between px-3 py-2 border-b border-border">
          <span className="text-sm font-medium">Veículos / máquinas abastecidos</span>
          <Button type="button" size="sm" variant="outline" onClick={adicionar}><Plus className="w-3.5 h-3.5 mr-1" /> Veículo</Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border">
              <th className={thc}>Veículo / máquina</th><th className={cn(thc, "w-20")}>Litros</th>
              {origem === "POSTO" && <th className={cn(thc, "w-24")}>Valor</th>}
              <th className={cn(thc, "w-24")}>Leitura</th><th className={cn(thc, "w-32")}>Motorista</th><th className={cn(thc, "w-44")}>Centro</th><th className="w-7" />
            </tr></thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.k} className="border-b border-border last:border-0 align-top">
                  <td className="px-2 py-1.5 min-w-[220px]">
                    <div className="space-y-1">
                      <ComboboxWithCreate options={opcoesAtivo} value={l.ativoId} onChange={(x) => alterar(l.k, { ativoId: x, ...(x ? { veiculo: "" } : {}) })} placeholder="Ativo da manutenção…" noneLabel="— digitar —" />
                      {!l.ativoId && <Input list="ab-veiculos" value={l.veiculo} onChange={(e) => alterar(l.k, { veiculo: e.target.value })} placeholder="ou digite (ex.: Strada, Mobi)" className="h-8" />}
                    </div>
                  </td>
                  <td className="px-2 py-1.5"><Input inputMode="decimal" value={l.litros} onChange={(e) => alterar(l.k, { litros: e.target.value })} placeholder="0" className="h-9" /></td>
                  {origem === "POSTO" && (
                    <td className="px-2 py-1.5">
                      <Input inputMode="decimal" value={l.valor} onChange={(e) => alterar(l.k, { valor: e.target.value })} placeholder="0,00" className="h-9" />
                      {numBR(l.litros) && numBR(l.valor) ? <p className="text-[10px] text-muted-foreground mt-0.5">R$ {(numBR(l.valor)! / numBR(l.litros)!).toFixed(3).replace(".", ",")}/L</p> : null}
                    </td>
                  )}
                  <td className="px-2 py-1.5"><Input inputMode="decimal" value={l.leitura} onChange={(e) => alterar(l.k, { leitura: e.target.value })} placeholder="km/h" className="h-9" /></td>
                  <td className="px-2 py-1.5"><Input value={l.motorista} onChange={(e) => alterar(l.k, { motorista: e.target.value })} className="h-9" /></td>
                  <td className="px-2 py-1.5"><ComboboxWithCreate options={opcoesCentro} value={l.centroCustoId} onChange={(x) => alterar(l.k, { centroCustoId: x })} placeholder="Centro…" /></td>
                  <td className="px-1 py-2.5">{linhas.length > 1 && <button type="button" title="Remover" onClick={() => remover(l.k)} className="text-muted-foreground hover:text-danger"><X className="w-4 h-4" /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <datalist id="ab-veiculos">{fd.veiculos.map((x) => <option key={x} value={x} />)}</datalist>
        {linhas.length > 1 && (
          <div className="flex justify-end gap-5 px-3 py-2 border-t border-border text-sm text-muted-foreground">
            <span>{linhas.length} veículos</span>
            <span>Litros <b className="text-foreground tabular-nums">{totL.toLocaleString("pt-BR")}</b></span>
            {origem === "POSTO" && <span>Total <b className="text-foreground tabular-nums">{totV.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</b></span>}
          </div>
        )}
      </div>

      {origem === "POSTO" && (
        <div className="rounded-lg border border-border p-3 space-y-3">
          <div className="inline-flex gap-1 rounded-lg border border-border p-0.5">
            <button type="button" className={chip(pagamento === "AVISTA")} onClick={() => setPagamento("AVISTA")}>À vista</button>
            <button type="button" className={chip(pagamento === "FATURA")} onClick={() => setPagamento("FATURA")}>Faturado pelo posto</button>
          </div>
          {pagamento === "FATURA" ? (
            <p className="text-xs text-muted-foreground">Fica em “A faturar”; quando o posto mandar a fatura, agrupe os abastecimentos e gere um único título.</p>
          ) : (
            <>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={jaPago} onChange={(e) => setJaPago(e.target.checked)} /> Já foi pago</label>
              {jaPago ? (
                <div className="grid grid-cols-2 gap-3">
                  <SelectMenu value={forma} options={fd.formas.map((f) => ({ value: f.nome, label: f.nome }))} onChange={setForma} />
                  <ComboboxWithCreate options={fd.contas.map((c) => ({ value: c.id, label: c.nome }))} value={conta} onChange={setConta} allowNone={false} placeholder="Conta do pagamento…" />
                </div>
              ) : <p className="text-xs text-muted-foreground">Gera o título em aberto no Contas a Pagar.</p>}
            </>
          )}
        </div>
      )}

      <div className="space-y-1"><Label className={ROT}>Observações</Label><Input value={obs} onChange={(e) => setObs(e.target.value)} /></div>
      {erro && <p className="text-sm text-danger">{erro}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onCancelar} disabled={salvando}>Cancelar</Button>
        <Button onClick={salvar} disabled={salvando}>{salvando ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Salvando…</> : "Salvar abastecimento"}</Button>
      </div>
    </div>
  );
}
