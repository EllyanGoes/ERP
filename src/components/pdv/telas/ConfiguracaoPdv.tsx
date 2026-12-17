"use client";

// ERP › PDV › Configuração do PDV: padrões dos pedidos da empresa, aparelhos e
// instalação. Os pedidos do dia continuam no programa do PDV (Da loja no dia).
import PageHeader from "@/components/shared/PageHeader";
import ConfigurarBalcao from "@/components/pdv/ConfigurarBalcao";
import { Button } from "@/components/ui/button";
import { temChave } from "@/lib/nav-menu";
import { useSession } from "@/lib/session-context";
import { useTabTitle } from "@/lib/tabs-context";
import { Download, Monitor } from "lucide-react";

export default function ConfiguracaoPdv() {
  useTabTitle("Configuração do PDV");
  const { user } = useSession();
  const pode = temChave(user, "pdv.configuracao.ver");
  return (
    <div className="pb-10">
      <PageHeader
        title="Configuração do PDV"
        subtitle="Padrões dos pedidos desta empresa, aparelhos e instalação."
        breadcrumbs={[{ label: "PDV" }, { label: "Configuração do PDV" }]}
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" asChild><a href="/balcao?tela=aparelho" target="_blank" rel="noopener"><Download className="mr-1 h-4 w-4" />Baixar o PDV</a></Button>
            <Button asChild><a href="/balcao" target="_blank" rel="noopener"><Monitor className="mr-1 h-4 w-4" />Vender</a></Button>
          </div>
        }
      />
      <div className="max-w-4xl px-8">
        {pode ? <ConfigurarBalcao aoSalvar={() => {}} /> : <p className="text-muted-foreground">Sem acesso à configuração do PDV. Peça ao gerente.</p>}
      </div>
    </div>
  );
}
