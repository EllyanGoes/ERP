"use client";

// Caixa deste aparelho: abrir, sangria, suprimento e fechar. Funciona sem
// internet: grava no aparelho e o ERP recebe a cópia depois. Usado no Balcão
// (/balcao) e no Caixa (/pdv): mesma gaveta, mesmo caixa.
import { useCallback, useEffect, useState } from "react";
import { cn, formatBRL, parseDecimal } from "@/lib/utils";
import { abrirTurno, listarTurnos, mudarTurno } from "@/lib/pdv/banco";
import { diaSP, round2 } from "@/lib/pdv/calculo";
import { totaisDoTurno } from "@/lib/pdv/turno";
import type { PdvTurnoLocal, TurnoMovimento } from "@/lib/pdv/tipos";
import { buildComprovanteEscPos, printComprovanteDialog, type LinhaComprovante } from "@/lib/print-pedido";
import { printEscPosUSB } from "@/lib/webusb-print";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

type Conta = { id: string; nome: string; tipo?: string };
type Modo = "resumo" | "SANGRIA" | "SUPRIMENTO" | "fechar";

const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const valorDe = (t: string) => round2(parseDecimal(t) || 0);
const limpar = (t: string) => t.replace(/[^0-9.,]/g, "");
const NOME = { SANGRIA: "Sangria", SUPRIMENTO: "Suprimento" } as const;

/** Caixa aberto da empresa neste aparelho e o último fechado. */
export function useTurno(empresaId: string | undefined) {
  const [estado, setEstado] = useState<{ turno: PdvTurnoLocal | null; ultimo: PdvTurnoLocal | null; pronto: boolean }>({ turno: null, ultimo: null, pronto: false });
  const recarregar = useCallback(async () => {
    if (!empresaId) return;
    const meus = (await listarTurnos().catch(() => [])).filter((t) => t.empresaId === empresaId);
    setEstado({ turno: meus.find((t) => !t.fechamento) ?? null, ultimo: meus.find((t) => t.fechamento) ?? null, pronto: true });
  }, [empresaId]);
  useEffect(() => {
    const ler = () => { void recarregar(); }; // outra aba pode ter mexido no caixa
    ler();
    window.addEventListener("focus", ler);
    return () => window.removeEventListener("focus", ler);
  }, [recarregar]);
  return { ...estado, recarregar };
}

async function imprimir(titulo: string, linhas: LinhaComprovante[]) {
  try { await printEscPosUSB(buildComprovanteEscPos(titulo, linhas)); }
  catch { try { printComprovanteDialog(titulo, linhas); } catch { /* o botão de imprimir continua na tela */ } }
}

function comprovanteFechamento(t: PdvTurnoLocal): LinhaComprovante[] {
  const f = t.fechamento!, x = totaisDoTurno(t), dif = round2(f.contado - f.esperado);
  return [
    ["Aparelho", t.aparelho], ["Abertura", hora(t.abertoEm)], ["Aberto por", t.operador],
    ["Fechamento", hora(f.fechadoEm)], ["Fechado por", f.operador], null,
    ["Troco inicial", formatBRL(t.inicial)], ["Recebido em dinheiro", formatBRL(x.dinheiro)],
    ["Suprimentos", formatBRL(x.suprimentos)], ["Sangrias", formatBRL(-x.sangrias)],
    ["Esperado na gaveta", formatBRL(f.esperado)], ["Contado", formatBRL(f.contado)],
    { forte: [dif === 0 ? "Diferenca" : dif < 0 ? "FALTA" : "SOBRA", formatBRL(Math.abs(dif))] }, null,
    "Recebido por forma", ...f.formas.map((y): LinhaComprovante => [y.forma, formatBRL(y.valor)]),
    ...(t.movimentos.length ? [null, "Sangrias e suprimentos", ...t.movimentos.map((m): LinhaComprovante => [`${hora(m.feitoEm)} ${m.motivo}`.slice(0, 34), formatBRL(m.tipo === "SANGRIA" ? -m.valor : m.valor)])] : []),
    ...(f.observacao ? [null, `Obs: ${f.observacao}`] : []),
  ];
}

