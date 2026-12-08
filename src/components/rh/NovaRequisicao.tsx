"use client";

// Formulário da requisição de vaga (drawer). Vindo de um desligamento
// (?substituir=<colaboradorId>), já chega como substituição com cargo/setor de quem sai.
import { useEffect, useMemo, useState } from "react";
import SelectMenu from "@/components/shared/SelectMenu";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import DatePicker from "@/components/shared/DatePicker";
import { useCreateDrawer } from "@/components/shared/CreateDrawer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TIPOS_CONTRATO } from "@/lib/rh-admissao-const";
import { MOTIVOS_VAGA } from "@/lib/rh-recrutamento-const";

type Cargo = { id: string; nome: string; setorId: string | null; salarioMin: string | null; salarioMax: string | null };
type Colab = { id: string; nome: string; ativo: boolean; cargoId: string | null; setorId: string | null };
const brl = (v: string | null) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

export default function NovaRequisicao({ substituir, desligamentoId }: { substituir?: string | null; desligamentoId?: string | null }) {
  const drawer = useCreateDrawer();
  const [lk, setLk] = useState<{ cargos: Cargo[]; setores: { id: string; nome: string }[]; colaboradores: Colab[] }>({ cargos: [], setores: [], colaboradores: [] });
  const [motivo, setMotivo] = useState(substituir ? "SUBSTITUICAO" : "AUMENTO_QUADRO");
  const [substitui, setSubstitui] = useState(substituir ?? "");
  const [cargoId, setCargoId] = useState("");
  const [setorId, setSetorId] = useState("");
  const [quantidade, setQuantidade] = useState("1");
  const [tipoContrato, setTipoContrato] = useState("EXPERIENCIA");
  const [salario, setSalario] = useState("");
  const [dataDesejada, setDataDesejada] = useState("");
  const [justificativa, setJustificativa] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => { fetch("/api/rh/requisicoes/lookups").then((r) => r.json()).then((j) => j.data && setLk(j.data)).catch(() => {}); }, []);
  // Substituição: cargo e setor de quem sai.
  useEffect(() => {
    const c = lk.colaboradores.find((x) => x.id === substitui);
    if (!c) return;
    if (c.cargoId) setCargoId(c.cargoId);
    if (c.setorId) setSetorId(c.setorId);
  }, [substitui, lk.colaboradores]);
  const cargo = lk.cargos.find((c) => c.id === cargoId) ?? null;
  useEffect(() => { if (cargo?.setorId && !setorId) setSetorId(cargo.setorId); }, [cargoId]); // eslint-disable-line react-hooks/exhaustive-deps
  const fora = useMemo(() => {
    const v = Number(salario);
    if (!cargo || !v) return false;
    return (cargo.salarioMin != null && v < Number(cargo.salarioMin)) || (cargo.salarioMax != null && v > Number(cargo.salarioMax));
  }, [cargo, salario]);

  async function salvar() {
    setErro("");
    if (!cargoId) { setErro("Escolha o cargo."); return; }
    if (motivo === "SUBSTITUICAO" && !substitui) { setErro("Escolha quem está sendo substituído."); return; }
    if (fora && !justificativa.trim()) { setErro("Salário fora da faixa: escreva a justificativa."); return; }
    setSalvando(true);
    const r = await fetch("/api/rh/requisicoes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cargoId, setorId: setorId || null, quantidade, motivo, substituiColaboradorId: substitui || null, desligamentoId: desligamentoId ?? null, salarioProposto: salario || null, tipoContrato, justificativa, dataDesejada: dataDesejada || null }),
    });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setErro(j.error || "Erro ao salvar."); return; }
    drawer?.aposCriar();
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div><Label>Motivo</Label><SelectMenu value={motivo} onChange={setMotivo} options={Object.entries(MOTIVOS_VAGA).map(([value, label]) => ({ value, label }))} /></div>
        {motivo === "SUBSTITUICAO" ? (
          <div><Label>Substitui</Label><ComboboxWithCreate value={substitui} onChange={setSubstitui} placeholder="Quem está saindo…"
            options={lk.colaboradores.map((c) => ({ value: c.id, label: c.ativo ? c.nome : `${c.nome} (desligado)` }))} /></div>
        ) : <div />}
        <div><Label>Cargo</Label><ComboboxWithCreate value={cargoId} onChange={setCargoId} placeholder="Cargo…" options={lk.cargos.map((c) => ({ value: c.id, label: c.nome }))} />
          {cargo && (cargo.salarioMin || cargo.salarioMax) && <p className="text-[11px] text-muted-foreground mt-1">Faixa: {brl(cargo.salarioMin)} a {brl(cargo.salarioMax)}</p>}</div>
        <div><Label>Setor</Label><ComboboxWithCreate value={setorId} onChange={setSetorId} placeholder="Setor…" allowNone options={lk.setores.map((s) => ({ value: s.id, label: s.nome }))} /></div>
        <div><Label>Quantidade</Label><Input type="number" min={1} value={quantidade} onChange={(e) => setQuantidade(e.target.value)} /></div>
        <div><Label>Contrato</Label><SelectMenu value={tipoContrato} onChange={setTipoContrato} options={Object.entries(TIPOS_CONTRATO).map(([value, d]) => ({ value, label: d.label }))} /></div>
        <div><Label>Salário proposto</Label><Input type="number" step="0.01" value={salario} onChange={(e) => setSalario(e.target.value)} />
          {fora && <p className="text-[11px] text-warning mt-1">Fora da faixa do cargo — o aprovador verá em destaque.</p>}</div>
        <div><Label>Para quando</Label><DatePicker value={dataDesejada} onChange={setDataDesejada} /></div>
      </div>
      <div><Label>Justificativa{fora ? " *" : ""}</Label><Textarea rows={3} value={justificativa} onChange={(e) => setJustificativa(e.target.value)} placeholder="Por que a vaga é necessária" /></div>
      {erro && <p className="text-sm text-danger">{erro}</p>}
      <div className="flex justify-end"><Button onClick={salvar} disabled={salvando}>{salvando ? "Enviando…" : "Enviar requisição"}</Button></div>
    </div>
  );
}
