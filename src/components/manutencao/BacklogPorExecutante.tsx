"use client";
// Backlog por executante (usado em /pcm/backlog e na aba dos Relatórios).
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, Loader2, MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { linkWhatsapp, telefoneValido } from "@/lib/manutencao/whatsapp";
import type { BacklogExecutante } from "@/lib/manutencao/backlog-executante";
import AcessoAppMecanico from "@/components/manutencao/AcessoAppMecanico";

// Backlog por executante: OS abertas agora por pessoa (responsável, equipe ou quem
// apontou) + envio do link pessoal "Minhas OS" por WhatsApp.
export default function BacklogPorExecutante() {
  const [dados, setDados] = useState<{ executantes: BacklogExecutante[]; semExecutante: number; totalAbertas: number } | null>(null);
  const [erro, setErro] = useState("");
  const [copiado, setCopiado] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/pcm/backlog-executante").then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErro(j?.error || "Erro ao carregar."); return; }
      setDados(j.data);
    }).catch(() => setErro("Erro ao carregar."));
  }, []);
  const urlDe = (e: BacklogExecutante) => `${window.location.origin}${e.link}`;
  const mensagem = (e: BacklogExecutante) => {
    const nome = e.nome.split(/\s+/)[0];
    const primeiro = nome.charAt(0) + nome.slice(1).toLowerCase();
    return `Olá, ${primeiro}! Suas ordens de serviço da Manutenção ficam neste app. No primeiro acesso, crie um PIN de 4 a 6 números (é a sua senha, não conte para ninguém). Por ele você aponta as horas, responde o checklist e encerra a OS:\n${urlDe(e)}`;
  };
  async function copiar(e: BacklogExecutante) {
    await navigator.clipboard.writeText(urlDe(e)).catch(() => null);
    setCopiado(e.colaboradorId); setTimeout(() => setCopiado(null), 1500);
  }
  if (erro) return <p className="px-4 py-8 text-sm text-danger">{erro}</p>;
  if (!dados) return <div className="flex justify-center py-16"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  return (
    <table className="w-full text-sm">
      <thead className="bg-muted text-xs text-muted-foreground"><tr>
        <th className="text-left px-4 py-2">Executante</th><th className="text-right px-3 py-2" title="Responsável ou já apontou horas">Atribuídas</th>
        <th className="text-right px-3 py-2" title="Só pela equipe da OS">Da equipe</th><th className="text-right px-3 py-2">Vencidas</th>
        <th className="text-right px-3 py-2">Em execução</th><th className="text-right px-3 py-2">Mais antiga</th>
        <th className="text-left px-4 py-2">OS</th><th className="text-right px-4 py-2">Link pessoal</th>
      </tr></thead>
      <tbody>{dados.executantes.map((e) => (
        <tr key={e.colaboradorId} className="border-t border-border/60 align-top">
          <td className="px-4 py-1.5">{e.nome}{e.emergencias > 0 && <span className="ml-1.5 rounded bg-danger/15 text-danger px-1.5 py-0.5 text-[10px] font-medium">{e.emergencias} emergência{e.emergencias > 1 ? "s" : ""}</span>}</td>
          <td className="px-3 py-1.5 text-right tabular-nums">{e.atribuidas || "—"}</td>
          <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{e.daEquipe || "—"}</td>
          <td className={cn("px-3 py-1.5 text-right tabular-nums", e.vencidas && "text-danger font-medium")}>{e.vencidas || "—"}</td>
          <td className="px-3 py-1.5 text-right tabular-nums">{e.emExecucao || "—"}</td>
          <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{e.maisAntigaDias} d</td>
          <td className="px-4 py-1.5 text-xs"><div className="flex flex-wrap gap-1">{e.os.map((o) => (
            <Link key={o.id} href={`/pcm/os?os=${o.id}`} title={`${o.titulo}${o.vinculo === "EQUIPE" ? " · pela equipe" : ""}`}
              className={cn("rounded border px-1.5 py-0.5 hover:bg-muted", o.vencida ? "border-danger/50 text-danger" : "border-border", o.vinculo === "EQUIPE" && "border-dashed")}>{o.numero}</Link>
          ))}</div></td>
          <td className="px-4 py-1.5">
            <div className="flex justify-end gap-1">
              {telefoneValido(e.telefone) ? (
                <a href={linkWhatsapp(e.telefone!, mensagem(e))} target="_blank" rel="noopener noreferrer" data-sem-popup
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"><MessageCircle className="w-3.5 h-3.5 text-success" /> WhatsApp</a>
              ) : (
                <span className="text-[11px] text-muted-foreground px-1 py-1" title="Cadastre o celular do colaborador para enviar pelo WhatsApp">sem celular</span>
              )}
              <button type="button" onClick={() => copiar(e)} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted">
                {copiado === e.colaboradorId ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />} Copiar
              </button>
              <AcessoAppMecanico colaboradorId={e.colaboradorId} nome={e.nome}
                onLinkNovo={(link) => setDados((d) => d && { ...d, executantes: d.executantes.map((x) => (x.colaboradorId === e.colaboradorId ? { ...x, link } : x)) })} />
            </div>
          </td>
        </tr>
      ))}
      {dados.executantes.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">Nenhuma OS em aberto com executante.</td></tr>}</tbody>
      <tfoot><tr><td colSpan={8} className="px-4 py-2 text-[11px] text-muted-foreground">
        Situação de agora (não depende do período). {dados.totalAbertas} OS em aberto{dados.semExecutante > 0 && <> · <b className="text-warning">{dados.semExecutante} sem responsável nem equipe</b> (não aparecem para ninguém)</>}.
        Borda tracejada = só pela equipe. O link pessoal mostra ao mecânico as OS dele (A fazer / Feitas) e abre cada uma já identificado.
      </td></tr></tfoot>
    </table>
  );
}
