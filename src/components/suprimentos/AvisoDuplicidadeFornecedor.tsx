"use client";

// Denuncia duplicidade enquanto o cadastro é digitado: CPF/CNPJ já usado por
// outro fornecedor (bloqueia — o servidor também recusa), documento com
// dígitos inválidos, e fornecedores com nome parecido (alerta).
import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ShieldAlert } from "lucide-react";

type Resp = { documentoInvalido: boolean; mesmoDocumento: { id: string; razaoSocial: string; ativo: boolean } | null; parecidos: { id: string; razaoSocial: string; nomeFantasia: string | null; cpfCnpj: string | null }[] };

export function useDuplicidadeFornecedor(doc: string, nome: string, id?: string) {
  const [r, setR] = useState<Resp | null>(null);
  useEffect(() => {
    const d = doc.replace(/\D/g, "");
    if (d.length < 11 && nome.trim().length < 3) { setR(null); return; }
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ doc: d, nome, ...(id ? { id } : {}) });
      fetch(`/api/suprimentos/fornecedores/verificar?${qs}`).then((x) => x.json()).then(setR).catch(() => setR(null));
    }, 400);
    return () => clearTimeout(t);
  }, [doc, nome, id]);
  return { aviso: r, bloqueia: !!r?.mesmoDocumento || !!r?.documentoInvalido };
}

export default function AvisoDuplicidadeFornecedor({ aviso }: { aviso: Resp | null }) {
  if (!aviso || (!aviso.mesmoDocumento && !aviso.documentoInvalido && !aviso.parecidos.length)) return null;
  return (
    <div className="space-y-2">
      {aviso.mesmoDocumento && (
        <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
          <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
          <span>Este CPF/CNPJ já pertence a <Link href={`/suprimentos/fornecedores/${aviso.mesmoDocumento.id}`} className="font-semibold underline">{aviso.mesmoDocumento.razaoSocial}</Link>{aviso.mesmoDocumento.ativo ? "" : " (inativo)"} — use o cadastro existente.</span>
        </div>
      )}
      {aviso.documentoInvalido && !aviso.mesmoDocumento && (
        <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
          <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" /> CPF/CNPJ inválido — os dígitos verificadores não conferem.
        </div>
      )}
      {aviso.parecidos.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-warning" />
          <div>
            <p className="text-foreground">Já existem fornecedores com nome parecido — confira se não é o mesmo:</p>
            <ul className="mt-1 space-y-0.5">
              {aviso.parecidos.map((p) => (
                <li key={p.id}><Link href={`/suprimentos/fornecedores/${p.id}`} className="text-info hover:underline">{p.razaoSocial}</Link>{p.nomeFantasia && p.nomeFantasia !== p.razaoSocial ? <span className="text-muted-foreground"> ({p.nomeFantasia})</span> : null}<span className="text-muted-foreground"> · {p.cpfCnpj || "sem CPF/CNPJ"}</span></li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
