"use client";

// Leitura do termo de EPI e aceite — iguais no tablet do técnico e no celular
// do colaborador (página do link).
type Item = { id: string; data: string; tipo: string; quantidade: number; epi: string; ca: string | null; tamanho: string | null };

export const fmtDataUtc = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" });

export function TermoEpi({ declaracao, itens, altura = "max-h-[42vh]" }: { declaracao: string[]; itens: Item[]; altura?: string }) {
  return (
    <div className="space-y-3">
      <div className={`rounded-lg border border-border ${altura} overflow-y-auto p-3 space-y-2 text-[13px] leading-relaxed text-foreground bg-muted/20`}>
        {declaracao.map((d, i) => <p key={i}>{d}</p>)}
      </div>
      <ul className="divide-y divide-border rounded-lg border border-border text-sm">
        {itens.map((i) => (
          <li key={i.id} className="px-3 py-2 flex justify-between gap-3">
            <span className="text-foreground">{i.quantidade > 1 && <span className="tabular-nums text-muted-foreground">{i.quantidade}× </span>}{i.epi}{i.tipo === "TROCA" ? " (troca)" : i.tipo === "DEVOLUCAO" ? " (devolução)" : ""}
              <span className="block text-xs text-muted-foreground">{[i.tamanho, i.ca ? `CA ${i.ca}` : null].filter(Boolean).join(" · ") || "—"}</span></span>
            <span className="text-xs text-muted-foreground whitespace-nowrap">{fmtDataUtc(i.data)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Aceite({ n, marcado, onChange, desabilitado }: { n: number; marcado: boolean; onChange: (v: boolean) => void; desabilitado?: boolean }) {
  return (
    <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
      <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={marcado} onChange={(e) => onChange(e.target.checked)} disabled={desabilitado} />
      <span>Li e concordo com o termo de recebimento dos {n} item(ns) acima e assino eletronicamente. Autorizo o registro da minha selfie, assinatura, data/hora, aparelho e localização como prova desta assinatura (LGPD, art. 7º, II, e art. 11, II, “a” — cumprimento da NR-06).</span>
    </label>
  );
}
