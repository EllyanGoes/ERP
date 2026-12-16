"use client";

// PDV › Resumo da loja: vendas, recebimentos e fechamentos do período.
import { useEffect, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import DatePicker from "@/components/shared/DatePicker";
import Fechamentos from "@/components/pdv/Fechamentos";
import Guardado from "@/components/pdv/Guardado";
import { Button } from "@/components/ui/button";
import { lerPdv } from "@/lib/pdv/leitura";
import { useTabTitle } from "@/lib/tabs-context";
import { diaSP } from "@/lib/pdv/calculo";
import { formatBRL } from "@/lib/utils";

type Grupo = { nome: string; pedidos: number; total: number };
type Dados = {
  lojas: { id: string; nome: string }[]; pedidos: number; vendido: number; aReceber: number; recebido: { forma: string; valor: number }[]; totalRecebido: number;
  creditoUsado: number; porLoja: Grupo[]; porVendedor: Grupo[]; produtos: { id: string; descricao: string; un: string; quantidade: number; total: number }[];
};
const hoje = () => diaSP(new Date());
const dias = (n: number) => diaSP(new Date(Date.now() - n * 86_400_000));
const PERIODOS: [string, () => string][] = [["Hoje", hoje], ["7 dias", () => dias(6)], ["Este mês", () => `${hoje().slice(0, 8)}01`]];

export default function Resumo() {
  useTabTitle("Resumo da loja");
  const [de, setDe] = useState(hoje);
  const [ate, setAte] = useState(hoje);
  const [loja, setLoja] = useState("");
  const [r, setR] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [guardado, setGuardado] = useState<string | null>(null);
  const periodo = `de=${de}&ate=${ate}${loja ? `&loja=${loja}` : ""}`;

  useEffect(() => {
    let vivo = true;
    void lerPdv<Dados>(`/api/pdv/resumo/loja?${periodo}`).then((x) => {
      if (!vivo) return;
      if (x.ok) { setR(x.data); setGuardado(x.guardado); setErro(""); } else { setR(null); setErro(x.erro); }
    });
    return () => { vivo = false; };
  }, [periodo]);
  const multi = (r?.lojas.length ?? 0) > 1;

  return (
    <div className="pb-10">
      <PageHeader title="Resumo da loja" subtitle="Só as vendas do PDV. Resultado, contas e conciliação ficam no Financeiro do ERP." breadcrumbs={[{ label: "PDV" }, { label: "Resumo da loja" }]}
        action={multi && (
          <select aria-label="Loja" value={loja} onChange={(e) => setLoja(e.target.value)} className="h-10 rounded-lg border border-border bg-card px-3 text-sm">
            <option value="">Todas as lojas</option>
            {r!.lojas.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
          </select>
        )} />
      <div className="space-y-8 px-8">
        <div className="flex flex-wrap items-center gap-2">
          {PERIODOS.map(([nome, inicio]) => {
            const on = de === inicio() && ate === hoje();
            return <Button key={nome} size="sm" variant={on ? "default" : "outline"} aria-pressed={on} onClick={() => { setDe(inicio()); setAte(hoje()); }}>{nome}</Button>;
          })}
          <span className="ml-2 text-sm text-muted-foreground">De</span><DatePicker value={de} onChange={(v) => { if (v) { setDe(v); if (v > ate) setAte(v); } }} className="w-40" />
          <span className="text-sm text-muted-foreground">até</span><DatePicker value={ate} onChange={(v) => { if (v) { setAte(v); if (v < de) setDe(v); } }} className="w-40" />
        </div>
        {erro && <p role="alert" className="rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
        {r && <Guardado quando={guardado} />}
        {!r && !erro && <p className="text-muted-foreground">Carregando…</p>}
        {r && (
          <>
            <dl className="flex flex-wrap gap-x-12 gap-y-4">
              {([["Vendido", formatBRL(r.vendido)], ["Pedidos", String(r.pedidos)], ["Média por pedido", formatBRL(r.pedidos ? r.vendido / r.pedidos : 0)], ["Falta receber", formatBRL(r.aReceber)]] as const).map(([t, v]) => (
                <div key={t}><dt className="text-sm text-muted-foreground">{t}</dt><dd className="text-2xl font-bold tabular-nums">{v}</dd></div>
              ))}
            </dl>
            <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
              <Lista titulo="Recebido por forma" vazio="Nada recebido no período."
                linhas={r.recebido.map((f) => ({ id: f.forma, nome: f.forma, valor: f.valor }))} total={r.recebido.length > 1 ? r.totalRecebido : undefined}
                nota={r.creditoUsado > 0 ? `Mais ${formatBRL(r.creditoUsado)} pagos com crédito, dinheiro que o cliente já tinha deixado.` : undefined} />
              <Lista titulo="Mais vendidos" vazio="Nenhuma venda no período."
                linhas={r.produtos.map((p) => ({ id: p.id, nome: p.descricao, detalhe: `${p.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${p.un}`, valor: p.total }))} />
              <Lista titulo="Por vendedor" vazio="Nenhuma venda no período." linhas={r.porVendedor.map((g) => ({ id: g.nome, nome: g.nome, detalhe: pedidos(g.pedidos), valor: g.total }))} />
              {multi && !loja && <Lista titulo="Por loja" vazio="Nenhuma venda no período." linhas={r.porLoja.map((g) => ({ id: g.nome, nome: g.nome, detalhe: pedidos(g.pedidos), valor: g.total }))} />}
            </div>
            <Fechamentos periodo={periodo} multi={multi && !loja} />
          </>
        )}
      </div>
    </div>
  );
}

const pedidos = (n: number) => (n === 1 ? "1 pedido" : `${n} pedidos`);

function Lista({ titulo, linhas, vazio, total, nota }: { titulo: string; linhas: { id: string; nome: string; detalhe?: string; valor: number }[]; vazio: string; total?: number; nota?: string }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">{titulo}</h2>
      {linhas.length === 0 ? <p className="text-muted-foreground">{vazio}</p> : (
        <ul className="divide-y divide-border border-y border-border">
          {linhas.map((l) => (
            <li key={l.id} className="flex items-baseline gap-4 py-2.5">
              <span className="min-w-0 flex-1">{l.nome}</span>{l.detalhe && <span className="text-sm text-muted-foreground">{l.detalhe}</span>}
              <span className="w-32 text-right font-semibold tabular-nums">{formatBRL(l.valor)}</span>
            </li>
          ))}
          {total != null && <li className="flex justify-between py-2.5 font-bold"><span>Total</span><span className="tabular-nums">{formatBRL(total)}</span></li>}
        </ul>
      )}
      {nota && <p className="text-sm text-muted-foreground">{nota}</p>}
    </section>
  );
}
