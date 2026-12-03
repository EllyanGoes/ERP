"use client";

// Importar polígonos (KML/KMZ/GeoJSON/Shapefile .zip/planilha de vértices) no
// painel lateral — o mapa ao lado mostra a prévia. Leitura 100% no navegador;
// ao salvar, o arquivo original vai para o GED e fica ligado à(s) área(s).
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, FileUp, Loader2, MapPinned, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import SelectMenu from "@/components/shared/SelectMenu";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import { cn } from "@/lib/utils";
import { combinarGeometrias, fmtDistancia, fmtHa, metricas, ZONAS_UTM, type GeometriaArea } from "@/lib/mapa/geo";
import type { FeicaoImportada, ResultadoImport } from "@/lib/mapa/importar";
import { api, jsonInit, SEM_CAMADA, type Camada, type Opcoes } from "./tipos";

const ACEITA = ".kml,.kmz,.geojson,.json,.zip,.csv,.txt,.xlsx,.xls,.ods";

/** Pasta padrão do GED para arquivo de polígono: "Imóveis e Terrenos" se existir. */
function pastaPadrao(pastas: Opcoes["pastas"]) {
  return (
    pastas.find((p) => p.id === "cat_imoveis") ??
    pastas.find((p) => /im[oó]veis/i.test(p.nome) && /terreno/i.test(p.nome)) ??
    pastas.find((p) => /im[oó]ve(l|is)/i.test(p.nome)) ??
    null
  );
}

