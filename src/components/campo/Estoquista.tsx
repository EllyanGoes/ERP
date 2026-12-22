"use client";

// App do estoquista: carregar o caminhão, entregar retirada e conferir o que voltou.
import { useMemo, useState } from "react";
import { Check, QrCode } from "lucide-react";
import LeitorQR from "@/components/mobile/LeitorQR";
import { Pilula } from "@/components/pdv/Pecas";
import type { CargaPdv, MinutaRetiradaPdv, RetornoPdv } from "@/lib/pdv/tipos-expedicao";
import type { FotoPronta } from "@/lib/pdv/foto";
import { cn } from "@/lib/utils";
import { comEfeitos, retiradasComEfeitos, retornosComEfeitos } from "./cargas";
import { AZUL, Barra, BRANCO, CAIXA, CARTAO, diaMes, Erro, Escolha, Fotografar, Nota, num, Observacao, Quantidade, r3, semAcento, Tela, useCampo, useDados, useRascunho, Vazio, VERDE } from "./ui";

type Nav = { abrir: (t: string, id: string) => void; voltar: () => void };
const kg = (c: CargaPdv) => c.entregas.reduce((s, e) => s + e.itens.reduce((t, i) => t + i.quantidade * (i.peso ?? 0), 0), 0);
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
export const saidaPrevista = (c: CargaPdv) => (c.data === hojeSP() ? `Sai${c.hora ? ` às ${c.hora}` : " hoje"}` : `Sai em ${c.data.slice(8)}/${c.data.slice(5, 7)}${c.hora ? ` às ${c.hora}` : ""}`);

export function useCargas(minhas = false) {
  const { efeitos } = useCampo();
  const d = useDados<CargaPdv[]>(`/api/pdv/cargas${minhas ? "?minhas=1" : ""}`);
  return { ...d, cargas: useMemo(() => d.dados && comEfeitos(d.dados, d.em, efeitos), [d.dados, d.em, efeitos]) };
}

export function CargasParaCarregar({ abrir, acao }: Nav & { acao: React.ReactNode }) {
  const { eu } = useCampo();
  const { cargas, erro } = useCargas();
  const montadas = cargas?.filter((c) => c.status === "MONTADA") ?? [], prontas = cargas?.filter((c) => c.status === "CARREGADA") ?? [];
  return (
    <Tela titulo="Cargas para carregar" sub={eu.nome} acao={acao}>
      <Erro>{erro}</Erro>
      {cargas && !montadas.length && !prontas.length && <Vazio>Nenhuma carga para carregar agora. Quando a loja montar um romaneio, ele aparece aqui.</Vazio>}
      {montadas.map((c) => { const p = kg(c); return (
        <article key={c.id} className={cn(CARTAO, "space-y-2")}>
          <div className="flex items-center gap-3"><div className="min-w-0 flex-1"><h2 className="flex items-center gap-2 font-bold">{c.numero}<Pilula cor={c.data <= hojeSP() ? "amarelo" : "cinza"}>{saidaPrevista(c)}</Pilula></h2><p className="truncate text-sm text-muted-foreground">{[c.motorista.nome, c.placa].filter(Boolean).join(" · ")} · {c.progresso.feitos}/{c.progresso.total} itens{p ? ` · ${Math.round(p).toLocaleString("pt-BR")} kg` : ""}</p></div>
            <button type="button" className={c.progresso.feitos ? AZUL : BRANCO} onClick={() => abrir("carregar", c.id)}>{c.progresso.feitos ? "Continuar" : "Começar"}</button></div>
          {c.progresso.feitos > 0 && <Barra feitos={c.progresso.feitos} total={c.progresso.total} />}
        </article>); })}
      {prontas.map((c) => <article key={c.id} className={cn(CARTAO, "flex items-center justify-between gap-2")}><div><h2 className="font-bold">{c.numero}</h2><p className="text-sm text-muted-foreground">{c.motorista.nome}</p></div><Pilula cor="verde">Carregada</Pilula></article>)}
    </Tela>
  );
}

