"use client";

// Recebimento (frente de caixa), com ou sem internet. Carrega a forma sugerida
// pelo vendedor; o caixa confirma ou troca, soma várias formas (botões), vê
// recebido / falta / troco e escolhe a nota. Só monta e confere; quem grava é a
// venda (salvarVenda) ou a fila do caixa, tudo numa operação só.
import { useState } from "react";
import SelectMenu from "@/components/shared/SelectMenu";
import { cn, formatBRL, parseDecimal } from "@/lib/utils";
import { round2 } from "@/lib/pdv/calculo";
import { conferir, contasDa, ehCartao, ehDinheiro, maquinetasDa, type LinhaReceber } from "@/lib/pdv/recebimento";
import type { PdvCaixa, PdvRecebimento } from "@/lib/pdv/tipos";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

type Linha = { id: number; forma: string; texto: string; contaBancariaId: string; maquinetaId: string };

// Última conta/maquineta de cada forma e o local: lembrados no aparelho.
const CHAVE = "balcao:destinos";
type Destinos = { local?: string; formas?: Record<string, string> };
function lerDestinos(): Destinos { try { return JSON.parse(localStorage.getItem(CHAVE) ?? "{}") ?? {}; } catch { return {}; } }

const texto = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const valor = (t: string) => round2(parseDecimal(t) || 0);

