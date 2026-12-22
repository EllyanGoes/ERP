"use client";

// ERP › PDV › Configuração do PDV: padrões da empresa, aparelhos e como
// instalar. Se o pedido fatura ou vai para o caixa é perguntado na finalização.
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import { decimalToNumber, parseDecimal } from "@/lib/utils";
import { temChave } from "@/lib/nav-menu";
import { useSession } from "@/lib/session-context";
import Aparelhos from "./Aparelhos";
import AcessosApp from "./AcessosApp";

type Opcao = { semVencimento?: boolean; id: string; nome?: string; codigo?: string | null; descricao?: string };
type Terminal = { id: string; numero: number; nome: string; ativo: boolean; ultimoAcessoEm: string | null };
type Dados = {
  config: { naturezaFinanceiraId: string | null; naturezaRevendaId?: string | null; tabelaPrecoId: string | null; condicaoVistaId: string | null; condicaoPrazoId: string | null; permitePrazo: boolean; permiteCredito: boolean; modoPadrao?: string; saidaPadrao?: string; descontoMaxPct: unknown } | null;
  naturezas: Opcao[]; tabelas: Opcao[]; condicoes: Opcao[]; terminais: Terminal[];
};

const rotulo = (o: Opcao) => [o.codigo, o.nome ?? o.descricao].filter(Boolean).join(" — ");

export default function ConfigurarBalcao({ aoSalvar }: { aoSalvar: () => void }) {
  const [d, setD] = useState<Dados | null>(null);
  const [f, setF] = useState({ naturezaFinanceiraId: "", naturezaRevendaId: "", tabelaPrecoId: "", condicaoVistaId: "", condicaoPrazoId: "", permitePrazo: false, permiteCredito: true, condicaoCombinarId: "", condicaoEntregaId: "", appEstoquista: true, appMotorista: true, fotoObrigatoria: true, financeiroNoErp: false, notaNoErp: false, descontoMaxPct: "5" });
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
      permitePrazo: c.permitePrazo, permiteCredito: c.permiteCredito, condicaoCombinarId: c.condicaoCombinarId ?? "", condicaoEntregaId: c.condicaoEntregaId ?? "", appEstoquista: c.appEstoquista ?? true, appMotorista: c.appMotorista ?? true, fotoObrigatoria: c.fotoObrigatoria ?? true, financeiroNoErp: !!c.financeiroNoErp, notaNoErp: !!c.notaNoErp, descontoMaxPct: decimalToNumber(c.descontoMaxPct).toString().replace(".", ","),
    });
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  async function salvar() {
    setSalvando(true); setMsg(null);
    try {
      const res = await fetch("/api/pdv/config", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, descontoMaxPct: parseDecimal(f.descontoMaxPct) || 0, tabelaPrecoId: f.tabelaPrecoId || null, naturezaRevendaId: f.naturezaRevendaId || null, condicaoCombinarId: f.condicaoCombinarId || null, condicaoEntregaId: f.condicaoEntregaId || null, condicaoPrazoId: f.condicaoPrazoId || null }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) aoSalvar();
      setMsg(res.ok ? { ok: true, texto: "Padrões salvos. Os aparelhos conectados atualizam em até 5 minutos." } : { ok: false, texto: j.error ?? "Não foi possível salvar." });
    } catch { setMsg({ ok: false, texto: "Sem conexão. Tente de novo." }); }
    finally { setSalvando(false); }
  }

  const campo = (label: string, chave: "naturezaFinanceiraId" | "naturezaRevendaId" | "tabelaPrecoId" | "condicaoVistaId" | "condicaoPrazoId" | "condicaoCombinarId" | "condicaoEntregaId", opcoes: Opcao[], vazio: string, dica: string) => (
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
            {f.permitePrazo && campo("Condição que o pedido abre", "condicaoCombinarId", (d?.condicoes ?? []).filter((c) => c.semVencimento), "— Abre à vista —", "Sem data de vencimento: fatura direto e a data sai no acerto com o cliente.")}
            {f.permitePrazo && campo("Receber na entrega", "condicaoEntregaId", d?.condicoes ?? [], "— Não usar —", "Com esta condição, o motorista recebe do cliente e presta contas no caixa.")}
          </div>
          <label className="block max-w-sm space-y-1.5">
            <span className="block text-sm font-semibold text-foreground">Desconto máximo (%)</span>
            <input inputMode="decimal" value={f.descontoMaxPct} onChange={(e) => setF({ ...f, descontoMaxPct: e.target.value.replace(/[^0-9.,]/g, "") })} className="block h-10 w-28 rounded-lg border border-border bg-card px-3 text-right text-sm" />
            <span className="block text-xs text-muted-foreground">Vale para vendedor e caixa. Quem tem a permissão &quot;Desconto acima do limite&quot; pode passar. Use 0 para não permitir.</span>
          </label>
          <div className="space-y-2">
            <label className="flex min-h-9 items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4" checked={f.permitePrazo} onChange={(e) => setF({ ...f, permitePrazo: e.target.checked })} /> Permitir venda a prazo no balcão</label>
            <label className="flex min-h-9 items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4" checked={f.permiteCredito} onChange={(e) => setF({ ...f, permiteCredito: e.target.checked })} /> Permitir crédito de clientes no PDV</label>
          </div>
          {msg && <p role="status" className={`rounded-lg px-4 py-3 text-sm ${msg.ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger"}`}>{msg.texto}</p>}
          <Button onClick={salvar} disabled={salvando || !d}>{salvando ? "Salvando…" : "Salvar padrões"}</Button>
        </section>

        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div><h2 className="font-bold text-foreground">Como a empresa trabalha</h2><p className="text-sm text-muted-foreground">Cada chave liga e desliga sozinha e vale para todos os aparelhos. O computador sempre pode confirmar.</p></div>
          {([["appEstoquista", "App do estoquista", "Ligado: ele confirma carga, retirada, entrada e inventário no celular.", "Desligado: a Expedição confirma no computador, pelo papel."],
            ["appMotorista", "App do motorista", "Ligado: ele confirma cada entrega na hora.", "Desligado: a loja lança tudo quando o caminhão volta."],
            ["fotoObrigatoria", "Foto obrigatória", "Ligado: os apps não confirmam sem foto.", "Desligado: a loja pode anexar o canhoto ou a guia assinada."],
            ["financeiroNoErp", "Financeiro no ERP", "Ligado: à vista passa pelo caixa e o pedido gera títulos.", "Desligado: o pedido confirma direto; caixa, títulos e cobrança ficam no outro sistema."],
            ["notaNoErp", "NF-e pelo ERP", "Ligado: a NF-e é emitida aqui e segura a saída até ser autorizada.", "Desligado: a nota é do outro sistema e não segura a saída."]] as const).map(([k, t, on, off]) => (
            <label key={k} className="flex cursor-pointer items-center gap-4 rounded-xl border border-border px-4 py-3"><span className="min-w-0 flex-1"><span className="block font-semibold">{t}</span><span className="text-sm text-muted-foreground">{f[k] ? on : off}</span></span>
              <input type="checkbox" className="h-6 w-6" disabled={!podeEditar} checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} /></label>))}
          <Button onClick={salvar} disabled={salvando || !d || !podeEditar}>{salvando ? "Salvando…" : "Salvar"}</Button>
          {msg && <p role="status" className={`rounded-lg px-4 py-3 text-sm ${msg.ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger"}`}>{msg.texto}</p>}
        </section>
        <AcessosApp />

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
