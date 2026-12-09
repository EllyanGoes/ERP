"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CheckCircle2, Clock, FileText, Loader2, PenLine, ShieldCheck, XCircle } from "lucide-react";
import { AssinaturaDeitada, Selfie, evidenciasDoAparelho, mascaraCpf, pedirTelaDeitada, useLocalizacao, type Traco } from "@/components/assinatura/Captura";
import { Aceite, TermoEpi } from "@/components/assinatura/TermoEpi";

type Dados = {
  status: string; expirado: boolean; validoAte: string | null; codigo: string | null; identificado: boolean;
  empresa: string; nome: string; declaracao: string[];
  itens: { id: string; data: string; tipo: string; quantidade: number; epi: string; ca: string | null; tamanho: string | null }[];
};
type Etapa = "termo" | "aparelho" | "cpf" | "selfie" | "assinar" | "enviando" | "pronto";

export default function AssinarPeloLink({ token }: { token: string }) {
  const [d, setD] = useState<Dados | null>(null);
  const [falha, setFalha] = useState("");
  const [etapa, setEtapa] = useState<Etapa>("termo");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [cpf, setCpf] = useState("");
  const [selfie, setSelfie] = useState<Blob | null>(null);
  const [aceite, setAceite] = useState(false);
  const [codigo, setCodigo] = useState<string | null>(null);
  const [aparelho, setAparelho] = useState<"PROPRIO" | "EMPRESA" | null>(null);
  const [traco, setTraco] = useState<Traco | null>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  const [deitar, setDeitar] = useState(false);
  useEffect(() => () => { if (previa) URL.revokeObjectURL(previa); }, [previa]);
  const { geo, negada } = useLocalizacao(etapa === "assinar");
  const api = `/api/publico/assinar/${encodeURIComponent(token)}`;

  const carregar = useCallback(() => {
    fetch(api, { cache: "no-store" }).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setFalha(j.error || "Link inválido."); return; }
      setD(j.data);
      if (j.data.status === "ASSINADA") { setCodigo(j.data.codigo); setEtapa("pronto"); }
    }).catch(() => setFalha("Sem conexão. Tente de novo."));
  }, [api]);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [etapa]);
  function abrirQuadro() { setErro(""); pedirTelaDeitada(); setDeitar(true); }

  async function confirmarCpf() {
    setOcupado(true); setErro("");
    const r = await fetch(`${api}/identificar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cpf }) }).catch(() => null);
    const j = await r?.json().catch(() => ({})) ?? {};
    setOcupado(false);
    if (!r?.ok) { setErro(j.error || "Erro"); return; }
    setEtapa("selfie");
  }
  async function concluir() {
    if (!selfie) return;
    const t = traco;
    if (!t) { setErro("Faça a sua assinatura."); return; }
    if (!aceite) { setErro("Marque o aceite antes de assinar."); return; }
    setEtapa("enviando"); setErro("");
    const fd = new FormData();
    fd.set("selfie", new File([selfie], "selfie.jpg", { type: "image/jpeg" }));
    fd.set("traco", new File([t.png], "traco.png", { type: "image/png" }));
    fd.set("tracoPontos", JSON.stringify(t.pontos));
    fd.set("aceite", "1");
    fd.set("evidencias", evidenciasDoAparelho(geo, negada, aparelho ?? undefined));
    const r = await fetch(`${api}/concluir`, { method: "POST", body: fd }).catch(() => null);
    const j = await r?.json().catch(() => ({})) ?? {};
    if (!r?.ok) { setErro(j.error || "Erro ao assinar. Tente de novo."); setEtapa("assinar"); return; }
    setCodigo(j.data.codigo); setEtapa("pronto");
  }

  const encerrado = d && (d.status === "CANCELADA" || (d.status === "PENDENTE" && d.expirado));
  return (
    <main className="min-h-screen bg-muted/30">
      <div className="mx-auto w-full max-w-lg p-4 space-y-4">
        <header className="flex items-center gap-2 pt-2 text-foreground"><ShieldCheck className="w-6 h-6 text-primary shrink-0" />
          <div><h1 className="text-base font-semibold leading-tight">Recebimento de EPI</h1>{d && <p className="text-xs text-muted-foreground">{d.empresa}</p>}</div></header>

        {!d && !falha && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</p>}
        {falha && <Caixa icone={<XCircle className="w-5 h-5 text-danger" />} texto={falha} />}
        {encerrado && <Caixa icone={<Clock className="w-5 h-5 text-warning" />} texto={d!.status === "CANCELADA" ? "Este link foi substituído ou cancelado. Peça um novo a quem fez a entrega." : "Este link expirou. Peça um novo a quem fez a entrega."} />}

        {d && !encerrado && etapa === "termo" && (
          <section className="space-y-3">
            <p className="text-sm text-foreground">Olá, <b>{d.nome.split(" ")[0]}</b>! Leia o termo e confira os EPIs que você recebeu.</p>
            <TermoEpi declaracao={d.declaracao} itens={d.itens} altura="max-h-[50vh]" />
            <Button className="w-full h-12 text-base" onClick={() => setEtapa("aparelho")}>Li e quero assinar</Button>
          </section>
        )}

        {d && !encerrado && etapa === "aparelho" && (
          <section className="space-y-3">
            <p className="text-sm text-foreground">Em qual aparelho você está assinando?</p>
            <Button variant="outline" className="w-full h-auto py-3 text-base justify-start text-left whitespace-normal" onClick={() => { setAparelho("EMPRESA"); setEtapa("cpf"); }}>
              <span><b>No aparelho da empresa</b><span className="block text-xs font-normal text-muted-foreground">celular/tablet do almoxarifado ou do técnico, com o responsável pela entrega</span></span></Button>
            <Button variant="outline" className="w-full h-auto py-3 text-base justify-start text-left whitespace-normal" onClick={() => { setAparelho("PROPRIO"); setEtapa("cpf"); }}>
              <span><b>No meu próprio celular</b><span className="block text-xs font-normal text-muted-foreground">recebi o link no meu WhatsApp</span></span></Button>
            <button type="button" onClick={() => setEtapa("termo")} className="w-full text-sm text-muted-foreground">Voltar ao termo</button>
          </section>
        )}

        {d && !encerrado && etapa === "cpf" && (
          <section className="space-y-3">
            <p className="text-sm text-foreground">Digite o seu CPF para confirmar que é você.</p>
            <Input autoFocus inputMode="numeric" placeholder="000.000.000-00" value={cpf} onChange={(e) => setCpf(mascaraCpf(e.target.value))} className="h-12 text-lg tracking-wide" />
            <Button className="w-full h-12 text-base gap-2" onClick={confirmarCpf} disabled={ocupado || cpf.replace(/\D/g, "").length !== 11}>{ocupado && <Loader2 className="w-4 h-4 animate-spin" />} Confirmar</Button>
            <button type="button" onClick={() => setEtapa("aparelho")} className="w-full text-sm text-muted-foreground">Voltar</button>
          </section>
        )}

        {d && !encerrado && etapa === "selfie" && (
          <section className="space-y-3">
            <p className="text-sm text-foreground">Tire uma selfie com o rosto bem visível.</p>
            <Selfie foto={selfie} onFoto={setSelfie} />
            <Button className="w-full h-12 text-base" onClick={() => setEtapa("assinar")} disabled={!selfie}>Continuar</Button>
          </section>
        )}

        {d && !encerrado && (etapa === "assinar" || etapa === "enviando") && (
          <section className="space-y-3">
            {!traco ? (
              <>
                <p className="text-sm text-foreground">Agora a sua assinatura. Ela é feita com o celular <b>deitado</b> (na horizontal).</p>
                <Button className="w-full h-14 text-base gap-2" onClick={abrirQuadro}><PenLine className="w-5 h-5" /> Assinar com o celular deitado</Button>
              </>
            ) : (
              <div className="space-y-1.5">
                <p className="text-sm text-foreground">Sua assinatura:</p>
                {previa && <div className="rounded-lg border border-border bg-white p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={previa} alt="Sua assinatura" className="mx-auto max-h-28 w-auto" /></div>}
                <button type="button" disabled={etapa === "enviando"} onClick={abrirQuadro} className="text-sm text-info underline">Refazer a assinatura</button>
              </div>
            )}
            <AssinaturaDeitada aberto={deitar} onFechar={() => setDeitar(false)} onPronto={(t) => { setTraco(t); setPrevia(URL.createObjectURL(t.png)); setDeitar(false); }} />
            <Aceite n={d.itens.length} marcado={aceite} onChange={setAceite} desabilitado={etapa === "enviando"} />
            <Button className="w-full h-12 text-base gap-2" onClick={concluir} disabled={etapa === "enviando" || !aceite || !traco}>
              {etapa === "enviando" ? <><Loader2 className="w-4 h-4 animate-spin" /> Assinando…</> : <><ShieldCheck className="w-5 h-5" /> Assinar</>}</Button>
          </section>
        )}

        {etapa === "pronto" && (
          <section className="space-y-3">
            <Caixa icone={<CheckCircle2 className="w-5 h-5 text-success" />} texto={<>Pronto! Seu recebimento foi assinado.{codigo && <> Código de verificação <b className="font-mono">{codigo}</b>.</>}</>} />
            <a href={`${api}/pdf`} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm text-info"><FileText className="w-4 h-4" /> Baixar a minha cópia (PDF)</a>
            <p className="text-xs text-muted-foreground text-center">Pode fechar esta página.</p>
          </section>
        )}

        {erro && <p className="text-sm text-danger">{erro}</p>}
      </div>
    </main>
  );
}

function Caixa({ icone, texto }: { icone: React.ReactNode; texto: React.ReactNode }) {
  return <div className="flex items-start gap-2 rounded-lg border border-border bg-card p-3 text-sm text-foreground">{icone}<p>{texto}</p></div>;
}
