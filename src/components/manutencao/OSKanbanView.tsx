"use client";

// Visão Quadro das OS — colunas por status (padrão do kanban de Projetos, HTML5
// drag & drop). Soltar o cartão noutra coluna executa a AÇÃO do motor da OS
// (planejar, iniciar/retomar/devolver, pausar/aguardar, encerrar, concluir);
// transição inválida avisa e não move. Atualização otimista com reversão.
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Clock, Inbox, MapPin, MessageCircle, Plus, Timer, Wrench } from "lucide-react";
import { ssUrgente, type AcaoTriagem, type SS } from "./SolicitacaoDialogs";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AvatarUsuario } from "@/components/projetos/comum";
import EnviarOsWhatsappDialog from "./EnviarOsWhatsappDialog";
import { DataHora, PrioridadeBadge, PrioridadeTxt, StatusOSBadge, api, fmtData, fmtDataHora } from "./comum";
import {
  ACAO_LABEL, ACOES_COM_MOTIVO, ACOES_PCM_TELA, COLUNAS_OS, DESTINO_ACAO,
  acoesParaColuna, colunaDoStatus, osAtrasada,
  type AcaoOSTela, type OSResumo,
} from "./os-quadro";

type Props = {
  ordens: OSResumo[];
  /** Caminho do ativo na árvore (ativoId → "ÁREA / LINHA"), dos lookups. */
  caminhos?: Map<string, string>;
  podeValidar: boolean;
  onAbrir: (id: string) => void;
  onAtualizarLocal: (id: string, patch: Partial<OSResumo>) => void;
  onRecarregar: () => void;
  onAviso: (msg: string) => void;
  /** Coluna Solicitações (SS aguardando triagem) + recusadas em Canceladas. */
  solicitacoes?: SS[];
  onTriar?: (ss: SS, acao: AcaoTriagem) => void;
  onNovaSolicitacao?: () => void;
  /** Quadro de UM ativo (histórico inteiro): sem a coluna Solicitações nem o "· 30 dias" nos títulos. */
  historico?: boolean;
};

/** Diálogo da transição: motivo, fim da parada, programação ou escolha pausa/espera. */
type Pendente = { os: OSResumo; acoes: AcaoOSTela[]; acao: AcaoOSTela; motivo: string; fimParada: string; programadaPara: string };

