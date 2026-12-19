"use client";

// App do estoquista: carregar o caminhão, entregar retirada e conferir o que voltou.
import { useMemo, useState } from "react";
import { Check, QrCode } from "lucide-react";
import LeitorQR from "@/components/mobile/LeitorQR";
import { Pilula } from "@/components/pdv/Pecas";
import type { CargaPdv, PendentePdv, RetornoPdv } from "@/lib/pdv/tipos-expedicao";
import type { FotoPronta } from "@/lib/pdv/foto";
import { cn } from "@/lib/utils";
import { comEfeitos, retiradasComEfeitos, retornosComEfeitos } from "./cargas";
import { AZUL, Barra, BRANCO, CAIXA, CARTAO, diaMes, Erro, Escolha, Fotografar, Nota, num, Quantidade, r3, semAcento, Tela, useCampo, useDados, useRascunho, Vazio, VERDE } from "./ui";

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
        <article key={c.id} className={cn(CARTAO, "space-y-3")}>
          <div className="flex items-start justify-between gap-2"><div><h2 className="text-lg font-bold">{c.numero}</h2><p className="text-sm text-muted-foreground">{[c.motorista.nome, c.veiculo, c.placa].filter(Boolean).join(" · ")}</p></div><Pilula cor={c.data <= hojeSP() ? "amarelo" : "cinza"}>{saidaPrevista(c)}</Pilula></div>
          <Barra feitos={c.progresso.feitos} total={c.progresso.total} />
          <p className="text-sm text-muted-foreground">{c.progresso.feitos} de {c.progresso.total} {c.progresso.total === 1 ? "item carregado" : "itens carregados"}{p ? ` · ${Math.round(p).toLocaleString("pt-BR")} kg` : ""}</p>
          <button type="button" className={cn(c.progresso.feitos ? AZUL : BRANCO, "w-full")} onClick={() => abrir("carregar", c.id)}>{c.progresso.feitos ? "Continuar" : "Começar"}</button>
        </article>); })}
      {prontas.map((c) => <article key={c.id} className={cn(CARTAO, "flex items-center justify-between gap-2")}><div><h2 className="font-bold">{c.numero}</h2><p className="text-sm text-muted-foreground">{c.motorista.nome}</p></div><Pilula cor="verde">Carregada</Pilula></article>)}
    </Tela>
  );
}