export default function PainelImportar({
  camadas, opcoes, onVoltar, onPreview, onImportado,
}: {
  camadas: Camada[];
  opcoes: Opcoes | null;
  onVoltar: () => void;
  onPreview: (geoms: GeometriaArea[]) => void;
  onImportado: (ids: string[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState("");
  const [res, setRes] = useState<ResultadoImport | null>(null);
  const [zona, setZona] = useState("22S");
  const [marcadas, setMarcadas] = useState<boolean[]>([]);
  const [nomes, setNomes] = useState<string[]>([]);
  const [modo, setModo] = useState<"uma" | "varias">("varias");
  const [nomeUnico, setNomeUnico] = useState("");
  const [camadaId, setCamadaId] = useState(camadas[0]?.id ?? "");
  const [processoId, setProcessoId] = useState("");
  const [guardarGed, setGuardarGed] = useState(true);
  const [pastaId, setPastaId] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!pastaId && opcoes?.pastas.length) setPastaId(pastaPadrao(opcoes.pastas)?.id ?? opcoes.pastas[0].id);
  }, [opcoes, pastaId]);
  // callback sempre atual sem entrar nas dependências (o pai passa função nova a cada render)
  const previewRef = useRef(onPreview);
  previewRef.current = onPreview;
  const mostrar = (g: GeometriaArea[]) => previewRef.current(g);
  useEffect(() => () => previewRef.current([]), []);

  async function ler(f: File, zonaUtm?: string) {
    setLendo(true); setErro(""); setRes(null); mostrar([]);
    try {
      const { importarArquivo } = await import("@/lib/mapa/importar");
      const r = await importarArquivo({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }, { zona: zonaUtm ?? null });
      setRes(r);
      setMarcadas(r.feicoes.map(() => true));
      setNomes(r.feicoes.map((x) => x.nome));
      const base = f.name.replace(/\.[^.]+$/, "");
      setNomeUnico(r.feicoes.length === 1 ? r.feicoes[0].nome : base);
      setModo(r.feicoes.length > 1 ? "varias" : "uma");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui ler o arquivo.");
    } finally {
      setLendo(false);
    }
  }

  const escolhidas: FeicaoImportada[] = useMemo(
    () => (res?.feicoes ?? []).map((f, i) => ({ ...f, nome: nomes[i] ?? f.nome })).filter((_, i) => marcadas[i]),
    [res, marcadas, nomes],
  );
  const combinada = useMemo(() => (modo === "uma" && escolhidas.length ? combinarGeometrias(escolhidas.map((f) => f.geometry)) : null), [modo, escolhidas]);
  const mCombinada = useMemo(() => (combinada ? metricas(combinada) : null), [combinada]);
  // prévia no mapa = feições marcadas (só quando a seleção muda de fato)
  const chavePrevia = res ? `${res.feicoes.map((f) => f.areaHa.toFixed(6)).join(",")}:${marcadas.map((m) => (m ? 1 : 0)).join("")}` : "";
  useEffect(() => {
    if (res) mostrar(res.feicoes.filter((_, i) => marcadas[i]).map((f) => f.geometry));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chavePrevia]);

  async function salvar() {
    if (!arquivo || !res || escolhidas.length === 0) return;
    if (modo === "uma" && !nomeUnico.trim()) { setErro("Dê um nome à área."); return; }
    setSalvando(true); setErro("");
    try {
      // 1) arquivo original no GED (opcional)
      let documentoOrigemId: string | null = null;
      if (guardarGed && opcoes?.podeDocumentos && pastaId) {
        const fd = new FormData();
        fd.append("file", arquivo);
        fd.append("titulo", `Polígono — ${modo === "uma" ? nomeUnico.trim() : arquivo.name.replace(/\.[^.]+$/, "")}`);
        fd.append("categoriaId", pastaId);
        fd.append("tags", "mapa,poligono");
        fd.append("descricao", `Arquivo original (${res.formato}) importado no Mapa de Áreas — ${escolhidas.length} feição(ões).`);
        fd.append("rapido", "true");
        if (processoId) fd.append("processoId", processoId);
        const r = await api<{ data: { id: string } }>("/api/documentos", { method: "POST", body: fd });
        documentoOrigemId = r.data.id;
      }
      // 2) áreas
      const comum = { camadaId: camadaId && camadaId !== SEM_CAMADA ? camadaId : null, processoId: processoId || null, documentoOrigemId };
      const payloads = modo === "uma"
        ? [{ ...comum, nome: nomeUnico.trim(), geojson: combinada }]
        : escolhidas.map((f) => ({ ...comum, nome: f.nome.trim() || "Área", geojson: f.geometry, descricao: descricaoAtributos(f.props) }));
      const ids: string[] = [];
      for (const p of payloads) {
        const r = await api<{ data: { id: string } }>("/api/mapa/areas", jsonInit("POST", p));
        ids.push(r.data.id);
      }
      onImportado(ids);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao importar.");
    } finally {
      setSalvando(false);
    }
  }

  const optsCamada = [...camadas.map((c) => ({ value: c.id, label: c.nome })), { value: SEM_CAMADA, label: "Sem camada" }];
  const optsProcesso = (opcoes?.processos ?? []).map((p) => ({ value: p.id, label: `${p.codigo} — ${p.titulo}` }));

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
        <button onClick={onVoltar} className="p-1 rounded hover:bg-muted" title="Voltar"><ArrowLeft className="w-4 h-4" /></button>
        <div className="font-medium text-sm">Importar polígono</div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 text-sm">
        <input ref={inputRef} type="file" accept={ACEITA} className="hidden" onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) { setArquivo(f); void ler(f); }
        }} />
        <button onClick={() => inputRef.current?.click()} className="w-full border-2 border-dashed border-border rounded-lg p-4 text-center hover:bg-muted/50">
          <Upload className="w-5 h-5 mx-auto mb-1 text-muted-foreground" />
          <div className="font-medium">{arquivo ? arquivo.name : "Escolher arquivo"}</div>
          <div className="text-xs text-muted-foreground mt-0.5">KML, KMZ, GeoJSON, Shapefile (.zip com .shp/.dbf/.prj) ou planilha/CSV de vértices (lat/long ou E/N + zona)</div>
        </button>
        {lendo && <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Lendo…</div>}
        {erro && <div className="text-xs rounded-md border border-danger/30 bg-danger/10 text-danger px-2 py-1.5">{erro}</div>}

        {res?.precisaZona && arquivo && (
          <div className="rounded-md border border-warning/30 bg-warning/10 p-2 space-y-2">
            <div className="text-xs">As coordenadas estão em metros (UTM) e o arquivo não diz a zona. Escolha a zona/datum:</div>
            <SelectMenu value={zona} onChange={setZona} options={ZONAS_UTM} />
            <Button size="sm" onClick={() => void ler(arquivo, zona)}>Converter para lat/long</Button>
          </div>
        )}

        {res && res.feicoes.length > 0 && (
          <>
            <div className="text-xs text-muted-foreground">{res.formato} · {res.feicoes.length} polígono(s) encontrado(s)</div>
            {res.avisos.length > 0 && <ul className="text-xs text-muted-foreground list-disc pl-4 space-y-0.5">{res.avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
            <div className="border border-border rounded-md divide-y divide-border max-h-56 overflow-y-auto">
              {res.feicoes.map((f, i) => (
                <label key={i} className="flex items-center gap-2 px-2 py-1.5">
                  <input type="checkbox" checked={!!marcadas[i]} onChange={(e) => setMarcadas((m) => m.map((v, k) => (k === i ? e.target.checked : v)))} />
                  {modo === "varias"
                    ? <Input value={nomes[i] ?? ""} onChange={(e) => setNomes((n) => n.map((v, k) => (k === i ? e.target.value : v)))} className="h-7 text-xs flex-1" />
                    : <span className="flex-1 truncate">{f.nome}</span>}
                  <span className="text-xs tabular-nums text-muted-foreground whitespace-nowrap">{fmtHa(f.areaHa)}</span>
                </label>
              ))}
            </div>

            {res.feicoes.length > 1 && (
              <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-0.5 text-xs">
                {([["varias", "Uma área por feição"], ["uma", "Uma área só (multipolígono)"]] as const).map(([k, l]) => (
                  <button key={k} onClick={() => setModo(k)} className={cn("rounded px-2 py-1.5", modo === k ? "bg-card shadow-sm font-medium" : "text-muted-foreground")}>{l}</button>
                ))}
              </div>
            )}

            {modo === "uma" && (
              <div className="space-y-1">
                <Label className="text-xs">Nome da área</Label>
                <Input value={nomeUnico} onChange={(e) => setNomeUnico(e.target.value)} />
                {mCombinada && <div className="text-xs text-muted-foreground tabular-nums">{fmtHa(mCombinada.areaHa, 4)} · perímetro {fmtDistancia(mCombinada.perimetroM)}</div>}
              </div>
            )}

            <div className="space-y-1">
              <Label className="text-xs">Camada</Label>
              <SelectMenu value={camadaId || SEM_CAMADA} onChange={setCamadaId} options={optsCamada} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Processo (opcional)</Label>
              <ComboboxWithCreate options={optsProcesso} value={processoId} onChange={setProcessoId} allowNone noneLabel="Sem processo" placeholder="Ligar a um processo…" />
            </div>

            {opcoes?.podeDocumentos ? (
              <div className="space-y-1.5 rounded-md border border-border p-2">
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={guardarGed} onChange={(e) => setGuardarGed(e.target.checked)} /> Guardar o arquivo original no GED</label>
                {guardarGed && <SelectMenu value={pastaId} onChange={setPastaId} options={(opcoes?.pastas ?? []).map((p) => ({ value: p.id, label: p.caminho }))} />}
              </div>
            ) : (
              <div className="text-xs text-muted-foreground">Sem acesso ao GED — o arquivo original não será guardado.</div>
            )}

            <Button className="w-full gap-1.5" disabled={salvando || escolhidas.length === 0 || !opcoes?.pode.inserir} onClick={() => void salvar()}>
              {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
              Importar {modo === "uma" ? "1 área" : `${escolhidas.length} área(s)`}
            </Button>
            {!opcoes?.pode.inserir && <div className="text-xs text-muted-foreground">Seu perfil não pode inserir áreas.</div>}
          </>
        )}

        {!res && !lendo && (
          <div className="text-xs text-muted-foreground space-y-1 pt-2">
            <div className="flex items-center gap-1.5 font-medium text-foreground"><MapPinned className="w-3.5 h-3.5" /> Dicas</div>
            <p>SIGEF/INCRA: baixe a parcela em Shapefile ou KML. Memorial descritivo: monte uma planilha com as colunas <b>E</b>, <b>N</b> e <b>zona</b> (ex.: 22S) — ou <b>lat</b>/<b>long</b> — um vértice por linha, na ordem do perímetro; para vários polígonos, uma coluna <b>poligono</b> com o nome.</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** Atributos da feição (dbf/ExtendedData) viram a descrição — sem o que for objeto. */
function descricaoAtributos(props: Record<string, unknown>) {
  const linhas = Object.entries(props ?? {})
    .filter(([k, v]) => v != null && typeof v !== "object" && String(v).trim() && !/^(styleUrl|styleHash|stroke|fill|stroke-.*|fill-.*|visibility|tessellate)$/i.test(k))
    .slice(0, 30)
    .map(([k, v]) => `${k}: ${String(v).slice(0, 200)}`);
  return linhas.length ? linhas.join("\n") : null;
}
