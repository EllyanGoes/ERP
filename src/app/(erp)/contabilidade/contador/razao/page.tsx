"use client";

// Razão OFICIAL do contador (Dexion): escolhe a conta (analítica ou sintética)
// e vê saldo anterior, lançamentos, débito, crédito e saldo acumulado (D/C).
import { useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import SeloContabil from "@/components/contabilidade/SeloContabil";
import RazaoDexionDialog from "@/components/contabilidade/RazaoDexionDialog";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { ErroDexion, useFiltrosDexion, type ContaDexionDTO } from "@/components/contabilidade/dexion/DexionTelas";

export default function RazaoContadorPage() {
  useTabTitle("Razão do contador");
  const { empresaId, exercicio, ate, filtros } = useFiltrosDexion();
  const [contas, setContas] = useState<ContaDexionDTO[] | null>(null);
  const [conta, setConta] = usePersistedState<string>("contab:dexion:razao:conta", "");
  const [erro, setErro] = useState("");
  useEffect(() => {
    setContas(null); setErro("");
    fetch(`/api/contabilidade/dexion/balancete?empresaId=${empresaId}&exercicio=${exercicio}&ate=12`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErro(j.error ?? "Não foi possível ler o plano do Dexion."); else setContas(j.data ?? []);
    }).catch(() => setErro("Não foi possível ler o plano do Dexion."));
  }, [empresaId, exercicio]);
  const sel = useMemo(() => contas?.find((c) => c.conta === conta) ?? null, [contas, conta]);
  return (
    <div>
      <PageHeader title="Razão do contador" badge={<SeloContabil fonte="dexion" />} breadcrumbs={[{ label: "Contabilidade" }, { label: "Contador (Dexion)" }, { label: "Razão" }]} />
      <div className="px-8 pb-8 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {filtros}
          <div className="w-[28rem]">
            <ComboboxWithCreate value={conta} onChange={setConta} placeholder={contas ? "Escolha a conta…" : "Carregando o plano do Dexion…"}
              options={(contas ?? []).map((c) => ({ value: c.conta, label: `${c.conta} — ${c.descricao}${c.sintetica ? " (sintética)" : ""}` }))} menuMinWidth={460} />
          </div>
        </div>
        <ErroDexion erro={erro} />
        {!sel ? <p className="text-sm text-muted-foreground py-10 text-center">Escolha uma conta para ver o razão. No Balancete do contador, clicar na conta também abre o razão.</p>
          : <RazaoDexionDialog embutido empresaId={empresaId} exercicio={exercicio} ate={ate} conta={{ conta: sel.conta, descricao: sel.descricao, saldoInicial: sel.saldoInicial, mensal: sel.mensal }} onFechar={() => setConta("")} />}
      </div>
    </div>
  );
}
