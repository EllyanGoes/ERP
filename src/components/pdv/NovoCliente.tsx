"use client";

// Cadastro rápido de cliente, no Balcão e em PDV › Clientes. Precisa de
// internet: o cadastro é único no grupo e o ERP confere o documento.
import { useState } from "react";
import { chamar } from "@/lib/pdv/envio";
import { documentoValido, formatarDocumento, soDigitos } from "@/lib/cpf-cnpj";
import { cn } from "@/lib/utils";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

export type ClienteCriado = { id: string; nome: string; doc: string; aviso: string | null };

export default function NovoCliente({ nomeInicial = "", terminalId, aoCriar, cancelar }: {
  nomeInicial?: string; terminalId?: string; aoCriar: (c: ClienteCriado) => void; cancelar: () => void;
}) {
  const [f, setF] = useState({ nome: nomeInicial, cpfCnpj: "", telefone: "", logradouro: "", numero: "", bairro: "", cidade: "", estado: "" });
  const [comEndereco, setComEndereco] = useState(false);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const digitos = soDigitos(f.cpfCnpj);
  const docRuim = (digitos.length === 11 || digitos.length >= 14) && !documentoValido(digitos);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setIndo(true); setErro("");
    const res = await chamar("/api/pdv/clientes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, terminalId }) });
    const j = await res?.json().catch(() => null);
    setIndo(false);
    if (res?.ok && j?.data) aoCriar(j.data);
    else setErro(!res ? "Sem internet. O cadastro de cliente precisa de conexão." : j?.error ?? "Não foi possível cadastrar.");
  }
  const campo = (rotulo: string, chave: keyof typeof f, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, classe = "") => (
    <label className={cn("block space-y-1.5 text-sm font-semibold", classe)}>{rotulo}
      <input value={f[chave]} onChange={(e) => setF((x) => ({ ...x, [chave]: e.target.value }))} className={cn(CAMPO, "h-11 font-normal")} {...extra} />
    </label>
  );
  return (
    <form onSubmit={salvar} className="space-y-4">
      {campo("Nome", "nome", { autoFocus: true, maxLength: 150 })}
      {campo("CPF ou CNPJ", "cpfCnpj", { inputMode: "numeric", maxLength: 18, onBlur: () => setF((x) => ({ ...x, cpfCnpj: formatarDocumento(x.cpfCnpj) })) })}
      {docRuim && <p className="text-sm text-danger">Confira os números do documento.</p>}
      {campo("Celular (opcional)", "telefone", { inputMode: "tel", maxLength: 30 })}
      {comEndereco ? (
        <div className="grid grid-cols-6 gap-3">
          {campo("Rua", "logradouro", { maxLength: 150 }, "col-span-4")}{campo("Número", "numero", { maxLength: 20 }, "col-span-2")}
          {campo("Bairro", "bairro", { maxLength: 100 }, "col-span-6")}
          {campo("Cidade", "cidade", { maxLength: 100 }, "col-span-4")}{campo("UF", "estado", { maxLength: 2 }, "col-span-2")}
        </div>
      ) : <button type="button" className="min-h-11 text-sm font-semibold text-info hover:underline" onClick={() => setComEndereco(true)}>Pôr endereço de entrega</button>}
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      <div className="flex gap-3">
        <button type="button" onClick={cancelar} className={SECUNDARIO}>Voltar</button>
        <button type="submit" disabled={indo || f.nome.trim().length < 2 || !documentoValido(digitos)} className={cn(PRIMARIO, "flex-1")}>{indo ? "Salvando…" : "Cadastrar cliente"}</button>
      </div>
    </form>
  );
}
