"use client";

// Recebimento no próprio balcão, com ou sem internet. Só monta e confere; quem
// grava é a venda (salvarVenda), tudo numa operação só.
import { useState } from "react";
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

export default function Receber({ caixa, aPagar, credito, formaInicial, salvando, erro, voltar, confirmar }: {
  caixa: PdvCaixa; aPagar: number; credito: number; formaInicial: string; salvando: boolean; erro: string;
  voltar: () => void; confirmar: (r: PdvRecebimento) => void;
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

  return (
    <div className="mx-auto w-full max-w-2xl flex-1">
      <form onSubmit={(e) => { e.preventDefault(); concluir(); }} className="space-y-6 rounded-xl border border-border bg-card p-5 sm:p-6">
        <div className="flex items-end justify-between gap-4">
          <h2 className="text-xl font-bold">Receber</h2>
          <p className="text-right"><span className="block text-sm text-muted-foreground">{credito > 0 ? `Crédito do cliente: ${formatBRL(credito)}. Falta receber` : "Total a receber"}</span><span className="text-4xl font-bold tabular-nums tracking-tight">{formatBRL(aPagar)}</span></p>
        </div>
        {linhas.map((l, i) => {
          const cartao = ehCartao(l.forma, caixa);
          const opcoes = cartao ? maquinetasDa(l.forma, caixa) : contasDa(l.forma, caixa);
          return (
            <div key={l.id} className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_9rem_auto]">
              <label className="space-y-1.5 text-sm font-semibold">Forma
                <select value={l.forma} onChange={(e) => mudar(l.id, { forma: e.target.value, ...destino(e.target.value) })} className={cn(CAMPO, "h-12 text-base font-normal")}>
                  <option value="">Escolha</option>
                  {caixa.formas.map((f) => <option key={f.nome} value={f.nome}>{f.nome}</option>)}
                </select>
              </label>
              <label className="space-y-1.5 text-sm font-semibold">{cartao ? "Maquineta" : "Entra em"}
                <select value={cartao ? l.maquinetaId : l.contaBancariaId} onChange={(e) => mudar(l.id, cartao ? { maquinetaId: e.target.value } : { contaBancariaId: e.target.value })} className={cn(CAMPO, "h-12 text-base font-normal")}>
                  <option value="">Escolha</option>
                  {opcoes.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
                </select>
              </label>
              <label className="space-y-1.5 text-sm font-semibold">Valor (R$)
                <input autoFocus={i === 0} inputMode="decimal" value={l.texto} onFocus={(e) => e.target.select()}
                  onChange={(e) => mudar(l.id, { texto: e.target.value.replace(/[^0-9.,]/g, "") })} className={cn(CAMPO, "h-12 text-right text-xl font-semibold")} />
              </label>
              {linhas.length > 1 && <button type="button" aria-label={`Tirar ${l.forma || "forma"}`} onClick={() => setLinhas((ls) => ls.filter((x) => x.id !== l.id))} className={cn(SECUNDARIO, "h-12 w-12 px-0 text-xl")}>×</button>}
            </div>
          );
        })}
        {aPagar > 0 && (
          <button type="button" className={SECUNDARIO}
            onClick={() => setLinhas((ls) => [...ls, { id: Math.max(...ls.map((x) => x.id)) + 1, forma: "", texto: c.falta > 0 ? texto(c.falta) : "", contaBancariaId: "", maquinetaId: "" }])}>
            Dividir em outra forma
          </button>
        )}
        {caixa.locais.length > 1 && (
          <label className="block space-y-1.5 text-sm font-semibold">Material sai de
            <select value={local} onChange={(e) => setLocal(e.target.value)} className={cn(CAMPO, "h-12 text-base font-normal")}>
              <option value="">Escolha</option>
              {caixa.locais.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
            </select>
          </label>
        )}
        {c.troco > 0 && !c.erro && <p className="flex items-center justify-between rounded-lg bg-green-100 px-4 py-3 text-lg font-semibold text-green-800 dark:bg-green-500/20 dark:text-green-200"><span>Troco</span><span className="text-3xl tabular-nums">{formatBRL(c.troco)}</span></p>}
        {c.falta > 0 && <p className="flex items-center justify-between rounded-lg bg-amber-100 px-4 py-3 font-semibold text-amber-900 dark:bg-amber-500/20 dark:text-amber-200"><span>Falta</span><span className="text-xl tabular-nums">{formatBRL(c.falta)}</span></p>}
        {(erro || (problema && c.falta === 0)) && <p role="alert" className="text-sm text-danger">{erro || problema}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={voltar} className={cn(SECUNDARIO, "min-h-14")}>Voltar</button>
          <button type="submit" data-f10 disabled={!!problema || salvando} className={cn(PRIMARIO, "min-h-14 flex-1 text-lg")}>{salvando ? "Salvando…" : "Confirmar recebimento e imprimir"}<kbd className="ml-2 hidden text-sm font-normal opacity-80 lg:inline">F10</kbd></button>
        </div>
      </form>
    </div>
  );
}
