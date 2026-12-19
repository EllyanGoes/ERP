"use client";

// Recebimento (frente de caixa), com ou sem internet. Um campo por forma de
// pagamento (como nos PDVs de balcão), cada uma com sua letra de atalho; a forma
// sugerida pelo vendedor já vem com o valor. Mostra recebido / saldo / troco e a
// nota. Só monta e confere; quem grava é a
// venda (salvarVenda) ou a fila do caixa, tudo numa operação só.
import { useMemo, useRef, useState } from "react";
import SelectMenu from "@/components/shared/SelectMenu";
import { cn, formatBRL, parseDecimal } from "@/lib/utils";
import { round2 } from "@/lib/pdv/calculo";
import { conferir, contasDa, ehCartao, ehDinheiro, maquinetasDa, type LinhaReceber } from "@/lib/pdv/recebimento";
import type { PdvCaixa, PdvRecebimento } from "@/lib/pdv/tipos";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";
import Atalhos from "./Atalhos";
import EscClose from "@/components/shared/EscClose";

type Linha = { id: number; forma: string; texto: string; contaBancariaId: string; maquinetaId: string };

// Última conta/maquineta de cada forma e o local: lembrados no aparelho.
const CHAVE = "balcao:destinos";
type Destinos = { local?: string; formas?: Record<string, string> };
function lerDestinos(): Destinos { try { return JSON.parse(localStorage.getItem(CHAVE) ?? "{}") ?? {}; } catch { return {}; } }