export default function CaixaDoTurno({ empresaId, aparelho, operador, contas, turno, ultimo, aoMudar, aoAbrir }: {
  empresaId: string; aparelho: string; operador: string; contas: Conta[]; turno: PdvTurnoLocal | null; ultimo: PdvTurnoLocal | null;
  aoMudar: () => Promise<void>; aoAbrir?: () => void;
}) {
  const [modo, setModo] = useState<Modo>("resumo");
  const voltar = () => setModo("resumo");
  if (!turno) return <Abrir {...{ empresaId, aparelho, operador, contas, ultimo, aoMudar, aoAbrir }} />;
  if (modo === "SANGRIA" || modo === "SUPRIMENTO") return <Movimentar key={modo} {...{ tipo: modo, turno, operador, contas, aoMudar, voltar }} />;
  if (modo === "fechar") return <Fechar {...{ turno, operador, aoMudar, voltar }} />;

  const t = totaisDoTurno(turno);
  const deOutroDia = diaSP(new Date(turno.abertoEm)) !== diaSP(new Date());
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold">Caixa aberto</h2>
        <p className="text-muted-foreground">{turno.operador} abriu em {hora(turno.abertoEm)} com {formatBRL(turno.inicial)} de troco.</p>
      </div>
      {deOutroDia && <p role="alert" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">Este caixa é de outro dia. Conte o dinheiro e feche antes de continuar.</p>}
      {t.formas.length > 0 ? (
        <dl className="flex flex-wrap gap-x-8 gap-y-3 border-y border-border py-4">
          {t.formas.map((f) => <div key={f.forma}><dt className="text-sm text-muted-foreground">{f.forma}</dt><dd className="text-lg font-bold tabular-nums">{formatBRL(f.valor)}</dd></div>)}
        </dl>
      ) : <p className="border-y border-border py-4 text-muted-foreground">Nenhuma venda recebida ainda.</p>}
      {turno.movimentos.length > 0 && (
        <ul className="divide-y divide-border">
          {turno.movimentos.map((m) => (
            <li key={m.chave} className="flex flex-wrap items-baseline gap-x-3 py-2 text-sm">
              <span className="font-semibold">{NOME[m.tipo]}</span><span className="min-w-0 flex-1">{m.motivo} <span className="text-muted-foreground">{hora(m.feitoEm)}</span></span>
              <span className="font-semibold tabular-nums">{m.tipo === "SANGRIA" ? "−" : "+"} {formatBRL(m.valor)}</span>
            </li>
          ))}
        </ul>
      )}
      <Envio turno={turno} />
      <div className="flex flex-wrap gap-3">
        <button type="button" className={cn(SECUNDARIO, "min-h-12")} onClick={() => setModo("SANGRIA")}>Sangria (tirar dinheiro)</button>
        <button type="button" className={cn(SECUNDARIO, "min-h-12")} onClick={() => setModo("SUPRIMENTO")}>Suprimento (pôr dinheiro)</button>
        <button type="button" className={cn(PRIMARIO, "min-h-12 flex-1 whitespace-nowrap")} onClick={() => setModo("fechar")}>Fechar caixa</button>
      </div>
    </div>
  );
}

function Envio({ turno }: { turno: PdvTurnoLocal }) {
  if (turno.rev === turno.revEnviada) return null;
  return <p className="text-sm text-muted-foreground">{turno.erro ? `Ainda não foi para o ERP: ${turno.erro}` : "Salvo neste aparelho. Vai para o ERP quando houver internet."}</p>;
}

function CampoValor({ rotulo, valor, mudar }: { rotulo: string; valor: string; mudar: (v: string) => void }) {
  return (
    <label className="block space-y-1.5 text-sm font-semibold">{rotulo}
      <input autoFocus inputMode="decimal" value={valor} placeholder="0,00" onFocus={(e) => e.target.select()} onChange={(e) => mudar(limpar(e.target.value))} className={cn(CAMPO, "h-14 text-right text-2xl font-semibold")} />
    </label>
  );
}

const Erro = ({ texto }: { texto: string }) => (texto ? <p role="alert" className="text-sm text-danger">{texto}</p> : null);
const NAO_GRAVOU = "Não foi possível gravar neste aparelho. Tente de novo.";

