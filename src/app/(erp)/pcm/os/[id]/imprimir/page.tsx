"use client";

// Impressão da OS no ERP: controles (linhas em branco, custos) + a folha A4
// compartilhada (components/manutencao/FolhaOS — a mesma do link público).
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import PrintButton from "@/components/shared/PrintButton";
import { useTabTitle } from "@/lib/tabs-context";
import { useSession } from "@/lib/session-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import FolhaOS, { type FolhaOSDados } from "@/components/manutencao/FolhaOS";

export default function ImprimirOsPage() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  useTabTitle("Imprimir OS");
  const { user } = useSession();
  const empresaNome = user?.empresas?.find((e) => e.id === user.activeEmpresaId)?.nome ?? "";
  const [os, setOs] = useState<FolhaOSDados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [comCustos, setComCustos] = usePersistedState("pcm:os-print:custos", false);
  const [linhasMO, setLinhasMO] = usePersistedState("pcm:os-print:linhas-mo", true);

  useEffect(() => {
    fetch(`/api/pcm/os/${id}`).then((r) => r.json()).then((j) => { if (j?.data) setOs(j.data); else setErro(j?.error ?? "Erro"); }).catch(() => setErro("Erro ao carregar"));
  }, [id]);
  // ?auto=1 (botão Imprimir da OS): abre o diálogo de impressão assim que a folha monta.
  useEffect(() => {
    if (!os || sp.get("auto") !== "1") return;
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, [os, sp]);

  if (erro) return <div className="p-8 text-sm text-muted-foreground">{erro}</div>;
  if (!os) return <div className="flex items-center justify-center py-20 text-muted-foreground gap-2 text-sm"><RefreshCw className="w-4 h-4 animate-spin" /> Carregando…</div>;

  return (
    <div className="px-8 py-6">
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href={`/pcm/os/${os.id}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Voltar para a OS</Link>
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2 text-sm text-muted-foreground cursor-pointer select-none">
            <input type="checkbox" checked={linhasMO} onChange={(e) => setLinhasMO(e.target.checked)} className="h-4 w-4 accent-blue-600" /> Linhas em branco p/ mão de obra
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-muted-foreground cursor-pointer select-none">
            <input type="checkbox" checked={comCustos} onChange={(e) => setComCustos(e.target.checked)} className="h-4 w-4 accent-blue-600" /> Mostrar custos
          </label>
          <PrintButton />
        </div>
      </div>

      <FolhaOS os={os} empresaNome={empresaNome} comCustos={comCustos} linhasMO={linhasMO} />
    </div>
  );
}
