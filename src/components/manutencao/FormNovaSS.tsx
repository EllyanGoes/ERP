"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { AlertOctagon, Camera, CheckCircle2, ChevronRight, ImagePlus, Loader2, MapPin, QrCode, Search, X } from "lucide-react";
import LeitorQR, { tokenDoQR } from "@/components/mobile/LeitorQR";
import { comprimirImagem } from "@/lib/imagem";
import { OPCOES_PRIORIDADE, type AtivoLookup } from "@/components/manutencao/comum";
import { cn } from "@/lib/utils";

// Formulário de Solicitação de Serviço para celular — usado pelo app do ERP
// (/m/pcm/ss/nova, usuário logado) e pelo "Minhas OS" do mecânico (link sem
// login). Quem usa passa os endereços da API e o cabeçalho. O equipamento vem da
// lista ou do QR da etiqueta (câmera); as fotos sobem depois de criada a SS, já
// comprimidas no aparelho.

export type ApiNovaSS = {
  /** POST { ativoId?, localTexto?, descricao, ativoParado, paradoDesde, prioridade? } → { data: { id, numero } } */
  criar: string;
  /** GET → { data: { id, tag, nome } } (etiqueta lida pela câmera) */
  porQr: (qrToken: string) => string;
  /** POST multipart "file" */
  anexos: (ssId: string) => string;
};

