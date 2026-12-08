"use client";

// Pop-up do DDS (Diálogo Diário de Segurança), em abas:
//  • Dados: data/hora, tema (do banco de temas, ou cria na hora), ministrante,
//    local, participantes (filtro + marcar setor inteiro), conteúdo abordado.
//  • Lista de presença: imprimir (A4 c/ assinatura) e anexar a assinada.
//  • Fotos: registro fotográfico (várias de uma vez, legenda, remover).
// Novo DDS: só a aba Dados; ao registrar, abre direto em Fotos.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import DatePicker from "@/components/shared/DatePicker";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import InstrutorSelect from "@/components/sst/InstrutorSelect";
import { UploadAnexo, DocLink, fmtData, hojeISO, participaSst } from "@/components/sst/comum";
import { cn } from "@/lib/utils";
import { Camera, ImagePlus, Loader2, Printer, Trash2 } from "lucide-react";

export type DdsTema = { id: string; titulo: string; conteudo: string | null; ativo: boolean };
export type DdsColab = { id: string; nome: string; ativo: boolean; afastamento?: unknown | null; setor?: string | null; funcao: { nome: string } | null };
type Foto = { id: string; documentoId: string; legenda: string | null };
type Dds = {
  id: string; numero: string; data: string; horaInicio: string | null; duracaoMin: number | null; temaId: string | null; tema: string;
  conteudo: string | null; instrutorId: string | null; ministrante: string | null; local: string | null; listaPresencaDocumentoId: string | null;
  observacoes: string | null; fotos: Foto[]; participantes: { colaboradorId: string }[];
};
export type AbaDds = "dados" | "lista" | "fotos";

