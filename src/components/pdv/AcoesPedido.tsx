"use client";

// O que se faz com um pedido nas listas: Alterar (ou Devolução) e o menu ⋯ com
// Imprimir, PDF pelo WhatsApp, PDF A4 e Cancelar. A regra de quem pode é do servidor;
// quando não pode, a tela explica o caminho e oferece chamar o gerente.
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { CircleX, FileText, MoreHorizontal, PackageOpen, Printer } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import WhatsAppIcone from "@/components/shared/WhatsAppIcone";
import { cn, formatBRL } from "@/lib/utils";
import { printPedidoA4, type PedidoPrintData } from "@/lib/print-pedido";
import { enviarPedidoWhatsAppPDF } from "@/lib/pdf-pedido";
import type { PdvPedidoErp } from "@/lib/pdv/tipos";
import DetalhePedidoErp, { buscarPedidoErp, EVENTO_ALTERAR, EVENTO_MUDOU, imprimirTermica } from "./DetalhePedidoErp";
import Devolucao from "./Devolucao";
import LiberarRetirada from "./LiberarRetirada";
import Popup from "./Popup";
import { pedir } from "./Pecas";
import { BOTAO, CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

type Acoes = {
  abrir: (id: string, aba?: "pedido" | "entrega") => void; alterar: (id: string) => void; cancelar: (id: string) => void; devolver: (pedidoId?: string) => void;
  comImpressao: (id: string, fazer: (p: PedidoPrintData) => unknown) => Promise<void>; avisar: (m: string) => void; liberar: (id: string) => void;
};
const Contexto = createContext<Acoes | null>(null);
export const useAcoesPedido = () => useContext(Contexto)!;

/** Evento: abre um pedido novo já com o cliente (troca na devolução). */
export const EVENTO_NOVO = "pdv-novo-para-cliente";

export function AcoesPedidoProvider({ children, conectado }: { children: React.ReactNode; conectado: boolean }) {
  const [ver, setVer] = useState<{ id: string; aba: "pedido" | "entrega" } | null>(null);
  const [aviso, setAviso] = useState("");
  const [bloqueado, setBloqueado] = useState<{ p: PdvPedidoErp; acao: "alterar" | "cancelar" } | null>(null);
  const [cancelando, setCancelando] = useState<PdvPedidoErp | null>(null);
  const [devolvendo, setDevolvendo] = useState<{ id?: string } | null>(null);
  const [liberando, setLiberando] = useState<string | null>(null);

  const comPedido = useCallback(async (id: string, fazer: (p: PdvPedidoErp) => void) => {
    const r = await buscarPedidoErp(id);
    if (r.ok) fazer(r.pedido); else setAviso(r.erro);
  }, []);
  const alterarPedido = useCallback((p: PdvPedidoErp) => {
    setVer(null);
    if (p.status !== "ABERTO" && !p.permitido?.alterar) { setBloqueado({ p, acao: "alterar" }); return; }
    window.dispatchEvent(new CustomEvent(EVENTO_ALTERAR, { detail: p }));
  }, []);
  const acoes = useMemo<Acoes>(() => ({
    abrir: (id, aba = "pedido") => setVer({ id, aba }),
    alterar: (id) => void comPedido(id, alterarPedido),
    cancelar: (id) => void comPedido(id, (p) => (p.permitido?.cancelar ? setCancelando(p) : setBloqueado({ p, acao: "cancelar" }))),
    devolver: (id) => (conectado ? setDevolvendo({ id }) : setAviso("A devolução precisa de internet.")),
    comImpressao: (id, fazer) => comPedido(id, (p) => void fazer(p.print)),
    avisar: setAviso,
    liberar: (id) => (conectado ? setLiberando(id) : setAviso("Liberar retirada precisa de internet.")),
  }), [comPedido, alterarPedido, conectado]);

  return (
    <Contexto.Provider value={acoes}>
      {children}
      {ver && <DetalhePedidoErp id={ver.id} abaInicial={ver.aba} fechar={() => setVer(null)} alterar={alterarPedido} devolver={(p) => { setVer(null); setDevolvendo({ id: p.id }); }} />}
      {bloqueado && <Bloqueado {...bloqueado} fechar={() => setBloqueado(null)} devolver={() => { setBloqueado(null); setDevolvendo({ id: bloqueado.p.id }); }} />}
      {cancelando && <CancelarPedido p={cancelando} fechar={() => setCancelando(null)} feito={(m) => { setCancelando(null); setAviso(m); window.dispatchEvent(new Event(EVENTO_MUDOU)); }} />}
      {devolvendo && <Devolucao pedidoId={devolvendo.id} fechar={() => setDevolvendo(null)} feito={(m, clienteId) => {
        setDevolvendo(null); window.dispatchEvent(new Event(EVENTO_MUDOU));
        if (clienteId) window.dispatchEvent(new CustomEvent(EVENTO_NOVO, { detail: clienteId })); else setAviso(m);
      }} />}
      {liberando && <LiberarRetirada pedidoId={liberando} fechar={() => setLiberando(null)} feito={(m) => { setLiberando(null); setAviso(m); }} />}
      {aviso && <Popup titulo="Pedido de venda" fechar={() => setAviso("")}><p>{aviso}</p><div className="mt-4 flex justify-end"><button type="button" autoFocus className={PRIMARIO} onClick={() => setAviso("")}>OK</button></div></Popup>}
    </Contexto.Provider>
  );
}

/** Menu ⋯ da linha. Sem `id` (ainda só no aparelho), não há o que cancelar no ERP. */
export function MenuPedido({ id, rotulo, print, podeCancelar, children }: { id?: string; rotulo: string; print?: PedidoPrintData; podeCancelar?: boolean; children?: React.ReactNode }) {
  const a = useAcoesPedido();
  const com = (f: (p: PedidoPrintData) => unknown) => () => { if (print) void f(print); else if (id) void a.comImpressao(id, f); };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" aria-label={`Mais ações: ${rotulo}`} className={cn(SECUNDARIO, "min-h-9 w-9 px-0 align-middle")}><MoreHorizontal className="h-4 w-4" /></button>} />
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={com(imprimirTermica)}><Printer className="mr-2 h-4 w-4" />Imprimir</DropdownMenuItem>
        <DropdownMenuItem onClick={com(async (p) => { const m = await enviarPedidoWhatsAppPDF(p).catch(() => "Não consegui gerar o PDF."); if (m) a.avisar(m); })}><WhatsAppIcone className="mr-2 text-[#25D366]" />Encaminhar PDF pelo WhatsApp</DropdownMenuItem>
        <DropdownMenuItem onClick={com(printPedidoA4)}><FileText className="mr-2 h-4 w-4" />PDF (salvar ou imprimir A4)</DropdownMenuItem>
        {id && <DropdownMenuItem onClick={() => a.liberar(id)}><PackageOpen className="mr-2 h-4 w-4" />Liberar retirada</DropdownMenuItem>}
        {children}
        {id && podeCancelar && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onClick={() => a.cancelar(id)}><CircleX className="mr-2 h-4 w-4" />Cancelar pedido</DropdownMenuItem></>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Não dá para alterar ou cancelar agora: diz por quê e o que fazer. */
function Bloqueado({ p, acao, fechar, devolver }: { p: PdvPedidoErp; acao: "alterar" | "cancelar"; fechar: () => void; devolver: () => void }) {
  const s = p.permitido;
  const [texto, setTexto] = useState("");
  const [indo, setIndo] = useState(false);
  const [msg, setMsg] = useState("");
  const tudo = s?.entregue === "TUDO";
  const cancelado = p.status === "CANCELADO";
  async function chamar() {
    setIndo(true);
    const r = await pedir(`/api/pdv/pedidos/${p.id}/pedir-gerente`, { acao, texto });
    setIndo(false); setMsg(r.ok ? "Pedido enviado. O gerente recebe um aviso no ERP." : r.erro);
  }
  return (
    <Popup titulo={`${acao === "alterar" ? "Alterar" : "Cancelar"} pedido ${p.numero}`} descricao={[p.print.cliente.razaoSocial, p.documento].filter(Boolean).join(" · ")} fechar={fechar} largura="max-w-xl">
      <div className="space-y-4">
        <p className="font-semibold">{s?.porque}</p>
        {s?.nota && !tudo && (
          <ol className="space-y-2 text-sm">
            {[["Cancelar a nota", "Só nas primeiras 24 horas e antes de o material sair. Fiscal › Notas emitidas › Corrigir."], [acao === "alterar" ? "Corrigir o pedido" : "Cancelar o pedido", acao === "alterar" ? "A tela abre com os itens como estão hoje." : "Dá para fazer junto, escolhendo O cliente desistiu."], ...(acao === "alterar" ? [["Emitir a nova nota", "O material só sai com a nota autorizada."]] : [])].map(([t, d], i) => (
              <li key={t} className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-900 dark:bg-blue-500/20 dark:text-blue-100">{i + 1}</span><span><span className="block font-semibold">{t}</span><span className="text-muted-foreground">{d}</span></span></li>
            ))}
          </ol>
        )}
        {!tudo && !cancelado && !msg && (
          <label className="block space-y-1.5 text-sm font-semibold">O que precisa mudar?
            <input value={texto} maxLength={300} onChange={(e) => setTexto(e.target.value)} placeholder="Ex.: a quantidade certa é 800" className={cn(CAMPO, "h-11 font-normal")} /></label>
        )}
        {msg && <p role="status" className="rounded-lg bg-muted p-3 text-sm">{msg}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={SECUNDARIO} onClick={fechar}>Fechar</button>
          {tudo ? <button type="button" className={PRIMARIO} onClick={devolver}>Registrar devolução</button>
            : !cancelado && !msg && <button type="button" disabled={indo || texto.trim().length < 3} className={PRIMARIO} onClick={() => void chamar()}>{indo ? "Enviando…" : "Pedir ao gerente"}</button>}
        </div>
      </div>
    </Popup>
  );
}

const MOTIVOS = ["Cliente desistiu", "Pedido feito errado", "Pedido repetido", "Falta de material"];

export function EscolhaSobra({ valor, escolha, mudar }: { valor: number; escolha: string; mudar: (v: "CREDITO" | "DINHEIRO") => void }) {
  const b = (on: boolean) => cn(BOTAO, "border-2 px-3", on ? "border-blue-700 bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "border-border bg-card hover:bg-muted");
  return (
    <div className="space-y-2"><p className="text-sm font-semibold">O cliente já pagou {formatBRL(valor)}. O que fazer?</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" aria-pressed={escolha === "CREDITO"} className={b(escolha === "CREDITO")} onClick={() => mudar("CREDITO")}>Deixar crédito</button>
        <button type="button" aria-pressed={escolha === "DINHEIRO"} className={b(escolha === "DINHEIRO")} onClick={() => mudar("DINHEIRO")}>Devolver o dinheiro</button>
      </div></div>
  );
}

function CancelarPedido({ p, fechar, feito }: { p: PdvPedidoErp; fechar: () => void; feito: (m: string) => void }) {
  const s = p.permitido!;
  const [motivo, setMotivo] = useState("");
  const [devolver, setDevolver] = useState<"" | "CREDITO" | "DINHEIRO">("");
  const [chave] = useState(() => crypto.randomUUID());
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const parte = s.entregue === "PARTE";
  const faltam = p.print.itens.map((i, k) => ({ d: i.descricao, un: i.un, q: Math.round((i.quantidade - (p.saidas?.[k]?.entregue ?? 0)) * 1000) / 1000 })).filter((x) => x.q > 0);
  const [perguntar, setPerguntar] = useState(s.pago > 0.005 && !parte);
  async function confirmar() {
    setIndo(true); setErro("");
    const r = await pedir<{ resumo: string }>(`/api/pdv/pedidos/${p.id}/cancelar`, { chave, motivo, devolver: devolver || null });
    setIndo(false);
    if (r.ok) feito(r.data.resumo); else { if (r.codigo === "SOBRA") setPerguntar(true); setErro(r.erro); }
  }
  return (
    <Popup titulo={`Cancelar pedido ${p.numero}`} descricao={[p.print.cliente.razaoSocial, p.documento, parte ? "entregue em parte" : "nada entregue"].filter(Boolean).join(" · ")} fechar={fechar} largura="max-w-xl">
      <div className="space-y-4">
        <dl className="grid grid-cols-[9rem_1fr] gap-y-2 text-sm">
          <dt className="text-muted-foreground">{parte ? "O que é cancelado" : "Material"}</dt><dd className="font-semibold">{faltam.map((x) => `${x.q.toLocaleString("pt-BR")} ${x.un} ${x.d}`).join("; ")}{parte ? "" : " voltam a ficar disponíveis"}</dd>
          <dt className="text-muted-foreground">Conta do cliente</dt><dd className="font-semibold">{parte ? "Fica só o que ele já recebeu" : s.pago > 0.005 ? `${formatBRL(s.pago)} já pagos` : p.status === "ABERTO" ? "Nada foi lançado" : `${formatBRL(p.print.valorTotal)} saem da conta dele`}</dd>
          <dt className="text-muted-foreground">Na lista</dt><dd className="font-semibold">{parte ? "Continua, com as quantidades entregues" : "Continua, como Cancelado"}</dd>
        </dl>
        <div className="space-y-2">
          <p className="text-sm font-semibold">Motivo <span aria-hidden>*</span></p>
          <div className="flex flex-wrap gap-2">{MOTIVOS.map((m) => <button key={m} type="button" aria-pressed={motivo === m} onClick={() => setMotivo(m)} className={cn("rounded-full border px-3 py-1.5 text-sm", motivo === m ? "border-blue-700 bg-blue-100 font-semibold text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "border-border hover:bg-muted")}>{m}</button>)}</div>
          <input aria-label="Motivo do cancelamento" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder="Ou escreva outro" className={cn(CAMPO, "h-11")} />
        </div>
        {perguntar && <EscolhaSobra valor={s.pago} escolha={devolver} mudar={setDevolver} />}
        {erro && <p role="alert" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">{erro}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={SECUNDARIO} onClick={fechar}>Voltar</button>
          <button type="button" disabled={indo || motivo.trim().length < 3 || (perguntar && !devolver)} className={cn(BOTAO, "bg-red-700 text-white hover:bg-red-800")} onClick={() => void confirmar()}>{indo ? "Cancelando…" : parte ? "Cancelar o que falta" : "Cancelar pedido"}</button>
        </div>
      </div>
    </Popup>
  );
}
