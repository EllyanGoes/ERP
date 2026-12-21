"use client";

// Programa do PDV › Este aparelho › Central da loja: escolher o computador que
// liga os aparelhos pela rede quando a internet cai, e ver se está ligado.
import { useState } from "react";
import { cn } from "@/lib/utils";
import { chamar } from "@/lib/pdv/envio";
import { centralDesteComputador, deixarDeSerCentral, ligarRede, useRede, vincularCentral, type SituacaoRede } from "@/lib/pdv/rede";
import { temChave } from "@/lib/nav-menu";
import { useSession } from "@/lib/session-context";
import type { PdvCentralDados, PdvDados } from "@/lib/pdv/tipos";
import { PRIMARIO, SECUNDARIO } from "./estilos";

const BOM = "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200";
const AVISO = "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200";
const TEXTO: Record<Exclude<SituacaoRede, "sem">, (nome: string) => [string, string, string]> = {
  ligado: (n) => [BOM, `Ligado a ${n}`, "Se a internet cair, os pedidos daqui aparecem nos outros aparelhos, e os deles aqui."],
  procurando: (n) => ["bg-muted text-muted-foreground", `Procurando ${n}`, "Leva alguns segundos."],
  permissao: () => [AVISO, "Falta permitir neste aparelho", "Toque em Ligar à rede da loja e responda Permitir quando o navegador perguntar sobre a rede local."],
  negada: () => [AVISO, "O navegador está bloqueando a rede da loja", "Toque no ícone à esquerda do endereço, abra as permissões do site e permita o acesso à rede local."],
  fora: (n) => [AVISO, `${n} não respondeu`, "Confira se o computador está ligado e se este aparelho está na mesma rede da loja. Enquanto isso, cada aparelho trabalha sozinho."],
};

const naCentral = (corpo: Record<string, unknown>) =>
  chamar("/api/pdv/central", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });

export default function CentralDaLoja({ dados, conectado, atualizar }: { dados: PdvDados; conectado: boolean; atualizar: () => Promise<void> }) {
  const { user } = useSession();
  const rede = useRede();
  const [indo, setIndo] = useState("");
  const [erro, setErro] = useState("");
  const central = dados.central ?? null;
  const gerente = temChave(user, "pdv.configuracao.editar");
  const windows = typeof navigator !== "undefined" && /Windows/.test(navigator.userAgent);

  async function escolher() {
    setIndo("ligar"); setErro("");
    try {
      const s = await centralDesteComputador();
      if (!s) { setErro("A central não respondeu neste computador. Abra o arquivo CentralPDV baixado, responda Sim ao Windows e tente de novo. Se o navegador perguntar sobre a rede local, permita."); return; }
      if (s.vinculada && s.lojaId !== dados.empresaId) { setErro(`A central deste computador já é de ${s.loja}. Cada loja precisa do seu computador.`); return; }
      const res = await naCentral({ terminalId: dados.terminal.id, computador: s.computador, enderecos: s.enderecos, escolher: true });
      const c = (await res?.json().catch(() => null)) as { data?: PdvCentralDados; error?: string } | null;
      if (!res?.ok || !c?.data) { setErro(c?.error ?? "O ERP não respondeu. Confira a internet e tente de novo."); return; }
      const recusa = await vincularCentral(c.data);
      if (recusa) { setErro(recusa); return; }
      await atualizar();
    } finally { setIndo(""); }
  }
  async function parar() {
    if (!confirm("Deixar de usar a central da loja? Sem internet, cada aparelho volta a ver só os próprios pedidos.")) return;
    setIndo("parar"); setErro("");
    const res = await chamar(`/api/pdv/central?terminalId=${encodeURIComponent(dados.terminal.id)}`, { method: "DELETE" });
    if (res?.ok) { deixarDeSerCentral(); await atualizar(); }
    else setErro((await res?.json().catch(() => null))?.error ?? "O ERP não respondeu. Tente de novo.");
    setIndo("");
  }

  const passos = (
    <ol className="list-decimal space-y-3 pl-5">
      <li><a href="/central/CentralPDV.exe" download className={cn(central ? SECUNDARIO : PRIMARIO, "mr-2 inline-flex items-center")}>Baixar a central</a> e abrir o arquivo. O Windows avisa que não conhece o programa: Mais informações, Executar assim mesmo. Depois pede para liberar a rede: Sim.</li>
      <li><button type="button" disabled={!conectado || !!indo} onClick={() => void escolher()} className={SECUNDARIO}>{indo === "ligar" ? "Ligando…" : "Ligar este computador como central"}</button></li>
    </ol>
  );
  const [cor, titulo, texto] = central && rede.situacao !== "sem" ? TEXTO[rede.situacao](central.computador) : ["", "", ""];
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div>
        <h2 className="text-lg font-bold">Central da loja</h2>
        <p className="text-muted-foreground">Um computador da loja mantém os aparelhos ligados entre si quando a internet cai: o pedido feito no balcão aparece no caixa.</p>
      </div>
      {titulo && <p role="status" className={cn("rounded-lg px-4 py-3", cor)}><span className="block font-semibold">{titulo}</span>{texto}</p>}
      {rede.situacao === "permissao" && <button type="button" className={PRIMARIO} onClick={() => void ligarRede(dados, true)}>Ligar à rede da loja</button>}
      {erro && <p role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-800 dark:bg-red-500/20 dark:text-red-200">{erro}</p>}
      {!central && (
        !gerente ? <p className="text-muted-foreground">Esta loja ainda não tem. Quem configura o PDV escolhe o computador.</p> :
        windows ? <><p>Use um computador com Windows que fica ligado durante o expediente. Faça nele mesmo:</p>{passos}</> :
        <p>Abra esta tela num computador com Windows que fica ligado durante o expediente. A instalação é feita nele.</p>
      )}
      {central && gerente && (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">Trocar de computador ou deixar de usar</summary>
          <div className="space-y-4 pt-2">
            {windows ? <><p>Para usar este computador no lugar de {central.computador}:</p>{passos}</> : <p>Para trocar, abra esta tela no outro computador com Windows.</p>}
            <button type="button" disabled={!conectado || !!indo} onClick={() => void parar()} className={cn(SECUNDARIO, "text-danger")}>{indo === "parar" ? "Aguarde…" : "Deixar de usar a central"}</button>
          </div>
        </details>
      )}
    </section>
  );
}