/** Cadastro rápido de tema (também usado na aba Temas da tela). */
export function TemaDdsDialog({ open, onOpenChange, tema, tituloInicial = "", onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; tema?: DdsTema | null; tituloInicial?: string; onSaved: (t: DdsTema) => void;
}) {
  const [titulo, setTitulo] = useState(""); const [conteudo, setConteudo] = useState("");
  const [salvando, setSalvando] = useState(false); const [erro, setErro] = useState("");
  useEffect(() => { if (open) { setTitulo(tema?.titulo ?? tituloInicial); setConteudo(tema?.conteudo ?? ""); setErro(""); } }, [open, tema, tituloInicial]);
  async function salvar() {
    if (!titulo.trim()) { setErro("Informe o tema."); return; }
    setSalvando(true); setErro("");
    const res = await fetch(tema ? `/api/sst/dds-temas?id=${tema.id}` : "/api/sst/dds-temas", {
      method: tema ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ titulo, conteudo }),
    });
    const j = await res.json().catch(() => ({})); setSalvando(false);
    if (!res.ok) { setErro(j.error || "Erro"); return; }
    onSaved(j.data); onOpenChange(false);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>{tema ? "Editar tema" : "Novo tema de DDS"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label>Tema</Label><Input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Uso correto do protetor auricular" autoComplete="off" /></div>
          <div><Label>Roteiro / pontos a abordar <span className="text-muted-foreground font-normal text-xs">(sai na lista de presença)</span></Label>
            <Textarea value={conteudo} onChange={(e) => setConteudo(e.target.value)} rows={6} placeholder={"• Por que usar\n• Como colocar e higienizar\n• Quando trocar"} /></div>
          {erro && <p className="text-sm text-danger">{erro}</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button><Button onClick={salvar} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function DdsDialog({ open, ddsId, abaInicial = "dados", temas, colabs, onFechar, onMudou, onCriado, onTemaCriado }: {
  open: boolean; ddsId: string | null; abaInicial?: AbaDds; temas: DdsTema[]; colabs: DdsColab[];
  onFechar: () => void; onMudou: () => void; onCriado: (id: string) => void; onTemaCriado: (t: DdsTema) => void;
}) {
  const [aba, setAba] = useState<AbaDds>(abaInicial);
  const [dds, setDds] = useState<Dds | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(""); const [ok, setOk] = useState("");
  const [salvando, setSalvando] = useState(false);

  // formulário
  const [data, setData] = useState(hojeISO()); const [hora, setHora] = useState(""); const [duracao, setDuracao] = useState("15");
  const [temaId, setTemaId] = useState(""); const [conteudo, setConteudo] = useState("");
  const [instrutorId, setInstrutorId] = useState(""); const [ministrante, setMinistrante] = useState("");
  const [local, setLocal] = useState(""); const [obs, setObs] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set()); const [busca, setBusca] = useState("");
  const [lista, setLista] = useState<string | null>(null);

  const popular = useCallback((d: Dds | null) => {
    setData(d ? d.data.slice(0, 10) : hojeISO()); setHora(d?.horaInicio ?? ""); setDuracao(d?.duracaoMin ? String(d.duracaoMin) : d ? "" : "15");
    setTemaId(d?.temaId ?? ""); setConteudo(d?.conteudo ?? ""); setInstrutorId(d?.instrutorId ?? ""); setMinistrante(d?.ministrante ?? "");
    setLocal(d?.local ?? ""); setObs(d?.observacoes ?? ""); setLista(d?.listaPresencaDocumentoId ?? null);
    setSel(new Set(d?.participantes.map((p) => p.colaboradorId) ?? [])); setBusca(""); setErro(""); setOk("");
  }, []);

  const carregar = useCallback(async (id: string) => {
    const j = await fetch(`/api/sst/dds/${id}`).then((r) => r.json()).catch(() => ({}));
    if (j.data) { setDds(j.data); return j.data as Dds; }
    setErro(j.error || "Não foi possível carregar o DDS."); return null;
  }, []);

  useEffect(() => {
    if (!open) return;
    setAba(ddsId ? abaInicial : "dados");
    if (!ddsId) { setDds(null); popular(null); return; }
    setCarregando(true);
    carregar(ddsId).then((d) => { if (d) popular(d); }).finally(() => setCarregando(false));
  }, [open, ddsId]); // eslint-disable-line react-hooks/exhaustive-deps

  const temaSel = temas.find((t) => t.id === temaId);
  const disponiveis = useMemo(() => colabs.filter((c) => participaSst(c) || sel.has(c.id)), [colabs, sel]);
  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return disponiveis.filter((c) => !q || c.nome.toLowerCase().includes(q) || (c.setor ?? "").toLowerCase().includes(q));
  }, [disponiveis, busca]);
  const setores = useMemo(() => Array.from(new Set(disponiveis.map((c) => c.setor).filter((s): s is string => !!s))).sort((a, b) => a.localeCompare(b, "pt-BR")), [disponiveis]);

  function alternar(id: string, v: boolean) { const n = new Set(sel); if (v) n.add(id); else n.delete(id); setSel(n); }
  function marcarSetor(setor: string) { const n = new Set(sel); disponiveis.filter((c) => c.setor === setor && participaSst(c)).forEach((c) => n.add(c.id)); setSel(n); }
  function marcarFiltrados(v: boolean) { const n = new Set(sel); filtrados.forEach((c) => (v ? n.add(c.id) : n.delete(c.id))); setSel(n); }

  async function salvar() {
    if (!temaId) { setErro("Escolha o tema (ou crie um novo)."); return; }
    if (sel.size === 0) { setErro("Marque ao menos um participante."); return; }
    setSalvando(true); setErro(""); setOk("");
    const corpo = {
      data, horaInicio: hora || null, duracaoMin: duracao || null, temaId, conteudo: conteudo || null,
      instrutorId: instrutorId || null, ministrante: ministrante || null, local: local || null, observacoes: obs || null,
      participantes: Array.from(sel), ...(ddsId ? {} : { listaPresencaDocumentoId: lista }),
    };
    const res = await fetch(ddsId ? `/api/sst/dds?id=${ddsId}` : "/api/sst/dds", {
      method: ddsId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo),
    });
    const j = await res.json().catch(() => ({})); setSalvando(false);
    if (!res.ok) { setErro(j.error || "Erro ao salvar."); return; }
    onMudou();
    if (!ddsId) { onCriado(j.data.id); return; }
    setOk("DDS salvo."); carregar(ddsId);
  }

  async function gravarLista(docId: string | null) {
    if (!ddsId) { setLista(docId); return; }
    setLista(docId);
    await fetch(`/api/sst/dds?id=${ddsId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ listaPresencaDocumentoId: docId }) }).catch(() => {});
    onMudou(); carregar(ddsId);
  }

  // ── Fotos ───────────────────────────────────────────────────────────────────
  const fotoRef = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(0);
  const [erroFoto, setErroFoto] = useState("");
  async function enviarFotos(files: FileList | null) {
    if (!ddsId || !files?.length) return;
    setErroFoto(""); setEnviando(files.length);
    // Uma por requisição: cada foto ≤ 4,5 MB (limite da função) e progresso visível.
    for (const f of Array.from(files)) {
      const fd = new FormData(); fd.append("file", f);
      const res = await fetch(`/api/sst/dds/${ddsId}/fotos`, { method: "POST", body: fd }).catch(() => null);
      if (!res?.ok) { const j = await res?.json().catch(() => ({})); setErroFoto(j?.error || `Falha ao enviar ${f.name}.`); }
      setEnviando((n) => n - 1);
    }
    setEnviando(0); await carregar(ddsId); onMudou();
  }
  async function legendar(f: Foto, legenda: string) {
    if (!ddsId || (f.legenda ?? "") === legenda) return;
    await fetch(`/api/sst/dds/${ddsId}/fotos?fotoId=${f.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ legenda }) }).catch(() => {});
    carregar(ddsId);
  }
  async function removerFoto(f: Foto) {
    if (!ddsId) return;
    await fetch(`/api/sst/dds/${ddsId}/fotos?fotoId=${f.id}`, { method: "DELETE" }).catch(() => {});
    await carregar(ddsId); onMudou();
  }

  // ── Render ──────────────────────────────────────────────────────────────────
  const titulo = ddsId ? (dds ? `${dds.numero} — ${dds.tema}` : "DDS") : "Novo DDS";

  const formDados = (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-3">
        <div className="col-span-2"><Label>Tema</Label>
          <ComboboxWithCreate
            value={temaId}
            onChange={(v) => { setTemaId(v); const t = temas.find((x) => x.id === v); if (t?.conteudo && !conteudo.trim()) setConteudo(t.conteudo); }}
            options={temas.filter((t) => t.ativo || t.id === temaId).map((t) => ({ value: t.id, label: t.titulo }))}
            placeholder="Buscar tema…" allowNone={false} createHref="#" createLabel="tema" menuMinWidth={360}
            renderCreateModal={({ initialValue, onCreated, onClose }) => (
              <TemaDdsDialog open onOpenChange={(o) => { if (!o) onClose(); }} tituloInicial={initialValue}
                onSaved={(t) => { onTemaCriado(t); onCreated(t.id, t.titulo); setTemaId(t.id); if (t.conteudo && !conteudo.trim()) setConteudo(t.conteudo); }} />
            )}
          />
        </div>
        <div><Label>Data</Label><DatePicker value={data} onChange={setData} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><Label>Início</Label><Input value={hora} onChange={(e) => setHora(e.target.value.replace(/[^\d:]/g, "").slice(0, 5))} placeholder="07:00" autoComplete="off" /></div>
          <div><Label>Min</Label><Input type="number" min={1} value={duracao} onChange={(e) => setDuracao(e.target.value)} autoComplete="off" /></div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><Label>Ministrado por</Label><InstrutorSelect value={instrutorId} colaboradores={colabs.filter(participaSst)}
          onChange={(i) => { setInstrutorId(i?.id ?? ""); setMinistrante(i?.nome ?? ""); }} /></div>
        <div><Label>Local / frente de trabalho</Label><Input value={local} onChange={(e) => setLocal(e.target.value)} placeholder="Ex.: Pátio da extrusora" autoComplete="off" /></div>
      </div>
      <div>
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <Label className="mr-auto">Participantes ({sel.size})</Label>
          {setores.length > 0 && (
            <ComboboxWithCreate value="" onChange={(s) => s && marcarSetor(s)} options={setores.map((s) => ({ value: s, label: s }))}
              placeholder="+ marcar setor inteiro" allowNone={false} triggerClassName="h-7 text-xs" menuMinWidth={240} />
          )}
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="filtrar nome ou setor…" className="text-xs border border-border rounded px-2 py-1 bg-card h-7" />
          <button type="button" onClick={() => marcarFiltrados(true)} className="text-xs text-info hover:underline">marcar {busca ? "filtrados" : "todos"}</button>
          <button type="button" onClick={() => marcarFiltrados(false)} className="text-xs text-muted-foreground hover:underline">limpar</button>
        </div>
        <div className="max-h-72 overflow-y-auto border border-border rounded-lg divide-y divide-border/60">
          {filtrados.map((c) => (
            <label key={c.id} className="flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer hover:bg-muted/40">
              <input type="checkbox" className="rounded" checked={sel.has(c.id)} onChange={(e) => alternar(c.id, e.target.checked)} />
              <span className="flex-1 text-foreground">{c.nome}{!participaSst(c) && <span className="ml-1.5 text-[11px] text-muted-foreground">(inativo/afastado)</span>}</span>
              <span className="text-xs text-muted-foreground">{c.setor ?? c.funcao?.nome ?? ""}</span>
            </label>
          ))}
          {filtrados.length === 0 && <p className="px-3 py-4 text-sm text-muted-foreground text-center">Ninguém encontrado.</p>}
        </div>
      </div>
      <div><Label>Conteúdo abordado <span className="text-muted-foreground font-normal text-xs">(vem do roteiro do tema; sai na lista de presença)</span></Label>
        <Textarea value={conteudo} onChange={(e) => setConteudo(e.target.value)} rows={4} placeholder={temaSel ? "" : "Escolha um tema para puxar o roteiro"} /></div>
      <div><Label>Observações <span className="text-muted-foreground font-normal text-xs">(dúvidas levantadas, condições inseguras relatadas…)</span></Label>
        <Input value={obs} onChange={(e) => setObs(e.target.value)} autoComplete="off" /></div>
      {!ddsId && (
        <div><Label>Lista de presença assinada <span className="text-muted-foreground font-normal text-xs">(opcional agora — dá para anexar depois)</span></Label>
          <UploadAnexo tipo="dds-lista" titulo={`DDS — ${temaSel?.titulo ?? "lista de presença"} — ${data}`} value={lista} onChange={setLista} /></div>
      )}
      {erro && <p className="text-sm text-danger">{erro}</p>}
      {ok && <p className="text-sm text-success">{ok}</p>}
    </div>
  );

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onFechar()}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader><DialogTitle className="truncate pr-6">{titulo}</DialogTitle></DialogHeader>
          {ddsId && (
            <div className="flex rounded-lg border border-border overflow-hidden text-sm w-fit">
              {([["dados", "Dados"], ["lista", "Lista de presença"], ["fotos", `Fotos (${dds?.fotos.length ?? 0})`]] as const).map(([k, l]) => (
                <button key={k} onClick={() => setAba(k)} className={cn("px-3 py-1.5", aba === k ? "bg-info/10 text-info font-medium" : "text-muted-foreground hover:bg-muted")}>{l}</button>
              ))}
            </div>
          )}
          {carregando ? <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
            : aba === "dados" ? formDados
            : aba === "lista" && dds ? (
              <div className="space-y-4 text-sm">
                <div className="rounded-lg border border-border p-4 space-y-2">
                  <p className="font-medium text-foreground">1. Imprima a lista</p>
                  <p className="text-muted-foreground">Sai com o tema, o conteúdo e os {dds.participantes.length} participante(s), com a coluna de assinatura e linhas em branco para quem chegar na hora.</p>
                  <Link href={`/sst/dds/${dds.id}/lista`} target="_blank" data-sem-popup className="inline-flex items-center gap-1.5 text-info hover:underline"><Printer className="w-4 h-4" /> Imprimir lista de presença</Link>
                </div>
                <div className="rounded-lg border border-border p-4 space-y-2">
                  <p className="font-medium text-foreground">2. Anexe a lista assinada</p>
                  {lista ? (
                    <div className="flex items-center gap-3"><DocLink id={lista} label="Lista assinada" /><button onClick={() => gravarLista(null)} className="text-xs text-muted-foreground hover:text-danger">trocar</button></div>
                  ) : (
                    <UploadAnexo tipo="dds-lista" titulo={`${dds.numero} — ${dds.tema} — ${dds.data.slice(0, 10)}`} value={null} onChange={gravarLista} label="Anexar lista assinada (PDF ou foto)" />
                  )}
                </div>
              </div>
            ) : aba === "fotos" && dds ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <Button type="button" variant="outline" onClick={() => fotoRef.current?.click()} disabled={enviando > 0} className="gap-1.5">
                    {enviando > 0 ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                    {enviando > 0 ? `Enviando… (${enviando})` : "Adicionar fotos"}
                  </Button>
                  <span className="text-xs text-muted-foreground">Pode escolher várias. No celular, abre a câmera.</span>
                  <input ref={fotoRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { enviarFotos(e.target.files); e.target.value = ""; }} />
                </div>
                {erroFoto && <p className="text-sm text-danger">{erroFoto}</p>}
                {dds.fotos.length === 0 ? (
                  <button type="button" onClick={() => fotoRef.current?.click()} className="w-full rounded-lg border-2 border-dashed border-border py-12 text-sm text-muted-foreground hover:bg-muted/40 flex flex-col items-center gap-2">
                    <Camera className="w-6 h-6" /> Nenhuma foto ainda — registre o DDS acontecendo.
                  </button>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[55vh] overflow-y-auto">
                    {dds.fotos.map((f) => (
                      <div key={f.id} className="group rounded-lg border border-border overflow-hidden bg-muted/30">
                        <a href={`/api/documentos/${f.documentoId}/arquivo`} target="_blank" rel="noreferrer" data-sem-popup className="block aspect-[4/3] bg-muted">
                          {/* eslint-disable-next-line @next/next/no-img-element -- arquivo vem do proxy autenticado do GED */}
                          <img src={`/api/documentos/${f.documentoId}/arquivo`} alt={f.legenda ?? "Foto do DDS"} loading="lazy" className="w-full h-full object-cover" />
                        </a>
                        <div className="flex items-center gap-1 p-1.5">
                          <input defaultValue={f.legenda ?? ""} onBlur={(e) => legendar(f, e.target.value.trim())} placeholder="legenda…" className="flex-1 min-w-0 text-xs bg-transparent px-1 py-0.5 rounded hover:bg-muted focus:bg-card focus:outline-none" />
                          <button onClick={() => removerFoto(f)} className="p-1 text-muted-foreground hover:text-danger opacity-0 group-hover:opacity-100" title="Remover foto"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          {aba === "dados" && !carregando && (
            <DialogFooter>
              <Button variant="outline" onClick={onFechar}>{ddsId ? "Fechar" : "Cancelar"}</Button>
              <Button onClick={salvar} disabled={salvando}>{salvando ? "Salvando…" : ddsId ? "Salvar alterações" : "Registrar DDS"}</Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