/** Para carregar: uma lista só, com as cargas (entregas) e as retiradas liberadas pela loja. */
export function ParaCarregar({ abrir, acao }: Nav & { acao: React.ReactNode }) {
  const { eu } = useCampo();
  const { cargas, erro } = useCargas();
  const { lista, erro: erroR } = useRetiradas();
  const [q, setQ] = useState("");
  const [lendo, setLendo] = useState(false);
  const [msg, setMsg] = useState("");
  const t = semAcento(q.trim());
  const montadas = (cargas ?? []).filter((c) => c.status === "MONTADA" && semAcento([c.numero, c.placa, c.motorista.nome, ...c.entregas.map((e) => e.cliente.nome)].join(" ")).includes(t));
  const prontas = (cargas ?? []).filter((c) => c.status === "CARREGADA");
  const rets = (lista ?? []).filter((m) => semAcento([m.numero, m.pedido.numero, m.pedido.codigo, m.cliente.nome, ...m.itens.map((i) => i.descricao)].join(" ")).includes(t));
  function leu(txt: string) {
    setLendo(false);
    const c = txt.trim().toUpperCase();
    const r = (lista ?? []).filter((m) => daMinuta(m, c));
    if (r.length === 1) { setMsg(""); abrir("retirar", r[0].id); return; }
    const k = (cargas ?? []).find((x) => x.status === "MONTADA" && (x.numero.toUpperCase() === c || x.entregas.some((e) => e.numero.toUpperCase() === c || e.pedido.numero.toUpperCase() === c)));
    if (k) { setMsg(""); abrir("carregar", k.id); return; }
    if (r.length > 1) { setMsg(""); setQ(txt.trim()); return; }
    setMsg(`O código ${txt.slice(0, 40)} não tem minuta liberada nem carga montada. Peça à loja para liberar.`);
  }
  const vazio = cargas && lista && !montadas.length && !prontas.length && !rets.length;
  return (
    <Tela titulo="Para carregar" sub={eu.nome} acao={<span className="flex gap-2"><button type="button" aria-label="Ler código da minuta" onClick={() => setLendo(true)} className={cn(BRANCO, "w-11 px-0")}><QrCode className="h-5 w-5" /></button>{acao}</span>}>
      <input type="search" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar cliente, minuta ou placa" className={CAIXA} />
      <Erro>{msg || erro || erroR}</Erro>
      {vazio && <Vazio>{q ? "Nada encontrado." : "Nada para carregar agora. Quando a loja montar uma carga ou liberar uma retirada, aparece aqui."}</Vazio>}
      {montadas.map((c) => { const p = kg(c); return (
        <article key={c.id} className={cn(CARTAO, "space-y-2")}>
          <div className="flex items-start justify-between gap-2"><h2 className="font-bold">Caminhão {c.placa ?? c.numero}</h2><Pilula cor="cinza">Entrega</Pilula></div>
          <p className="text-sm text-muted-foreground">{c.numero} · {c.motorista.nome} · {c.entregas.length} {c.entregas.length === 1 ? "cliente" : "clientes"} · {saidaPrevista(c)}{p ? ` · ${Math.round(p).toLocaleString("pt-BR")} kg` : ""}</p>
          <div className="flex items-center justify-between gap-2"><Pilula cor={c.progresso.feitos ? "amarelo" : "cinza"}>{c.progresso.feitos}/{c.progresso.total} itens</Pilula><button type="button" className={c.progresso.feitos ? AZUL : BRANCO} onClick={() => abrir("carregar", c.id)}>{c.progresso.feitos ? "Continuar" : "Começar"}</button></div>
          {c.progresso.feitos > 0 && <Barra feitos={c.progresso.feitos} total={c.progresso.total} />}
        </article>); })}
      {rets.map((m) => (
        <article key={m.id} className={cn(CARTAO, "space-y-1.5")}>
          <div className="flex items-start justify-between gap-2"><h2 className="min-w-0 truncate font-bold">{m.cliente.nome}</h2><Pilula cor="verde">Retirada</Pilula></div>
          <p className="text-sm text-muted-foreground">{m.numero} · {m.pedido.numero} · o cliente vem buscar</p>
          <div className="flex items-center justify-between gap-2"><p className="text-sm">{m.itens.map((i) => `${num(i.quantidade)} ${i.un} ${i.descricao}`).join(" · ")}</p>{m.documento.liberado && <button type="button" className={AZUL} onClick={() => abrir("retirar", m.id)}>Entregar</button>}</div>
          {!m.documento.liberado && <Nota><b>Falta a NF-e.</b> Peça à loja para emitir antes de entregar.</Nota>}
        </article>))}
      {prontas.map((c) => <article key={c.id} className={cn(CARTAO, "flex items-center justify-between gap-2")}><div><h2 className="font-bold">Caminhão {c.placa ?? c.numero}</h2><p className="text-sm text-muted-foreground">{c.numero} · {c.motorista.nome}</p></div><Pilula cor="verde">Carregada</Pilula></article>)}
      {lendo && <LeitorQR titulo="Aponte para o código da minuta" onLer={leu} onFechar={() => setLendo(false)} />}
    </Tela>
  );
}