type Carregamento = { chave: string; qtd: Record<string, number | null>; motivo: Record<string, string>; fotos: FotoPronta[] };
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
    const r = await enviar({ chave: v.chave, rotulo: `Carregamento do ${c!.numero}`, url: `/api/pdv/cargas/${c!.id}`, metodo: "POST", fotos: v.fotos, efeito: { t: "carregada", cargaId: c!.id }, body: { acao: "carregar", chave: v.chave, feitoEm: new Date().toISOString(), fotos: v.fotos.length, app: true, itens: itens.map((i) => ({ id: i.id, quantidade: feito(i) ?? i.quantidade, motivo: v.motivo[i.id] || null })) } });
    setIndo(false);
    if (!r.ok) { setMsg(r.erro); return; }
    await limpar(); avisar(r.guardado ? `${c!.numero} guardado no celular. Envia quando a internet voltar.` : `${c!.numero} carregado. O motorista já pode ver.`); voltar();
  }
  return (
    <Tela titulo={`Carregar ${c.numero}`} sub={[c.motorista.nome, c.veiculo, c.placa].filter(Boolean).join(" · ")} voltar={voltar}
      rodape={<button type="button" disabled={indo || restam.length > 0 || semFoto || itens.every((i) => feito(i) === 0)} className={VERDE} onClick={() => void confirmar()}>{indo ? "Enviando…" : restam.length || semFoto ? `Falta ${[restam.length && `${restam.length} ${restam.length === 1 ? "item" : "itens"}`, semFoto && "1 foto"].filter(Boolean).join(" e ")}` : "Confirmar carregamento"}</button>}>
      {entregas.length > 1 && <p className="text-sm text-muted-foreground">A última entrega entra primeiro no caminhão.</p>}
      {itens.map((i) => { const f = feito(i); return (
        <article key={i.id} className={cn(CARTAO, "space-y-3", f !== null ? "border-green-600 bg-green-50 dark:bg-green-500/10" : i === atual && "border-2 border-blue-700")}>
          <div className="flex items-start gap-3">{f !== null && <Check className="mt-0.5 h-5 w-5 shrink-0 text-green-700" />}<div className="min-w-0 flex-1"><h2 className="font-bold">{i.descricao}</h2><p className="text-sm text-muted-foreground">{i.n}ª entrega · {i.e.cliente.nome}</p>{f !== null && f < i.quantidade && <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">Faltaram {num(r3(i.quantidade - f))}. {v.motivo[i.id]}</p>}</div>
            <div className="text-right"><p className="whitespace-nowrap text-lg font-bold">{num(f ?? i.quantidade)} {i.un}</p>{f !== null && <button type="button" className="min-h-10 px-2 text-sm font-semibold text-blue-700 dark:text-blue-300" onClick={() => marcar(i.id, null)}>Desfazer</button>}</div></div>
          {f === null && <div className="grid grid-cols-[1fr_2fr] gap-2"><button type="button" className={BRANCO} onClick={() => { setQ(0); setPorque(""); setFalta(i.id); }}>Faltou</button><button type="button" className={i === atual ? AZUL : BRANCO} onClick={() => marcar(i.id, i.quantidade)}>Carreguei {num(i.quantidade)} {i.un}</button></div>}
        </article>); })}
      <Fotografar titulo="Fotos da carga" tipos={["Material no caminhão", "Carga pronta"]} fotos={v.fotos} mudar={(fotos) => mudar({ fotos })} obrigatoria={eu.fotoObrigatoria} />
      {c.faltaNota.length > 0 && <Nota><b>Falta a NF-e do {c.faltaNota.join(", ")}.</b> Pode carregar. O motorista só sai com a nota.</Nota>}
      <Erro>{msg}</Erro>
    </Tela>
  );
}

function useRetiradas() {
  const { efeitos } = useCampo();
  const d = useDados<PendentePdv[]>("/api/pdv/retiradas");
  return { ...d, lista: useMemo(() => d.dados && retiradasComEfeitos(d.dados, d.em, efeitos), [d.dados, d.em, efeitos]) };
}
export function Retiradas({ abrir }: Nav) {
  const { lista, erro } = useRetiradas();
  const [q, setQ] = useState("");
  const [lendo, setLendo] = useState(false);
  const [msg, setMsg] = useState("");
  const ver = (lista ?? []).filter((p) => semAcento([p.numero, p.codigo, p.cliente.nome, ...p.vales, ...p.itens.map((i) => i.descricao)].join(" ")).includes(semAcento(q.trim())));
  function leu(t: string) {
    setLendo(false);
    const c = t.trim().toUpperCase(), p = (lista ?? []).find((x) => [x.numero, x.codigo, ...x.vales].some((y) => y?.toUpperCase() === c));
    if (p) { setMsg(""); abrir("retirar", p.pedidoId); } else setMsg(`O código ${t.slice(0, 40)} não está na lista de retiradas. Pode já ter sido entregue.`);
  }
  return (
    <Tela titulo="Retiradas" sub="Cliente veio buscar no pátio">
      <button type="button" className={cn(AZUL, "w-full")} onClick={() => setLendo(true)}><QrCode className="h-5 w-5" />Ler código do vale</button>
      <input type="search" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ou digite o pedido ou cliente" className={CAIXA} />
      <Erro>{msg || erro}</Erro>
      {lista && ver.length === 0 && <Vazio>{q ? "Nada encontrado." : "Nenhuma retirada esperando."}</Vazio>}
      {ver.map((p) => (
        <article key={p.pedidoId} className={cn(CARTAO, "space-y-3")}>
          <div className="flex items-start justify-between gap-2"><div><h2 className="text-lg font-bold">{p.cliente.nome}</h2><p className="text-sm text-muted-foreground">{p.numero} · vendido em {diaMes(p.vendidoEm)}</p></div><Pilula cor="azul">{p.itens.length} {p.itens.length === 1 ? "item" : "itens"}</Pilula></div>
          <ul>{p.itens.map((i) => <li key={i.id}>{num(i.saldo)} {i.un} {i.descricao}{i.saldo < i.quantidade && <span className="text-muted-foreground">, de {num(i.quantidade)}</span>}</li>)}</ul>
          {p.documento.liberado ? <button type="button" className={cn(AZUL, "w-full")} onClick={() => abrir("retirar", p.pedidoId)}>Entregar material</button> : <Nota><b>Falta a NF-e.</b> Peça à loja para emitir antes de entregar.</Nota>}
        </article>))}
      {lendo && <LeitorQR titulo="Aponte para o código do vale" onLer={leu} onFechar={() => setLendo(false)} />}
    </Tela>
  );
}