export default function OSKanbanView({ ordens, caminhos, podeValidar, onAbrir, onAtualizarLocal, onRecarregar, onAviso, solicitacoes = [], onTriar, onNovaSolicitacao, historico = false }: Props) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropCol, setDropCol] = useState<string | null>(null);
  const [pendente, setPendente] = useState<Pendente | null>(null);
  // OS sendo enviada por WhatsApp (ícone no hover do cartão)
  const [whatsId, setWhatsId] = useState<string | null>(null);

  const porColuna = (key: string) => {
    const col = COLUNAS_OS.find((c) => c.key === key)!;
    return ordens
      .filter((o) => col.status.includes(o.status))
      .sort((a, b) => key === "CONCLUIDA"
        ? (b.concluidaEm ?? "").localeCompare(a.concluidaEm ?? "")
        : key === "CANCELADA"
        ? (b.canceladaEm ?? "").localeCompare(a.canceladaEm ?? "")
        : ordemPrioridade(a.prioridade) - ordemPrioridade(b.prioridade) || (a.prazo ?? a.programadaPara ?? "9").localeCompare(b.prazo ?? b.programadaPara ?? "9"));
  };

  // Executa a ação com atualização otimista; erro da API (pendências de
  // encerramento, permissão…) reverte o cartão e vira aviso.
  async function executar(os: OSResumo, acao: AcaoOSTela, extra: { motivo?: string; fimParada?: string; programadaPara?: string } = {}) {
    const anterior = { status: os.status };
    onAtualizarLocal(os.id, { status: DESTINO_ACAO[acao] });
    const r = await api(`/api/pcm/os/${os.id}/acao`, "POST", {
      acao, motivo: extra.motivo ?? "", fimParada: extra.fimParada || null, programadaPara: extra.programadaPara || null,
    });
    if (!r.ok) {
      onAtualizarLocal(os.id, anterior);
      onAviso(`${os.numero}: ${r.error}`);
      return;
    }
    onRecarregar();
  }

  function soltar(colunaKey: string) {
    const os = ordens.find((o) => o.id === dragId);
    setDragId(null); setDropCol(null);
    if (!os || colunaDoStatus(os.status) === colunaKey) return;
    const { acoes, erro } = acoesParaColuna(os.status, colunaKey);
    if (!acoes.length) { onAviso(`${os.numero}: ${erro}`); return; }
    const permitidas = acoes.filter((a) => podeValidar || !ACOES_PCM_TELA.includes(a));
    if (!permitidas.length) { onAviso(`${os.numero}: só o PCM (permissão Validar OS) pode ${ACAO_LABEL[acoes[0]].toLowerCase()}.`); return; }
    const acao = permitidas[0];
    const precisaDialog = permitidas.length > 1 || ACOES_COM_MOTIVO.includes(acao) || acao === "planejar"
      || (acao === "encerrar" && !!os.paradaInicio && !os.paradaFim);
    if (precisaDialog) {
      setPendente({ os, acoes: permitidas, acao, motivo: "", fimParada: "", programadaPara: os.programadaPara ?? "" });
      return;
    }
    executar(os, acao);
  }

  function confirmar() {
    if (!pendente) return;
    const { os, acao, motivo, fimParada, programadaPara } = pendente;
    if (ACOES_COM_MOTIVO.includes(acao) && !motivo.trim()) return;
    setPendente(null);
    executar(os, acao, { motivo, fimParada, programadaPara });
  }

  const arrastando = dragId ? ordens.find((o) => o.id === dragId) : null;

  return (
    <div className="flex items-start gap-3 px-3 py-3 h-full overflow-x-auto">
      {/* Solicitações aguardando triagem: o início do processo (SS → OS) */}
      {!historico && (() => {
        const aguardando = solicitacoes
          .filter((s) => s.status === "ABERTA")
          .sort((a, b) => Number(ssUrgente(b)) - Number(ssUrgente(a)) || a.createdAt.localeCompare(b.createdAt));
        return (
          <div className={cn("w-[272px] shrink-0 bg-muted/60 rounded-xl border border-border flex flex-col max-h-full transition-opacity", dragId && "opacity-50")}>
            <div className="flex items-center gap-2 px-3 py-2.5 shrink-0">
              <Inbox className="w-4 h-4 shrink-0 text-sky-600" />
              <span className="font-semibold text-sm text-foreground truncate">Solicitações</span>
              <span className="ml-auto text-xs font-medium text-muted-foreground bg-card border border-border rounded-full px-2 tabular-nums">{aguardando.length}</span>
              {onNovaSolicitacao && (
                <button type="button" onClick={onNovaSolicitacao} title="Nova solicitação" className="p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-card"><Plus className="w-4 h-4" /></button>
              )}
            </div>
            <div className="flex-1 min-h-[3rem] overflow-y-auto px-2 pb-2 space-y-2">
              {aguardando.map((s) => <CartaoSS key={s.id} s={s} caminho={s.ativo ? caminhos?.get(s.ativo.id) : undefined} onTriar={onTriar} />)}
              {aguardando.length === 0 && <p className="text-xs text-muted-foreground/70 text-center py-4">Nenhuma solicitação</p>}
            </div>
          </div>
        );
      })()}
      {COLUNAS_OS.map((col) => {
        const lista = porColuna(col.key);
        const recusadas = col.key === "CANCELADA" ? solicitacoes.filter((s) => s.status === "RECUSADA") : [];
        // Coluna que aceita o cartão em arraste fica realçada; a inválida apaga.
        const valida = arrastando && colunaDoStatus(arrastando.status) !== col.key ? acoesParaColuna(arrastando.status, col.key).acoes.length > 0 : null;
        return (
          <div
            key={col.key}
            className={cn(
              "w-[272px] shrink-0 bg-muted/60 rounded-xl border border-border flex flex-col max-h-full transition-opacity",
              valida === false && "opacity-50",
              dropCol === col.key && valida && "ring-2 ring-info/50",
            )}
            onDragOver={(e) => { if (dragId) { e.preventDefault(); setDropCol(col.key); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropCol((c) => (c === col.key ? null : c)); }}
            onDrop={(e) => { e.preventDefault(); soltar(col.key); }}
          >
            <div className="flex items-center gap-2 px-3 py-2.5 shrink-0">
              <col.icon className={cn("w-4 h-4 shrink-0", col.corTexto)} />
              <span className="font-semibold text-sm text-foreground truncate">{historico ? col.label.replace(" · 30 dias", "") : col.label}</span>
              <span className="ml-auto text-xs font-medium text-muted-foreground bg-card border border-border rounded-full px-2 tabular-nums">{lista.length + recusadas.length}</span>
            </div>
            <div className="flex-1 min-h-[3rem] overflow-y-auto px-2 pb-2 space-y-2">
              {lista.map((o) => <CartaoOS key={o.id} o={o} caminho={o.ativo ? caminhos?.get(o.ativo.id) : undefined} arrastando={dragId === o.id} onAbrir={onAbrir} onWhatsapp={setWhatsId}
                onDragStart={() => setDragId(o.id)} onDragEnd={() => { setDragId(null); setDropCol(null); }} />)}
              {recusadas.map((ss) => <CartaoSS key={ss.id} s={ss} caminho={ss.ativo ? caminhos?.get(ss.ativo.id) : undefined} />)}
              {lista.length === 0 && recusadas.length === 0 && <p className="text-xs text-muted-foreground/70 text-center py-4">Nenhuma OS</p>}
            </div>
          </div>
        );
      })}

      {/* Fora do cartão: o portal do dialog borbulharia o clique para o onClick do cartão */}
      <EnviarOsWhatsappDialog osId={whatsId} onFechar={() => setWhatsId(null)} />

      {/* Mini-diálogo da transição (motivo / fim da parada / programação) */}
      <Dialog open={!!pendente} onOpenChange={(v) => !v && setPendente(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{pendente ? `${pendente.os.numero} — ${ACAO_LABEL[pendente.acao]}` : ""}</DialogTitle></DialogHeader>
          {pendente && (
            <div className="space-y-3">
              {pendente.acoes.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {pendente.acoes.map((a) => (
                    <button key={a} type="button" onClick={() => setPendente({ ...pendente, acao: a })}
                      className={cn("text-xs px-2.5 py-1 rounded-full border", pendente.acao === a ? "border-info bg-info/10 text-info" : "border-border text-muted-foreground hover:bg-muted")}>
                      {ACAO_LABEL[a]}
                    </button>
                  ))}
                </div>
              )}
              {pendente.acao === "planejar" && <div><Label>Programar para</Label><DataHora value={pendente.programadaPara} onChange={(v) => setPendente({ ...pendente, programadaPara: v })} /></div>}
              {pendente.acao === "encerrar" && pendente.os.paradaInicio && !pendente.os.paradaFim && (
                <div>
                  <Label>O ativo voltou a funcionar em</Label>
                  <DataHora value={pendente.fimParada} onChange={(v) => setPendente({ ...pendente, fimParada: v })} />
                  <p className="text-[11px] text-muted-foreground mt-1">Parado desde {fmtDataHora(pendente.os.paradaInicio)}.</p>
                </div>
              )}
              {ACOES_COM_MOTIVO.includes(pendente.acao) && (
                <div><Label>Motivo</Label><Textarea rows={3} autoFocus value={pendente.motivo} onChange={(e) => setPendente({ ...pendente, motivo: e.target.value })} /></div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendente(null)}>Voltar</Button>
            <Button onClick={confirmar} disabled={!!pendente && ACOES_COM_MOTIVO.includes(pendente.acao) && !pendente.motivo.trim()}>Confirmar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const ordemPrioridade = (p: string) => ({ EMERGENCIA: 0, ALTA: 1, MEDIA: 2, BAIXA: 3 } as Record<string, number>)[p] ?? 4;

// Cartão limpo (formato CMMS): título, caminho do ativo, prioridade, #número e avatar.
function CartaoOS({ o, caminho, arrastando, onAbrir, onWhatsapp, onDragStart, onDragEnd }: {
  o: OSResumo; caminho?: string; arrastando: boolean; onAbrir: (id: string) => void; onWhatsapp: (id: string) => void; onDragStart: () => void; onDragEnd: () => void;
}) {
  const atrasada = osAtrasada(o);
  const ref = o.prazo ?? o.programadaPara;
  const espera = ["PAUSADA", "AGUARDANDO_MATERIAL", "AGUARDANDO_TERCEIRO"].includes(o.status);
  const motivo = espera ? o.eventos?.[0]?.detalhe : null;
  const titulo = o.descricao.split("\n")[0];
  const pessoa = o.apontamentos[0]?.nome ?? o.responsavel?.nome;
  return (
    <div
      draggable
      // setData é obrigatório p/ o drag iniciar em alguns navegadores
      onDragStart={(e) => { e.dataTransfer.setData("text/plain", o.id); e.dataTransfer.effectAllowed = "move"; onDragStart(); }}
      onDragEnd={onDragEnd}
      onClick={() => onAbrir(o.id)}
      className={cn(
        "group relative bg-card rounded-lg border border-border px-3 py-2.5 shadow-sm cursor-pointer hover:border-info/60 transition-colors",
        arrastando && "opacity-40",
        (o.status === "CONCLUIDA" || o.status === "CANCELADA") && "opacity-70",
      )}
    >
      {o.status !== "CANCELADA" && (
        <button type="button" draggable={false} title="Enviar por WhatsApp" aria-label={`Enviar ${o.numero} por WhatsApp`}
          onClick={(e) => { e.stopPropagation(); onWhatsapp(o.id); }}
          className="absolute top-1.5 right-1.5 p-1 rounded-md bg-card text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity">
          <MessageCircle className="w-3.5 h-3.5" />
        </button>
      )}
      <p className="text-sm font-medium text-foreground leading-snug line-clamp-2" title={o.descricao}>{titulo}</p>
      <div className="mt-1 text-xs text-muted-foreground flex items-start gap-1 min-w-0">
        {o.ativo ? <Wrench className="w-3 h-3 mt-0.5 shrink-0" /> : <MapPin className="w-3 h-3 mt-0.5 shrink-0" />}
        <span className="truncate" title={o.ativo ? `${caminho ? `${caminho} / ` : ""}${o.ativo.tag} ${o.ativo.nome}` : o.localTexto ?? ""}>
          {o.ativo ? <>{caminho ? `${caminho.split(" › ").join(" / ")} / ` : ""}<span className="text-foreground/80">{o.ativo.nome}</span></> : o.localTexto ?? "Sem ativo"}
        </span>
      </div>
      {(espera || (o.paradaInicio && !o.paradaFim)) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {espera && <StatusOSBadge s={o.status} />}
          {o.paradaInicio && !o.paradaFim && <span className="text-[10px] px-1.5 py-0.5 rounded bg-danger/10 text-danger">ativo parado</span>}
          {motivo && <span className="text-[11px] text-muted-foreground truncate max-w-full" title={motivo}>{motivo}</span>}
        </div>
      )}
      <div className="flex items-center gap-2 mt-2 text-[11px]">
        <PrioridadeBadge p={o.prioridade} />
        {o.status === "CONCLUIDA" ? (
          <span className="text-success">{fmtData(o.concluidaEm)}</span>
        ) : ref && (
          <span className={cn("inline-flex items-center gap-1", atrasada ? "text-danger font-semibold" : "text-muted-foreground")} title={atrasada ? "Atrasada" : undefined}>
            <Clock className="w-3 h-3" /> {fmtData(ref)}
          </span>
        )}
        {o.apontamentos.length > 0 && <span title={`Em execução: ${o.apontamentos.map((a) => a.nome).join(", ")}`}><Timer className="w-3 h-3 text-warning" /></span>}
        <span className="ml-auto flex items-center gap-1.5">
          <span className="text-muted-foreground tabular-nums">#{o.numero}</span>
          {pessoa && <AvatarUsuario nome={pessoa} size="sm" title={o.apontamentos.length ? `Em execução: ${pessoa}` : `Responsável: ${pessoa}`} />}
        </span>
      </div>
    </div>
  );
}

// Cartão da Solicitação de Serviço (ainda sem OS): ações de triagem do PCM.
// Recusada aparece só para consulta (coluna Canceladas).
function CartaoSS({ s, caminho, onTriar }: { s: SS; caminho?: string; onTriar?: (ss: SS, acao: AcaoTriagem) => void }) {
  const urgente = ssUrgente(s);
  const recusada = s.status === "RECUSADA";
  return (
    <div className={cn(
      "bg-card rounded-lg border px-3 py-2.5 shadow-sm border-l-4",
      urgente ? "border-danger/50 border-l-danger" : "border-border border-l-sky-500",
      recusada && "opacity-70",
    )}>
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="font-mono font-medium text-sky-700 dark:text-sky-400">{s.numero}</span>
        {recusada && <span className="rounded px-1.5 py-0.5 bg-danger/10 text-danger">Recusada</span>}
        <span className="ml-auto">{fmtDataHora(s.createdAt)}</span>
      </div>
      <p className="mt-1 text-sm text-foreground leading-snug line-clamp-3 whitespace-pre-wrap" title={s.descricao}>{s.descricao}</p>
      <div className="mt-1 text-xs text-muted-foreground flex items-start gap-1 min-w-0">
        {s.ativo ? <Wrench className="w-3 h-3 mt-0.5 shrink-0" /> : <MapPin className="w-3 h-3 mt-0.5 shrink-0" />}
        <span className="truncate" title={s.ativo ? `${caminho ? `${caminho} / ` : ""}${s.ativo.tag} ${s.ativo.nome}` : s.localTexto ?? ""}>
          {s.ativo ? <>{caminho ? `${caminho.split(" › ").join(" / ")} / ` : ""}<span className="text-foreground/80">{s.ativo.nome}</span></> : s.localTexto ?? "Sem ativo"}
        </span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
        {s.ativoParado && <span className="px-1.5 py-0.5 rounded bg-danger/10 text-danger">parado desde {fmtDataHora(s.paradoDesde)}</span>}
        {s.prioridade && <PrioridadeTxt p={s.prioridade} />}
        <span className="text-muted-foreground truncate">por {s.solicitanteNome ?? "—"}</span>
      </div>
      {recusada && s.motivoRecusa && <p className="mt-1 text-[11px] text-danger line-clamp-2" title={s.motivoRecusa}>{s.motivoRecusa}</p>}
      {!recusada && onTriar && (
        <div className="mt-2 flex items-center gap-1.5">
          <Button size="sm" className="h-7 px-2.5 text-xs" onClick={() => onTriar(s, "converter")}>Gerar OS</Button>
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onTriar(s, "anexar")}>Anexar</Button>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-danger hover:bg-danger/10" onClick={() => onTriar(s, "recusar")}>Recusar</Button>
        </div>
      )}
    </div>
  );
}
