"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Loader2, Share, X } from "lucide-react";
import { usePush } from "./usePush";

/** Seção "Notificações" da aba Mais: ativar/desativar neste aparelho e testar. */
export function NotificacoesSecao() {
  const { estado, erro, ativar, desativar, testar } = usePush();
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");

  async function rodar(fn: () => Promise<unknown>) {
    setOcupado(true); setAviso("");
    const r = await fn();
    if (typeof r === "string") setAviso(r);
    setOcupado(false);
  }

  return (
    <section>
      <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Notificações</h2>
      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        {estado === "carregando" && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
        {estado === "ativo" && (
          <>
            <p className="flex items-center gap-2 font-medium"><BellRing className="h-5 w-5 text-success" /> Ativas neste aparelho</p>
            <p className="mt-1 text-sm text-muted-foreground">Aprovações pedidas a você, avisos de manutenção e os demais avisos do sino chegam aqui.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" disabled={ocupado} onClick={() => rodar(testar)} className="h-11 rounded-xl border border-border text-sm font-medium active:bg-muted">Enviar teste</button>
              <button type="button" disabled={ocupado} onClick={() => rodar(desativar)} className="h-11 rounded-xl border border-border text-sm font-medium text-danger active:bg-muted">Desativar</button>
            </div>
          </>
        )}
        {estado === "inativo" && (
          <>
            <p className="flex items-center gap-2 font-medium"><Bell className="h-5 w-5 text-muted-foreground" /> Desativadas neste aparelho</p>
            <p className="mt-1 text-sm text-muted-foreground">Receba no celular, mesmo com o app fechado, os avisos que hoje aparecem no sino.</p>
            <button type="button" disabled={ocupado} onClick={() => rodar(ativar)} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-foreground">
              {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Ativar notificações
            </button>
          </>
        )}
        {estado === "ios-instalar" && <InstrucoesIOS />}
        {estado === "bloqueado" && (
          <p className="flex items-start gap-2 text-sm"><BellOff className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            Notificações bloqueadas para o ERP neste aparelho. Libere nos ajustes do navegador (ou do app, se instalado) e volte aqui.</p>
        )}
        {estado === "sem-suporte" && <p className="text-sm text-muted-foreground">Este navegador não recebe notificações push. No Android, use o Chrome.</p>}
        {estado === "indisponivel" && <p className="text-sm text-muted-foreground">As notificações push ainda não foram configuradas no servidor do ERP.</p>}
        {(erro || aviso) && <p className="mt-2 text-sm text-muted-foreground">{erro || aviso}</p>}
      </div>
    </section>
  );
}

function InstrucoesIOS() {
  return (
    <div className="text-sm">
      <p className="font-medium">No iPhone, as notificações funcionam com o app na Tela de Início:</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>Toque em <Share className="inline h-4 w-4" /> Compartilhar, no Safari</li>
        <li>Escolha “Adicionar à Tela de Início”</li>
        <li>Abra o ERP pelo ícone e ative aqui</li>
      </ol>
      <p className="mt-2 text-xs text-muted-foreground">Requer iOS 16.4 ou mais novo.</p>
    </div>
  );
}

const CHAVE_DISPENSADO = "m-push-convite-dispensado";

/** Convite discreto no Início enquanto as notificações estão desativadas. */
export function ConvitePush() {
  const { estado, ativar } = usePush();
  const [dispensado, setDispensado] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { setDispensado(localStorage.getItem(CHAVE_DISPENSADO) === "1"); }, []);
  if (dispensado || (estado !== "inativo" && estado !== "ios-instalar")) return null;
  return (
    <div className="relative rounded-2xl border border-info/30 bg-info/5 p-4 pr-12">
      <button type="button" aria-label="Dispensar" onClick={() => { localStorage.setItem(CHAVE_DISPENSADO, "1"); setDispensado(true); }}
        className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground active:bg-muted">
        <X className="h-4 w-4" />
      </button>
      <p className="flex items-center gap-2 font-semibold"><BellRing className="h-5 w-5 text-info" /> Receba os avisos no celular</p>
      {estado === "inativo" ? (
        <>
          <p className="mt-1 text-sm text-muted-foreground">Aprovações e manutenção chegam na hora, mesmo com o app fechado.</p>
          <button type="button" disabled={ocupado} onClick={async () => { setOcupado(true); await ativar(); setOcupado(false); }}
            className="mt-3 flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">
            {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Ativar notificações
          </button>
        </>
      ) : (
        <div className="mt-2"><InstrucoesIOS /></div>
      )}
    </div>
  );
}
