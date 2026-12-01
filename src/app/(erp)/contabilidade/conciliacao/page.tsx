"use client";

// Conciliação ERP × contador: saldo do Dexion × saldo do ERP conta a conta
// (via De-Para), com a diferença e o razão do Dexion no clique.
import { useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import { useTabTitle } from "@/lib/tabs-context";
import { AbaComparativo, ErroDexion, useFiltrosDexion } from "@/components/contabilidade/dexion/DexionTelas";

export default function ConciliacaoPage() {
  useTabTitle("Comparativo ERP × Dexion");
  const { empresaId, exercicio, ate, filtros } = useFiltrosDexion();
  const [erro, setErro] = useState("");
  return (
    <div>
      <PageHeader title="Comparativo ERP × Dexion" subtitle="Conciliação da contabilidade gerencial (ERP) com a oficial (contador), conta a conta pelo De-Para"
        breadcrumbs={[{ label: "Contabilidade" }, { label: "Conciliação" }, { label: "Comparativo" }]} />
      <div className="px-8 pb-8 space-y-4">
        {filtros}
        <ErroDexion erro={erro} />
        <AbaComparativo empresaId={empresaId} exercicio={exercicio} ate={ate} onErro={setErro} />
      </div>
    </div>
  );
}