function Abrir({ empresaId, aparelho, operador, contas, ultimo, aoMudar, aoAbrir }: {
  empresaId: string; aparelho: string; operador: string; contas: Conta[]; ultimo: PdvTurnoLocal | null; aoMudar: () => Promise<void>; aoAbrir?: () => void;
}) {
  const gavetas = contas.filter((c) => c.tipo === "CAIXA");
  const [conta, setConta] = useState("");
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState("");
  const contaId = conta || (gavetas.length === 1 ? gavetas[0].id : gavetas.find((c) => c.id === ultimo?.contaId)?.id ?? "");
  const f = ultimo?.fechamento;

  async function abrir(e: React.FormEvent) {
    e.preventDefault();
    if (!contaId || !texto) return;
    try {
      await abrirTurno({
        chave: crypto.randomUUID(), empresaId, aparelho: aparelho.slice(0, 60), contaId, operador, abertoEm: new Date().toISOString(), inicial: valorDe(texto),
        entradas: [], movimentos: [], fechamento: null, rev: 1, revEnviada: 0,
      });
      await aoMudar();
      aoAbrir?.();
    } catch { setErro(NAO_GRAVOU); }
  }
  return (
    <form onSubmit={abrir} className="space-y-5">
      <div>
        <h2 className="text-xl font-bold">Abrir caixa</h2>
        <p className="text-muted-foreground">Conte o dinheiro que já está na gaveta para dar troco. Se não há nada, digite 0.</p>
      </div>
      {gavetas.length === 0 ? <p role="alert" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">Esta empresa não tem conta do tipo Caixa. O gerente cadastra em Financeiro, Contas.</p> : (
        <>
          {gavetas.length > 1 && (
            <label className="block space-y-1.5 text-sm font-semibold">Qual caixa
              <select value={contaId} onChange={(e) => setConta(e.target.value)} className={cn(CAMPO, "h-12 text-base font-normal")}>
                <option value="">Escolha</option>
                {gavetas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </label>
          )}
          <CampoValor rotulo="Troco inicial (R$)" valor={texto} mudar={setTexto} />
          <Erro texto={erro} />
          <button type="submit" disabled={!contaId || !texto} className={cn(PRIMARIO, "min-h-14 w-full text-lg")}>Abrir caixa</button>
        </>
      )}
      {ultimo && f && (
        <div className="space-y-2 border-t border-border pt-4 text-sm">
          <p>Último caixa: fechado em {hora(f.fechadoEm)} por {f.operador}, com {formatBRL(f.contado)} na gaveta.</p>
          <Envio turno={ultimo} />
          <button type="button" className={SECUNDARIO} onClick={() => void imprimir("FECHAMENTO DE CAIXA", comprovanteFechamento(ultimo))}>Imprimir último fechamento</button>
        </div>
      )}
    </form>
  );
}

function Movimentar({ tipo, turno, operador, contas, aoMudar, voltar }: {
  tipo: TurnoMovimento["tipo"]; turno: PdvTurnoLocal; operador: string; contas: Conta[]; aoMudar: () => Promise<void>; voltar: () => void;
}) {
  const [texto, setTexto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [conta, setConta] = useState(""); // "" = não escolheu; "fica" = sem transferência
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const sangria = tipo === "SANGRIA";
  const outras = contas.filter((c) => c.id !== turno.contaId && c.tipo !== "CARTAO");
  const valor = valorDe(texto);
  const demais = sangria && valor > totaisDoTurno(turno).esperado;

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (indo || !(valor > 0) || !motivo.trim() || !conta || demais) return;
    setIndo(true);
    const m: TurnoMovimento = { chave: crypto.randomUUID(), tipo, valor, motivo: motivo.trim(), contaId: conta === "fica" ? null : conta, operador, feitoEm: new Date().toISOString() };
    try {
      await mudarTurno(turno.chave, (t) => (t.fechamento ? null : { ...t, movimentos: [...t.movimentos, m], rev: t.rev + 1 }));
      await aoMudar();
      voltar();
      void imprimir(sangria ? "SANGRIA DE CAIXA" : "SUPRIMENTO DE CAIXA", [
        ["Aparelho", turno.aparelho], ["Data", hora(m.feitoEm)], ["Operador", operador], ["Motivo", m.motivo],
        ...(m.contaId ? [[sangria ? "Vai para" : "Vem de", outras.find((c) => c.id === m.contaId)?.nome ?? ""] as [string, string]] : []),
        null, { forte: ["Valor", formatBRL(valor)] },
      ]);
    } catch { setErro(NAO_GRAVOU); setIndo(false); }
  }
  return (
    <form onSubmit={salvar} className="space-y-5">
      <div>
        <h2 className="text-xl font-bold">{NOME[tipo]}</h2>
        <p className="text-muted-foreground">{sangria ? "Dinheiro que sai da gaveta." : "Dinheiro que entra na gaveta sem ser venda."}</p>
      </div>
      <CampoValor rotulo="Valor (R$)" valor={texto} mudar={setTexto} />
      <label className="block space-y-1.5 text-sm font-semibold">{sangria ? "Para onde vai" : "De onde vem"}
        <select value={conta} onChange={(e) => setConta(e.target.value)} className={cn(CAMPO, "h-12 text-base font-normal")}>
          <option value="">Escolha</option>
          <option value="fica">{sangria ? "Cofre, ou gasto já lançado no ERP" : "Cofre"}</option>
          {outras.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
      </label>
      <p className="text-sm text-muted-foreground">{conta === "" ? "" : conta === "fica" ? "Só muda a conta da gaveta. Não lança nada no financeiro." : "O ERP lança a transferência entre as duas contas."}</p>
      <label className="block space-y-1.5 text-sm font-semibold">Motivo
        <input value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} placeholder={sangria ? "Ex.: depósito no banco" : "Ex.: troco"} className={cn(CAMPO, "h-12 font-normal")} />
      </label>
      <Erro texto={erro || (demais ? "Não há esse valor em dinheiro no caixa." : "")} />
      <div className="flex gap-3">
        <button type="button" onClick={voltar} className={cn(SECUNDARIO, "min-h-12")}>Voltar</button>
        <button type="submit" disabled={indo || !(valor > 0) || !motivo.trim() || !conta || demais} className={cn(PRIMARIO, "min-h-12 flex-1")}>{sangria ? "Tirar do caixa" : "Pôr no caixa"}</button>
      </div>
    </form>
  );
}

