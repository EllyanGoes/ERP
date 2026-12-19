"use client";

// Este aparelho › usar em outra empresa. O aparelho guarda produtos, preços e
// clientes de UMA empresa (a do cadastro dele). Para vender por outra, troca a
// empresa no ERP, esquece o que está guardado e prepara o aparelho de novo lá.
// Só com tudo enviado e o caixa fechado: nada da empresa antiga pode se perder.
import { useEffect, useState } from "react";
import { apagarAparelho, listarTurnos } from "@/lib/pdv/banco";
import { chamar } from "@/lib/pdv/envio";
import type { PdvDados } from "@/lib/pdv/tipos";
import SelectMenu from "@/components/shared/SelectMenu";
import Popup from "./Popup";
import { PRIMARIO, SECUNDARIO } from "./estilos";

export default function TrocarEmpresaAparelho({ dados, pendentes, conectado }: { dados: PdvDados; pendentes: number; conectado: boolean }) {
  // A sessão do PDV vem do que está guardado no aparelho: as empresas do usuário vêm do ERP.
  const [empresas, setEmpresas] = useState<{ id: string; nome: string }[]>([]);
  useEffect(() => {
    if (!conectado) return;
    let vivo = true;
    void chamar("/api/auth/me").then(async (r) => {
      const j = r?.ok ? await r.json().catch(() => null) : null;
      if (vivo && j?.user?.empresas) setEmpresas(j.user.empresas);
    });
    return () => { vivo = false; };
  }, [conectado]);
  const outras = empresas.filter((e) => e.id !== dados.empresaId);
  const [destino, setDestino] = useState("");
  const [confirmando, setConfirmando] = useState(false);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  if (outras.length === 0) return null;
  const loja = dados.empresa.nomeFantasia || dados.empresa.razaoSocial;
  const nomeDestino = outras.find((e) => e.id === destino)?.nome ?? "";

  async function trocar() {
    setIndo(true); setErro("");
    try {
      const turnos = await listarTurnos();
      if (turnos.some((t) => !t.fechamento)) { setErro("Feche o caixa deste aparelho antes de trocar a empresa."); return; }
      const res = await chamar("/api/auth/switch-empresa", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ empresaId: destino }) });
      if (!res?.ok) { setErro((await res?.json().catch(() => null))?.error ?? "Não foi possível trocar a empresa. Tente de novo."); return; }
      const motivo = await apagarAparelho();
      if (motivo) {
        // Volta o ERP para a empresa do aparelho: nada foi apagado.
        await chamar("/api/auth/switch-empresa", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ empresaId: dados.empresaId }) });
        setErro(motivo); return;
      }
      window.location.href = "/balcao"; // abre em "Preparar este aparelho", já na empresa nova
    } finally { setIndo(false); }
  }

  const bloqueio = !conectado ? "Precisa de internet." : pendentes > 0 ? "Ainda há itens esperando envio ao ERP. Envie antes de trocar." : "";
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5">
      <h2 className="text-lg font-bold">Usar este aparelho em outra empresa</h2>
      <p className="text-muted-foreground">Hoje ele vende por <b>{loja}</b>. Ao trocar, os dados guardados aqui são apagados e o aparelho é preparado de novo na empresa escolhida, com outro número de balcão.</p>
      <div className="flex flex-wrap items-center gap-3">
        <SelectMenu value={destino} onChange={setDestino} placeholder="Escolha a empresa" title="Empresa" triggerClassName="h-11 min-w-64"
          options={outras.map((e) => ({ value: e.id, label: e.nome }))} />
        <button type="button" disabled={!destino || !!bloqueio || indo} onClick={() => setConfirmando(true)} className={SECUNDARIO}>Trocar a empresa</button>
      </div>
      {bloqueio && <p className="text-sm text-amber-800 dark:text-amber-200">{bloqueio}</p>}
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {confirmando && (
        <Popup titulo={`Usar este aparelho em ${nomeDestino}?`} fechar={() => !indo && setConfirmando(false)}>
          <p>Os produtos, preços, clientes e o histórico de {loja} guardados aqui serão apagados deste aparelho (no ERP nada muda). O aparelho antigo continua na lista de {loja} e pode ser desativado lá.</p>
          {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" disabled={indo} onClick={() => setConfirmando(false)} className={SECUNDARIO}>Cancelar</button>
            <button type="button" disabled={indo} onClick={() => void trocar()} className={PRIMARIO}>{indo ? "Trocando…" : `Usar em ${nomeDestino}`}</button>
          </div>
        </Popup>
      )}
    </section>
  );
}
