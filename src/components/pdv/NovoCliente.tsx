"use client";

// Cadastro de cliente no PDV (pedido e PDV › Clientes), com os mesmos campos do
// cadastro do ERP. No programa do PDV sem internet, fica no aparelho e vai para
// o ERP antes da primeira venda dele.
import { useState } from "react";
import { lerDados, salvarClienteNovo } from "@/lib/pdv/banco";
import { chamar } from "@/lib/pdv/envio";
import { noPrograma } from "@/lib/pdv/leitura";
import { documentoValido, formatarDocumento, soDigitos } from "@/lib/cpf-cnpj";
import { aplicarCep, useCepAuto } from "@/lib/cep";
import SelectMenu from "@/components/shared/SelectMenu";
import type { PdvClienteNovo } from "@/lib/pdv/tipos";
import { cn } from "@/lib/utils";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

export type ClienteCriado = { id: string; nome: string; doc: string; aviso: string | null; tipo?: "REVENDEDOR" | null };
type Dados = PdvClienteNovo["dados"];

const UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];
const VAZIO: Required<Dados> = {
  tipoPessoa: "FISICA", nome: "", nomeFantasia: "", cpfCnpj: "", ie: "", email: "", telefone: "", celular: "",
  cep: "", logradouro: "", numero: "", complemento: "", bairro: "", cidade: "", estado: "", observacoes: "", tipoCliente: "CONSUMIDOR",
};

