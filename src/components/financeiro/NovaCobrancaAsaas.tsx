"use client";

// "Criar cobrança" da Asaas dentro do ERP, nos mesmos 4 passos: dados da
// cobrança → juros e multa → cliente → resumo. Cria o(s) título(s) no Contas a
// Receber e envia à Asaas (POST /api/financeiro/cobrancas-asaas/nova).
// Assinatura não é aqui: leva para a tela Assinaturas (regras recorrentes).
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import DatePicker from "@/components/shared/DatePicker";
import SelectMenu from "@/components/shared/SelectMenu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatBRL, formatDate, cn } from "@/lib/utils";
import { Loader2, Check, AlertTriangle } from "lucide-react";

type ServicoOp = { chave: string; nome: string; iss: number; padrao: boolean };
type Cliente = { id: string; razaoSocial: string; nomeFantasia: string | null; cpfCnpj: string | null; email: string | null };
type Dados = {
  integracao: { ativa: boolean; emitirNfse: boolean; jurosMes: number; multa: number; servicos: ServicoOp[] } | null;
  clientes: Cliente[]; naturezas: { id: string; nome: string; codigo: string | null }[];
};

const PASSOS = ["Dados da cobrança", "Juros e multa", "Dados do cliente", "Resumo"];
const FORMAS: Record<string, string> = { UNDEFINED: "Cliente escolhe (boleto, Pix ou cartão)", BOLETO: "Boleto bancário / Pix", PIX: "Só Pix", CREDIT_CARD: "Cartão de crédito" };
const lerNum = (s: string) => { const n = Number(String(s).replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

export default function NovaCobrancaAsaas({ open, onClose, onCriada }: { open: boolean; onClose: () => void; onCriada: (texto: string, erro: boolean) => void }) {
  const router = useRouter();
  const [dados, setDados] = useState<Dados | null>(null);
  const [passo, setPasso] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const [valor, setValor] = useState("");
  const [descricao, setDescricao] = useState("");
  const [parcelas, setParcelas] = useState("1");
  const [vencimento, setVencimento] = useState("");
  const [forma, setForma] = useState("UNDEFINED");
  const [naturezaId, setNaturezaId] = useState("");
  const [emitirNfse, setEmitirNfse] = useState(false);
  const [servico, setServico] = useState("");
  const [descricaoNfse, setDescricaoNfse] = useState("");
  const [juros, setJuros] = useState("");
  const [multa, setMulta] = useState("");
  const [descontoValor, setDescontoValor] = useState("");
  const [descontoTipo, setDescontoTipo] = useState<"PERCENTAGE" | "FIXED">("PERCENTAGE");
  const [descontoDias, setDescontoDias] = useState("0");
  const [clienteId, setClienteId] = useState("");

  useEffect(() => {
    if (!open) return;
    setPasso(0); setErro(null);
    setValor(""); setDescricao(""); setParcelas("1"); setVencimento(""); setForma("UNDEFINED"); setNaturezaId("");
    setServico(""); setDescricaoNfse(""); setDescontoValor(""); setDescontoDias("0"); setClienteId("");
    fetch("/api/financeiro/cobrancas-asaas/nova").then((r) => r.json()).then((j) => {
      const d: Dados = j.data;
      setDados(d);
      setEmitirNfse(!!d?.integracao?.emitirNfse && (d.integracao.servicos.length ?? 0) > 0);
      setJuros(d?.integracao?.jurosMes ? String(d.integracao.jurosMes).replace(".", ",") : "");
      setMulta(d?.integracao?.multa ? String(d.integracao.multa).replace(".", ",") : "");
    });
  }, [open]);

  const cliente = dados?.clientes.find((c) => c.id === clienteId) ?? null;
  const nParcelas = Math.max(1, Math.min(24, Math.round(lerNum(parcelas)) || 1));
  const total = lerNum(valor);
  const servicos = dados?.integracao?.servicos ?? [];
  const servicoSel = servicos.find((x) => x.chave === servico) ?? servicos.find((x) => x.padrao) ?? null;
  const textoNota = (descricaoNfse.trim() || descricao).replace(/\{competencia\}/g, vencimento ? `${MESES[Number(vencimento.slice(5, 7)) - 1]} de ${vencimento.slice(0, 4)}` : "…");

  const validar = (p: number): string | null => {
    if (p === 0) {
      if (!(total > 0)) return "Informe o valor da cobrança.";
      if (!descricao.trim()) return "Informe a descrição.";
      if (!vencimento) return "Informe o vencimento.";
      if (emitirNfse && !servicos.length) return "Nenhum serviço de NFS-e configurado na Asaas.";
    }
    if (p === 2) {
      if (!cliente) return "Escolha o cliente.";
      if (!cliente.email) return "Esse cliente não tem e-mail — complete o cadastro (a Asaas manda a cobrança por e-mail).";
      if ((cliente.cpfCnpj ?? "").replace(/\D/g, "").length < 11) return "Esse cliente não tem CPF/CNPJ — a Asaas exige.";
    }
    return null;
  };
  const avancar = () => { const e = validar(passo); setErro(e); if (!e) setPasso((p) => p + 1); };

  async function criar() {
    setEnviando(true); setErro(null);
    try {
      const r = await fetch("/api/financeiro/cobrancas-asaas/nova", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clienteId, valor: total, descricao, parcelas: nParcelas, vencimento, forma, naturezaFinanceiraId: naturezaId || null,
          emitirNfse, servico: servico || null, descricaoNfse: descricaoNfse || null,
          jurosMes: lerNum(juros), multa: lerNum(multa),
          desconto: lerNum(descontoValor) > 0 ? { valor: lerNum(descontoValor), tipo: descontoTipo, dias: Math.round(lerNum(descontoDias)) } : null,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErro(j.error ?? "Falha ao criar a cobrança"); return; }
      const res = (j.data ?? []) as { titulo: string; erro?: string }[];
      const comErro = res.filter((x) => x.erro);
      onCriada(
        comErro.length
          ? `Título(s) criado(s), mas a Asaas recusou: ${comErro.map((x) => `${x.titulo}: ${x.erro}`).join(" · ")}`
          : `${res.map((x) => x.titulo).join(", ")} enviado(s) à Asaas${emitirNfse ? " com NFS-e" : ""} — o cliente recebe por e-mail.`,
        comErro.length > 0,
      );
      onClose();
    } finally { setEnviando(false); }
  }

  const lbl = "text-xs font-medium text-muted-foreground";
  const valorParcela = nParcelas > 1 ? total / nParcelas : total;

  const sumarioNfse = useMemo(() => (emitirNfse && servicoSel ? `${servicoSel.nome} · ISS ${String(servicoSel.iss).replace(".", ",")}%` : "sem nota"), [emitirNfse, servicoSel]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[min(52rem,calc(100vw-2rem))] sm:max-w-none">
        <DialogHeader><DialogTitle>Criar cobrança</DialogTitle></DialogHeader>

        {/* Passos */}
        <div className="flex items-center gap-2 text-xs">
          {PASSOS.map((p, i) => (
            <div key={p} className="flex items-center gap-2 flex-1">
              <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold",
                i < passo ? "border-success bg-success text-white" : i === passo ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground")}>
                {i < passo ? <Check className="w-3.5 h-3.5" /> : i + 1}
              </span>
              <span className={cn("truncate", i === passo ? "font-medium text-foreground" : "text-muted-foreground")}>{p}</span>
              {i < PASSOS.length - 1 && <span className="h-px flex-1 bg-border" />}
            </div>
          ))}
        </div>

        {!dados ? (
          <p className="py-8 text-center text-sm text-muted-foreground"><Loader2 className="mr-2 inline w-4 h-4 animate-spin" />Carregando…</p>
        ) : !dados.integracao?.ativa ? (
          <div className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
            <AlertTriangle className="w-4 h-4" /> A integração Asaas não está ativa na empresa selecionada.
          </div>
        ) : (
          <div className="min-h-[18rem]">
            {passo === 0 && (
              <div className="grid grid-cols-3 gap-x-4 gap-y-3">
                <div className="space-y-1"><p className={lbl}>Valor da cobrança</p><Input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" placeholder="0,00" autoFocus /></div>
                <div className="space-y-1"><p className={lbl}>Parcelamento</p>
                  <SelectMenu value={String(nParcelas)} onChange={setParcelas}
                    options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: i === 0 ? "À vista" : `${i + 1}x de ${formatBRL(total / (i + 1))}` }))} />
                </div>
                <div className="space-y-1"><p className={lbl}>{nParcelas > 1 ? "Vencimento da 1ª parcela" : "Vencimento"}</p><DatePicker value={vencimento} onChange={setVencimento} className="w-full" /></div>
                <div className="col-span-3 space-y-1"><p className={lbl}>Descrição da cobrança (sai na fatura)</p><Textarea rows={2} value={descricao} onChange={(e) => setDescricao(e.target.value)} /></div>
                <div className="col-span-2 space-y-1"><p className={lbl}>Forma de pagamento</p>
                  <SelectMenu value={forma} onChange={setForma} options={Object.entries(FORMAS).map(([k, v]) => ({ value: k, label: v }))} />
                </div>
                <div className="space-y-1"><p className={lbl}>Natureza (opcional)</p>
                  <ComboboxWithCreate value={naturezaId} onChange={setNaturezaId} allowNone noneLabel="Sem natureza"
                    options={dados.naturezas.map((n) => ({ value: n.id, label: n.codigo ? `${n.codigo} ${n.nome}` : n.nome }))} />
                </div>
                <div className="col-span-3 rounded-lg border border-border p-3 space-y-2">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input type="checkbox" checked={emitirNfse} onChange={(e) => setEmitirNfse(e.target.checked)} disabled={!servicos.length} /> Emitir nota fiscal de serviço junto
                    {!servicos.length && <span className="text-xs font-normal text-warning">— nenhum serviço configurado</span>}
                  </label>
                  {emitirNfse && (
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1"><p className={lbl}>Serviço</p>
                        <SelectMenu value={servico} onChange={setServico}
                          options={[{ value: "", label: `Padrão — ${servicos.find((x) => x.padrao)?.nome ?? ""}` }, ...servicos.map((x) => ({ value: x.chave, label: `${x.nome} · ISS ${String(x.iss).replace(".", ",")}%` }))]} />
                      </div>
                      <div className="space-y-1"><p className={lbl}>Texto da nota (vazio = descrição da cobrança)</p>
                        <Input value={descricaoNfse} onChange={(e) => setDescricaoNfse(e.target.value)} placeholder="ex.: Referente a … competência de {competencia}" />
                      </div>
                    </div>
                  )}
                </div>
                <div className="col-span-3">
                  <button type="button" onClick={() => { onClose(); router.push("/financeiro/assinaturas?nova=1"); }} className="text-xs text-info hover:underline">
                    É recorrente (todo mês)? Crie uma assinatura →
                  </button>
                </div>
              </div>
            )}

            {passo === 1 && (
              <div className="grid grid-cols-3 gap-x-4 gap-y-3">
                <div className="space-y-1"><p className={lbl}>Juros ao mês (%)</p><Input value={juros} onChange={(e) => setJuros(e.target.value)} inputMode="decimal" placeholder="0" /></div>
                <div className="space-y-1"><p className={lbl}>Multa por atraso (%)</p><Input value={multa} onChange={(e) => setMulta(e.target.value)} inputMode="decimal" placeholder="0" /></div>
                <div />
                <div className="space-y-1"><p className={lbl}>Desconto</p><Input value={descontoValor} onChange={(e) => setDescontoValor(e.target.value)} inputMode="decimal" placeholder="0" /></div>
                <div className="space-y-1"><p className={lbl}>Tipo do desconto</p>
                  <SelectMenu value={descontoTipo} onChange={(v) => setDescontoTipo(v as "PERCENTAGE" | "FIXED")} options={[{ value: "PERCENTAGE", label: "Percentual (%)" }, { value: "FIXED", label: "Valor fixo (R$)" }]} />
                </div>
                <div className="space-y-1"><p className={lbl}>Válido até quantos dias antes do vencimento</p><Input value={descontoDias} onChange={(e) => setDescontoDias(e.target.value.replace(/\D/g, ""))} inputMode="numeric" /></div>
                <p className="col-span-3 text-xs text-muted-foreground">Os padrões de juros e multa vêm da configuração da Asaas. Desconto 0 = sem desconto.</p>
              </div>
            )}

            {passo === 2 && (
              <div className="space-y-3">
                <div className="space-y-1"><p className={lbl}>Cliente</p>
                  <ComboboxWithCreate value={clienteId} onChange={setClienteId} placeholder="Buscar cliente por nome ou CNPJ"
                    options={dados.clientes.map((c) => ({ value: c.id, label: c.nomeFantasia || c.razaoSocial, code: c.cpfCnpj ?? undefined }))} />
                </div>
                {cliente && (
                  <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm space-y-0.5">
                    <p className="font-medium">{cliente.razaoSocial}</p>
                    <p className="text-xs text-muted-foreground">{cliente.cpfCnpj ?? "sem CPF/CNPJ"} · {cliente.email ?? <span className="text-warning">sem e-mail</span>}</p>
                  </div>
                )}
              </div>
            )}

            {passo === 3 && (
              <div className="space-y-2 text-sm">
                <div className="grid grid-cols-2 gap-x-6 gap-y-2">
                  <div><p className={lbl}>Cliente</p><p>{cliente?.razaoSocial}</p><p className="text-xs text-muted-foreground">{cliente?.email}</p></div>
                  <div><p className={lbl}>Valor</p><p className="font-semibold">{formatBRL(total)}{nParcelas > 1 ? ` em ${nParcelas}x de ${formatBRL(valorParcela)}` : ""}</p></div>
                  <div><p className={lbl}>Vencimento</p><p>{vencimento ? formatDate(vencimento) : "—"}{nParcelas > 1 ? " (demais todo mês no mesmo dia)" : ""}</p></div>
                  <div><p className={lbl}>Forma</p><p>{FORMAS[forma]}</p></div>
                  <div><p className={lbl}>Juros / multa / desconto</p><p>{lerNum(juros) || 0}% a.m. · {lerNum(multa) || 0}% · {lerNum(descontoValor) > 0 ? (descontoTipo === "FIXED" ? formatBRL(lerNum(descontoValor)) : `${descontoValor}%`) : "sem desconto"}</p></div>
                  <div><p className={lbl}>NFS-e</p><p>{sumarioNfse}</p></div>
                  <div className="col-span-2"><p className={lbl}>Descrição</p><p>{descricao}</p></div>
                  {emitirNfse && <div className="col-span-2"><p className={lbl}>Texto da nota</p><p>{textoNota}</p></div>}
                </div>
                <p className="text-xs text-muted-foreground">Ao criar: o título entra no Contas a Receber, a Asaas gera a fatura{emitirNfse ? " e emite a nota" : ""} e envia ao cliente por e-mail. O pagamento baixa o título sozinho.</p>
              </div>
            )}
          </div>
        )}

        {erro && <p className="text-sm text-danger">{erro}</p>}
        <div className="flex justify-between gap-2">
          <button onClick={() => (passo === 0 ? onClose() : setPasso((p) => p - 1))} className="h-9 rounded-lg border border-border px-4 text-sm hover:bg-muted">
            {passo === 0 ? "Fechar" : "Voltar"}
          </button>
          {passo < 3 ? (
            <button onClick={avancar} disabled={!dados?.integracao?.ativa} className="h-9 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">Avançar</button>
          ) : (
            <button onClick={criar} disabled={enviando} className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
              {enviando && <Loader2 className="w-4 h-4 animate-spin" />} Criar cobrança
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