const MAX_FOTOS = 5;
type Foto = { file: File; url: string };

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export default function FormNovaSS({ ativos, api, cabecalho, abrirQR = false, depois }: {
  ativos: AtivoLookup[];
  api: ApiNovaSS;
  cabecalho: (titulo: string) => ReactNode;
  abrirQR?: boolean;
  /** Botão principal da tela de sucesso (ex.: Minhas solicitações). */
  depois: { href: string; label: string };
}) {
  const [ativo, setAtivo] = useState<AtivoLookup | null>(null);
  const [escolhendo, setEscolhendo] = useState(false);
  const [semAtivo, setSemAtivo] = useState(false);
  const [local, setLocal] = useState("");
  const [descricao, setDescricao] = useState("");
  const [parado, setParado] = useState(false);
  const [prioridade, setPrioridade] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [criada, setCriada] = useState<string | null>(null);
  const [fotosFalharam, setFotosFalharam] = useState(0);
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [lendoQR, setLendoQR] = useState(abrirQR);
  const [qrBuscando, setQrBuscando] = useState(false);
  const fotosRef = useRef(fotos);
  fotosRef.current = fotos;
  useEffect(() => () => fotosRef.current.forEach((f) => URL.revokeObjectURL(f.url)), []);

  async function addFotos(lista: FileList | null) {
    if (!lista?.length) return;
    const novos = Array.from(lista).slice(0, MAX_FOTOS - fotos.length);
    const comp = await Promise.all(novos.map((f) => comprimirImagem(f)));
    setFotos((atual) => [...atual, ...comp.map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, MAX_FOTOS));
  }

  async function qrLido(texto: string) {
    setLendoQR(false);
    setErro("");
    const token = tokenDoQR(texto);
    if (!token) { setErro("Esse QR não é de uma etiqueta de equipamento."); return; }
    setQrBuscando(true);
    try {
      const r = await fetch(api.porQr(token));
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErro(j.error || "Etiqueta não encontrada."); return; }
      const doLookup = ativos.find((a) => a.id === j.data.id);
      setAtivo(doLookup ?? ({ ...j.data, caminho: "" } as AtivoLookup));
      setSemAtivo(false);
    } catch {
      setErro("Sem conexão. Tente de novo.");
    } finally {
      setQrBuscando(false);
    }
  }

  async function enviar() {
    setErro("");
    if (!semAtivo && !ativo) { setErro("Escolha o equipamento (ou diga onde fica)."); return; }
    if (semAtivo && !local.trim()) { setErro("Diga onde fica o problema."); return; }
    if (!descricao.trim()) { setErro("Descreva o problema."); return; }
    setEnviando(true);
    try {
      const r = await fetch(api.criar, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ativoId: semAtivo ? null : ativo?.id, localTexto: semAtivo ? local.trim() : undefined,
          descricao: descricao.trim(), ativoParado: parado, paradoDesde: parado ? new Date().toISOString() : null,
          prioridade: prioridade ?? undefined,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErro(j.error || "Não foi possível abrir a solicitação."); return; }
      let falhas = 0;
      for (const f of fotos) {
        const fd = new FormData();
        fd.append("file", f.file);
        const up = await fetch(api.anexos(j.data.id), { method: "POST", body: fd }).catch(() => null);
        if (!up?.ok) falhas++;
      }
      setFotosFalharam(falhas);
      setCriada(j.data?.numero ?? "");
    } catch {
      setErro("Sem conexão. Tente de novo.");
    } finally {
      setEnviando(false);
    }
  }

  if (criada !== null) {
    return (
      <>
        {cabecalho("Solicitação aberta")}
        <div className="flex flex-col items-center gap-3 p-8 text-center">
          <CheckCircle2 className="h-14 w-14 text-success" />
          <p className="text-xl font-semibold">{criada}</p>
          <p className="text-muted-foreground">A manutenção foi avisada e vai fazer a triagem.</p>
          {fotosFalharam > 0 && <p className="text-sm text-warning">{fotosFalharam === 1 ? "1 foto não subiu" : `${fotosFalharam} fotos não subiram`} — a solicitação foi aberta mesmo assim.</p>}
          <div className="mt-4 grid w-full gap-3">
            <a href={depois.href} className="flex h-12 items-center justify-center rounded-xl bg-primary font-semibold text-primary-foreground">{depois.label}</a>
            <button type="button" onClick={() => window.location.reload()} className="h-12 rounded-xl border border-border font-medium active:bg-muted">Abrir outra</button>
          </div>
        </div>
      </>
    );
  }

  if (lendoQR) {
    return <LeitorQR onLer={qrLido} onFechar={() => setLendoQR(false)} />;
  }

  if (escolhendo) {
    return <EscolherAtivo ativos={ativos} onFechar={() => setEscolhendo(false)} onEscolher={(a) => { setAtivo(a); setEscolhendo(false); }} />;
  }

  return (
    <>
      {cabecalho("Nova solicitação")}
      <div className="space-y-5 p-4 pb-8">
        <section className="space-y-2">
          <label className="block text-sm font-medium">Equipamento</label>
          {!semAtivo ? (
            <button type="button" onClick={() => setEscolhendo(true)}
              className="flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-input bg-card px-4 text-left active:bg-muted">
              {ativo ? (
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{ativo.tag} · {ativo.nome}</p>
                  {ativo.caminho && <p className="truncate text-xs text-muted-foreground">{ativo.caminho}</p>}
                </div>
              ) : (
                <span className="flex-1 text-muted-foreground">Escolher equipamento…</span>
              )}
              <ChevronRight className="h-5 w-5 text-muted-foreground" />
            </button>
          ) : (
            <div className="flex min-h-[56px] items-center gap-2 rounded-xl border border-input bg-card px-3">
              <MapPin className="h-5 w-5 text-muted-foreground" />
              <input value={local} onChange={(e) => setLocal(e.target.value)} placeholder="Onde fica? Ex.: banheiro do galpão 2"
                className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none" />
            </div>
          )}
          {!semAtivo && (
            <button type="button" onClick={() => setLendoQR(true)} disabled={qrBuscando}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-input bg-card font-medium active:bg-muted disabled:opacity-70">
              {qrBuscando ? <Loader2 className="h-5 w-5 animate-spin" /> : <QrCode className="h-5 w-5" />} Ler o QR da etiqueta
            </button>
          )}
          <button type="button" onClick={() => { setSemAtivo(!semAtivo); setAtivo(null); }} className="text-sm text-primary">
            {semAtivo ? "Escolher um equipamento da lista" : "Não é um equipamento / não achei na lista"}
          </button>
        </section>

        <section className="space-y-2">
          <label className="block text-sm font-medium" htmlFor="desc">O que está acontecendo?</label>
          <textarea id="desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={4}
            placeholder="Ex.: correia fazendo barulho e esquentando"
            className="w-full rounded-xl border border-input bg-card px-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-ring/40" />
        </section>

        <section className="space-y-2">
          <label className="block text-sm font-medium">Fotos (opcional)</label>
          {fotos.length > 0 && (
            <div className="grid grid-cols-4 gap-2">
              {fotos.map((f, i) => (
                <div key={f.url} className="relative aspect-square overflow-hidden rounded-xl border border-border bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.url} alt={`Foto ${i + 1}`} className="h-full w-full object-cover" />
                  <button type="button" aria-label={`Tirar foto ${i + 1}`} onClick={() => { URL.revokeObjectURL(f.url); setFotos(fotos.filter((x) => x !== f)); }}
                    className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {fotos.length < MAX_FOTOS && (
            <div className="grid grid-cols-2 gap-2">
              <label className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-input bg-card font-medium active:bg-muted">
                <Camera className="h-5 w-5" /> Tirar foto
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { addFotos(e.target.files); e.target.value = ""; }} />
              </label>
              <label className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-input bg-card font-medium active:bg-muted">
                <ImagePlus className="h-5 w-5" /> Da galeria
                <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { addFotos(e.target.files); e.target.value = ""; }} />
              </label>
            </div>
          )}
        </section>

        <button type="button" onClick={() => setParado(!parado)} aria-pressed={parado}
          className={cn("flex min-h-[56px] w-full items-center gap-3 rounded-xl border px-4 text-left",
            parado ? "border-danger/50 bg-danger/10" : "border-input bg-card")}>
          <AlertOctagon className={cn("h-5 w-5", parado ? "text-danger" : "text-muted-foreground")} />
          <span className="flex-1 font-medium">A máquina está parada</span>
          <span className={cn("flex h-7 w-12 items-center rounded-full p-1 transition-colors", parado ? "justify-end bg-danger" : "justify-start bg-muted-foreground/30")}>
            <span className="h-5 w-5 rounded-full bg-white shadow" />
          </span>
        </button>

        <section className="space-y-2">
          <label className="block text-sm font-medium">Urgência (opcional)</label>
          <div className="grid grid-cols-4 gap-2">
            {OPCOES_PRIORIDADE.map((o) => (
              <button key={o.value} type="button" onClick={() => setPrioridade(prioridade === o.value ? null : o.value)} aria-pressed={prioridade === o.value}
                className={cn("h-11 rounded-xl border text-sm", prioridade === o.value ? "border-primary bg-primary/10 font-semibold text-primary" : "border-input bg-card")}>
                {o.label}
              </button>
            ))}
          </div>
        </section>

        {erro && <p className="text-sm text-danger">{erro}</p>}
        <button type="button" onClick={enviar} disabled={enviando}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary text-base font-semibold text-primary-foreground disabled:opacity-70">
          {enviando && <Loader2 className="h-5 w-5 animate-spin" />} Enviar solicitação
        </button>
      </div>
    </>
  );
}

function EscolherAtivo({ ativos, onEscolher, onFechar }: { ativos: AtivoLookup[]; onEscolher: (a: AtivoLookup) => void; onFechar: () => void }) {
  const [q, setQ] = useState("");
  const filtrados = useMemo(() => {
    const t = norm(q.trim());
    const base = t ? ativos.filter((a) => norm(`${a.tag} ${a.nome} ${a.caminho} ${a.localizacao ?? ""}`).includes(t)) : ativos;
    return base.slice(0, 60);
  }, [q, ativos]);
  return (
    <div className="min-h-[100dvh] bg-card">
      <div className="sticky top-0 z-30 border-b border-border bg-card pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-2 p-3">
          <div className="flex h-12 flex-1 items-center gap-2 rounded-xl border border-input px-3">
            <Search className="h-5 w-5 text-muted-foreground" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} type="search" placeholder="Tag, nome ou local"
              className="h-full min-w-0 flex-1 bg-transparent text-base outline-none [&::-webkit-search-cancel-button]:appearance-none" />
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="flex h-11 w-11 items-center justify-center rounded-full active:bg-muted"><X className="h-5 w-5" /></button>
        </div>
      </div>
      {ativos.length === 0 ? (
        <div className="flex justify-center py-12 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : (
        <ul className="divide-y divide-border">
          {filtrados.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => onEscolher(a)} className="block min-h-[56px] w-full px-4 py-2.5 text-left active:bg-muted">
                <p className="font-medium">{a.tag} · {a.nome}{a.status === "PARADO" && <span className="ml-2 text-xs text-danger">parado</span>}</p>
                {(a.caminho || a.localizacao) && <p className="truncate text-xs text-muted-foreground">{a.caminho || a.localizacao}</p>}
              </button>
            </li>
          ))}
          {filtrados.length === 0 && <li className="py-12 text-center text-muted-foreground">Nenhum equipamento encontrado.</li>}
        </ul>
      )}
    </div>
  );
}
