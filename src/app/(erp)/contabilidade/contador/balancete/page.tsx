"use client";

// Balancete OFICIAL do contador (Dexion). Clique na conta abre o razão.
import { useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import SeloContabil from "@/components/contabilidade/SeloContabil";
import { useTabTitle } from "@/lib/tabs-context";
import { AbaBalancete, ErroDexion, useFiltrosDexion } from "@/components/contabilidade/dexion/DexionTelas";

export default function BalanceteContadorPage() {
  useTabTitle("Balancete do contador");
  const { empresaId, exercicio, ate, filtros } = useFiltrosDexion();
  const [erro, setErro] = useState("");
  return (
    <div>
      <PageHeader title="Balancete do contador" badge={<SeloContabil fonte="dexion" />} breadcrumbs={[{ label: "Contabilidade" }, { label: "Contador (Dexion)" }, { label: "Balancete" }]} />
      <div className="px-8 pb-8 space-y-4">
        {filtros}
        <ErroDexion erro={erro} />
        <AbaBalancete empresaId={empresaId} exercicio={exercicio} ate={ate} onErro={setErro} />
      </div>
    </div>
  );
}