type Carregamento = { chave: string; qtd: Record<string, number | null>; motivo: Record<string, string>; fotos: FotoPronta[]; obs?: string };
export function Carregar({ id, voltar }: { id: string } & Pick<Nav, "voltar">) {
  const { eu, enviar, avisar } = useCampo();
  const { cargas, erro } = useCargas();
  const c = cargas?.find((x) => x.id === id);
  const { v, mudar, limpar, pronto } = useRascunho<Carregamento>(`carga:${id}`, () => ({ chave: crypto.randomUUID(), qtd: {}, motivo: {}, fotos: [] }));
  const [falta, setFalta] = useState<string | null>(null);
  const [q, setQ] = useState(0);
  const [porque, setPorque] = useState("");
  const [indo, setIndo] = useState(false);
  const [msg, setMsg] = useState("");
  if (!c || !pronto) return <Tela titulo="Carregar" voltar={voltar}><Erro>{erro}</Erro>{cargas && <Vazio>Este romaneio não está mais na lista.</Vazio>}</Tela>;
  const entregas = c.entregas.filter((e) => e.status === "PENDENTE");
  // A última entrega entra primeiro no caminhão.
  const itens = entregas.map((e, n) => ({ e, n: n + 1 })).reverse().flatMap(({ e, n }) => e.itens.map((i) => ({ ...i, e, n })));
  const feito = (i: (typeof itens)[number]) => (i.id in v.qtd ? v.qtd[i.id] : i.carregado ? i.quantidade : null);
  const marcar = (item: string, qtd: number | null, motivo = "") => {
    mudar({ qtd: { ...v.qtd, [item]: qtd }, motivo: { ...v.motivo, [item]: motivo } });
    if (navigator.onLine) void fetch(`/api/pdv/cargas/${c.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "marcar", itemId: item, carregado: qtd !== null }) }).catch(() => {});
  };
  const restam = itens.filter((i) => feito(i) === null), atual = restam[0], semFoto = eu.fotoObrigatoria && v.fotos.length === 0;
  const alvo = itens.find((i) => i.id === falta);
  if (alvo) return (
    <Tela titulo="Faltou material" sub={`${alvo.descricao} · ${c.numero}`} voltar={() => setFalta(null)} rodape={<><button type="button" className={BRANCO} onClick={() => setFalta(null)}>Cancelar</button><button type="button" disabled={!porque || q >= alvo.quantidade} className={AZUL} onClick={() => { marcar(alvo.id, q, porque); setFalta(null); }}>Confirmar {num(q)} {alvo.un}</button></>}>
      <section className={cn(CARTAO, "space-y-3")}><p className="font-semibold">Quanto foi para o caminhão?</p><Quantidade valor={q} mudar={setQ} un={alvo.un} maximo={alvo.quantidade} rotulo="Quanto foi" /></section>
      <p className="font-semibold">Por que faltou?</p>
      <Escolha valor={porque} mudar={setPorque} opcoes={[{ v: "Não tem no estoque", t: "Não tem no estoque" }, { v: "Material quebrado", t: "Material quebrado" }, { v: "Não coube no caminhão", t: "Não coube no caminhão" }]} />
      {q < alvo.quantidade && <Nota>Os {num(r3(alvo.quantidade - q))} {alvo.un} que faltam continuam na fila de entrega, e quem vendeu recebe um aviso.</Nota>}
    </Tela>
  );
  async function confirmar() {
    setIndo(true); setMsg("");
    const r = await enviar({ chave: v.chave, rotulo: `Carregamento do ${c!.numero}`, url: `/api/pdv/cargas/${c!.id}`, metodo: "POST", fotos: v.fotos, efeito: { t: "carregada", cargaId: c!.id }, body: { acao: "carregar", chave: v.chave, feitoEm: new Date().toISOString(), fotos: v.fotos.length, app: true, observacao: v.obs?.trim() || null, itens: itens.map((i) => ({ id: i.id, quantidade: feito(i) ?? i.quantidade, motivo: v.motivo[i.id] || null })) } });
    setIndo(false);
    if (!r.ok) { setMsg(r.erro); return; }
    await limpar(); avisar(r.guardado ? `${c!.numero} guardado no celular. Envia quando a internet voltar.` : `${c!.numero} carregado. O motorista já pode ver.`); voltar();
  }
  return (
    <Tela titulo={`Carregar ${c.numero}`} sub={[c.motorista.nome, c.veiculo, c.placa].filter(Boolean).join(" · ")} voltar={voltar}
      rodape={<button type="button" disabled={indo || restam.length > 0 || semFoto || itens.every((i) => feito(i) === 0)} className={VERDE} onClick={() => void confirmar()}>{indo ? "Enviando…" : restam.length || semFoto ? `Falta ${[restam.length && `${restam.length} ${restam.length === 1 ? "item" : "itens"}`, semFoto && "1 foto"].filter(Boolean).join(" e ")}` : "Confirmar carregamento"}</button>}>
      {entregas.length > 1 && <p className="text-sm text-muted-foreground">A última entrega entra primeiro no caminhão.</p>}
      {itens.map((i) => { const f = feito(i); return (
        <article key={i.id} className={cn("rounded-xl border bg-card px-3 py-2", f !== null ? "border-green-600 bg-green-50 dark:bg-green-500/10" : i === atual ? "border-2 border-blue-700" : "border-border")}>
          <h2 className="flex items-start gap-2 font-bold leading-snug">{f !== null && <Check className="mt-0.5 h-5 w-5 shrink-0 text-green-700" />}<span>{num(f ?? i.quantidade)} {i.un} · {i.descricao}</span></h2>
          <div className="flex items-center gap-2"><p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{i.n}ª entrega · {i.e.cliente.nome}</p>
            {f !== null ? <button type="button" className="min-h-11 px-2 text-sm font-semibold text-blue-700 dark:text-blue-300" onClick={() => marcar(i.id, null)}>Desfazer</button>
              : <div className="flex shrink-0 gap-1.5"><button type="button" className={BRANCO} onClick={() => { setQ(0); setPorque(""); setFalta(i.id); }}>Faltou</button><button type="button" aria-label={`Carreguei ${num(i.quantidade)} ${i.un} de ${i.descricao}`} className={i === atual ? AZUL : BRANCO} onClick={() => marcar(i.id, i.quantidade)}>Carreguei</button></div>}</div>
          {f !== null && f < i.quantidade && <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">Faltaram {num(r3(i.quantidade - f))}. {v.motivo[i.id]}</p>}
        </article>); })}
      <Fotografar titulo="Fotos da carga" referencia={[c.numero, c.placa].filter(Boolean).join(" · ")} tipos={["Material no caminhão", "Carga pronta"]} fotos={v.fotos} mudar={(fotos) => mudar({ fotos })} obrigatoria={eu.fotoObrigatoria} />
      <Observacao valor={v.obs ?? ""} mudar={(obs) => mudar({ obs })} />
      {c.faltaNota.length > 0 && <Nota><b>Falta a NF-e do {c.faltaNota.join(", ")}.</b> Pode carregar. O motorista só sai com a nota.</Nota>}
      <Erro>{msg}</Erro>
    </Tela>
  );
}

function useRetiradas() {
  const { efeitos } = useCampo();
  const d = useDados<MinutaRetiradaPdv[]>("/api/pdv/retiradas");
  return { ...d, lista: useMemo(() => d.dados && retiradasComEfeitos(d.dados, d.em, efeitos), [d.dados, d.em, efeitos]) };
}
const daMinuta = (m: MinutaRetiradaPdv, c: string) => [m.numero, m.pedido.numero, m.pedido.codigo].some((y) => y?.toUpperCase() === c);
export function Retiradas({ abrir }: Nav) {
  const { lista, erro } = useRetiradas();
  const [q, setQ] = useState("");
  const [lendo, setLendo] = useState(false);
  const [msg, setMsg] = useState("");
  const ver = (lista ?? []).filter((m) => semAcento([m.numero, m.pedido.numero, m.pedido.codigo, m.cliente.nome, ...m.itens.map((i) => i.descricao)].join(" ")).includes(semAcento(q.trim())));
  function leu(t: string) {
    setLendo(false);
    const c = t.trim().toUpperCase(), achou = (lista ?? []).filter((m) => daMinuta(m, c));
    if (achou.length === 1) { setMsg(""); abrir("retirar", achou[0].id); }
    else if (achou.length > 1) { setMsg(""); setQ(t.trim()); }
    else setMsg(`O código ${t.slice(0, 40)} não tem minuta liberada. Peça à loja para liberar a retirada.`);
  }
  return (
    <Tela titulo="Retiradas" sub="Minutas liberadas pela loja">
      <button type="button" className={cn(AZUL, "w-full")} onClick={() => setLendo(true)}><QrCode className="h-5 w-5" />Ler código da minuta</button>
      <input type="search" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ou digite a minuta, o pedido ou o cliente" className={CAIXA} />
      <Erro>{msg || erro}</Erro>
      {lista && ver.length === 0 && <Vazio>{q ? "Nada encontrado." : "Nenhuma minuta liberada. Quando a loja liberar uma retirada, ela aparece aqui."}</Vazio>}
      {ver.map((m) => (
        <article key={m.id} className={cn(CARTAO, "space-y-1.5")}>
          <div className="flex items-center gap-3"><div className="min-w-0 flex-1"><h2 className="truncate font-bold">{m.cliente.nome}</h2><p className="text-sm text-muted-foreground">{m.numero} · {m.pedido.numero} · {diaMes(m.liberadaEm)}</p></div>
            {m.documento.liberado && <button type="button" className={AZUL} onClick={() => abrir("retirar", m.id)}>Entregar</button>}</div>
          <p className="text-sm">{m.itens.map((i) => `${num(i.quantidade)} ${i.un} ${i.descricao}`).join(" · ")}</p>
          {!m.documento.liberado && <Nota><b>Falta a NF-e.</b> Peça à loja para emitir antes de entregar.</Nota>}
        </article>))}
      {lendo && <LeitorQR titulo="Aponte para o código da minuta" onLer={leu} onFechar={() => setLendo(false)} />}
    </Tela>
  );
}

type Retirada = { chave: string; passo: 1 | 2; qtd: Record<string, number>; pessoa: string; placa: string; fotos: FotoPronta[]; obs?: string };
export function Retirar({ id, voltar }: { id: string } & Pick<Nav, "voltar">) {
  const { eu, enviar, avisar } = useCampo();
  const { lista, erro } = useRetiradas();
  const m = lista?.find((x) => x.id === id);
  const { v, mudar, limpar, pronto } = useRascunho<Retirada>(`retirada:${id}`, () => ({ chave: crypto.randomUUID(), passo: 1, qtd: {}, pessoa: "", placa: "", fotos: [] }));
  const [indo, setIndo] = useState(false);
  const [msg, setMsg] = useState("");
  if (!m || !pronto) return <Tela titulo="Retirada" voltar={voltar}><Erro>{erro}</Erro>{lista && <Vazio>Esta minuta não está mais na lista.</Vazio>}</Tela>;
  // Vem com o que a loja liberou; quem entrega diminui se faltar.
  const de = (i: (typeof m.itens)[number]) => Math.min(i.quantidade, v.qtd[i.id] ?? i.quantidade);
  const saem = m.itens.filter((i) => de(i) > 0), faltam = m.itens.filter((i) => de(i) < i.quantidade - 1e-6);
  const sub = `${m.cliente.nome} · ${m.numero}`;
  if (v.passo === 1) return (
    <Tela titulo="O que está saindo?" sub={sub} voltar={voltar} rodape={<button type="button" disabled={!saem.length} className={AZUL} onClick={() => mudar({ passo: 2, qtd: Object.fromEntries(m.itens.map((i) => [i.id, de(i)])) })}>{saem.length ? `Continuar com ${saem.length} ${saem.length === 1 ? "item" : "itens"}` : "Diga o que está saindo"}</button>}>
      <p className="font-semibold">Passo 1 de 2</p>
      {m.itens.map((i) => { const q = de(i); return (
        <article key={i.id} className={cn(CARTAO, "space-y-2", q > 0 && "border-2 border-blue-700")}>
          <div className="flex items-start justify-between gap-2"><div><h2 className="font-bold">{i.descricao}</h2><p className="text-sm text-muted-foreground">Liberado {num(i.quantidade)} {i.un}</p></div><Pilula cor={q <= 0 ? "cinza" : q < i.quantidade ? "amarelo" : "verde"}>{q <= 0 ? "Não leva" : q < i.quantidade ? `Faltam ${num(r3(i.quantidade - q))} ${i.un}` : "Leva tudo"}</Pilula></div>
          <Quantidade valor={q} mudar={(x) => mudar({ qtd: { ...v.qtd, [i.id]: x } })} un={i.un} maximo={i.quantidade} rotulo={i.descricao} />
        </article>); })}
      <p className="text-sm text-muted-foreground">Se faltar material, diminua: o que não sair volta para o saldo do pedido na loja.</p>
    </Tela>
  );
  async function confirmar() {
    setIndo(true); setMsg("");
    const itens = m!.itens.map((i) => ({ id: i.id, quantidade: de(i) }));
    const r = await enviar({ chave: v.chave, rotulo: `Retirada ${m!.numero}, ${m!.cliente.nome}`, url: "/api/pdv/retiradas", metodo: "POST", fotos: v.fotos, efeito: { t: "retirada", minutaId: m!.id }, body: { chave: v.chave, feitoEm: new Date().toISOString(), fotos: v.fotos.length, app: true, observacao: v.obs?.trim() || null, minutaId: m!.id, itens, pessoa: v.pessoa, placa: v.placa || null } });
    setIndo(false);
    if (!r.ok) { setMsg(r.erro); return; }
    await limpar(); avisar(r.guardado ? "Retirada guardada no celular. Envia quando a internet voltar." : `${m!.numero}: retirada confirmada.`); voltar();
  }
  const semFoto = eu.fotoObrigatoria && v.fotos.length === 0;
  return (
    <Tela titulo="Quem está retirando?" sub={sub} voltar={() => mudar({ passo: 1 })} rodape={<button type="button" disabled={indo || v.pessoa.trim().length < 2 || semFoto} className={VERDE} onClick={() => void confirmar()}>{indo ? "Enviando…" : v.pessoa.trim().length < 2 ? "Falta o nome de quem retira" : semFoto ? "Falta 1 foto" : "Confirmar retirada"}</button>}>
      <p className="font-semibold">Passo 2 de 2</p>
      <section className={CARTAO}>{saem.map((i) => <p key={i.id} className="flex justify-between gap-3 py-1"><span>{i.descricao}</span><b className="whitespace-nowrap">{num(de(i))} {i.un}</b></p>)}{faltam.length > 0 && <p className="mt-2 border-t border-border pt-2 text-sm text-muted-foreground">Voltam para o saldo da loja: {faltam.map((i) => `${num(r3(i.quantidade - de(i)))} ${i.un} de ${i.descricao}`).join(", ")}.</p>}</section>
      <label className="block space-y-1 font-semibold">Nome de quem retira<input value={v.pessoa} maxLength={120} autoComplete="off" onChange={(e) => mudar({ pessoa: e.target.value })} className={cn(CAIXA, "font-normal")} /></label>
      <label className="block space-y-1 font-semibold">Placa do veículo<input value={v.placa} maxLength={10} autoComplete="off" autoCapitalize="characters" onChange={(e) => mudar({ placa: e.target.value.toUpperCase() })} className={cn(CAIXA, "font-normal uppercase")} /></label>
      <Fotografar titulo="Fotos da retirada" referencia={[m.numero, m.pedido?.numero, v.placa].filter(Boolean).join(" · ")} tipos={["Material no veículo", "Minuta assinada"]} fotos={v.fotos} mudar={(fotos) => mudar({ fotos })} obrigatoria={eu.fotoObrigatoria} />
      <Observacao valor={v.obs ?? ""} mudar={(obs) => mudar({ obs })} />
      <Erro>{msg}</Erro>
    </Tela>
  );
}

export function useRetornos() {
  const { efeitos } = useCampo();
  const d = useDados<RetornoPdv[]>("/api/pdv/retornos");
  return { ...d, lista: useMemo(() => d.dados && retornosComEfeitos(d.dados, d.em, efeitos), [d.dados, d.em, efeitos]) };
}
export function Voltou() {
  const { eu } = useCampo();
  const { lista, erro } = useRetornos();
  return (
    <Tela titulo="Voltou para o pátio" sub={eu.nome}>
      <Erro>{erro}</Erro>
      {lista?.length === 0 && <Vazio>Nada voltou no caminhão.</Vazio>}
      {lista?.map((r) => <Retorno key={r.id} r={r} />)}
      {!!lista?.length && <p className="text-sm text-muted-foreground">Material bom volta ao estoque. O que quebrou ou não apareceu entra como perda.</p>}
    </Tela>
  );
}
function Retorno({ r }: { r: RetornoPdv }) {
  const { eu, enviar, avisar } = useCampo();
  const { v, mudar, limpar, pronto } = useRascunho(`retorno:${r.id}`, () => ({ chave: crypto.randomUUID() as string, boa: r.quantidade, fotos: [] as FotoPronta[] }));
  const [indo, setIndo] = useState(false);
  const [msg, setMsg] = useState("");
  if (!pronto) return null;
  const perda = r3(r.quantidade - v.boa), semFoto = eu.fotoObrigatoria && v.fotos.length === 0;
  async function confirmar() {
    setIndo(true); setMsg("");
    const x = await enviar({ chave: v.chave, rotulo: `Voltou: ${num(r.quantidade)} ${r.item.un} de ${r.item.descricao}`, url: "/api/pdv/retornos", metodo: "POST", fotos: v.fotos, fotoEm: r.eventoChave, efeito: { t: "retorno", id: r.id }, body: { itens: [{ id: r.id, boa: v.boa }] } });
    setIndo(false);
    if (x.ok) { await limpar(); avisar(`${r.item.descricao} conferido.`); } else setMsg(x.erro);
  }
  return (
    <article className={cn(CARTAO, "space-y-3")}>
      <div className="flex items-start justify-between gap-2"><div><h2 className="font-bold">{r.item.descricao}</h2><p className="text-sm text-muted-foreground">{[r.pedido, r.cliente, r.carga].filter(Boolean).join(" · ")}</p>{r.motivo && <p className="text-sm text-muted-foreground">Motivo: {r.motivo.toLowerCase()}</p>}</div><Pilula cor="amarelo">{num(r.quantidade)} {r.item.un}</Pilula></div>
      <p className="font-semibold">Quantos estão bons?</p>
      <Quantidade valor={v.boa} mudar={(boa) => mudar({ boa })} un={r.item.un} maximo={r.quantidade} rotulo={`Bons, ${r.item.descricao}`} />
      {perda > 0 && <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">{num(perda)} {r.item.un} entram como perda.</p>}
      <Fotografar titulo="Foto do material" referencia={r.pedido ?? undefined} tipos={["Voltou ao pátio"]} fotos={v.fotos} mudar={(fotos) => mudar({ fotos })} obrigatoria={eu.fotoObrigatoria} />
      <Erro>{msg}</Erro>
      <button type="button" disabled={indo || semFoto} className={cn(AZUL, "w-full")} onClick={() => void confirmar()}>{indo ? "Enviando…" : semFoto ? "Falta 1 foto" : "Confirmar que voltou"}</button>
    </article>
  );
}
