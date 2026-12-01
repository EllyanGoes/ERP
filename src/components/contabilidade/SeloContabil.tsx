"use client";

// Selo da origem da contabilidade no cabeçalho das telas: a GERENCIAL nasce
// das operações do ERP (tempo real); a OFICIAL é a do contador (Dexion,
// fechada mês a mês). As duas não batem por natureza — o selo evita ler uma
// achando que é a outra. A ponte entre elas é a Conciliação.
import { Building2, Landmark } from "lucide-react";

export default function SeloContabil({ fonte }: { fonte: "erp" | "dexion" }) {
  return fonte === "erp" ? (
    <span className="inline-flex items-center gap-1 rounded-full border border-info/30 bg-info/10 px-2 py-0.5 text-[11px] font-medium text-info align-middle" title="Contabilidade gerencial: lançada automaticamente pelas operações do ERP">
      <Building2 className="w-3 h-3" /> Gerencial · ERP
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400 align-middle" title="Contabilidade oficial do contador (Dexion), fechada mês a mês">
      <Landmark className="w-3 h-3" /> Oficial · Contador
    </span>
  );
}
