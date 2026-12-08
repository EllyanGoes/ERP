"use client";

// Formulário de novo desligamento (dentro do CreateDrawer). Iniciativa da
// empresa vai para aprovação (fluxo DESLIGAMENTO); pedido de demissão e fim de
// experiência/contrato entram direto em andamento.
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import SelectMenu from "@/components/shared/SelectMenu";
import DatePicker from "@/components/shared/DatePicker";
import { useCreateDrawer } from "@/components/shared/CreateDrawer";
import { AVISO_PREVIO, PRAZO_RESCISAO_DIAS, TIPOS_DESLIGAMENTO, avisoDiasSugerido } from "@/lib/rh-desligamento-const";
import { AlertTriangle, ShieldCheck } from "lucide-react";

type Colab = {
  id: string; nome: string; ativo: boolean; cargo: string | null; tipoColaborador: string; dataAdmissao: string | null; dataDemissao: string | null; usuarioId: string | null;
  setor: { nome: string } | null; cargoCadastro: { nome: string } | null; rhDesligamentos: { id: string; numero: string }[];
};

const hoje = () => new Date().toISOString().slice(0, 10);
const addDias = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");

export default function NovoDesligamento({ colaboradorInicial }: { colaboradorInicial?: string | null }) {
  const router = useRouter();
  const drawer = useCreateDrawer();
  const [colabs, setColabs] = useState<Colab[]>([]);
  const [colabId, setColabId] = useState(colaboradorInicial ?? "");
  const [tipo, setTipo] = useState("");
  const [aviso, setAviso] = useState("");
  const [avisoDias, setAvisoDias] = useState("");
  const [comunicacao, setComunicacao] = useState(hoje());
  const [ultimoDia, setUltimoDia] = useState("");
  const [desligamento, setDesligamento] = useState(hoje());
  const [desligEditado, setDesligEditado] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [elegivel, setElegivel] = useState(true);
  const [motivoNaoElegivel, setMotivoNaoElegivel] = useState("");
  const [obs, setObs] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => { fetch("/api/rh/desligamentos/lookups").then((r) => r.json()).then((j) => setColabs(j.data?.colaboradores ?? [])).catch(() => {}); }, []);

  const colab = colabs.find((c) => c.id === colabId) ?? null;
  const funcionario = colab ? colab.tipoColaborador === "FUNCIONARIO" : true;
  const def = tipo ? TIPOS_DESLIGAMENTO[tipo] : null;
  const temAviso = !!def?.aviso && funcionario;
  const sugerido = useMemo(() => avisoDiasSugerido(colab?.dataAdmissao ? new Date(colab.dataAdmissao) : null, new Date(`${comunicacao}T12:00:00Z`)), [colab, comunicacao]);

  // Tipos possíveis p/ o vínculo (diarista/prestador: fluxo simplificado).
  const tipos = Object.entries(TIPOS_DESLIGAMENTO).filter(([k]) => (funcionario ? k !== "FIM_PRESTACAO" : k === "FIM_PRESTACAO" || k === "FALECIMENTO"));
  useEffect(() => { if (tipo && !tipos.some(([k]) => k === tipo)) setTipo(""); }, [funcionario]); // eslint-disable-line react-hooks/exhaustive-deps

  // Data do desligamento sugerida: aviso trabalhado = comunicação + dias − 1; senão = comunicação.
  useEffect(() => {
    if (desligEditado) return;
    const dias = Number(avisoDias || sugerido);
    setDesligamento(temAviso && aviso === "TRABALHADO" ? addDias(comunicacao, dias - 1) : comunicacao);
  }, [comunicacao, aviso, avisoDias, sugerido, temAviso, desligEditado]);

  async function salvar() {
    setErro("");
    if (!colabId) { setErro("Escolha o colaborador."); return; }
    if (!tipo) { setErro("Escolha o tipo de desligamento."); return; }
    if (temAviso && !aviso) { setErro("Informe o aviso prévio."); return; }
    if (!elegivel && !motivoNaoElegivel.trim()) { setErro("Informe por que não é elegível à recontratação."); return; }
    setSalvando(true);
    const res = await fetch("/api/rh/desligamentos", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        colaboradorId: colabId, tipo, avisoPrevio: temAviso ? aviso : null, avisoDias: temAviso ? (avisoDias || sugerido) : null,
        dataComunicacao: comunicacao, ultimoDiaTrabalhado: ultimoDia || null, dataDesligamento: desligamento,
        motivoResumo: motivo, elegivelRecontratacao: elegivel, motivoNaoElegivel, observacoes: obs,
      }),
    });
    const j = await res.json().catch(() => ({}));
    setSalvando(false);
    if (!res.ok) { setErro(j.error || "Erro ao registrar."); return; }
    drawer?.aposCriar();
    router.push(`/rh/desligamentos/${j.data.id}`);
  }

  return (
    <div className="space-y-4">
      <div>
        <Label>Colaborador</Label>
        <ComboboxWithCreate value={colabId} onChange={setColabId} allowNone={false} placeholder="Buscar colaborador…" menuMinWidth={380}
          options={colabs.map((c) => ({ value: c.id, label: c.nome, group: c.ativo ? (c.tipoColaborador === "FUNCIONARIO" ? "Funcionários" : "Diaristas / prestadores") : "Já inativos (registro retroativo)" }))} />
        {colab && (
          <p className="mt-1 text-xs text-muted-foreground">
            {colab.cargoCadastro?.nome ?? colab.cargo ?? "sem cargo"} · {colab.setor?.nome ?? "sem setor"} · admissão {fmt(colab.dataAdmissao)}
            {!funcionario && " · diarista/prestador (fluxo simplificado: sem aviso, ASO e rescisão)"}
            {colab.usuarioId && " · tem usuário no ERP"}
          </p>
        )}
        {colab && colab.rhDesligamentos.length > 0 && <p className="mt-1 text-xs text-danger">Já existe o {colab.rhDesligamentos[0].numero} em aberto para este colaborador.</p>}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div><Label>Tipo</Label><SelectMenu value={tipo} onChange={setTipo} placeholder="Selecionar…" options={tipos.map(([k, t]) => ({ value: k, label: t.label }))} /></div>
        <div className="flex items-end">
          {def && (def.aprovacao
            ? <p className="text-xs text-warning flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> Iniciativa da empresa: vai para aprovação.</p>
            : <p className="text-xs text-muted-foreground flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5" /> Entra direto em andamento (sem aprovação).</p>)}
        </div>
      </div>

      {temAviso && (
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Aviso prévio</Label><SelectMenu value={aviso} onChange={setAviso} placeholder="Selecionar…" options={Object.entries(AVISO_PREVIO).filter(([k]) => k !== "NAO_SE_APLICA").map(([k, l]) => ({ value: k, label: l }))} /></div>
          <div><Label>Dias de aviso <span className="text-muted-foreground font-normal text-xs">(sugerido {sugerido} — Lei 12.506)</span></Label>
            <Input type="number" min={30} max={90} value={avisoDias} onChange={(e) => setAvisoDias(e.target.value)} placeholder={String(sugerido)} /></div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <div><Label>Comunicação</Label><DatePicker value={comunicacao} onChange={(v) => setComunicacao(v || hoje())} /></div>
        <div><Label>Último dia trabalhado</Label><DatePicker value={ultimoDia} onChange={setUltimoDia} /></div>
        <div><Label>Desligamento (término)</Label><DatePicker value={desligamento} onChange={(v) => { setDesligEditado(true); setDesligamento(v || comunicacao); }} /></div>
      </div>
      {funcionario && <p className="text-xs text-muted-foreground -mt-2">Rescisão deve ser paga até <span className="font-medium text-foreground">{fmt(addDias(desligamento, PRAZO_RESCISAO_DIAS))}</span> (10 dias do término, CLT art. 477 §6º). O colaborador fica inativo a partir da data do desligamento.</p>}

      <div><Label>Resumo do motivo <span className="text-muted-foreground font-normal text-xs">(interno — a entrevista registra o motivo do colaborador)</span></Label>
        <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} /></div>

      <div className="rounded-lg border border-border p-3 space-y-2">
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input type="checkbox" className="rounded" checked={elegivel} onChange={(e) => setElegivel(e.target.checked)} />
          Elegível para recontratação
        </label>
        {!elegivel && <Input value={motivoNaoElegivel} onChange={(e) => setMotivoNaoElegivel(e.target.value)} placeholder="Por quê? (aparece só para o RH se ele se candidatar de novo)" />}
      </div>

      <div><Label>Observações</Label><Input value={obs} onChange={(e) => setObs(e.target.value)} autoComplete="off" /></div>

      {erro && <p className="text-sm text-danger">{erro}</p>}
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="outline" onClick={() => drawer?.fechar()}>Cancelar</Button>
        <Button onClick={salvar} disabled={salvando}>{salvando ? "Registrando…" : def?.aprovacao ? "Enviar para aprovação" : "Registrar desligamento"}</Button>
      </div>
    </div>
  );
}
