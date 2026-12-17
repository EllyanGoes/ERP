"use client";

/** Quadro de atalhos, como nos PDVs de balcão. */
export default function Atalhos({ grupos }: { grupos: [string, string][][] }) {
  return (
    <div aria-label="Atalhos do teclado" className="grid gap-2 sm:grid-cols-3">
      {grupos.map((g, i) => (
        <ul key={i} className="space-y-0.5 rounded-lg border border-border bg-card px-3 py-2 text-xs">
          {g.map(([k, r]) => <li key={k} className="flex gap-2"><kbd className="min-w-14 font-mono font-semibold text-foreground">{k}</kbd><span className="text-muted-foreground">{r}</span></li>)}
        </ul>
      ))}
    </div>
  );
}

