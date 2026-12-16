"use client";

// Configuração do balcão (botão "Configurar" em PDV › Balcão): padrões da
// empresa, aparelhos e como instalar.
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import { decimalToNumber, parseDecimal } from "@/lib/utils";

type Opcao = { id: string; nome?: string; codigo?: string | null; descricao?: string };
type Terminal = { id: string; numero: number; nome: string; ativo: boolean; ultimoAcessoEm: string | null };
type Dados = {
  config: { naturezaFinanceiraId: string | null; tabelaPrecoId: string | null; condicaoVistaId: string | null; condicaoPrazoId: string | null; permitePrazo: boolean; permiteCredito: boolean; modoPadrao?: string; descontoMaxPct: unknown } | null;
  naturezas: Opcao[]; tabelas: Opcao[]; condicoes: Opcao[]; terminais: Terminal[];
};

const rotulo = (o: Opcao) => [o.codigo, o.nome ?? o.descricao].filter(Boolean).join(" — ");

export default function ConfigurarBalcao({ aoSalvar }: { aoSalvar: () => void }) {
  const [d, setD] = useState<Dados | null>(null);
  const [f, setF] = useState({ naturezaFinanceiraId: "", tabelaPrecoId: "", condicaoVistaId: "", condicaoPrazoId: "", permitePrazo: false, permiteCredito: true, modoPadrao: "CAIXA", descontoMaxPct: "5" });
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    const res = await fetch("/api/pdv/config").catch(() => null);
    const j = await res?.json().catch(() => null);
    if (!res?.ok) { setMsg({ ok: false, texto: j?.error ?? "Não foi possível carregar. Atualize a página." }); return; }
    setD(j.data);
    const c = j.data.config;
    if (c) setF({
      naturezaFinanceiraId: c.naturezaFinanceiraId ?? "", tabelaPrecoId: c.tabelaPrecoId ?? "",
      condicaoVistaId: c.condicaoVistaId ?? "", condicaoPrazoId: c.condicaoPrazoId ?? "",
      permitePrazo: c.permitePrazo, permiteCredito: c.permiteCredito, modoPadrao: c.modoPadrao === "FATURAR" ? "FATURAR" : "CAIXA", descontoMaxPct: decimalToNumber(c.descontoMaxPct).toString().replace(".", ","),
    });
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  async function salvar() {
    setSalvando(true); setMsg(null);
    try {
      const res = await fetch("/api/pdv/config", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, modoPadrao: f.permitePrazo ? f.modoPadrao : "CAIXA", descontoMaxPct: parseDecimal(f.descontoMaxPct) || 0, tabelaPrecoId: f.tabelaPrecoId || null, condicaoPrazoId: f.condicaoPrazoId || null }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) aoSalvar();
      setMsg(res.ok ? { ok: true, texto: "Padrões salvos. Os aparelhos conectados atualizam em até 5 minutos." } : { ok: false, texto: j.error ?? "Não foi possível salvar." });
    } catch { setMsg({ ok: false, texto: "Sem conexão. Tente de novo." }); }
    finally { setSalvando(false); }
  }

  async function alternar(t: Terminal) {
    if (t.ativo && !confirm(`Desativar ${t.nome} (B${t.numero})? Pedidos que ainda estão nele não serão aceitos até reativar.`)) return;
    const res = await fetch(`/api/pdv/terminais/${t.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ativo: !t.ativo }),
    });
    if (!res.ok) setMsg({ ok: false, texto: (await res.json().catch(() => ({}))).error ?? "Não foi possível alterar o aparelho." });
    await carregar();
  }

  const campo = (label: string, chave: "naturezaFinanceiraId" | "tabelaPrecoId" | "condicaoVistaId" | "condicaoPrazoId", opcoes: Opcao[], vazio: string, dica: string) => (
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
            {campo("Natureza financeira", "naturezaFinanceiraId", d?.naturezas ?? [], "— Selecionar —", "Vai em todo pedido do balcão.")}
            {campo("Tabela de preço", "tabelaPrecoId", d?.tabelas ?? [], "Preço do cadastro do produto", "Define os preços salvos nos aparelhos.")}
            {campo("Condição à vista", "condicaoVistaId", d?.condicoes ?? [], "— Selecionar —", "Usada em dinheiro, Pix e cartão.")}
            {campo("Condição a prazo", "condicaoPrazoId", d?.condicoes ?? [], "— Selecionar —", "Só para cliente cadastrado.")}
          </div>
          <label className="block max-w-sm space-y-1.5">
            <span className="text-sm font-semibold text-foreground">Desconto máximo (%)</span>
            <input inputMode="decimal" value={f.descontoMaxPct} onChange={(e) => setF({ ...f, descontoMaxPct: e.target.value.replace(/[^0-9.,]/g, "") })} className="h-10 w-28 rounded-lg border border-border bg-card px-3 text-right text-sm" />
            <span className="block text-xs text-muted-foreground">Vale para vendedor e caixa. Quem tem a permissão &quot;Desconto acima do limite&quot; pode passar. Use 0 para não permitir.</span>
          </label>
          <div className="space-y-2">
            <label className="flex min-h-9 items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4" checked={f.permitePrazo} onChange={(e) => setF({ ...f, permitePrazo: e.target.checked })} /> Permitir venda a prazo no balcão</label>
            {f.permitePrazo && (
              <fieldset className="space-y-1.5 pl-7">
                <legend className="text-sm font-semibold text-foreground">Como o pedido abre</legend>
                <div className="flex flex-wrap gap-2">
                  {([["CAIXA", "Pagar agora", "vai para o caixa receber"], ["FATURAR", "Faturar a prazo", "título no Contas a Receber e minuta para a expedição"]] as const).map(([v, rotulo, dica]) => (
                    <button key={v} type="button" aria-pressed={f.modoPadrao === v} onClick={() => setF({ ...f, modoPadrao: v })}
                      className={`rounded-lg border px-3 py-2 text-left text-sm ${f.modoPadrao === v ? "border-2 border-blue-700 bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "border-border bg-card hover:bg-muted"}`}>
                      <span className="block font-semibold">{rotulo}</span><span className="block text-xs text-muted-foreground">{dica}</span>
                    </button>
                  ))}
                </div>
                <span className="block text-xs text-muted-foreground">O vendedor troca no pedido pelos botões Pagar agora / Faturar a prazo.</span>
              </fieldset>
            )}
            <label className="flex min-h-9 items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4" checked={f.permiteCredito} onChange={(e) => setF({ ...f, permiteCredito: e.target.checked })} /> Permitir crédito de clientes no PDV</label>
          </div>
          {msg && <p role="status" className={`rounded-lg px-4 py-3 text-sm ${msg.ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger"}`}>{msg.texto}</p>}
          <Button onClick={salvar} disabled={salvando || !d}>{salvando ? "Salvando…" : "Salvar padrões"}</Button>
        </section>

        <section className="space-y-3 rounded-xl border border-border bg-card p-5">
          <h2 className="font-bold text-foreground">Aparelhos</h2>
          {d?.terminais.length === 0 && <p className="text-sm text-muted-foreground">Nenhum aparelho ainda. Ele aparece aqui quando alguém abre o balcão pela primeira vez.</p>}
          <ul className="divide-y divide-border">
            {d?.terminais.map((t) => (
              <li key={t.id} className="flex items-center gap-4 py-3 text-sm">
                <span className="w-10 font-mono font-bold">B{t.numero}</span>
                <span className="flex-1">{t.nome}{!t.ativo && <span className="ml-2 text-danger">Desativado</span>}</span>
                <span className="text-muted-foreground">{t.ultimoAcessoEm ? `Último acesso ${new Date(t.ultimoAcessoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : "Nunca conectou"}</span>
                <Button variant="outline" size="sm" onClick={() => alternar(t)}>{t.ativo ? "Desativar" : "Reativar"}</Button>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-3 rounded-xl border border-border bg-card p-5">
          <h2 className="font-bold text-foreground">Instalar em um computador ou celular</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>No aparelho, entre no ERP na empresa certa e abra o balcão, com internet.</li>
            <li>Dê um nome ao aparelho e espere os produtos aparecerem.</li>
            <li>Clique em &quot;Instalar neste aparelho&quot;, no alto do balcão. Se o botão não aparecer, use o menu do Chrome ou do Edge e escolha instalar, ou &quot;Adicionar à tela inicial&quot; no iPhone.</li>
          </ol>
        </section>
    </div>
  );
}