type Retirada = { chave: string; passo: 1 | 2; qtd: Record<string, number>; pessoa: string; placa: string; fotos: FotoPronta[] };
export function Retirar({ id, voltar }: { id: string } & Pick<Nav, "voltar">) {
  const { eu, enviar, avisar } = useCampo();
  const { lista, erro } = useRetiradas();
  const p = lista?.find((x) => x.pedidoId === id);
  const { v, mudar, limpar, pronto } = useRascunho<Retirada>(`retirada:${id}`, () => ({ chave: crypto.randomUUID(), passo: 1, qtd: {}, pessoa: "", placa: "", fotos: [] }));
  const [indo, setIndo] = useState(false);
  const [msg, setMsg] = useState("");
  if (!p || !pronto) return <Tela titulo="Retirada" voltar={voltar}><Erro>{erro}</Erro>{lista && <Vazio>Este pedido não está mais na lista de retiradas.</Vazio>}</Tela>;
  // Um item só: já vem com tudo. Vários: quem entrega diz o que está saindo.
  const de = (i: (typeof p.itens)[number]) => Math.min(i.saldo, v.qtd[i.id] ?? (p.itens.length === 1 ? i.saldo : 0));
  const saem = p.itens.filter((i) => de(i) > 0), ficam = p.itens.filter((i) => de(i) < i.saldo - 1e-6);
  const sub = `${p.cliente.nome} · ${p.numero}`;
  if (v.passo === 1) return (
    <Tela titulo="O que está saindo?" sub={sub} voltar={voltar} rodape={<button type="button" disabled={!saem.length} className={AZUL} onClick={() => mudar({ passo: 2, qtd: Object.fromEntries(p.itens.map((i) => [i.id, de(i)])) })}>{saem.length ? `Continuar com ${saem.length} ${saem.length === 1 ? "item" : "itens"}` : "Diga o que está saindo"}</button>}>
      <div className="flex items-center justify-between"><p className="font-semibold">Passo 1 de 2</p>{p.itens.length > 1 && <button type="button" className={BRANCO} onClick={() => mudar({ qtd: Object.fromEntries(p.itens.map((i) => [i.id, i.saldo])) })}>Levar tudo</button>}</div>
      {p.itens.map((i) => { const q = de(i); return (
        <article key={i.id} className={cn(CARTAO, "space-y-3", q > 0 && "border-2 border-blue-700")}>
          <div className="flex items-start justify-between gap-2"><div><h2 className="font-bold">{i.descricao}</h2><p className="text-sm text-muted-foreground">Falta retirar {num(i.saldo)} {i.un}</p></div><Pilula cor={q <= 0 ? "cinza" : q < i.saldo ? "amarelo" : "verde"}>{q <= 0 ? "Não leva" : q < i.saldo ? `Ficam ${num(r3(i.saldo - q))} ${i.un}` : "Leva tudo"}</Pilula></div>
          <Quantidade valor={q} mudar={(x) => mudar({ qtd: { ...v.qtd, [i.id]: x } })} un={i.un} maximo={i.saldo} rotulo={i.descricao} />
        </article>); })}
      {p.itens.length > 1 && <p className="text-sm text-muted-foreground">O que o cliente não leva agora fica com zero e continua na lista.</p>}
    </Tela>
  );
  async function confirmar() {
    setIndo(true); setMsg("");
    const itens = saem.map((i) => ({ id: i.id, quantidade: de(i) }));
    const r = await enviar({ chave: v.chave, rotulo: `Retirada do ${p!.numero}, ${p!.cliente.nome}`, url: "/api/pdv/retiradas", metodo: "POST", fotos: v.fotos, efeito: { t: "retirada", pedidoId: p!.pedidoId, itens }, body: { chave: v.chave, feitoEm: new Date().toISOString(), fotos: v.fotos.length, app: true, pedidoId: p!.pedidoId, itens, pessoa: v.pessoa, placa: v.placa || null } });
    setIndo(false);
    if (!r.ok) { setMsg(r.erro); return; }
    await limpar(); avisar(r.guardado ? "Retirada guardada no celular. Envia quando a internet voltar." : `${p!.numero}: retirada confirmada.`); voltar();
  }
  const semFoto = eu.fotoObrigatoria && v.fotos.length === 0;
  return (
    <Tela titulo="Quem está retirando?" sub={sub} voltar={() => mudar({ passo: 1 })} rodape={<button type="button" disabled={indo || v.pessoa.trim().length < 2 || semFoto} className={VERDE} onClick={() => void confirmar()}>{indo ? "Enviando…" : v.pessoa.trim().length < 2 ? "Falta o nome de quem retira" : semFoto ? "Falta 1 foto" : "Confirmar retirada"}</button>}>
      <p className="font-semibold">Passo 2 de 2</p>
      <section className={CARTAO}>{saem.map((i) => <p key={i.id} className="flex justify-between gap-3 py-1"><span>{i.descricao}</span><b className="whitespace-nowrap">{num(de(i))} {i.un}</b></p>)}{ficam.length > 0 && <p className="mt-2 border-t border-border pt-2 text-sm text-muted-foreground">Ficam para buscar depois: {ficam.map((i) => `${num(r3(i.saldo - de(i)))} ${i.un} de ${i.descricao}`).join(", ")}.</p>}</section>
      <label className="block space-y-1 font-semibold">Nome de quem retira<input value={v.pessoa} maxLength={120} autoComplete="off" onChange={(e) => mudar({ pessoa: e.target.value })} className={cn(CAIXA, "font-normal")} /></label>
      <label className="block space-y-1 font-semibold">Placa do veículo<input value={v.placa} maxLength={10} autoComplete="off" autoCapitalize="characters" onChange={(e) => mudar({ placa: e.target.value.toUpperCase() })} className={cn(CAIXA, "font-normal uppercase")} /></label>
      <Fotografar titulo="Fotos da retirada" tipos={["Material no veículo", "Vale ou guia assinada"]} fotos={v.fotos} mudar={(fotos) => mudar({ fotos })} obrigatoria={eu.fotoObrigatoria} />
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
      <Fotografar titulo="Foto do material" tipos={["Voltou ao pátio"]} fotos={v.fotos} mudar={(fotos) => mudar({ fotos })} obrigatoria={eu.fotoObrigatoria} />
      <Erro>{msg}</Erro>
      <button type="button" disabled={indo || semFoto} className={cn(AZUL, "w-full")} onClick={() => void confirmar()}>{indo ? "Enviando…" : semFoto ? "Falta 1 foto" : "Confirmar que voltou"}</button>
    </article>
  );
}