const texto = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const valor = (t: string) => round2(parseDecimal(t) || 0);
const semAcento = (s: string) => s.toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Letra de atalho de cada forma: as de costume e, para as outras, a primeira
// letra livre do nome.
const CONHECIDAS: [RegExp, string][] = [[/DINHEIRO/, "D"], [/PIX/, "P"], [/CHEQUE/, "C"], [/CREDITO/, "X"], [/DEBITO/, "A"], [/BOLETO/, "B"], [/TRANSF/, "T"]];
export function letrasDas(formas: string[]): Record<string, string> {
  const usadas = new Set<string>(), r: Record<string, string> = {};
  for (const f of formas) { const k = CONHECIDAS.find(([re]) => re.test(semAcento(f)))?.[1]; if (k && !usadas.has(k)) { r[f] = k; usadas.add(k); } }
  for (const f of formas) {
    if (r[f]) continue;
    const k = Array.from(semAcento(f).replace(/[^A-Z]/g, "")).find((c) => !usadas.has(c) && c !== "S" && c !== "N");
    if (k) { r[f] = k; usadas.add(k); }
  }
  return r;
}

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
  // Um campo por forma; a sugerida pelo vendedor já vem com o total.
  const [linhas, setLinhas] = useState<Linha[]>(() => caixa.formas.map((f, i) => ({ id: i, forma: f.nome, texto: aPagar > 0 && f.nome === formaInicial ? texto(aPagar) : "", ...destino(f.nome) })));
  // O material sai do local de cada produto, na retirada ou na entrega; este é só a reserva.
  const local = caixa.locais.find((l) => l.id === memoria.local)?.id ?? caixa.locais[0]?.id ?? "";
  const [pixVisto, setPixVisto] = useState(false);
  const letras = useMemo(() => letrasDas(caixa.formas.map((f) => f.nome)), [caixa.formas]);
  const campos = useRef<Record<string, HTMLInputElement | null>>({});

  const prontas: LinhaReceber[] = linhas.filter((l) => valor(l.texto) > 0).map((l) => ({ forma: l.forma, valor: valor(l.texto), contaBancariaId: l.contaBancariaId, maquinetaId: l.maquinetaId }));
  const c = conferir(prontas, aPagar, caixa);
  const ehPix = (f: string) => caixa.formas.find((x) => x.nome === f)?.tipo === "PIX";
  const temPix = prontas.some((l) => ehPix(l.forma));
  const problema = c.erro || (!local ? "Cadastre um local de estoque para esta empresa." : temPix && !pixVisto ? "Confira se o Pix caiu na conta e marque." : "");
  const mudar = (id: number, m: Partial<Linha>) => setLinhas((ls) => ls.map((l) => (l.id === id ? { ...l, ...m } : l)));
  const recebido = round2(prontas.reduce((t, l) => t + l.valor, 0));

  // Letra da forma: vai para o campo dela e, se vazio, já põe o saldo.
  function irPara(forma: string) {
    const l = linhas.find((x) => x.forma === forma);
    if (!l) return;
    if (!valor(l.texto) && c.falta > 0) mudar(l.id, { texto: texto(c.falta) });
    requestAnimationFrame(() => { campos.current[forma]?.focus(); campos.current[forma]?.select(); });
  }
  function teclas(e: React.KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    const forma = Object.keys(letras).find((f) => letras[f] === e.key.toUpperCase());
    if (forma) { e.preventDefault(); irPara(forma); }
  }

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

  const inicial = linhas.find((l) => valor(l.texto) > 0)?.forma ?? linhas[0]?.forma;
  return (
    <div className="w-full flex-1">
      {/* Esc volta (topo da pilha: não fecha o popup do pedido por trás). */}
      <EscClose onClose={voltar} />
      <form onSubmit={(e) => { e.preventDefault(); concluir(); }} onKeyDown={teclas} className="space-y-4 rounded-xl border border-border bg-card p-5">
        <dl className="grid grid-cols-3 gap-3">
          <div className="rounded-lg bg-muted px-4 py-3"><dt className="text-sm text-muted-foreground">{credito > 0 ? "A receber (sem o crédito)" : "A receber"}</dt><dd className="text-3xl font-bold tabular-nums tracking-tight">{formatBRL(aPagar)}</dd></div>
          <div className="rounded-lg bg-muted px-4 py-3"><dt className="text-sm text-muted-foreground">Total recebido</dt><dd className="text-3xl font-bold tabular-nums tracking-tight">{formatBRL(recebido)}</dd></div>
          <div className={cn("rounded-lg px-4 py-3", c.troco > 0 ? "bg-green-100 text-green-900 dark:bg-green-500/20 dark:text-green-100" : c.falta > 0 ? "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100" : "bg-muted")}>
            <dt className="text-sm">{c.troco > 0 ? "Troco" : "Saldo"}</dt><dd className="text-3xl font-bold tabular-nums tracking-tight">{formatBRL(c.troco > 0 ? c.troco : c.falta)}</dd>
          </div>
        </dl>
        {credito > 0 && <p className="text-sm text-muted-foreground">Crédito do cliente usado: {formatBRL(credito)}.</p>}
        {sugestao && <p className="text-sm text-muted-foreground">Sugerido pelo vendedor: <span className="font-semibold text-foreground">{[sugestao.condicao, sugestao.forma].filter(Boolean).join(" · ") || "nada"}</span>.</p>}

        {aPagar > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {linhas.map((l) => {
              const cartao = ehCartao(l.forma, caixa);
              const opcoes = cartao ? maquinetasDa(l.forma, caixa) : contasDa(l.forma, caixa);
              const v = valor(l.texto);
              return (
                <div key={l.id} className={cn("space-y-1.5 rounded-lg border p-2.5", v > 0 ? "border-blue-700 bg-blue-50/60 dark:bg-blue-500/10" : "border-border")}>
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    {letras[l.forma] && <kbd className="rounded bg-muted px-1.5 font-mono text-xs">{letras[l.forma]}</kbd>}
                    <span className="flex-1">{l.forma}</span>
                  </label>
                  <input ref={(el) => { campos.current[l.forma] = el; }} aria-label={`Valor em ${l.forma}`} autoFocus={l.forma === inicial} inputMode="decimal" value={l.texto} placeholder="0,00"
                    onFocus={(e) => e.target.select()} onChange={(e) => mudar(l.id, { texto: e.target.value.replace(/[^0-9.,]/g, "") })}
                    className={cn(CAMPO, "h-11 text-right text-xl font-semibold")} />
                  {v > 0 && opcoes.length === 1 && <p className="text-xs text-muted-foreground">Entra em <span className="font-semibold text-foreground">{opcoes[0].nome}</span></p>}
                  {v > 0 && (opcoes.length === 0 ? <p className="text-xs text-danger">{cartao ? "Sem maquineta com taxa para esta forma." : "Sem conta para esta forma."}</p> : opcoes.length > 1 && (
                    <SelectMenu title={cartao ? "Maquineta" : "Conta"} value={cartao ? l.maquinetaId : l.contaBancariaId} placeholder={cartao ? "Maquineta…" : "Entra em…"} triggerClassName="h-9 w-full text-sm" pesquisar={opcoes.length > 5}
                      onChange={(x) => mudar(l.id, cartao ? { maquinetaId: x } : { contaBancariaId: x })} options={opcoes.map((o) => ({ value: o.id, label: o.nome }))} />
                  ))}
                </div>
              );
            })}
          </div>
        )}

        {temPix && (
          <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-border px-4 text-sm font-semibold">
            <input type="checkbox" className="h-5 w-5" checked={pixVisto} onChange={(e) => setPixVisto(e.target.checked)} />O Pix de {formatBRL(round2(prontas.filter((l) => ehPix(l.forma)).reduce((x, l) => x + l.valor, 0)))} caiu na conta
          </label>
        )}
        {documento}
        {(erro || (problema && c.falta === 0)) && <p role="alert" className="text-sm text-danger">{erro || problema}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={voltar} className={cn(SECUNDARIO, "min-h-14")}>Voltar</button>
          <button type="submit" data-f10 disabled={!!problema || salvando} className={cn(PRIMARIO, "min-h-14 flex-1 text-lg")}>{salvando ? "Salvando…" : "Receber e imprimir"}<kbd className="ml-2 hidden text-sm font-normal opacity-80 lg:inline">F10</kbd></button>
        </div>
        <Atalhos grupos={[
          caixa.formas.slice(0, 4).filter((f) => letras[f.nome]).map((f) => [letras[f.nome], f.nome] as [string, string]),
          caixa.formas.slice(4, 8).filter((f) => letras[f.nome]).map((f) => [letras[f.nome], f.nome] as [string, string]),
          [["F10", "Finalizar"], ["Esc", "Voltar"], ["Tab", "Próximo campo"]] as [string, string][],
        ].filter((g) => g.length > 0)} />
      </form>
    </div>
  );
}
