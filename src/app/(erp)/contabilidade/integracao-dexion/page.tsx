"use client";

// Conexão com o Dexion (escritório contábil): configuração do acesso ao banco
// Firebird e vínculo empresa × exercício. Os relatórios do contador ficam em
// Contabilidade › Contador (Dexion) e o comparativo em Conciliação.
import { useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import SeloContabil from "@/components/contabilidade/SeloContabil";
import { useTabTitle } from "@/lib/tabs-context";
import { useSession } from "@/lib/session-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { Building2, Plug } from "lucide-react";
import { AbaConexao, AbaVinculos, ErroDexion } from "@/components/contabilidade/dexion/DexionTelas";

type Aba = "conexao" | "vinculos";

export default function IntegracaoDexionPage() {
  const { user } = useSession();
  useTabTitle("Conexão com o Dexion");
  const empresas = user?.empresas ?? [];
  const [abaSalva, setAba] = usePersistedState<string>("contab:dexion:aba", "conexao");
  const aba: Aba = abaSalva === "vinculos" ? "vinculos" : "conexao";
  const [erro, setErro] = useState("");
  return (
    <div>
      <PageHeader title="Conexão com o Dexion" badge={<SeloContabil fonte="dexion" />}
        breadcrumbs={[{ label: "Contabilidade" }, { label: "Conciliação" }, { label: "Conexão com o Dexion" }]}
        subtitle="Acesso à cópia do banco do escritório contábil e vínculo de cada empresa/exercício com a empresa no Dexion" />
      <div className="px-8 pb-8 space-y-4">
        <div className="flex items-center gap-1 border-b border-border">
          {([["conexao", "Conexão", <Plug key="p" className="w-4 h-4" />], ["vinculos", "Vínculos", <Building2 key="b" className="w-4 h-4" />]] as const).map(([k, l, ic]) => (
            <button key={k} onClick={() => { setAba(k); setErro(""); }}
              className={cn("inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors", aba === k ? "border-info text-info" : "border-transparent text-muted-foreground hover:text-foreground")}>
              {ic} {l}
            </button>
          ))}
        </div>
        <ErroDexion erro={erro} />
        {aba === "conexao" && <AbaConexao isAdmin={user?.perfil === "ADMIN"} onErro={setErro} />}
        {aba === "vinculos" && <AbaVinculos empresas={empresas} onErro={setErro} />}
      </div>
    </div>
  );
}
