"use client";

// Novo abastecimento: posto (à vista / faturado) ou tanque próprio.
import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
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

export default function AbastecimentoForm({ onCriado, onCancelar }: { onCriado: () => void; onCancelar: () => void }) {
  const [fd, setFd] = useState<FormData | null>(null);
  const [origem, setOrigem] = useState<"POSTO" | "TANQUE">("POSTO");
  const [data, setData] = useState(hoje());
  const [fornecedorId, setFornecedorId] = useState("");
  const [ativoId, setAtivoId] = useState("");
  const [veiculo, setVeiculo] = useState("");
  const [itemId, setItemId] = useState("");
  const [litros, setLitros] = useState("");
  const [valor, setValor] = useState("");
  const [leitura, setLeitura] = useState("");
  const [motorista, setMotorista] = useState("");
  const [centroCustoId, setCentro] = useState("");
  const [documento, setDocumento] = useState("");
  const [pagamento, setPagamento] = useState<"AVISTA" | "FATURA">("AVISTA");
  const [jaPago, setJaPago] = useState(true);
  const [forma, setForma] = useState("Pix");
  const [conta, setConta] = useState("");
  const [obs, setObs] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => { buscarJsonComCache<FormData>("/api/combustivel/form-data", (j) => { setFd(j); if (!itemId && j.itens[0]) setItemId(j.itens[0].id); }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  // Centro sugerido pelo ativo (o usuário pode trocar).
  useEffect(() => { const a = fd?.ativos.find((x) => x.id === ativoId); if (a?.centroCustoId && !centroCustoId) setCentro(a.centroCustoId); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ativoId]);

  const l = numBR(litros), v = numBR(valor);
  const precoLitro = l && v ? v / l : null;
  const saldoTanque = fd && itemId ? fd.saldosTanque[itemId] ?? 0 : 0;
  const opcoesAtivo = useMemo(() => (fd?.ativos ?? []).map((a) => ({ value: a.id, label: `${a.tag} · ${a.nome}` })), [fd]);

  async function salvar() {
    setErro("");
    if (!ativoId && !veiculo.trim()) return setErro("Informe o veículo/máquina (da lista ou digitado).");
    if (origem === "POSTO" && !fornecedorId && pagamento === "FATURA") return setErro("Informe o posto do abastecimento faturado.");
    if (origem === "POSTO" && !(v && v > 0)) return setErro("Informe o valor.");
    if (origem === "TANQUE" && !(l && l > 0)) return setErro("Informe os litros.");
    if (origem === "TANQUE" && !centroCustoId) return setErro("Informe o centro de custo.");
    if (origem === "TANQUE" && l && l > saldoTanque) return setErro(`O tanque tem ${saldoTanque.toLocaleString("pt-BR")} L — menos que o abastecimento.`);
    if (origem === "POSTO" && pagamento === "AVISTA" && jaPago && !conta) return setErro("Escolha a conta do pagamento.");
    setSalvando(true);
    const r = await fetch("/api/combustivel/abastecimentos", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        data, origem, fornecedorId: origem === "POSTO" ? fornecedorId : null, ativoId: ativoId || null, veiculo: veiculo || null,
        itemId: itemId || null, combustivel: fd?.itens.find((i) => i.id === itemId)?.descricao ?? null,
        litros: l, valor: origem === "POSTO" ? v : null, leitura: numBR(leitura), motorista, centroCustoId: centroCustoId || null,
        documento, pagamento: origem === "POSTO" ? pagamento : "AVISTA", observacoes: obs,
        pagar: origem === "POSTO" && pagamento === "AVISTA" && jaPago ? { forma, contaBancariaId: conta, data } : null,
      }),
    }).catch(() => null);
    setSalvando(false);
    if (!r || !r.ok) return setErro((r ? (await r.json().catch(() => ({}))).error : null) ?? "Falha ao salvar.");
    onCriado();
  }

  if (!fd) return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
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
        <div className="space-y-1 col-span-2"><Label className={ROT}>Veículo / máquina</Label>
          <div className="grid grid-cols-2 gap-2">
            <ComboboxWithCreate options={opcoesAtivo} value={ativoId} onChange={(x) => { setAtivoId(x); if (x) setVeiculo(""); }} placeholder="Ativo da manutenção…" noneLabel="— digitar —" />
            <Input list="ab-veiculos" value={veiculo} onChange={(e) => { setVeiculo(e.target.value); if (e.target.value) setAtivoId(""); }} placeholder="ou digite (ex.: Strada, Mobi)" disabled={!!ativoId} />
            <datalist id="ab-veiculos">{fd.veiculos.map((x) => <option key={x} value={x} />)}</datalist>
          </div>
        </div>
        <div className="space-y-1"><Label className={ROT}>Combustível</Label>
          <SelectMenu value={itemId} options={fd.itens.map((i) => ({ value: i.id, label: i.descricao }))} onChange={setItemId} placeholder="Combustível…" />
        </div>
        <div className="space-y-1"><Label className={ROT}>Litros</Label><Input inputMode="decimal" value={litros} onChange={(e) => setLitros(e.target.value)} placeholder="0" /></div>
        {origem === "POSTO" && (
          <div className="space-y-1"><Label className={ROT}>Valor (R$)</Label>
            <Input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" />
            {precoLitro && <p className="text-[11px] text-muted-foreground">R$ {precoLitro.toFixed(3).replace(".", ",")} por litro</p>}
          </div>
        )}
        <div className="space-y-1"><Label className={ROT}>Hodômetro / horímetro</Label><Input inputMode="decimal" value={leitura} onChange={(e) => setLeitura(e.target.value)} placeholder="km ou horas" /></div>
        <div className="space-y-1"><Label className={ROT}>Motorista / operador</Label><Input value={motorista} onChange={(e) => setMotorista(e.target.value)} /></div>
        <div className="space-y-1"><Label className={ROT}>Centro de custo</Label>
          <ComboboxWithCreate options={fd.centros.map((c) => ({ value: c.id, label: `${c.codigo} ${c.nome}` }))} value={centroCustoId} onChange={setCentro} placeholder="Centro…" />
        </div>
        {origem === "POSTO" && <div className="space-y-1"><Label className={ROT}>Nº cupom / nota</Label><Input value={documento} onChange={(e) => setDocumento(e.target.value)} /></div>}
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
