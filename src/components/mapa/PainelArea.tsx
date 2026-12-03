"use client";

// Detalhe da área no painel lateral: dados, medidas, vínculos (processo,
// contrato, arquivo de origem no GED) e ações (editar geometria, exportar,
// excluir). Edição inline com "Salvar" quando há mudança.
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Copy, Download, FileText, Gavel, Loader2, PenLine, Trash2, FileSignature } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import SelectMenu from "@/components/shared/SelectMenu";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { fmtDistancia, fmtDms, fmtHa, gerarGeoJson, gerarKml, lngLatParaUtm } from "@/lib/mapa/geo";
import { api, baixarArquivo, corDaArea, jsonInit, nomeArquivoSeguro, SEM_CAMADA, type Area, type Camada, type Opcoes } from "./tipos";

type Form = { nome: string; camadaId: string; cor: string; usarCorCamada: boolean; descricao: string; tags: string; processoId: string; contratoId: string };
const formDe = (a: Area): Form => ({
  nome: a.nome, camadaId: a.camadaId ?? SEM_CAMADA, cor: a.cor ?? a.camada?.cor ?? "#f97316", usarCorCamada: !a.cor,
  descricao: a.descricao ?? "", tags: a.tags.join(", "), processoId: a.processoId ?? "", contratoId: a.contratoId ?? "",
});

export function exportarAreas(titulo: string, areas: Area[], formato: "kml" | "geojson") {
  const lista = areas.map((a) => ({ nome: a.nome, descricao: a.descricao, cor: corDaArea(a), geojson: a.geojson, areaHa: a.areaHa, camada: a.camada?.nome ?? null }));
  const nome = nomeArquivoSeguro(titulo);
  if (formato === "kml") baixarArquivo(`${nome}.kml`, gerarKml(titulo, lista), "application/vnd.google-earth.kml+xml");
  else baixarArquivo(`${nome}.geojson`, JSON.stringify(gerarGeoJson(lista), null, 2), "application/geo+json");
}