export default function Receber({ caixa, aPagar, credito, formaInicial, salvando, erro, voltar, confirmar, sugestao, documento }: {
  caixa: PdvCaixa; aPagar: number; credito: number; formaInicial: string; salvando: boolean; erro: string;
  voltar: () => void; confirmar: (r: PdvRecebimento) => void;
  /** O que o vendedor deixou no pedido (o caixa confirma ou troca). */
  sugestao?: { condicao: string | null; forma: string | null };
  /** Escolha do documento fiscal, quando o caixa decide a nota. */
  documento?: React.ReactNode;
}) {
  const [memoria] = useState(lerDestinos);
  const destino = (forma: string) => {
    const opcoes = ehCartao(forma, caixa) ? maquinetasDa(forma, caixa) : contasDa(forma, caixa);
    const id = opcoes.length === 1 ? opcoes[0].id : opcoes.find((o) => o.id === memoria.formas?.[forma])?.id ?? "";
    return ehCartao(forma, caixa) ? { maquinetaId: id, contaBancariaId: "" } : { maquinetaId: "", contaBancariaId: id };
  };
  const [linhas, setLinhas] = useState<Linha[]>(() => aPagar > 0 ? [{ id: 1, forma: formaInicial, texto: texto(aPagar), ...destino(formaInicial) }] : []);
  const [local, setLocal] = useState(() => caixa.locais.length === 1 ? caixa.locais[0].id : caixa.locais.find((l) => l.id === memoria.local)?.id ?? "");

  const prontas: LinhaReceber[] = linhas.map((l) => ({ forma: l.forma, valor: valor(l.texto), contaBancariaId: l.contaBancariaId, maquinetaId: l.maquinetaId }));
  const c = conferir(prontas, aPagar, caixa);
  const problema = c.erro || (!local ? "Escolha de qual local o material sai." : "");
  const mudar = (id: number, m: Partial<Linha>) => setLinhas((ls) => ls.map((l) => (l.id === id ? { ...l, ...m } : l)));

  function concluir() {
    if (problema || salvando) return;
    try {
      const formas = { ...memoria.formas };
      for (const l of prontas) formas[l.forma] = l.maquinetaId || l.contaBancariaId;
      localStorage.setItem(CHAVE, JSON.stringify({ local, formas }));
    } catch { /* só não lembra da próxima vez */ }
    confirmar({
      recebidoEm: new Date().toISOString(), localEstoqueId: local,
      pagamentos: prontas.map((l) => ({
        forma: l.forma, valor: l.valor, troco: ehDinheiro(l.forma, caixa),
        contaBancariaId: l.contaBancariaId || null, maquinetaId: l.maquinetaId || null,
      })),
    });
  }

  const recebido = round2(prontas.reduce((t, l) => t + l.valor, 0));
  // Clicar numa forma: com falta, soma uma linha com o que falta; sem falta e uma
  // linha só, troca a forma dela (o cliente mudou de ideia no caixa).
  function usarForma(forma: string) {
    setLinhas((ls) => {
      const vazia = ls.find((l) => !l.forma);
      if (vazia) return ls.map((l) => (l.id === vazia.id ? { ...l, forma, ...destino(forma) } : l));
      if (c.falta > 0 || ls.length === 0) return [...ls, { id: Math.max(0, ...ls.map((x) => x.id)) + 1, forma, texto: texto(c.falta > 0 ? c.falta : aPagar), ...destino(forma) }];
      if (ls.length === 1) return [{ ...ls[0], forma, ...destino(forma) }];
      return [...ls, { id: Math.max(...ls.map((x) => x.id)) + 1, forma, texto: "", ...destino(forma) }];
    });
  }

  return (
    <div className="w-full flex-1">
      <form onSubmit={(e) => { e.preventDefault(); concluir(); }} className="space-y-5 rounded-xl border border-border bg-card p-5">
        <dl className="grid grid-cols-3 gap-3">
          <div className="rounded-lg bg-muted px-4 py-3"><dt className="text-sm text-muted-foreground">{credito > 0 ? "A receber (já sem o crédito)" : "A receber"}</dt><dd className="text-3xl font-bold tabular-nums tracking-tight">{formatBRL(aPagar)}</dd></div>
          <div className="rounded-lg bg-muted px-4 py-3"><dt className="text-sm text-muted-foreground">Recebido</dt><dd className="text-3xl font-bold tabular-nums tracking-tight">{formatBRL(recebido)}</dd></div>
          <div className={cn("rounded-lg px-4 py-3", c.troco > 0 ? "bg-green-100 text-green-900 dark:bg-green-500/20 dark:text-green-100" : c.falta > 0 ? "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100" : "bg-muted")}>
            <dt className="text-sm">{c.troco > 0 ? "Troco" : "Falta"}</dt><dd className="text-3xl font-bold tabular-nums tracking-tight">{formatBRL(c.troco > 0 ? c.troco : c.falta)}</dd>
          </div>
        </dl>
        {credito > 0 && <p className="text-sm text-muted-foreground">Crédito do cliente usado: {formatBRL(credito)}.</p>}
        {sugestao && <p className="text-sm text-muted-foreground">Sugerido pelo vendedor: <span className="font-semibold text-foreground">{[sugestao.condicao, sugestao.forma].filter(Boolean).join(" · ") || "nada"}</span>. Mude à vontade abaixo.</p>}

        {aPagar > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-semibold">Formas de pagamento <span className="font-normal text-muted-foreground">(clique para somar; divide em quantas precisar)</span></p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {caixa.formas.map((f) => {
                const usada = linhas.some((l) => l.forma === f.nome);
                return (
                  <button key={f.nome} type="button" onClick={() => usarForma(f.nome)}
                    className={cn("min-h-12 rounded-lg border px-3 text-left text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      usada ? "border-blue-700 bg-blue-50 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "border-border bg-card hover:bg-muted")}>
                    {f.nome}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {linhas.length > 0 && (
          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead><tr className="bg-muted text-left text-xs text-muted-foreground"><th scope="col" className="px-3 py-2 font-semibold">Forma</th><th scope="col" className="px-3 py-2 font-semibold">Entra em</th><th scope="col" className="w-40 px-3 py-2 text-right font-semibold">Valor (R$)</th><th scope="col" className="w-12"><span className="sr-only">Tirar</span></th></tr></thead>
              <tbody className="divide-y divide-border">
                {linhas.map((l, i) => {
                  const cartao = ehCartao(l.forma, caixa);
                  const opcoes = cartao ? maquinetasDa(l.forma, caixa) : contasDa(l.forma, caixa);
                  return (
                    <tr key={l.id}>
                      <td className="px-3 py-1.5">
                        <SelectMenu title="Forma" value={l.forma} placeholder="Escolha" onChange={(v) => mudar(l.id, { forma: v, ...destino(v) })} triggerClassName="h-10 w-full"
                          options={caixa.formas.map((f) => ({ value: f.nome, label: f.nome }))} />
                      </td>
                      <td className="px-3 py-1.5">
                        {!l.forma ? <span className="text-muted-foreground">–</span> : opcoes.length === 0 ? <span className="text-xs text-danger">{cartao ? "sem maquineta" : "sem conta"}</span> : (
                          <SelectMenu title={cartao ? "Maquineta" : "Conta"} value={cartao ? l.maquinetaId : l.contaBancariaId} placeholder="Escolha" triggerClassName="h-10 w-full"
                            onChange={(v) => mudar(l.id, cartao ? { maquinetaId: v } : { contaBancariaId: v })} options={opcoes.map((o) => ({ value: o.id, label: o.nome }))} />
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        <input aria-label={`Valor em ${l.forma || "forma"}`} autoFocus={i === linhas.length - 1} inputMode="decimal" value={l.texto} onFocus={(e) => e.target.select()}
                          onChange={(e) => mudar(l.id, { texto: e.target.value.replace(/[^0-9.,]/g, "") })} className={cn(CAMPO, "h-10 text-right text-lg font-semibold")} />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <button type="button" aria-label={`Tirar ${l.forma || "forma"}`} onClick={() => setLinhas((ls) => ls.filter((x) => x.id !== l.id))} className="rounded-md px-2 py-1 text-lg hover:bg-muted">×</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {caixa.locais.length > 1 && (
          <div className="space-y-1.5 text-sm font-semibold">Material sai de
            <SelectMenu title="Local" value={local} placeholder="Escolha" onChange={setLocal} triggerClassName="h-11 w-full" options={caixa.locais.map((x) => ({ value: x.id, label: x.nome }))} />
          </div>
        )}
        {documento}
        {(erro || (problema && c.falta === 0)) && <p role="alert" className="text-sm text-danger">{erro || problema}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={voltar} className={cn(SECUNDARIO, "min-h-14")}>Voltar</button>
          <button type="submit" data-f10 disabled={!!problema || salvando} className={cn(PRIMARIO, "min-h-14 flex-1 text-lg")}>{salvando ? "Salvando…" : "Finalizar: receber e imprimir"}<kbd className="ml-2 hidden text-sm font-normal opacity-80 lg:inline">F10</kbd></button>
        </div>
      </form>
    </div>
  );
}
