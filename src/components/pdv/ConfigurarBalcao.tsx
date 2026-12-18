"use client";

// ERP › PDV › Configuração do PDV: padrões da empresa, aparelhos e como
// instalar. Se o pedido fatura ou vai para o caixa é perguntado na finalização.
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import SelectMenu from "@/components/shared/SelectMenu";
import { decimalToNumber, parseDecimal } from "@/lib/utils";
import { temChave } from "@/lib/nav-menu";
import { useSession } from "@/lib/session-context";
import Aparelhos from "./Aparelhos";

type Opcao = { id: string; nome?: string; codigo?: string | null; descricao?: string };
type Terminal = { id: string; numero: number; nome: string; ativo: boolean; ultimoAcessoEm: string | null };
type Dados = {
  config: { naturezaFinanceiraId: string | null; naturezaRevendaId?: string | null; tabelaPrecoId: string | null; condicaoVistaId: string | null; condicaoPrazoId: string | null; permitePrazo: boolean; permiteCredito: boolean; modoPadrao?: string; saidaPadrao?: string; descontoMaxPct: unknown } | null;
  naturezas: Opcao[]; tabelas: Opcao[]; condicoes: Opcao[]; terminais: Terminal[];
};

const rotulo = (o: Opcao) => [o.codigo, o.nome ?? o.descricao].filter(Boolean).join(" — ");

