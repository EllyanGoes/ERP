"use client";

// Nova admissão (dentro do CreateDrawer). O CPF é a chave: se já existe cadastro
// inativo, vira recontratação (avisa se o último desligamento marcou "não recontratar").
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
import { ESCOLARIDADES, TIPOS_CONTRATO, cpfValido, formatarCpf, soDigitos } from "@/lib/rh-admissao-const";
import { TIPOS_DESLIGAMENTO } from "@/lib/rh-desligamento-const";
import { AlertTriangle, Loader2, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

type Cargo = { id: string; nome: string; setorId: string | null; sstFuncaoId: string | null; experienciaDias1: number; experienciaDias2: number; salarioMin: string | null; salarioMax: string | null; sstFuncao: { nome: string } | null };
type Opt = { id: string; nome: string };
type Existente = {
  id: string; nome: string; ativo: boolean; dataAdmissao: string | null; dataDemissao: string | null; cargo: string | null; setor: { nome: string } | null;
  rhDesligamentos: { numero: string; dataDesligamento: string; elegivelRecontratacao: boolean; motivoNaoElegivel: string | null; tipo: string }[];
  rhAdmissoes: { id: string; numero: string }[];
};

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
const brl = (v: string | null) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

/** Prefill vindo do recrutamento (proposta aceita): a candidatura é ligada à admissão ao salvar. */
export type AdmissaoInicial = {
  candidaturaId: string; cpf?: string | null; nome?: string; telefone?: string | null; email?: string | null;
  cargoId?: string | null; setorId?: string | null; salario?: string | null; inicio?: string | null; tipoContrato?: string | null;
};

export default function NovaAdmissao({ colaboradorInicial, inicial }: { colaboradorInicial?: string | null; inicial?: AdmissaoInicial | null }) {
  const router = useRouter();
  const drawer = useCreateDrawer();
  const [lk, setLk] = useState<{ cargos: Cargo[]; setores: Opt[]; horarios: Opt[]; usuarios: Opt[] }>({ cargos: [], setores: [], horarios: [], usuarios: [] });
  const [cpf, setCpf] = useState(inicial?.cpf ?? "");
  const [existente, setExistente] = useState<Existente | null>(null);
  const [buscandoCpf, setBuscandoCpf] = useState(false);
  const [nome, setNome] = useState(inicial?.nome ?? "");
  const [telefone, setTelefone] = useState(inicial?.telefone ?? "");
  const [email, setEmail] = useState(inicial?.email ?? "");
  const [tipoContrato, setTipoContrato] = useState(inicial?.tipoContrato ?? "EXPERIENCIA");
  const [cargoId, setCargoId] = useState(inicial?.cargoId ?? "");
  const [setorId, setSetorId] = useState(inicial?.setorId ?? "");
  const [salario, setSalario] = useState(inicial?.salario ?? "");
  const [inicio, setInicio] = useState(inicial?.inicio ?? "");
  const [horarioId, setHorarioId] = useState("");
  const [d1, setD1] = useState("45");
  const [d2, setD2] = useState("45");
  const [gestorId, setGestorId] = useState("");
  const [escolaridade, setEscolaridade] = useState("");
  const [valeTransporte, setValeTransporte] = useState("");
  const [numeroCalcado, setNumeroCalcado] = useState("");
  const [primeiroEmprego, setPrimeiroEmprego] = useState("");
  const [obs, setObs] = useState("");
  const [confirmarNaoElegivel, setConfirmarNaoElegivel] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => { fetch("/api/rh/admissoes/lookups").then((r) => r.json()).then((j) => j.data && setLk(j.data)).catch(() => {}); }, []);
  // "Recontratar" na ficha: chega com o colaborador — preenche o CPF dele.
  useEffect(() => {
    if (!colaboradorInicial) return;
    fetch(`/api/rh/admissoes/lookups?colaboradorId=${colaboradorInicial}`).then((r) => r.json()).then((j) => { if (j.data?.cpf) setCpf(j.data.cpf); }).catch(() => {});
  }, [colaboradorInicial]);

  // Busca o CPF quando completo.
  const cpfDig = soDigitos(cpf);
  useEffect(() => {
    setExistente(null); setConfirmarNaoElegivel(false);
    if (cpfDig.length !== 11 || !cpfValido(cpfDig)) return;
    setBuscandoCpf(true);
    fetch(`/api/rh/admissoes/lookups?cpf=${cpfDig}`).then((r) => r.json()).then((j) => {
      const e: Existente | null = j.data?.existente ?? null;
      setExistente(e);
      if (e) setNome(e.nome);
    }).finally(() => setBuscandoCpf(false));
  }, [cpfDig]);

  const contrato = TIPOS_CONTRATO[tipoContrato];
  const cargo = lk.cargos.find((c) => c.id === cargoId) ?? null;
  useEffect(() => {
    if (!cargo) return;
    if (!setorId && cargo.setorId) setSetorId(cargo.setorId);
    setD1(String(cargo.experienciaDias1)); setD2(String(cargo.experienciaDias2));
  }, [cargoId]); // eslint-disable-line react-hooks/exhaustive-deps

  const ultimo = existente?.rhDesligamentos[0];
  const bloqueado = !!existente && (existente.ativo || existente.rhAdmissoes.length > 0);
  const salarioForaFaixa = useMemo(() => {
    const v = Number(salario);
    if (!cargo || !salario || !v) return false;
    return (cargo.salarioMin != null && v < Number(cargo.salarioMin)) || (cargo.salarioMax != null && v > Number(cargo.salarioMax));
  }, [cargo, salario]);

  async function salvar() {
    setErro("");
    if (!cpfValido(cpf)) { setErro("CPF inválido."); return; }
    if (!nome.trim()) { setErro("Informe o nome."); return; }
    if (contrato?.funcionario && !cargoId) { setErro("Escolha o cargo."); return; }
    if (!inicio) { setErro("Informe a data prevista de início."); return; }
    setSalvando(true);
    const res = await fetch("/api/rh/admissoes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cpf, nome, telefone, email, tipoContrato, cargoId: cargoId || null, setorId: setorId || null, salario: salario || null, dataPrevistaInicio: inicio, horarioId: horarioId || null, experienciaDias1: d1, experienciaDias2: d2, gestorId: gestorId || null, observacoes: obs, escolaridade: escolaridade || null, valeTransporte: valeTransporte ? valeTransporte === "SIM" : null, numeroCalcado, primeiroEmprego: primeiroEmprego ? primeiroEmprego === "SIM" : null, confirmarNaoElegivel, candidaturaId: inicial?.candidaturaId ?? null }),
    });
    const j = await res.json().catch(() => ({}));
    setSalvando(false);
    if (!res.ok) { setErro(j.error || "Erro ao registrar."); return; }
    drawer?.aposCriar();
    router.push(`/rh/admissoes/${j.data.id}`);
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <div>
          <Label>CPF</Label>
          <div className="relative">
            <Input value={cpf} onChange={(e) => setCpf(e.target.value)} onBlur={() => cpfValido(cpf) && setCpf(formatarCpf(cpf))} placeholder="000.000.000-00" autoFocus />
            {buscandoCpf && <Loader2 className="w-4 h-4 animate-spin absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />}
          </div>
          {cpfDig.length === 11 && !cpfValido(cpfDig) && <p className="text-xs text-danger mt-1">CPF inválido.</p>}
        </div>
        <div className="col-span-2"><Label>Nome completo</Label><Input value={nome} onChange={(e) => setNome(e.target.value)} disabled={!!existente} /></div>
      </div>

      {existente && (
        <div className={cn("rounded-lg border p-3 text-sm", bloqueado || (ultimo && !ultimo.elegivelRecontratacao) ? "border-danger/40 bg-danger/5" : "border-info/40 bg-info/5")}>
          {existente.ativo ? <p className="text-danger">{existente.nome} já é colaborador ativo.</p>
            : existente.rhAdmissoes.length ? <p className="text-danger">Já existe a admissão {existente.rhAdmissoes[0].numero} em andamento para este CPF.</p>
            : <>
              <p className="flex items-center gap-1.5 font-medium"><RotateCcw className="w-4 h-4" /> Recontratação — {existente.nome} já trabalhou aqui</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {existente.cargo ?? "sem cargo"} · {existente.setor?.nome ?? "sem setor"} · admissão {fmt(existente.dataAdmissao)} · saída {fmt(existente.dataDemissao)}
                {ultimo && ` · ${TIPOS_DESLIGAMENTO[ultimo.tipo]?.label ?? ultimo.tipo} (${ultimo.numero})`}
              </p>
              {ultimo && !ultimo.elegivelRecontratacao && (
                <label className="mt-2 flex items-start gap-2 text-xs text-danger cursor-pointer">
                  <input type="checkbox" className="rounded mt-0.5" checked={confirmarNaoElegivel} onChange={(e) => setConfirmarNaoElegivel(e.target.checked)} />
                  <span><AlertTriangle className="w-3.5 h-3.5 inline mr-1" />Marcado como NÃO elegível à recontratação{ultimo.motivoNaoElegivel ? `: ${ultimo.motivoNaoElegivel}` : ""}. Marque para seguir mesmo assim.</span>
                </label>
              )}
            </>}
        </div>
      )}

      {!existente && <div className="grid grid-cols-2 gap-3">
        <div><Label>Telefone</Label><Input value={telefone} onChange={(e) => setTelefone(e.target.value)} /></div>
        <div><Label>E-mail</Label><Input value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      </div>}

      <div className="grid grid-cols-2 gap-3">
        <div><Label>Tipo de contrato</Label><SelectMenu value={tipoContrato} onChange={setTipoContrato} options={Object.entries(TIPOS_CONTRATO).map(([k, t]) => ({ value: k, label: t.label }))} /></div>
        <div><Label>Início previsto</Label><DatePicker value={inicio} onChange={setInicio} /></div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Cargo{!contrato?.funcionario && <span className="text-muted-foreground font-normal text-xs"> (opcional)</span>}</Label>
          <ComboboxWithCreate value={cargoId} onChange={setCargoId} menuMinWidth={320} createHref="/rh/cargos" createLabel="Cadastrar cargo"
            options={lk.cargos.map((c) => ({ value: c.id, label: c.nome }))} />
          {cargo && <p className="text-[11px] text-muted-foreground mt-1">Função SST: {cargo.sstFuncao?.nome ?? <span className="text-warning">sem vínculo — sem exames/EPIs sugeridos</span>} · faixa {brl(cargo.salarioMin)} a {brl(cargo.salarioMax)}</p>}
        </div>
        <div><Label>Setor</Label><ComboboxWithCreate value={setorId} onChange={setSetorId} options={lk.setores.map((s) => ({ value: s.id, label: s.nome }))} /></div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div><Label>Salário</Label><Input type="number" step="0.01" value={salario} onChange={(e) => setSalario(e.target.value)} />
          {salarioForaFaixa && <p className="text-[11px] text-warning mt-1">Fora da faixa do cargo.</p>}</div>
        <div><Label>Horário de trabalho</Label><ComboboxWithCreate value={horarioId} onChange={setHorarioId} options={lk.horarios.map((h) => ({ value: h.id, label: h.nome }))} /></div>
        <div><Label>Gestor direto</Label><ComboboxWithCreate value={gestorId} onChange={setGestorId} menuMinWidth={280} options={lk.usuarios.map((u) => ({ value: u.id, label: u.nome }))} /></div>
      </div>

      {contrato?.experiencia && (
        <div className="grid grid-cols-3 gap-3 items-end">
          <div><Label>Experiência (dias)</Label><Input type="number" value={d1} onChange={(e) => setD1(e.target.value)} /></div>
          <div><Label>Prorrogação (dias)</Label><Input type="number" value={d2} onChange={(e) => setD2(e.target.value)} /></div>
          <p className={cn("text-[11px] pb-2", Number(d1) + Number(d2) > 90 ? "text-danger" : "text-muted-foreground")}>Total {Number(d1) + Number(d2)} dias (máx. 90 — CLT art. 445). O gestor decide em cada marco.</p>
        </div>
      )}

      <div className="grid grid-cols-4 gap-3">
        <div><Label>Grau de instrução</Label><SelectMenu value={escolaridade} onChange={setEscolaridade} placeholder="—" options={Object.entries(ESCOLARIDADES).map(([value, label]) => ({ value, label }))} /></div>
        <div><Label>Vale-transporte</Label><SelectMenu value={valeTransporte} onChange={setValeTransporte} placeholder="—" options={[{ value: "SIM", label: "Opta" }, { value: "NAO", label: "Não opta" }]} /></div>
        <div><Label>Nº do calçado</Label><Input value={numeroCalcado} onChange={(e) => setNumeroCalcado(e.target.value)} placeholder="p/ a bota (EPI)" /></div>
        <div><Label>Emprego</Label><SelectMenu value={primeiroEmprego} onChange={setPrimeiroEmprego} placeholder="—" options={[{ value: "SIM", label: "1º emprego" }, { value: "NAO", label: "Reemprego" }]} /></div>
      </div>

      <div><Label>Observações</Label><Textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></div>
      <p className="text-xs text-muted-foreground">Ao registrar, o cadastro fica em <strong>pré-admissão</strong> (inativo) para o SST agendar o ASO admissional. Ele só vira colaborador ativo quando a admissão for concluída — com os documentos obrigatórios e o ASO apto.</p>

      {erro && <p className="text-sm text-danger">{erro}</p>}
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="outline" onClick={() => drawer?.fechar()}>Cancelar</Button>
        <Button onClick={salvar} disabled={salvando || bloqueado || (!!ultimo && !ultimo.elegivelRecontratacao && !confirmarNaoElegivel)}>{salvando ? "Registrando…" : "Registrar admissão"}</Button>
      </div>
    </div>
  );
}
