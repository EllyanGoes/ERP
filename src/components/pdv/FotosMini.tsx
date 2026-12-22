"use client";

// Fotos de comprovação no PDV: miniaturas numa coluna de tabela e a foto grande num
// popup, sem sair da tela. Setas (na tela ou no teclado) passam para a próxima.
import { useEffect, useState } from "react";
import { Camera, ChevronLeft, ChevronRight } from "lucide-react";
import type { FotoPdv } from "@/lib/pdv/tipos-expedicao";
import Popup from "./Popup";
import { SECUNDARIO } from "./estilos";

const NA_COLUNA = 3;
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Popup com a foto grande, a partir da foto `inicio` da lista. */
export function VerFoto({ fotos, inicio, fechar }: { fotos: FotoPdv[]; inicio: number; fechar: () => void }) {
  const [i, setI] = useState(inicio);
  const total = fotos.length, f = fotos[Math.min(i, total - 1)];
  useEffect(() => {
    if (total < 2) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "ArrowLeft") setI((x) => (x + total - 1) % total); if (e.key === "ArrowRight") setI((x) => (x + 1) % total); };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [total]);
  if (!f) return null;
  return (
    <Popup titulo={f.tipo} descricao={`${dataHora(f.tiradaEm)}, ${f.autor}${total > 1 ? ` · foto ${i + 1} de ${total}` : ""}`} fechar={fechar} largura="max-w-3xl">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={f.id} src={`/api/pdv/fotos/${f.id}`} alt={f.tipo} className="mx-auto max-h-[68vh] min-h-40 w-full rounded-lg bg-muted object-contain" />
      <div className="mt-4 flex items-center justify-between gap-2">
        <span className="flex gap-2">{total > 1 && <>
          <button type="button" aria-label="Foto anterior" className={SECUNDARIO} onClick={() => setI((i + total - 1) % total)}><ChevronLeft aria-hidden className="h-5 w-5" /></button>
          <button type="button" aria-label="Próxima foto" className={SECUNDARIO} onClick={() => setI((i + 1) % total)}><ChevronRight aria-hidden className="h-5 w-5" /></button></>}</span>
        <button type="button" className={SECUNDARIO} onClick={fechar}>Fechar</button>
      </div>
    </Popup>
  );
}

/** Célula da coluna Fotos: ícone com a quantidade e as miniaturas, que abrem o popup. */
export default function FotosMini({ fotos }: { fotos: FotoPdv[] }) {
  const [aberta, setAberta] = useState<number | null>(null);
  if (!fotos.length) return <span className="text-muted-foreground">—</span>;
  const mais = fotos.length - NA_COLUNA;
  return (
    <span className="inline-flex items-center gap-1.5">
      <button type="button" aria-label={`Ver ${fotos.length} ${fotos.length === 1 ? "foto" : "fotos"}`} onClick={() => setAberta(0)} className="inline-flex items-center gap-1 rounded text-xs font-semibold text-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-blue-300"><Camera aria-hidden className="h-4 w-4" />{fotos.length}</button>
      {fotos.slice(0, NA_COLUNA).map((f, i) => (
        <button key={f.id} type="button" title={f.tipo} aria-label={`Abrir foto: ${f.tipo}`} onClick={() => setAberta(i)} className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md border border-border hover:ring-2 hover:ring-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/pdv/fotos/${f.id}`} alt="" loading="lazy" className="h-full w-full bg-muted object-cover" />
          {i === NA_COLUNA - 1 && mais > 0 && <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-xs font-bold text-white">+{mais}</span>}
        </button>
      ))}
      {aberta !== null && <VerFoto fotos={fotos} inicio={aberta} fechar={() => setAberta(null)} />}
    </span>
  );
}
