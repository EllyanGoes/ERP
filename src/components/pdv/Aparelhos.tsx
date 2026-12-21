"use client";

// Aparelhos do PDV da empresa: renomear, desativar e reativar. Cada navegador
// em que alguém abre o PDV conta como um aparelho (Chrome e Edge no mesmo
// computador são dois). Aparece no programa (Este aparelho) e no ERP
// (Configurar balcão). Só quem pode editar a configuração muda algo.
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import Popup from "./Popup";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

type Terminal = { id: string; numero: number; nome: string; ativo: boolean; ultimoAcessoEm: string | null; criadoPor: string | null; createdAt: string };

const quando = (iso: string | null) => iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : null;

export default function Aparelhos({ esteId, podeEditar }: { /** aparelho em uso, marcado na lista */ esteId?: string; podeEditar: boolean }) {
  const [lista, setLista] = useState<Terminal[] | null>(null);
  const [erro, setErro] = useState("");
  const [desativando, setDesativando] = useState<Terminal | null>(null);
  const [nomeando, setNomeando] = useState<{ t: Terminal; nome: string } | null>(null);
  const [indo, setIndo] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const res = await fetch("/api/pdv/config", { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErro(j.error ?? "Não foi possível carregar os aparelhos."); return; }
      setLista(j.data.terminais); setErro("");
    } catch { setErro("Sem internet: a lista de aparelhos precisa de conexão."); }
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  async function mudar(t: Terminal, dados: { ativo?: boolean; nome?: string }) {
    setIndo(true); setErro("");
    try {
      const res = await fetch(`/api/pdv/terminais/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados) });
      if (!res.ok) setErro((await res.json().catch(() => ({}))).error ?? "Não foi possível alterar o aparelho.");
    } catch { setErro("Sem internet. Tente de novo."); }
    finally { setIndo(false); setDesativando(null); setNomeando(null); await carregar(); }
  }

  const ativos = lista?.filter((t) => t.ativo).length ?? 0;
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5">
      <div>
        <h2 className="text-lg font-bold">Aparelhos da loja</h2>
        <p className="text-sm text-muted-foreground">Cada navegador em que o PDV foi aberto conta como um aparelho. Desative os que não são mais usados.{lista ? ` ${ativos} ${ativos === 1 ? "ativo" : "ativos"}.` : ""}</p>
      </div>
      {erro && <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{erro}</p>}
      {!lista && !erro && <p className="text-sm text-muted-foreground">Carregando…</p>}
      {lista?.length === 0 && <p className="text-sm text-muted-foreground">Nenhum aparelho ainda.</p>}
      {lista && lista.length > 0 && (
        <ul className="divide-y divide-border">
          {lista.map((t) => (
            <li key={t.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm", !t.ativo && "text-muted-foreground")}>
              <span className="w-10 font-mono font-bold">B{t.numero}</span>
              <span className="min-w-40 flex-1">
                <span className="font-semibold">{t.nome}</span>
                {t.id === esteId && <span className="ml-2 whitespace-nowrap rounded bg-blue-100 px-1.5 py-0.5 text-xs font-semibold text-blue-900 dark:bg-blue-500/20 dark:text-blue-100">Este aparelho</span>}
                {!t.ativo && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs font-semibold">Desativado</span>}
                <span className="block text-xs text-muted-foreground">
                  {[t.criadoPor && `Registrado por ${t.criadoPor}`, quando(t.createdAt) && `em ${quando(t.createdAt)}`].filter(Boolean).join(" ")}
                </span>
              </span>
              <span className="text-muted-foreground">{t.ultimoAcessoEm ? `Último acesso ${quando(t.ultimoAcessoEm)}` : "Nunca conectou"}</span>
              {podeEditar && (
                <span className="flex gap-2">
                  <button type="button" className={cn(SECUNDARIO, "min-h-9 px-3 text-sm")} onClick={() => setNomeando({ t, nome: t.nome })}>Renomear</button>
                  {t.ativo
                    ? <button type="button" className={cn(SECUNDARIO, "min-h-9 px-3 text-sm text-danger")} onClick={() => setDesativando(t)}>Desativar</button>
                    : <button type="button" disabled={indo} className={cn(SECUNDARIO, "min-h-9 px-3 text-sm")} onClick={() => void mudar(t, { ativo: true })}>Reativar</button>}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {!podeEditar && lista && <p className="text-xs text-muted-foreground">Só o gerente (configuração do PDV) desativa ou renomeia aparelhos.</p>}

      {desativando && (
        <Popup titulo={`Desativar ${desativando.nome} (B${desativando.numero})?`} fechar={() => setDesativando(null)}>
          <div className="space-y-3 text-sm">
            <p>O PDV deixa de funcionar nesse navegador. Pedidos que ainda estiverem guardados nele só são aceitos depois de reativar.</p>
            {desativando.id === esteId && <p className="font-semibold text-danger">É o aparelho que você está usando agora.</p>}
            <p className="text-muted-foreground">Dá para reativar depois, nesta mesma lista.</p>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={SECUNDARIO} onClick={() => setDesativando(null)}>Cancelar</button>
            <button type="button" disabled={indo} className={cn(SECUNDARIO, "text-danger")} onClick={() => void mudar(desativando, { ativo: false })}>{indo ? "Desativando…" : "Desativar"}</button>
          </div>
        </Popup>
      )}
      {nomeando && (
        <Popup titulo={`Renomear B${nomeando.t.numero}`} fechar={() => setNomeando(null)}>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (nomeando.nome.trim()) void mudar(nomeando.t, { nome: nomeando.nome.trim() }); }}>
            <label className="block space-y-1.5 text-sm font-semibold">Nome do aparelho
              <input autoFocus maxLength={60} value={nomeando.nome} onChange={(e) => setNomeando({ ...nomeando, nome: e.target.value })} className={cn(CAMPO, "h-11 font-normal")} placeholder="Ex.: Balcão Diogo (Chrome)" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" className={SECUNDARIO} onClick={() => setNomeando(null)}>Cancelar</button>
              <button type="submit" disabled={indo || !nomeando.nome.trim()} className={PRIMARIO}>Salvar</button>
            </div>
          </form>
        </Popup>
      )}
    </section>
  );
}