export default function PainelArea({
  area, camadas, opcoes, onVoltar, onSalvo, onExcluido, onEditarGeometria, editandoGeometria,
}: {
  area: Area;
  camadas: Camada[];
  opcoes: Opcoes | null;
  onVoltar: () => void;
  onSalvo: (a: Area) => void;
  onExcluido: (id: string) => void;
  onEditarGeometria: () => void;
  editandoGeometria: boolean;
}) {
  const [f, setF] = useState<Form>(formDe(area));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [excluir, setExcluir] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  useEffect(() => { setF(formDe(area)); setErro(""); }, [area]);

  const pode = opcoes?.pode;
  const original = formDe(area);
  const sujo = JSON.stringify(f) !== JSON.stringify(original);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  async function salvar() {
    setSalvando(true); setErro("");
    try {
      const r = await api<{ data: Area }>(`/api/mapa/areas/${area.id}`, jsonInit("PATCH", {
        nome: f.nome, camadaId: f.camadaId === SEM_CAMADA ? null : f.camadaId, cor: f.usarCorCamada ? null : f.cor,
        descricao: f.descricao, tags: f.tags, processoId: f.processoId || null, contratoId: f.contratoId || null,
      }));
      onSalvo(r.data);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao salvar.");
    } finally {
      setSalvando(false);
    }
  }

  async function confirmarExcluir() {
    setExcluindo(true);
    try {
      await api(`/api/mapa/areas/${area.id}`, { method: "DELETE" });
      setExcluir(false);
      onExcluido(area.id);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao excluir.");
      setExcluir(false);
    } finally {
      setExcluindo(false);
    }
  }

  const zonaC = `${Math.floor((area.centroLng + 180) / 6) + 1}${area.centroLat < 0 ? "S" : "N"}`;
  const [utmE, utmN] = lngLatParaUtm(area.centroLng, area.centroLat, zonaC);
  const copiar = (t: string) => navigator.clipboard?.writeText(t).catch(() => {});
  const ro = !pode?.editar;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
        <button onClick={onVoltar} className="p-1 rounded hover:bg-muted" title="Voltar à lista"><ArrowLeft className="w-4 h-4" /></button>
        <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: corDaArea(area) }} />
        <div className="font-medium text-sm truncate flex-1">{area.nome}</div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 text-sm">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md bg-muted/60 px-2 py-1.5"><div className="text-[11px] text-muted-foreground">Área</div><div className="font-semibold tabular-nums">{fmtHa(area.areaHa, 4)}</div><div className="text-[11px] text-muted-foreground tabular-nums">{(area.areaHa * 10_000).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} m²</div></div>
          <div className="rounded-md bg-muted/60 px-2 py-1.5"><div className="text-[11px] text-muted-foreground">Perímetro</div><div className="font-semibold tabular-nums">{fmtDistancia(area.perimetroM)}</div><div className="text-[11px] text-muted-foreground">{area.geojson.geometry.type === "MultiPolygon" ? `${area.geojson.geometry.coordinates.length} polígonos` : `${area.geojson.geometry.coordinates[0].length - 1} vértices`}</div></div>
        </div>
        <div className="text-xs text-muted-foreground space-y-0.5">
          <div className="flex items-center gap-1">Centro: <span className="tabular-nums">{area.centroLat.toFixed(6)}, {area.centroLng.toFixed(6)}</span>
            <button className="hover:text-foreground" title="Copiar" onClick={() => copiar(`${area.centroLat.toFixed(6)}, ${area.centroLng.toFixed(6)}`)}><Copy className="w-3 h-3" /></button></div>
          <div className="tabular-nums">{fmtDms(area.centroLat, "lat")} {fmtDms(area.centroLng, "lng")}</div>
          <div className="tabular-nums">UTM {zonaC} (SIRGAS 2000): E {utmE.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} · N {utmN.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}</div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {pode?.editar && <Button size="sm" variant="outline" className="gap-1.5" disabled={editandoGeometria} onClick={onEditarGeometria}><PenLine className="w-3.5 h-3.5" /> Editar geometria</Button>}
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => exportarAreas(area.nome, [area], "kml")}><Download className="w-3.5 h-3.5" /> KML</Button>
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => exportarAreas(area.nome, [area], "geojson")}><Download className="w-3.5 h-3.5" /> GeoJSON</Button>
          {pode?.excluir && <Button size="sm" variant="outline" className="gap-1.5 text-danger hover:text-danger" onClick={() => setExcluir(true)}><Trash2 className="w-3.5 h-3.5" /> Excluir</Button>}
        </div>

        <div className="space-y-1"><Label className="text-xs">Nome</Label><Input value={f.nome} disabled={ro} onChange={(e) => set("nome", e.target.value)} /></div>
        <div className="space-y-1">
          <Label className="text-xs">Camada</Label>
          <SelectMenu value={f.camadaId} disabled={ro} onChange={(v) => set("camadaId", v)} options={[...camadas.map((c) => ({ value: c.id, label: c.nome })), { value: SEM_CAMADA, label: "Sem camada" }]} />
        </div>
        <div className="flex items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5"><input type="checkbox" disabled={ro} checked={f.usarCorCamada} onChange={(e) => set("usarCorCamada", e.target.checked)} /> Cor da camada</label>
          {!f.usarCorCamada && <input type="color" disabled={ro} value={f.cor} onChange={(e) => set("cor", e.target.value)} className="h-6 w-10 rounded border border-border bg-transparent" />}
        </div>
        <div className="space-y-1"><Label className="text-xs">Descrição</Label><Textarea rows={3} value={f.descricao} disabled={ro} onChange={(e) => set("descricao", e.target.value)} placeholder="Matrícula, CAR, licença, observações…" /></div>
        <div className="space-y-1"><Label className="text-xs">Tags (separadas por vírgula)</Label><Input value={f.tags} disabled={ro} onChange={(e) => set("tags", e.target.value)} placeholder="sigef, car, título" /></div>

        <div className="space-y-1">
          <Label className="text-xs flex items-center gap-1"><Gavel className="w-3 h-3" /> Processo</Label>
          <ComboboxWithCreate disabled={ro} options={(opcoes?.processos ?? []).map((p) => ({ value: p.id, label: `${p.codigo} — ${p.titulo}` }))} value={f.processoId} onChange={(v) => set("processoId", v)} allowNone noneLabel="Sem processo" placeholder="Ligar a um processo…" />
          {area.processo && <Link href={`/processos/${area.processo.id}`} className="text-xs text-info hover:underline">Abrir {area.processo.codigo}</Link>}
        </div>
        <div className="space-y-1">
          <Label className="text-xs flex items-center gap-1"><FileSignature className="w-3 h-3" /> Contrato</Label>
          <ComboboxWithCreate disabled={ro} options={(opcoes?.contratos ?? []).map((c) => ({ value: c.id, label: `${c.numero} — ${c.titulo}` }))} value={f.contratoId} onChange={(v) => set("contratoId", v)} allowNone noneLabel="Sem contrato" placeholder="Ligar a um contrato…" />
          {area.contrato && <Link href={`/contratos/${area.contrato.id}`} className="text-xs text-info hover:underline">Abrir {area.contrato.numero}</Link>}
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Arquivo de origem</Label>
          {area.documentoOrigem
            ? <Link href={`/documentos/${area.documentoOrigem.id}`} className="text-xs text-info hover:underline inline-flex items-center gap-1"><FileText className="w-3.5 h-3.5" /> {area.documentoOrigem.versaoVigente?.nome ?? area.documentoOrigem.titulo}</Link>
            : <div className="text-xs text-muted-foreground">Desenhada no mapa (sem arquivo).</div>}
        </div>

        {erro && <div className="text-xs rounded-md border border-danger/30 bg-danger/10 text-danger px-2 py-1.5">{erro}</div>}
        {sujo && !ro && (
          <div className="flex gap-2 sticky bottom-0 bg-card py-2">
            <Button size="sm" className="flex-1" disabled={salvando} onClick={() => void salvar()}>{salvando && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}Salvar</Button>
            <Button size="sm" variant="outline" onClick={() => setF(original)}>Desfazer</Button>
          </div>
        )}
        <div className="text-[11px] text-muted-foreground pt-1 border-t border-border">
          Criada por {area.criadoPor ?? "—"} em {new Date(area.createdAt).toLocaleDateString("pt-BR")}
          {area.atualizadoPor && <> · atualizada por {area.atualizadoPor} em {new Date(area.updatedAt).toLocaleDateString("pt-BR")}</>}
        </div>
      </div>
      <ConfirmDialog open={excluir} onOpenChange={setExcluir} title="Excluir área" loading={excluindo} confirmLabel="Excluir"
        description={`"${area.nome}" (${fmtHa(area.areaHa)}) sai do mapa. Fica uma cópia na Lixeira; o arquivo de origem no GED não é apagado.`}
        onConfirm={() => void confirmarExcluir()} />
    </div>
  );
}
