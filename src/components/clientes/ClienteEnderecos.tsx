"use client";

// Cadastro do cliente › endereços de entrega (além do principal): obras,
// filiais. O PDV oferece todos para escolher no frete CIF.
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import SelectMenu from "@/components/shared/SelectMenu";
import { cn } from "@/lib/utils";
import type { EnderecoCliente } from "@/lib/cliente-enderecos";
import { aplicarCep, useCepAuto } from "@/lib/cep";

const UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];
type Form = { apelido: string; cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; estado: string; referencia: string };
const VAZIO: Form = { apelido: "", cep: "", logradouro: "", numero: "", complemento: "", bairro: "", cidade: "", estado: "", referencia: "" };
const CAMPO = "h-9 w-full rounded-md border border-border bg-card px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

export function linhaEndereco(e: Pick<EnderecoCliente, "logradouro" | "numero" | "complemento" | "bairro" | "cidade" | "estado">): string {
  return [[e.logradouro, e.numero].filter(Boolean).join(", "), e.complemento, e.bairro, [e.cidade, e.estado].filter(Boolean).join("/")].filter(Boolean).join(" · ");
}

export default function ClienteEnderecos({ clienteId }: { clienteId: string }) {
  const [lista, setLista] = useState<EnderecoCliente[] | null>(null);
  const [editando, setEditando] = useState<{ id: string | null; f: Form } | null>(null);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    const r = await fetch(`/api/clientes/${clienteId}/enderecos`, { cache: "no-store" }).catch(() => null);
    const j = await r?.json().catch(() => null);
    setLista(r?.ok ? j.data : []);
  }, [clienteId]);
  useEffect(() => { void carregar(); }, [carregar]);

  async function salvar() {
    if (!editando) return;
    setSalvando(true); setErro("");
    const url = editando.id ? `/api/clientes/${clienteId}/enderecos/${editando.id}` : `/api/clientes/${clienteId}/enderecos`;
    const r = await fetch(url, { method: editando.id ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(editando.f) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    setSalvando(false);
    if (!r?.ok) { setErro(j?.error ?? "Não foi possível salvar o endereço."); return; }
    setEditando(null); void carregar();
  }
  async function remover(id: string) {
    setErro("");
    const r = await fetch(`/api/clientes/${clienteId}/enderecos/${id}`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) { setErro("Não foi possível remover o endereço."); return; }
    void carregar();
  }

  const cepBusca = useCepAuto(editando?.f.cep, (e) => setEditando((x) => x && { ...x, f: aplicarCep(x.f, e) }));
  const extras = (lista ?? []).filter((e) => !e.principal);
  const campo = (rotulo: string, k: keyof Form, classe = "", extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={cn("space-y-1 text-xs font-medium text-muted-foreground", classe)}>{rotulo}
      <input value={editando?.f[k] ?? ""} onChange={(e) => setEditando((x) => x && { ...x, f: { ...x.f, [k]: e.target.value } })} className={CAMPO} {...extra} />
    </label>
  );

  return (
    <div className="space-y-3 px-5 py-4">
      {lista === null ? <p className="text-sm text-muted-foreground">Carregando…</p>
        : extras.length === 0 && !editando ? <p className="text-sm text-muted-foreground">Nenhum endereço de entrega além do principal. Obras e filiais cadastradas aqui aparecem para escolher no pedido (frete CIF).</p>
        : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {extras.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  {e.apelido && <p className="font-semibold">{e.apelido}</p>}
                  <p className={e.apelido ? "text-muted-foreground" : "font-medium"}>{linhaEndereco(e)}</p>
                  {e.referencia && <p className="text-xs text-muted-foreground">{e.referencia}</p>}
                </div>
                <Button variant="outline" size="sm" onClick={() => setEditando({ id: e.id, f: { apelido: e.apelido ?? "", cep: e.cep ?? "", logradouro: e.logradouro ?? "", numero: e.numero ?? "", complemento: e.complemento ?? "", bairro: e.bairro ?? "", cidade: e.cidade ?? "", estado: e.estado ?? "", referencia: e.referencia ?? "" } })}>Editar</Button>
                <Button variant="outline" size="sm" className="text-danger" onClick={() => void remover(e.id)}>Remover</Button>
              </li>
            ))}
          </ul>
        )}
      {editando ? (
        <div className="space-y-3 rounded-lg border border-border p-3">
          <div className="grid grid-cols-6 gap-3">
            {campo("Apelido (ex.: Obra Centro)", "apelido", "col-span-6 sm:col-span-3", { maxLength: 60 })}
            {campo("CEP", "cep", "col-span-3 sm:col-span-1", { maxLength: 9, inputMode: "numeric" })}
            {campo("Rua *", "logradouro", "col-span-6 sm:col-span-4", { maxLength: 150 })}
            {campo("Número", "numero", "col-span-3 sm:col-span-1", { maxLength: 20 })}
            {campo("Complemento", "complemento", "col-span-3 sm:col-span-1", { maxLength: 100 })}
            {campo("Bairro", "bairro", "col-span-3 sm:col-span-2", { maxLength: 100 })}
            {campo("Cidade", "cidade", "col-span-3 sm:col-span-2", { maxLength: 100 })}
            <div className="col-span-3 space-y-1 text-xs font-medium text-muted-foreground sm:col-span-2">UF
              <SelectMenu value={editando.f.estado} onChange={(v) => setEditando((x) => x && { ...x, f: { ...x.f, estado: v } })} placeholder="UF" title="UF" triggerClassName="h-9 w-full"
                options={UFS.map((u) => ({ value: u, label: u }))} />
            </div>
            {campo("Referência e quem recebe", "referencia", "col-span-6", { maxLength: 200 })}
            {cepBusca && <p className="col-span-6 text-xs text-muted-foreground">{cepBusca === "buscando" ? "Buscando o endereço do CEP…" : cepBusca === "nao-achou" ? "CEP não encontrado: preencha o endereço." : ""}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => { setEditando(null); setErro(""); }}>Cancelar</Button>
            <Button size="sm" disabled={salvando || !editando.f.logradouro.trim()} onClick={() => void salvar()}>{salvando ? "Salvando…" : "Salvar endereço"}</Button>
          </div>
        </div>
      ) : (
        <Button variant="outline" size="sm" onClick={() => setEditando({ id: null, f: VAZIO })}>Adicionar endereço de entrega</Button>
      )}
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
    </div>
  );
}
