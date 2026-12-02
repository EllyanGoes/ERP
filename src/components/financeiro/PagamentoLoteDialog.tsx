"use client";

// Baixa EM LOTE de títulos (pagamento no Contas a Pagar, recebimento no Contas a
// Receber — prop `tipo`): uma data, uma forma/conta, cada título quitado pelo
// saldo (POST /api/contas-{pagar|receber}/baixa-lote), sem mexer na
// classificação já gravada. O valor de cada título é editável: se ficar diferente
// do saldo, a linha PERGUNTA o tratamento (a menor: desconto/parcial; a maior:
// juros/multa) e o lote só sai com todas as diferenças respondidas. Os títulos que o servidor vai pular
// aparecem ANTES, com o motivo (mesma regra, calculada na tela). No receber,
// cartão fica de fora (exige maquineta — recebimento individual).
import { useState } from "react";
import { CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import DatePicker from "@/components/shared/DatePicker";
import { parseValorBR, type FormaOpt, type ContaOpt } from "@/components/pedidos-venda/PagamentosInput";
import { FormaContaPicker, formaContaInicial, erroContaInvalida, useUltimaContaPagar, type TipoBaixa } from "@/components/financeiro/PagamentoTituloForm";
import { cn, formatBRL } from "@/lib/utils";

type Tratamento = "desconto" | "parcial" | "juros" | "multa";
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmtBR = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type TituloLote = {
  id: string;
  numero: string;
  /** Parceiro: fornecedor (pagar) ou cliente (receber). */
  fornecedor: string | null;
  saldo: number;
  /** Motivo pelo qual o lote vai pular o título (null = será pago). */
  motivo: string | null;
};

type Resultado = { pagos: { id: string; numero: string }[]; ignorados: { id: string; numero: string; motivo: string }[] };

export default function PagamentoLoteDialog({
  tipo = "pagar", titulos, formas: formasTodas, contas: contasTodas, onClose, onConcluido,
}: {
  /** Lado do lote (default "pagar" — o Contas a Pagar não passa nada). */
  tipo?: TipoBaixa;
  titulos: TituloLote[];
  formas: FormaOpt[];
  contas: ContaOpt[];
  onClose: () => void;
  /** Chamado após o envio (houve baixa) — o pai limpa a seleção e atualiza. */
  onConcluido: () => void;
}) {
  const receber = tipo === "receber";
  // Receber em lote: sem cartão (a maquineta deriva conta e taxa — baixa
  // individual) e sem a conta da administradora (tipo CARTAO).
  const formas = receber ? formasTodas.filter((f) => f.tipo !== "CARTAO_CREDITO" && f.tipo !== "CARTAO_DEBITO") : formasTodas;
  const contas = receber ? contasTodas.filter((c) => c.tipo !== "CARTAO") : contasTodas;
  const [ultima, setUltima] = useUltimaContaPagar(tipo);
  const ini = formaContaInicial(null, ultima, formas, contas);
  const [dataPag, setDataPag] = useState(() => new Date().toISOString().split("T")[0]);
  const [forma, setForma] = useState(ini.forma);
  const [conta, setConta] = useState(ini.conta);
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const pagaveis = titulos.filter((t) => !t.motivo);
  const ignorar = titulos.filter((t) => t.motivo);
  // Valor editado por título (texto BR) e o tratamento escolhido para a diferença.
  const [valores, setValores] = useState<Record<string, string>>({});
  const [tratamentos, setTratamentos] = useState<Record<string, Tratamento | undefined>>({});
  const valorDe = (t: TituloLote) => (valores[t.id] == null ? t.saldo : r2(parseValorBR(valores[t.id])));
  const difDe = (t: TituloLote) => r2(valorDe(t) - t.saldo);
  const pendentes = pagaveis.filter((t) => {
    const d = difDe(t); const tr = tratamentos[t.id];
    if (Math.abs(d) <= 0.005) return false;
    return d < 0 ? tr !== "desconto" && tr !== "parcial" : tr !== "juros" && tr !== "multa";
  });
  const total = pagaveis.reduce((s, t) => s + valorDe(t), 0);

  async function pagar() {
    setErro(null);
    const verbo = receber ? "recebimento" : "pagamento";
    if (!forma) { setErro(`Escolha a forma de ${verbo}.`); return; }
    if (!conta) { setErro(`Escolha a conta de ${verbo}.`); return; }
    const ruim = erroContaInvalida(forma, conta, formas, contas, tipo);
    if (ruim) { setErro(ruim); return; }
    if (pagaveis.some((t) => valorDe(t) <= 0)) { setErro("Informe um valor maior que zero em todos os títulos (ou tire o título do lote)."); return; }
    if (pendentes.length) { setErro(`Escolha o tratamento da diferença em ${pendentes.map((t) => t.numero).join(", ")}.`); return; }
    const ajustes = pagaveis
      .filter((t) => Math.abs(difDe(t)) > 0.005)
      .map((t) => ({ id: t.id, valor: valorDe(t), tratamento: tratamentos[t.id] }));
    setSaving(true);
    const res = await fetch(`/api/contas-${tipo}/baixa-lote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: pagaveis.map((t) => t.id), dataPagamento: dataPag, forma, contaBancariaId: conta, ajustes }),
    }).catch(() => null);
    setSaving(false);
    if (!res || !res.ok) {
      setErro((res ? (await res.json().catch(() => ({}))).error : null) ?? (receber ? "Erro ao receber o lote." : "Erro ao pagar o lote."));
      return;
    }
    const j = await res.json();
    const r: Resultado = j.data ?? { pagos: [], ignorados: [] };
    // Os pulados no cliente entram no resultado também (o usuário vê tudo junto).
    setResultado({ pagos: r.pagos, ignorados: [...ignorar.map((t) => ({ id: t.id, numero: t.numero, motivo: t.motivo! })), ...r.ignorados] });
    setUltima({ forma, contaBancariaId: conta });
    if (r.pagos.length > 0) onConcluido();
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{resultado
            ? `Resultado do ${receber ? "recebimento" : "pagamento"} em lote`
            : `${receber ? "Receber" : "Pagar"} ${titulos.length} título${titulos.length !== 1 ? "s" : ""}`}</DialogTitle>
        </DialogHeader>

        {resultado ? (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm text-success">
              <CheckCircle2 className="w-4 h-4" /> {resultado.pagos.length} título{resultado.pagos.length !== 1 ? "s" : ""} {receber ? "recebido" : "pago"}{resultado.pagos.length !== 1 ? "s" : ""}
              {resultado.pagos.length > 0 && <span className="text-muted-foreground font-mono text-xs truncate">· {resultado.pagos.map((p) => p.numero).join(", ")}</span>}
            </p>
            {resultado.ignorados.length > 0 && (
              <div className="space-y-1">
                <p className="flex items-center gap-2 text-sm text-warning"><AlertTriangle className="w-4 h-4" /> {resultado.ignorados.length} não {receber ? "recebido" : "pago"}{resultado.ignorados.length !== 1 ? "s" : ""}</p>
                <div className="max-h-60 overflow-y-auto rounded-lg border border-border divide-y divide-border text-sm">
                  {resultado.ignorados.map((i) => (
                    <div key={i.id} className="flex gap-3 px-3 py-1.5">
                      <span className="font-mono text-xs w-20 shrink-0">{i.numero}</span>
                      <span className="text-muted-foreground text-xs">{i.motivo}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <DialogFooter>
              <Button onClick={onClose}>Fechar</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
              <div>
                <Label className="text-xs">Data</Label>
                <DatePicker value={dataPag} onChange={setDataPag} className="mt-1 w-full" />
              </div>
              <div className="min-w-0">
                <Label className="text-xs">Forma e conta</Label>
                <div className="mt-1">
                  <FormaContaPicker forma={forma} conta={conta} onChange={(v) => { setForma(v.forma); setConta(v.conta); }} formas={formas} contas={contas} contaPlaceholder={receber ? "Conta de recebimento" : "Conta de pagamento"} />
                </div>
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto rounded-lg border border-border divide-y divide-border">
              {pagaveis.map((t) => {
                const d = difDe(t);
                const tr = tratamentos[t.id];
                const menor = d < -0.005, maior = d > 0.005;
                const opcoes: [Tratamento, string][] = menor
                  ? [["desconto", "Desconto"], ["parcial", "Parcial"]]
                  : [["juros", "Juros"], ["multa", "Multa"]];
                const escolhida = !!tr && opcoes.some(([v]) => v === tr);
                return (
                  <div key={t.id} className="px-3 py-1.5 text-sm">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs w-20 shrink-0">{t.numero}</span>
                      <span className="flex-1 truncate">{t.fornecedor ?? "—"}</span>
                      {(menor || maior) && <span className="text-xs text-muted-foreground line-through tabular-nums" title="Saldo do título">{formatBRL(t.saldo)}</span>}
                      <input
                        value={valores[t.id] ?? fmtBR(t.saldo)}
                        onChange={(e) => setValores((v) => ({ ...v, [t.id]: e.target.value }))}
                        onBlur={(e) => setValores((v) => ({ ...v, [t.id]: e.target.value.trim() === "" ? fmtBR(t.saldo) : fmtBR(parseValorBR(e.target.value)) }))}
                        inputMode="decimal"
                        title="Valor a baixar (edite se foi pago/recebido valor diferente do saldo)"
                        className={cn("h-7 w-28 rounded-md border bg-card px-2 text-right tabular-nums font-medium focus:outline-none focus:ring-2 focus:ring-info/40", (menor || maior) && !escolhida ? "border-warning" : "border-border")}
                      />
                    </div>
                    {(menor || maior) && (
                      <div className={cn("mt-1 ml-[5.75rem] flex flex-wrap items-center gap-2 text-xs", maior ? "text-warning" : "text-info")}>
                        <span>{formatBRL(Math.abs(d))} {maior ? "a mais" : "a menos"} — é</span>
                        <div className="inline-flex rounded-md border border-border overflow-hidden">
                          {opcoes.map(([v, r]) => (
                            <button key={v} type="button" onClick={() => setTratamentos((m) => ({ ...m, [t.id]: v }))}
                              className={cn("px-2 py-0.5", tr === v ? "bg-foreground text-background" : "bg-card text-muted-foreground hover:text-foreground")}>{r}</button>
                          ))}
                        </div>
                        <span className="text-muted-foreground">
                          {!escolhida ? "escolha para continuar"
                            : tr === "desconto" ? `quita · desconto ${receber ? "concedido" : "obtido"}`
                            : tr === "parcial" ? `fica parcial · saldo ${formatBRL(-d)}`
                            : `quita · ${tr} ${receber ? "recebidos" : "pagos"}`}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
              {pagaveis.length === 0 && <p className="px-3 py-4 text-center text-sm text-muted-foreground">Nenhum título selecionado pode ser {receber ? "recebido" : "pago"} em lote.</p>}
            </div>

            {ignorar.length > 0 && (
              <div className="rounded-lg bg-warning/10 px-3 py-2 space-y-1">
                <p className="flex items-center gap-1.5 text-xs font-medium text-warning">
                  <AlertTriangle className="w-3.5 h-3.5" /> {ignorar.length} título{ignorar.length !== 1 ? "s" : ""} será{ignorar.length !== 1 ? "ão" : ""} ignorado{ignorar.length !== 1 ? "s" : ""}
                </p>
                {ignorar.map((t) => (
                  <p key={t.id} className="text-xs text-muted-foreground"><span className="font-mono">{t.numero}</span> — {t.motivo}</p>
                ))}
              </div>
            )}

            <p className="text-[11px] text-muted-foreground">
              Cada título é quitado pelo valor da linha, mantendo a natureza e o centro de custo já gravados. Se o valor for diferente
              do saldo, escolha na linha: a menos é desconto ou parcial; a mais é juros ou multa.
            </p>
            {erro && <p className="text-sm text-danger">{erro}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
              <Button onClick={pagar} disabled={saving || pagaveis.length === 0 || pendentes.length > 0} title={pendentes.length ? "Escolha o tratamento das diferenças" : undefined}>
                {saving ? <><Loader2 className="w-4 h-4 animate-spin" /> {receber ? "Recebendo…" : "Pagando…"}</> : `${receber ? "Receber" : "Pagar"} ${pagaveis.length} título${pagaveis.length !== 1 ? "s" : ""} · ${formatBRL(total)}`}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
