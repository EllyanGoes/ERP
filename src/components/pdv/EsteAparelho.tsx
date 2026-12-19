"use client";

// Programa do PDV › Este aparelho: baixar, conferir se abre sem internet e
// atualizar o que está guardado.
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { PdvDados, PdvHistorico } from "@/lib/pdv/tipos";
import CentralDaLoja from "./CentralDaLoja";
import Aparelhos from "./Aparelhos";
import TrocarEmpresaAparelho from "./TrocarEmpresaAparelho";
import { temChave } from "@/lib/nav-menu";
import { useSession } from "@/lib/session-context";
import { PRIMARIO, SECUNDARIO } from "./estilos";

type AvisoInstalar = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
type JanelaInstalavel = Window & { __instalarBalcao?: AvisoInstalar };

/** `pode` = o navegador oferece instalar agora (Chrome e Edge, uma vez por visita). */
export function useInstalar() {
  const [pode, setPode] = useState(false);
  const [instalado, setInstalado] = useState(false);
  useEffect(() => {
    const w = window as JanelaInstalavel;
    const ver = () => setPode(!!w.__instalarBalcao);
    const instalou = () => { w.__instalarBalcao = undefined; setPode(false); setInstalado(true); };
    ver();
    setInstalado(window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    window.addEventListener("balcao-instalavel", ver);
    window.addEventListener("appinstalled", instalou);
    return () => { window.removeEventListener("balcao-instalavel", ver); window.removeEventListener("appinstalled", instalou); };
  }, []);
  const instalar = useCallback(async () => {
    const w = window as JanelaInstalavel;
    const aviso = w.__instalarBalcao;
    if (!aviso) return;
    w.__instalarBalcao = undefined; // o navegador só aceita usar cada aviso uma vez
    setPode(false);
    await aviso.prompt();
  }, []);
  return { pode, instalado, instalar };
}

const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function EsteAparelho({ dados, historico, pendentes, conectado, instalacao, atualizar }: {
  dados: PdvDados; historico: PdvHistorico | null; pendentes: number; conectado: boolean; instalacao: ReturnType<typeof useInstalar>; atualizar: () => Promise<void>;
}) {
  const [tela, setTela] = useState<boolean | null>(null);
  const [indo, setIndo] = useState(false);
  const { pode, instalado, instalar } = instalacao;
  const { user } = useSession();
  const gerente = temChave(user, "pdv.configuracao.editar");
  const vePdv = gerente || temChave(user, "pdv.configuracao.ver");

  // A tela é baixada por trás na primeira visita: confere até ficar pronta.
  useEffect(() => {
    let vivo = true;
    const ver = async () => {
      const ok = !!(await caches?.match("/balcao").catch(() => null));
      if (!vivo) return;
      setTela(ok);
      if (!ok) setTimeout(ver, 2000);
    };
    void ver();
    return () => { vivo = false; };
  }, []);
  const pronto = !!tela && !!historico;

  const linhas: [string, boolean, string][] = [
    ["Programa", !!tela, tela ? "Guardado neste aparelho" : "Baixando. Deixe esta tela aberta com internet."],
    ["Produtos, preços, estoque e clientes", true, `${dados.produtos.length} produtos e ${dados.clientes.length} clientes, de ${hora(dados.atualizadoEm)}`],
    ["Pedidos dos últimos dias", !!historico, historico ? `${historico.pedidos.length} pedidos, de ${hora(historico.geradoEm)}` : "Ainda não veio. Toque em Atualizar agora com internet."],
    ["Enviado ao ERP", pendentes === 0, pendentes === 0 ? "Tudo enviado" : `${pendentes === 1 ? "1 item espera" : `${pendentes} itens esperam`} a internet. Não limpe os dados do navegador.`],
  ];
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 p-4 sm:p-8">
      <div>
        <h1 className="text-2xl font-bold">Este aparelho</h1>
        <p className="text-muted-foreground">{dados.terminal.nome}, B{dados.terminal.numero}</p>
      </div>
      <p role="status" className={cn("rounded-lg px-4 py-3 text-lg font-semibold", pronto
        ? "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200" : "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200")}>
        {pronto ? "Pronto para trabalhar sem internet" : "Preparando para trabalhar sem internet"}
      </p>
      <dl className="divide-y divide-border border-y border-border">
        {linhas.map(([titulo, ok, texto]) => (
          <div key={titulo} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3">
            <dt className="font-semibold">{titulo}</dt><dd className={cn("text-right", ok ? "text-muted-foreground" : "font-semibold text-amber-800 dark:text-amber-200")}>{texto}</dd>
          </div>
        ))}
      </dl>
      <button type="button" disabled={!conectado || indo} className={SECUNDARIO} onClick={async () => { setIndo(true); try { await atualizar(); } finally { setIndo(false); } }}>{indo ? "Atualizando…" : conectado ? "Atualizar agora" : "Atualizar agora (precisa de internet)"}</button>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-lg font-bold">{instalado ? "PDV baixado neste aparelho" : "Baixar o PDV"}</h2>
        {instalado ? <p className="text-muted-foreground">Abra pelo ícone PDV, na área de trabalho, no menu Iniciar ou na tela do celular. Ele abre com ou sem internet.</p> : (
          <>
            <p className="text-muted-foreground">Vira um programa com ícone próprio, que abre com ou sem internet e se atualiza sozinho.</p>
            {pode ? <button type="button" onClick={() => void instalar()} className={cn(PRIMARIO, "min-h-14 px-8 text-lg")}>Baixar neste aparelho</button> : (
              <ul className="list-disc space-y-1 pl-5">
                <li>No Chrome do computador: ícone de instalar, no fim da barra de endereço.</li>
                <li>No Edge: menu ⋯, Aplicativos, Instalar este site como aplicativo.</li>
                <li>No Android: menu ⋮, Instalar aplicativo.</li>
                <li>No iPhone: Compartilhar, Adicionar à Tela de Início.</li>
              </ul>
            )}
          </>
        )}
      </section>
      {vePdv && conectado && <Aparelhos esteId={dados.terminal.id} podeEditar={gerente} />}
      <TrocarEmpresaAparelho dados={dados} pendentes={pendentes} conectado={conectado} />
      <CentralDaLoja dados={dados} conectado={conectado} atualizar={atualizar} />
    </main>
  );
}