export default function ConfigurarBalcao({ aoSalvar }: { aoSalvar: () => void }) {
  const [d, setD] = useState<Dados | null>(null);
  const [f, setF] = useState({ naturezaFinanceiraId: "", naturezaRevendaId: "", tabelaPrecoId: "", condicaoVistaId: "", condicaoPrazoId: "", permitePrazo: false, permiteCredito: true, saidaPadrao: "DEPOSITO", descontoMaxPct: "5" });
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const { user } = useSession();
  const podeEditar = temChave(user, "pdv.configuracao.editar");

  const carregar = useCallback(async () => {
    const res = await fetch("/api/pdv/config").catch(() => null);
    const j = await res?.json().catch(() => null);
    if (!res?.ok) { setMsg({ ok: false, texto: j?.error ?? "Não foi possível carregar. Atualize a página." }); return; }
    setD(j.data);
    const c = j.data.config;
    if (c) setF({
      naturezaFinanceiraId: c.naturezaFinanceiraId ?? "", naturezaRevendaId: c.naturezaRevendaId ?? "", tabelaPrecoId: c.tabelaPrecoId ?? "",
      condicaoVistaId: c.condicaoVistaId ?? "", condicaoPrazoId: c.condicaoPrazoId ?? "",
      permitePrazo: c.permitePrazo, permiteCredito: c.permiteCredito, saidaPadrao: c.saidaPadrao === "AGORA" ? "AGORA" : "DEPOSITO", descontoMaxPct: decimalToNumber(c.descontoMaxPct).toString().replace(".", ","),
    });
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  async function salvar() {
    setSalvando(true); setMsg(null);
    try {
      const res = await fetch("/api/pdv/config", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, descontoMaxPct: parseDecimal(f.descontoMaxPct) || 0, tabelaPrecoId: f.tabelaPrecoId || null, naturezaRevendaId: f.naturezaRevendaId || null, condicaoPrazoId: f.condicaoPrazoId || null }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) aoSalvar();
      setMsg(res.ok ? { ok: true, texto: "Padrões salvos. Os aparelhos conectados atualizam em até 5 minutos." } : { ok: false, texto: j.error ?? "Não foi possível salvar." });
    } catch { setMsg({ ok: false, texto: "Sem conexão. Tente de novo." }); }
    finally { setSalvando(false); }
  }

  const campo = (label: string, chave: "naturezaFinanceiraId" | "naturezaRevendaId" | "tabelaPrecoId" | "condicaoVistaId" | "condicaoPrazoId", opcoes: Opcao[], vazio: string, dica: string) => (
    <label className="space-y-1.5">
      <span className="text-sm font-semibold text-foreground">{label}</span>
      <ComboboxWithCreate value={f[chave]} onChange={(v) => setF((x) => ({ ...x, [chave]: v }))} noneLabel={vazio}
        triggerClassName="h-10 rounded-lg font-normal" options={opcoes.map((o) => ({ value: o.id, label: rotulo(o) }))} />
      <span className="block text-xs text-muted-foreground">{dica}</span>
    </label>
  );

  return (
    <div className="space-y-6">
        <section className="space-y-5 rounded-xl border border-border bg-card p-5">
          <h2 className="font-bold text-foreground">Padrões dos pedidos</h2>
          <div className="grid gap-5 md:grid-cols-2">
            {campo("Natureza financeira (produção)", "naturezaFinanceiraId", d?.naturezas ?? [], "— Selecionar —", "Pedido de produto fabricado (tijolo). Também vale quando a revenda não está definida.")}
            {campo("Natureza da revenda", "naturezaRevendaId", d?.naturezas ?? [], "— Mesma da produção —", "Pedido de mercadoria de revenda (cimento, areia, brita…: categoria de estoque Mercadoria). Pedido misto fica com a natureza do que tem mais valor.")}
            {campo("Tabela de preço", "tabelaPrecoId", d?.tabelas ?? [], "Preço do cadastro do produto", "O pedido abre nesta tabela; o vendedor pode trocar por outra vigente.")}
            {campo("Condição à vista", "condicaoVistaId", d?.condicoes ?? [], "— Selecionar —", "Recebida na hora: dinheiro, Pix e cartão.")}
            {f.permitePrazo && campo("Condição a prazo padrão", "condicaoPrazoId", d?.condicoes ?? [], "— Selecionar —", "Aparece primeiro na finalização; dá para escolher outra condição ativa. Só para cliente cadastrado.")}
          </div>
          <div className="block max-w-sm space-y-1.5">
            <span className="text-sm font-semibold text-foreground">Saída padrão do item</span>
            <SelectMenu value={f.saidaPadrao} title="Saída padrão do item" triggerClassName="h-10 w-full rounded-lg" onChange={(v) => setF({ ...f, saidaPadrao: v })}
              options={[{ value: "DEPOSITO", label: "Retira no depósito" }, { value: "AGORA", label: "Leva agora" }]} />
            <span className="block text-xs text-muted-foreground">Como o item entra na Venda balcão. O vendedor troca item a item; “Venda a entregar” manda para Entrega.</span>
          </div>
          <label className="block max-w-sm space-y-1.5">
            <span className="text-sm font-semibold text-foreground">Desconto máximo (%)</span>
            <input inputMode="decimal" value={f.descontoMaxPct} onChange={(e) => setF({ ...f, descontoMaxPct: e.target.value.replace(/[^0-9.,]/g, "") })} className="h-10 w-28 rounded-lg border border-border bg-card px-3 text-right text-sm" />
            <span className="block text-xs text-muted-foreground">Vale para vendedor e caixa. Quem tem a permissão &quot;Desconto acima do limite&quot; pode passar. Use 0 para não permitir.</span>
          </label>
          <div className="space-y-2">
            <label className="flex min-h-9 items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4" checked={f.permitePrazo} onChange={(e) => setF({ ...f, permitePrazo: e.target.checked })} /> Permitir venda a prazo no balcão</label>
            <label className="flex min-h-9 items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4" checked={f.permiteCredito} onChange={(e) => setF({ ...f, permiteCredito: e.target.checked })} /> Permitir crédito de clientes no PDV</label>
          </div>
          {msg && <p role="status" className={`rounded-lg px-4 py-3 text-sm ${msg.ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger"}`}>{msg.texto}</p>}
          <Button onClick={salvar} disabled={salvando || !d}>{salvando ? "Salvando…" : "Salvar padrões"}</Button>
        </section>

        <Aparelhos podeEditar={podeEditar} />

        <section className="space-y-3 rounded-xl border border-border bg-card p-5">
          <h2 className="font-bold text-foreground">Instalar em um computador ou celular</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>No aparelho, entre no ERP na empresa certa e clique em &quot;Baixar o PDV&quot; (acima), com internet.</li>
            <li>Dê um nome ao aparelho e espere os produtos aparecerem.</li>
            <li>Clique em &quot;Baixar neste aparelho&quot;, no alto do PDV. Se o botão não aparecer, use o menu do Chrome ou do Edge e escolha instalar, ou &quot;Adicionar à tela inicial&quot; no iPhone.</li>
          </ol>
        </section>
    </div>
  );
}
