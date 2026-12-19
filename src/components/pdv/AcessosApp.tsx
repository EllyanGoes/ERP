"use client";

// Configuração do PDV › quem entra no app do estoquista e do motorista.
import { useCallback, useEffect, useState } from "react";
import SelectMenu from "@/components/shared/SelectMenu";
import { cn } from "@/lib/utils";
import Popup from "./Popup";
import { pedir, Pilula } from "./Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

type Pessoa = { id: string; nome: string; cpf: string | null; ativo: boolean; estoquista: boolean; motorista: { id: string; nome: string } | null };
type Dados = { podeEditar: boolean; pessoas: Pessoa[]; motoristas: { id: string; nome: string; cpf: string | null; livre: boolean }[] };

export default function AcessosApp() {
  const [d, setD] = useState<Dados | null>(null);
  const [sel, setSel] = useState<Pessoa | "novo" | null>(null);
  const [f, setF] = useState({ nome: "", cpf: "", senha: "", estoquista: false, motoristaId: "", ativo: true });
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  const carregar = useCallback(async () => { const r = await pedir<Dados>("/api/pdv/app/acessos"); if (r.ok) setD(r.data); }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  function abrir(p: Pessoa | "novo") { setErro(""); setF(p === "novo" ? { nome: "", cpf: "", senha: "", estoquista: false, motoristaId: "", ativo: true } : { nome: p.nome, cpf: "", senha: "", estoquista: p.estoquista, motoristaId: p.motorista?.id ?? "", ativo: p.ativo }); setSel(p); }
  async function salvar() {
    setIndo(true); setErro("");
    const r = await pedir("/api/pdv/app/acessos", { id: sel === "novo" ? null : (sel as Pessoa).id, nome: f.nome, cpf: f.cpf || undefined, senha: f.senha || null, estoquista: f.estoquista, motoristaId: f.motoristaId || null, ativo: f.ativo });
    setIndo(false); if (r.ok) { setSel(null); void carregar(); } else setErro(r.erro);
  }
  if (!d) return null;
  const mots = d.motoristas.filter((m) => m.livre || m.id === f.motoristaId);
  const campo = cn(CAMPO, "h-11 font-normal"), L = "block space-y-1 text-sm font-semibold";
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><h2 className="font-bold">Acesso aos aplicativos</h2><p className="text-sm text-muted-foreground">No celular, abra <span className="font-semibold text-foreground">{typeof window === "undefined" ? "" : window.location.host}/campo</span> e entre com CPF e senha. Depois, use &quot;Adicionar à tela inicial&quot;.</p></div>{d.podeEditar && <button type="button" className={PRIMARIO} onClick={() => abrir("novo")}>Dar acesso</button>}</div>
      {d.pessoas.length === 0 ? <p className="text-sm text-muted-foreground">Ninguém tem acesso ainda.{d.podeEditar ? "" : " O administrador do ERP cria os acessos."}</p> : <ul className="divide-y divide-border border-y border-border">{d.pessoas.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-3 py-2 text-sm"><span className={cn("min-w-40 flex-1 font-semibold", !p.ativo && "text-muted-foreground line-through")}>{p.nome}<span className="block text-xs font-normal text-muted-foreground">{p.cpf ?? "Sem CPF: não entra no app"}</span></span>{p.estoquista && <Pilula cor="azul">Estoquista</Pilula>}{p.motorista && <Pilula cor="verde">Motorista</Pilula>}{d.podeEditar && <button type="button" className={cn(SECUNDARIO, "min-h-9")} onClick={() => abrir(p)}>Editar</button>}</li>)}</ul>}
      {sel && <Popup titulo={sel === "novo" ? "Dar acesso ao aplicativo" : `Acesso de ${(sel as Pessoa).nome}`} fechar={() => setSel(null)}>
        <div className="space-y-4">
          <label className={L}>Nome<input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} className={campo} /></label>
          <div className="grid gap-3 sm:grid-cols-2"><label className={L}>CPF<input inputMode="numeric" value={f.cpf} maxLength={14} placeholder={sel === "novo" ? "" : "Deixe vazio para manter"} onChange={(e) => setF({ ...f, cpf: e.target.value.replace(/[^0-9.-]/g, "") })} className={campo} /></label><label className={L}>Senha<input type="password" autoComplete="new-password" value={f.senha} placeholder={sel === "novo" ? "Ao menos 6 caracteres" : "Deixe vazio para manter"} onChange={(e) => setF({ ...f, senha: e.target.value })} className={campo} /></label></div>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold"><input type="checkbox" className="h-5 w-5" checked={f.estoquista} onChange={(e) => setF({ ...f, estoquista: e.target.checked })} />É estoquista</label>
          <div className={L}><span>É o motorista</span><SelectMenu value={f.motoristaId} title="Motorista" triggerClassName="h-11 w-full rounded-lg font-normal" onChange={(v) => { const m = d.motoristas.find((x) => x.id === v); setF({ ...f, motoristaId: v, nome: f.nome || m?.nome || "", cpf: f.cpf || (sel === "novo" ? m?.cpf ?? "" : "") }); }} options={[{ value: "", label: "Não é motorista" }, ...mots.map((m) => ({ value: m.id, label: m.nome }))]} /><span className="block font-normal text-muted-foreground">Ele vê só as cargas dele. O cadastro fica em Faturamento, Motoristas.</span></div>
          {sel !== "novo" && <label className="flex min-h-11 items-center gap-3 text-sm font-semibold"><input type="checkbox" className="h-5 w-5" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} />Acesso ativo</label>}
          {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
          <div className="flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={() => setSel(null)}>Cancelar</button><button type="button" disabled={indo} className={PRIMARIO} onClick={() => void salvar()}>{indo ? "Salvando…" : "Salvar"}</button></div>
        </div></Popup>}
    </section>
  );
}