/** Primeiro conta, depois vê a diferença: quem conta não é levado pelo número esperado. */
function Fechar({ turno, operador, aoMudar, voltar }: { turno: PdvTurnoLocal; operador: string; aoMudar: () => Promise<void>; voltar: () => void }) {
  const [texto, setTexto] = useState("");
  const [conferido, setConferido] = useState(false);
  const [obs, setObs] = useState("");
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const t = totaisDoTurno(turno);
  const foraDaGaveta = totaisDoTurno({ ...turno, entradas: turno.entradas.filter((x) => !x.dinheiro) }).formas;
  const contado = valorDe(texto);
  const dif = round2(contado - t.esperado);

  async function fechar(e: React.FormEvent) {
    e.preventDefault();
    if (!texto || indo) return;
    if (!conferido) { setConferido(true); return; }
    if (dif !== 0 && !obs.trim()) return;
    setIndo(true);
    let mudou = "", fechado: PdvTurnoLocal | null = null;
    try {
      await mudarTurno(turno.chave, (x) => {
        if (x.fechamento) return null;
        const agora = totaisDoTurno(x);
        // Entrou venda (outra aba) entre a conferência e o fechamento.
        if (agora.esperado !== t.esperado) { mudou = "Entrou outro movimento no caixa. Confira de novo."; return null; }
        fechado = { ...x, rev: x.rev + 1, fechamento: { fechadoEm: new Date().toISOString(), operador, esperado: agora.esperado, contado, formas: agora.formas, observacao: obs.trim() || null } };
        return fechado;
      });
      if (mudou) { setErro(mudou); setConferido(false); setIndo(false); }
      if (fechado) void imprimir("FECHAMENTO DE CAIXA", comprovanteFechamento(fechado));
      await aoMudar();
      if (!mudou) voltar();
    } catch { setErro(NAO_GRAVOU); setIndo(false); }
  }
  return (
    <form onSubmit={fechar} className="space-y-5">
      <div>
        <h2 className="text-xl font-bold">Fechar caixa</h2>
        <p className="text-muted-foreground">Conte todo o dinheiro da gaveta, com o troco.</p>
      </div>
      <CampoValor rotulo="Dinheiro contado (R$)" valor={texto} mudar={(v) => { setTexto(v); setConferido(false); setErro(""); }} />
      {conferido && (
        <>
          <dl className="space-y-1.5 border-y border-border py-4">
            {([["Troco inicial", turno.inicial], ["Recebido em dinheiro", t.dinheiro], ["Suprimentos", t.suprimentos], ["Sangrias", -t.sangrias], ["Esperado na gaveta", t.esperado]] as [string, number][]).map(([r, v], i) => (
              <div key={r} className={cn("flex justify-between", i === 4 && "pt-1 font-bold")}><dt>{r}</dt><dd className="tabular-nums">{formatBRL(v)}</dd></div>
            ))}
          </dl>
          <p role="status" className={cn("flex items-center justify-between rounded-lg px-4 py-3 text-lg font-semibold", dif === 0
            ? "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200" : "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200")}>
            <span>{dif === 0 ? "O caixa bateu" : dif < 0 ? "Falta" : "Sobra"}</span>{dif !== 0 && <span className="text-2xl tabular-nums">{formatBRL(Math.abs(dif))}</span>}
          </p>
          {foraDaGaveta.length > 0 && <p className="text-sm text-muted-foreground">Confira também com a maquineta e o banco: {foraDaGaveta.map((f) => `${f.forma} ${formatBRL(f.valor)}`).join(", ")}.</p>}
          {dif !== 0 && (
            <label className="block space-y-1.5 text-sm font-semibold">O que aconteceu
              <input value={obs} maxLength={500} onChange={(e) => setObs(e.target.value)} className={cn(CAMPO, "h-12 font-normal")} />
            </label>
          )}
        </>
      )}
      <Erro texto={erro} />
      <div className="flex gap-3">
        <button type="button" onClick={voltar} className={cn(SECUNDARIO, "min-h-12")}>Voltar</button>
        <button type="submit" disabled={!texto || indo || (conferido && dif !== 0 && !obs.trim())} className={cn(PRIMARIO, "min-h-12 flex-1")}>{conferido ? "Fechar e imprimir" : "Conferir"}</button>
      </div>
    </form>
  );
}
