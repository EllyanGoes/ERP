// Lista de documentos/registros da OS no link — fotos em miniatura, demais como
// arquivo. Servidos pela rota pública do token. Sem hooks: serve à página de
// servidor (OS fechada, só leitura) e ao preenchimento (com o botão de tirar).
import { FileText, Trash2 } from "lucide-react";
import type { DadosOSPublica } from "@/lib/manutencao/os-publica";

const TZ = "America/Sao_Paulo";
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const tamanho = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export default function ListaAnexos({ token, anexos, podeTirar, onTirar, tirando }: {
  token: string; anexos: DadosOSPublica["anexos"];
  podeTirar?: (a: DadosOSPublica["anexos"][number]) => boolean; onTirar?: (id: string) => void; tirando?: string | null;
}) {
  const url = (id: string) => `/api/publico/os/${token}/anexos/${id}`;
  const fotos = anexos.filter((a) => a.tipo.startsWith("image/"));
  const docs = anexos.filter((a) => !a.tipo.startsWith("image/"));
  const Tirar = ({ a }: { a: DadosOSPublica["anexos"][number] }) =>
    onTirar && podeTirar?.(a) ? (
      <button type="button" disabled={tirando === a.id} onClick={() => onTirar(a.id)} aria-label={`Tirar ${a.nome}`}
        className="shrink-0 p-2 -m-1 rounded-lg text-muted-foreground active:bg-muted disabled:opacity-40"><Trash2 className="w-4 h-4" /></button>
    ) : null;
  return (
    <div className="space-y-3">
      {fotos.length > 0 && (
        <ul className="grid grid-cols-2 gap-2">
          {fotos.map((a) => (
            <li key={a.id} className="rounded-xl border border-border bg-card overflow-hidden">
              <a href={url(a.id)} target="_blank" rel="noopener noreferrer" className="block aspect-[4/3] bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url(a.id)} alt={a.nome} loading="lazy" className="w-full h-full object-cover" />
              </a>
              <div className="flex items-center gap-1 px-2.5 py-1.5">
                <p className="min-w-0 flex-1 text-[11px] text-muted-foreground truncate">{a.autor} · {quando(a.criadoEm)}</p>
                <Tirar a={a} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {docs.length > 0 && (
        <ul className="rounded-2xl border border-border bg-card divide-y divide-border">
          {docs.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-4 py-3">
              <FileText className="w-5 h-5 text-muted-foreground shrink-0" />
              <a href={url(a.id)} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-info truncate">{a.nome}</span>
                <span className="block text-[11px] text-muted-foreground">{a.autor} · {quando(a.criadoEm)} · {tamanho(a.tamanho)}</span>
              </a>
              <Tirar a={a} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