export default function NovoCliente({ nomeInicial = "", celularInicial = "", terminalId, aoCriar, cancelar }: {
  nomeInicial?: string; celularInicial?: string; terminalId?: string; aoCriar: (c: ClienteCriado) => void; cancelar: () => void;
}) {
  const [f, setF] = useState<Required<Dados>>({ ...VAZIO, nome: nomeInicial, celular: celularInicial });
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const pf = f.tipoPessoa === "FISICA";
  const cepBusca = useCepAuto(f.cep, (e) => setF((x) => aplicarCep(x, e)));
  const digitos = soDigitos(f.cpfCnpj);
  const tamanhoOk = digitos.length === (pf ? 11 : 14);
  const docRuim = digitos.length > 0 && (!tamanhoOk || !documentoValido(digitos));
  const emailRuim = !!f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email);
  // PF: nome + um contato (CPF só se o cliente quiser dar). PJ: razão social + CNPJ.
  const temContato = soDigitos(f.celular).length >= 10 || soDigitos(f.telefone).length >= 10;
  const docOk = pf ? digitos.length === 0 || (tamanhoOk && documentoValido(digitos)) : tamanhoOk && documentoValido(digitos);
  const pronto = f.nome.trim().length >= 2 && docOk && (!pf || temContato) && !emailRuim;
  const falta = f.nome.trim().length < 2 ? (pf ? "Informe o nome." : "Informe a razão social.")
    : !docOk ? (pf ? "Confira o CPF ou deixe em branco." : "Informe o CNPJ.")
    : pf && !temContato ? "Informe o celular ou o telefone com DDD." : emailRuim ? "Confira o e-mail." : "";

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setIndo(true); setErro("");
    const revenda = f.tipoCliente === "REVENDEDOR" ? "REVENDEDOR" as const : null;
    // No programa vale a empresa do aparelho, não a que está aberta no ERP.
    const terminal = terminalId ?? (noPrograma() ? (await lerDados())?.terminal.id : undefined);
    const res = navigator.onLine ? await chamar("/api/pdv/clientes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, terminalId: terminal }) }) : null;
    const j = await res?.json().catch(() => null);
    if (noPrograma() && (!res || res.status >= 500 || res.status === 401)) {
      try {
        const c = await salvarClienteNovo(f);
        setIndo(false);
        aoCriar({ id: c.id, nome: c.dados.nome, doc: digitos.slice(-4), tipo: revenda, aviso: `${c.dados.nome} está guardado neste aparelho e vai para o ERP quando houver internet.` });
        return;
      } catch { setErro("Não foi possível guardar neste aparelho. Tente de novo."); setIndo(false); return; }
    }
    setIndo(false);
    if (res?.ok && j?.data) aoCriar({ ...j.data, tipo: revenda });
    else setErro(!res ? "Sem internet. O cadastro de cliente precisa de conexão." : j?.error ?? "Não foi possível cadastrar.");
  }

  const campo = (rotulo: string, chave: keyof Dados, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, classe = "") => (
    <label className={cn("block space-y-1 text-sm font-semibold", classe)}>{rotulo}
      <input value={f[chave] ?? ""} onChange={(e) => setF((x) => ({ ...x, [chave]: e.target.value }))} className={cn(CAMPO, "h-10 font-normal")} {...extra} />
    </label>
  );
  const secao = "text-xs font-semibold uppercase tracking-wide text-muted-foreground";

  return (
    <form onSubmit={salvar} className="space-y-5">
      <fieldset className="space-y-3">
        <legend className={secao}>Dados cadastrais</legend>
        <div role="group" aria-label="Tipo de pessoa" className="flex gap-2">
          {(["FISICA", "JURIDICA"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={f.tipoPessoa === t} onClick={() => setF((x) => ({ ...x, tipoPessoa: t }))}
              className={cn("min-h-10 rounded-lg border px-4 text-sm font-semibold", f.tipoPessoa === t ? "border-blue-700 bg-blue-50 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "border-border bg-card hover:bg-muted")}>
              {t === "FISICA" ? "Pessoa física" : "Pessoa jurídica"}
            </button>
          ))}
          <span className="mx-1 w-px self-stretch bg-border" />
          {(["CONSUMIDOR", "REVENDEDOR"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={f.tipoCliente === t} onClick={() => setF((x) => ({ ...x, tipoCliente: t }))}
              title="Escolhe a tabela de preço do pedido (com entrega ou retirada)"
              className={cn("min-h-10 rounded-lg border px-4 text-sm font-semibold", f.tipoCliente === t ? "border-blue-700 bg-blue-50 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "border-border bg-card hover:bg-muted")}>
              {t === "CONSUMIDOR" ? "Consumidor" : "Revendedor"}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-6 gap-3">
          {campo(pf ? "Nome *" : "Razão social *", "nome", { autoFocus: true, maxLength: 150 }, "col-span-6 sm:col-span-4")}
          {campo(pf ? "CPF (opcional)" : "CNPJ *", "cpfCnpj", { inputMode: "numeric", maxLength: 18, onBlur: () => setF((x) => ({ ...x, cpfCnpj: formatarDocumento(x.cpfCnpj) })) }, "col-span-6 sm:col-span-2")}
          {campo(pf ? "Apelido (opcional)" : "Nome fantasia", "nomeFantasia", { maxLength: 150 }, "col-span-6 sm:col-span-4")}
          {campo(pf ? "RG / IE (opcional)" : "Inscrição estadual", "ie", { maxLength: 30 }, "col-span-6 sm:col-span-2")}
        </div>
        {docRuim && <p className="text-sm text-danger">Confira os números do {pf ? "CPF (11 dígitos)" : "CNPJ (14 dígitos)"}.</p>}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className={secao}>Contato</legend>
        <div className="grid grid-cols-6 gap-3">
          {campo(pf ? "Celular / WhatsApp *" : "Celular / WhatsApp", "celular", { inputMode: "tel", maxLength: 30, placeholder: "DDD + número" }, "col-span-3 sm:col-span-2")}
          {campo("Telefone", "telefone", { inputMode: "tel", maxLength: 30 }, "col-span-3 sm:col-span-2")}
          {campo("E-mail", "email", { type: "email", maxLength: 150 }, "col-span-6 sm:col-span-2")}
        </div>
        {pf && <p className="text-xs text-muted-foreground">Pessoa física: basta o celular ou o telefone (com DDD).</p>}
        {emailRuim && <p className="text-sm text-danger">Confira o e-mail.</p>}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className={secao}>Endereço</legend>
        <div className="grid grid-cols-6 gap-3">
          {campo("CEP", "cep", { inputMode: "numeric", maxLength: 9 }, "col-span-3 sm:col-span-2")}
          {campo("Rua", "logradouro", { maxLength: 150 }, "col-span-6 sm:col-span-3")}
          {campo("Número", "numero", { maxLength: 20 }, "col-span-3 sm:col-span-1")}
          {campo("Complemento", "complemento", { maxLength: 100 }, "col-span-3 sm:col-span-2")}
          {campo("Bairro", "bairro", { maxLength: 100 }, "col-span-6 sm:col-span-4")}
          {campo("Cidade", "cidade", { maxLength: 100 }, "col-span-4")}
          <div className="col-span-2 space-y-1 text-sm font-semibold">UF
            <SelectMenu value={f.estado} onChange={(v) => setF((x) => ({ ...x, estado: v }))} title="UF" placeholder="UF"
              options={UFS.map((u) => ({ value: u, label: u }))} triggerClassName="h-10" />
          </div>
        </div>
        {cepBusca && <p className="text-xs text-muted-foreground">{cepBusca === "buscando" ? "Buscando o endereço do CEP…" : cepBusca === "nao-achou" ? "CEP não encontrado: preencha o endereço." : ""}</p>}
      </fieldset>

      <label className="block space-y-1 text-sm font-semibold">Observações
        <textarea value={f.observacoes} onChange={(e) => setF((x) => ({ ...x, observacoes: e.target.value }))} maxLength={1000} rows={2} className={cn(CAMPO, "py-2 font-normal")} />
      </label>

      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!erro && falta && <p className="text-sm text-muted-foreground">Para cadastrar: {falta}</p>}
      <div className="flex gap-3">
        <button type="button" onClick={cancelar} className={SECUNDARIO}>Cancelar</button>
        <button type="submit" disabled={indo || !pronto} className={cn(PRIMARIO, "flex-1")}>{indo ? "Salvando…" : "Cadastrar cliente"}</button>
      </div>
    </form>
  );
}
