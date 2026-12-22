"use client";

// App do estoquista › Estoque: disponível, dar entrada, corrigir e inventário.
import { useState } from "react";
import { Check, ClipboardList, Plus } from "lucide-react";
import { Pilula } from "@/components/pdv/Pecas";
import type { FotoPronta } from "@/lib/pdv/foto";
import { cn } from "@/lib/utils";
import { AZUL, Barra, BRANCO, CAIXA, CARTAO, Erro, Escolha, Fotografar, hora, Nota, num, Observacao, Quantidade, r3, semAcento, Tela, useCampo, useDados, useRascunho, Vazio } from "./ui";

type Produto = { id: string; codigo: string; descricao: string; un: string; unidades?: { sigla: string; fator: number }[]; categoria: string | null; patio: number; vendido: number; disponivel: number; locais: Record<string, number> };
type Saldos = { locais: { id: string; nome: string; categorias: string[] }[]; produtos: Produto[]; em: string };
type Entrada = { id: string; em: string; quem: string; item: string; un: string; local: string; origem: string; quantidade: number; original: number | null; podeCorrigir: boolean };
type Nav = { abrir: (t: string, id: string) => void; voltar: () => void };
const bate = (p: Produto, q: string) => semAcento(`${p.descricao} ${p.codigo}`).includes(semAcento(q.trim()));

export function Estoque({ abrir }: Nav) {
  const { dados, erro, velho } = useDados<Saldos>("/api/pdv/app/estoque");
  const entradas = useDados<Entrada[]>("/api/pdv/app/entradas");
  const [q, setQ] = useState("");
  const [todos, setTodos] = useState(false);
  const com = dados?.produtos.filter((p) => p.patio !== 0 || p.vendido !== 0) ?? [];
  const lista = (q ? dados?.produtos.filter((p) => bate(p, q)) ?? [] : todos ? dados?.produtos ?? [] : com).slice(0, 200);
  return (
    <Tela titulo="Estoque" sub={velho && dados ? `Leitura das ${hora(dados.em)}, sem internet` : "Disponível para vender"}>
      <div className="grid grid-cols-2 gap-2"><button type="button" className={AZUL} onClick={() => abrir("entrada", "nova")}><Plus className="h-5 w-5" />Dar entrada</button><button type="button" className={BRANCO} onClick={() => abrir("inventario", "novo")}><ClipboardList className="h-5 w-5" />Inventário</button></div>
      <input type="search" aria-label="Buscar produto" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Produto ou código" className={CAIXA} />
      <Erro>{erro}</Erro>
      {dados && (lista.length === 0 ? <Vazio>{q ? "Nenhum produto com esse nome." : "Nenhum produto com saldo."}</Vazio> : <ul className="divide-y divide-border rounded-xl border border-border bg-card">{lista.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2"><span className="min-w-0"><b className="block">{p.descricao}</b><span className="text-sm text-muted-foreground">{p.codigo}</span></span><span className="whitespace-nowrap text-right"><b className={cn("tabular-nums", p.disponivel < 0 && "text-danger")}>{num(p.disponivel)} {p.un}</b><span className="block text-sm text-muted-foreground">no pátio {num(p.patio)}</span></span></li>)}</ul>)}
      <p className="text-sm text-muted-foreground">Disponível é o que está no pátio menos o que já foi vendido.</p>
      {!q && !todos && (dados?.produtos.length ?? 0) > com.length && <button type="button" className={cn(BRANCO, "w-full")} onClick={() => setTodos(true)}>Mostrar também os zerados</button>}
      <button type="button" className={cn(BRANCO, "w-full")} onClick={() => abrir("entradas", "hoje")}>Entradas de hoje{entradas.dados ? ` (${entradas.dados.length})` : ""}</button>
    </Tela>
  );
}

const LOCAL = "campo-local";
const ultimoLocal = () => { try { return localStorage.getItem(LOCAL) ?? ""; } catch { return ""; } };
export function DarEntrada({ voltar }: Pick<Nav, "voltar">) {
  const { eu, enviar, avisar } = useCampo();
  const { dados, erro } = useDados<Saldos>("/api/pdv/app/estoque");
  const { v, mudar, limpar, pronto } = useRascunho("entrada", () => ({ chave: crypto.randomUUID() as string, origem: "PRODUCAO" as "PRODUCAO" | "FORNECEDOR", itemId: "", local: "", quantidade: 0, documento: "", obs: "", fotos: [] as FotoPronta[] }));
  const [escolhendo, setEscolhendo] = useState(false);
  const [q, setQ] = useState("");
  const [alerta, setAlerta] = useState("");
  const [indo, setIndo] = useState(false);
  const [msg, setMsg] = useState("");
  if (!dados || !pronto) return <Tela titulo="Dar entrada" voltar={voltar}><Erro>{erro}</Erro></Tela>;
  const p = dados.produtos.find((x) => x.id === v.itemId);
  const cat = v.origem === "PRODUCAO" ? "PRODUTO_ACABADO" : p?.categoria;
  const locais = dados.locais.filter((l) => !cat || l.categorias.length === 0 || l.categorias.includes(cat));
  const local = locais.find((l) => l.id === v.local) ?? locais.find((l) => l.id === ultimoLocal()) ?? (locais.length === 1 ? locais[0] : undefined);
  if (escolhendo) { const lista = dados.produtos.filter((x) => (v.origem !== "PRODUCAO" || x.categoria === "PRODUTO_ACABADO") && bate(x, q)).slice(0, 100); return (
    <Tela titulo="Qual produto?" voltar={() => setEscolhendo(false)}><input type="search" autoFocus aria-label="Buscar produto" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Produto ou código" className={CAIXA} />
      {lista.length === 0 ? <Vazio>Nenhum produto {v.origem === "PRODUCAO" ? "de produção " : ""}com esse nome.</Vazio> : <ul className="divide-y divide-border rounded-xl border border-border bg-card">{lista.map((x) => <li key={x.id}><button type="button" className="min-h-14 w-full px-4 py-2 text-left active:bg-muted" onClick={() => { mudar({ itemId: x.id }); setEscolhendo(false); setQ(""); }}><b className="block">{x.descricao}</b><span className="text-sm text-muted-foreground">{x.codigo}</span></button></li>)}</ul>}</Tela>); }
  async function salvar(confirmou: boolean) {
    setIndo(true); setMsg("");
    const r = await enviar({ chave: v.chave, rotulo: `Entrada de ${num(v.quantidade)} ${p!.un} de ${p!.descricao}`, url: "/api/pdv/app/entradas", metodo: "POST", fotos: v.fotos, body: { chave: v.chave, feitoEm: new Date().toISOString(), fotos: v.fotos.length, app: true, observacao: v.obs?.trim() || null, origem: v.origem, itemId: v.itemId, localEstoqueId: local!.id, quantidade: v.quantidade, documento: v.documento || null, confirmouAlerta: confirmou } });
    setIndo(false);
    if (!r.ok) { if (r.codigo === "ALERTA") setAlerta(r.erro.replace(/ Confira a quantidade.*/, "")); else { setAlerta(""); setMsg(r.erro); } return; }
    try { localStorage.setItem(LOCAL, local!.id); } catch { /* só conveniência */ }
    await limpar(); avisar(r.guardado ? "Entrada guardada no celular. Envia quando a internet voltar." : `Entrada de ${num(v.quantidade)} ${p!.un} de ${p!.descricao} registrada.`); voltar();
  }
  if (alerta && p) return (
    <Tela titulo="Dar entrada" sub={p.descricao} voltar={() => setAlerta("")}>
      <section className={cn(CARTAO, "space-y-4")}><h2 className="text-2xl font-bold">{num(v.quantidade)} {p.un} está certo?</h2><p>{alerta}</p><Nota><span className="flex justify-between text-base"><span>Você digitou</span><b>{num(v.quantidade)} {p.un}</b></span></Nota>
        <button type="button" className={cn(AZUL, "w-full")} onClick={() => setAlerta("")}>Corrigir a quantidade</button><button type="button" disabled={indo} className={cn(BRANCO, "w-full")} onClick={() => void salvar(true)}>{indo ? "Enviando…" : "Está certo, salvar"}</button></section>
      <p className="text-sm text-muted-foreground">Se confirmar, a entrada é salva e o gerente recebe um aviso.</p>
    </Tela>
  );
  const semFoto = eu.fotoObrigatoria && !v.fotos.length;
  const falta = !p ? "Escolha o produto" : !(v.quantidade > 0) ? "Diga a quantidade" : !local ? "Escolha o local" : semFoto ? "Falta 1 foto" : "";
  return (
    <Tela titulo="Dar entrada" sub="Material que chegou no pátio" voltar={voltar} rodape={<button type="button" disabled={indo || !!falta} className={AZUL} onClick={() => void salvar(false)}>{indo ? "Enviando…" : falta || `Dar entrada de ${num(v.quantidade)} ${p!.un}`}</button>}>
      <p className="font-semibold">De onde veio?</p>
      <Escolha lado valor={v.origem} mudar={(origem) => mudar({ origem, itemId: origem === "PRODUCAO" && p?.categoria !== "PRODUTO_ACABADO" ? "" : v.itemId })} opcoes={[{ v: "PRODUCAO", t: "Produção" }, { v: "FORNECEDOR", t: "Fornecedor" }]} />
      <div className="space-y-1"><p className="font-semibold">Produto</p><button type="button" className={cn(CAIXA, "h-auto min-h-12 py-2 text-left", p ? "font-semibold" : "text-muted-foreground")} onClick={() => setEscolhendo(true)}>{p?.descricao ?? "Escolher produto"}</button></div>
      <section className={cn(CARTAO, "space-y-3")}><p className="font-semibold">Quantidade</p><Quantidade valor={v.quantidade} mudar={(quantidade) => mudar({ quantidade })} un={p?.un ?? ""} rotulo="Quantidade" /></section>
      <div className="space-y-2"><p className="font-semibold">Local</p>{locais.length === 0 ? <Nota>Nenhum local desta loja aceita este produto. Fale com o escritório.</Nota> : <Escolha valor={local?.id ?? ""} mudar={(x) => mudar({ local: x })} opcoes={locais.map((l) => ({ v: l.id, t: l.nome }))} />}</div>
      {v.origem === "FORNECEDOR" && <label className="block space-y-1 font-semibold">Número da nota do fornecedor<input inputMode="numeric" value={v.documento} maxLength={60} onChange={(e) => mudar({ documento: e.target.value })} className={cn(CAIXA, "font-normal")} /></label>}
      <Fotografar titulo="Foto do material" tipos={["Material no pátio", ...(v.origem === "FORNECEDOR" ? ["Nota do fornecedor"] : [])]} fotos={v.fotos} mudar={(fotos) => mudar({ fotos })} obrigatoria={eu.fotoObrigatoria} />
      <Observacao valor={v.obs ?? ""} mudar={(obs) => mudar({ obs })} />
      <Erro>{msg}</Erro>
    </Tela>
  );
}

export function EntradasDeHoje({ abrir, voltar }: Nav) {
  const { dados, erro, carregar } = useDados<Entrada[]>("/api/pdv/app/entradas");
  const [sel, setSel] = useState<Entrada | null>(null);
  if (sel) return <Corrigir e={sel} voltar={() => { setSel(null); void carregar(); }} />;
  return (
    <Tela titulo="Entradas de hoje" voltar={voltar} rodape={<button type="button" className={AZUL} onClick={() => abrir("entrada", "nova")}><Plus className="h-5 w-5" />Nova entrada</button>}>
      <Erro>{erro}</Erro>{dados?.length === 0 && <Vazio>Nenhuma entrada hoje.</Vazio>}
      {dados?.map((e) => <article key={e.id} className={cn(CARTAO, "space-y-2")}><div className="flex justify-between gap-3"><div><h2 className="font-bold">{e.item}</h2><p className="text-sm text-muted-foreground">{hora(e.em)} · {e.local} · {e.quem}</p></div><p className="whitespace-nowrap text-right text-lg font-bold">{num(e.quantidade)} {e.un}{e.original != null && <span className="block text-sm font-normal text-muted-foreground">era {num(e.original)}</span>}</p></div>
        <div className="flex items-center justify-between"><Pilula cor="azul">{e.origem === "PRODUCAO" ? "Produção" : "Fornecedor"}</Pilula>{e.quantidade === 0 ? <span className="text-sm text-muted-foreground">Cancelada</span> : e.podeCorrigir ? <button type="button" className={BRANCO} onClick={() => setSel(e)}>Corrigir</button> : <span className="text-sm text-muted-foreground">Só quem lançou corrige</span>}</div></article>)}
    </Tela>
  );
}
const NAO_HOUVE = "Esta entrada não existiu";
function Corrigir({ e, voltar }: { e: Entrada; voltar: () => void }) {
  const { enviar, avisar } = useCampo();
  const [chave] = useState(() => crypto.randomUUID());
  const [q, setQ] = useState(e.quantidade);
  const [motivo, setMotivo] = useState("");
  const [indo, setIndo] = useState(false);
  const [msg, setMsg] = useState("");
  const fica = motivo === NAO_HOUVE ? 0 : q, dif = r3(fica - e.quantidade);
  async function salvar() { setIndo(true); setMsg(""); const r = await enviar({ chave, rotulo: `Correção da entrada de ${e.item}`, url: "/api/pdv/app/entradas", metodo: "PATCH", fotos: [], body: { id: e.id, quantidade: fica, motivo, chave } }); setIndo(false); if (r.ok) { avisar(r.guardado ? "Correção guardada no celular." : "Entrada corrigida."); voltar(); } else setMsg(r.erro); }
  return (
    <Tela titulo="Corrigir entrada" sub={`${e.item} · ${hora(e.em)}`} voltar={voltar} rodape={<button type="button" disabled={indo || !motivo || dif === 0} className={AZUL} onClick={() => void salvar()}>{indo ? "Enviando…" : "Salvar correção"}</button>}>
      <section className={cn(CARTAO, "space-y-3")}><p className="flex justify-between"><span>Foi lançado</span><b>{num(e.quantidade)} {e.un}</b></p>{motivo !== NAO_HOUVE && <><p className="font-semibold">Quantidade certa</p><Quantidade valor={q} mudar={setQ} un={e.un} rotulo="Quantidade certa" /></>}<p className="flex justify-between border-t border-border pt-3"><span>O estoque muda</span><b className={dif < 0 ? "text-danger" : ""}>{dif > 0 ? "+" : ""}{num(dif)} {e.un}</b></p></section>
      <p className="font-semibold">O que aconteceu?</p>
      <Escolha valor={motivo} mudar={setMotivo} opcoes={[{ v: "Digitei errado", t: "Digitei errado" }, { v: "Contei errado", t: "Contei errado" }, { v: NAO_HOUVE, t: NAO_HOUVE, d: "Cancela a entrada toda" }]} />
      <p className="text-sm text-muted-foreground">Fica registrado o valor de antes, o de depois e quem corrigiu.</p><Erro>{msg}</Erro>
    </Tela>
  );
}

type Conferido = { itemId: string; descricao: string; un: string; contado: number; sistema: number; diferenca: number };
type Contagem = { q: number; em: string; u?: string; qu?: number; soltas?: number };
const unidadesDe = (p: Produto) => (p.unidades?.length ? p.unidades : [{ sigla: p.un, fator: 1 }]);
// Começa pelo palete quando o produto tem: é assim que se conta no pátio.
const unidadeInicial = (p: Produto, c?: Contagem) => unidadesDe(p).find((u) => u.sigla === c?.u) ?? unidadesDe(p).find((u) => /^PLT$|palete/i.test(u.sigla)) ?? unidadesDe(p)[0];
const comoContou = (p: Produto, c: Contagem) => (c.u && c.u !== p.un ? `${num(c.qu ?? 0)} ${c.u}${c.soltas ? ` + ${num(c.soltas)} ${p.un}` : ""}` : `${num(c.q)} ${p.un}`);

function Contar({ p, c, salvar }: { p: Produto; c?: Contagem; salvar: (c: Contagem) => void }) {
  const us = unidadesDe(p);
  const [u, setU] = useState(() => unidadeInicial(p, c));
  const [q, setQ] = useState(() => (c ? (c.u && c.u !== p.un ? c.qu ?? 0 : c.q) : 0));
  const [soltas, setSoltas] = useState(() => c?.soltas ?? 0);
  const inteira = u.fator === 1, base = r3(q * u.fator + (inteira ? 0 : soltas));
  return (
    <article className={cn(CARTAO, "space-y-3 border-2 border-blue-700")}>
      <div><h2 className="font-bold">{p.descricao}</h2><p className="text-sm text-muted-foreground">Quantos você contou?</p></div>
      {us.length > 1 && <div role="group" aria-label="Unidade da contagem" className="flex gap-2">{us.map((x) => (
        <button key={x.sigla} type="button" aria-pressed={x.sigla === u.sigla} onClick={() => { setU(x); setQ(0); setSoltas(0); }} className={cn("min-h-11 flex-1 rounded-lg border-2 px-2 font-bold", x.sigla === u.sigla ? "border-blue-700 bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-blue-200" : "border-border bg-card")}>
          {x.sigla}{x.fator !== 1 && <span className="block text-xs font-normal text-muted-foreground">{num(x.fator)} {p.un}</span>}</button>))}</div>}
      <Quantidade key={`${p.id}-${u.sigla}`} valor={q} mudar={setQ} un={u.sigla} rotulo={`Contado de ${p.descricao}`} />
      {!inteira && <><p className="text-sm font-semibold">Mais as soltas <span className="font-normal text-muted-foreground">fora dos {u.sigla}</span></p>
        <Quantidade key={`${p.id}-soltas`} valor={soltas} mudar={setSoltas} un={p.un} rotulo={`Soltas de ${p.descricao}`} />
        <p className="text-sm">Total <b>{num(base)} {p.un}</b> <span className="text-muted-foreground">({num(q)} × {num(u.fator)}{soltas ? ` + ${num(soltas)}` : ""})</span></p></>}
      <button type="button" className={cn(AZUL, "w-full")} onClick={() => salvar({ q: base, em: new Date().toISOString(), u: u.sigla, qu: q, soltas: inteira ? 0 : soltas })}>Confirmar contagem</button>
    </article>
  );
}

export function Inventario({ voltar }: Pick<Nav, "voltar">) {
  const { enviar, avisar } = useCampo();
  const { dados, erro } = useDados<Saldos>("/api/pdv/app/estoque");
  const { v, mudar, limpar, pronto } = useRascunho("inventario", () => ({ chave: crypto.randomUUID() as string, local: "", cont: {} as Record<string, Contagem>, mais: [] as string[], obs: "", fotos: [] as FotoPronta[] }));
  const [aberto, setAberto] = useState<string | null>(null);
  const [busca, setBusca] = useState<string | null>(null);
  const [conf, setConf] = useState<Conferido[] | "semRede" | null>(null);
  const [trocando, setTrocando] = useState(false);
  const [indo, setIndo] = useState(false);
  const [msg, setMsg] = useState("");
  if (!dados || !pronto) return <Tela titulo="Inventário" voltar={voltar}><Erro>{erro}</Erro></Tela>;
  const local = dados.locais.find((l) => l.id === v.local);
  if (!local) return <Tela titulo="Inventário" sub="Onde você vai contar?" voltar={voltar}><Escolha valor="" mudar={(x) => mudar({ local: x })} opcoes={dados.locais.map((l) => { const n = dados.produtos.filter((p) => l.id in p.locais).length; return { v: l.id, t: l.nome, d: `${n} ${n === 1 ? "produto" : "produtos"}` }; })} /></Tela>;
  if (busca !== null) return <Tela titulo="Contar outro produto" voltar={() => setBusca(null)}><input type="search" autoFocus aria-label="Buscar produto" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Produto ou código" className={CAIXA} /><ul className="divide-y divide-border rounded-xl border border-border bg-card">{dados.produtos.filter((p) => !(local.id in p.locais) && !v.mais.includes(p.id) && (local.categorias.length === 0 || !p.categoria || local.categorias.includes(p.categoria)) && bate(p, busca)).slice(0, 60).map((p) => <li key={p.id}><button type="button" className="min-h-14 w-full px-4 py-2 text-left font-semibold active:bg-muted" onClick={() => { mudar({ mais: [...v.mais, p.id] }); setAberto(p.id); setBusca(null); }}>{p.descricao}</button></li>)}</ul></Tela>;
  const prods = dados.produtos.filter((p) => local.id in p.locais || v.mais.includes(p.id));
  const contados = Object.keys(v.cont).length;
  // Trocar de local recomeça: a contagem de um local não vale para outro.
  const recomecar = () => { mudar({ chave: crypto.randomUUID(), local: "", cont: {}, mais: [], obs: "", fotos: [] }); setAberto(null); setTrocando(false); };
  if (trocando) return (
    <Tela titulo="Trocar local?" sub={local.nome} voltar={() => setTrocando(false)} rodape={<><button type="button" className={BRANCO} onClick={() => setTrocando(false)}>Continuar contando</button><button type="button" className={cn(AZUL, "bg-red-700 active:bg-red-800")} onClick={recomecar}>Apagar e trocar</button></>}>
      <Nota>Você já contou {contados} {contados === 1 ? "produto" : "produtos"} em {local.nome}. Trocar de local apaga essa contagem.</Nota>
    </Tela>
  );
  const feitos = prods.filter((p) => v.cont[p.id]), faltam = prods.filter((p) => !v.cont[p.id]), atual = aberto ?? faltam[0]?.id;
  const itens = Object.entries(v.cont).map(([itemId, x]) => ({ itemId, contado: x.q, contadoEm: x.em }));
  const contarDeNovo = (id: string) => { setAberto(id); const cont = { ...v.cont }; delete cont[id]; mudar({ cont }); setConf(null); };
  async function conferir() {
    setIndo(true); setMsg("");
    try { const r = await fetch("/api/pdv/app/inventario", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "conferir", localEstoqueId: local!.id, itens }) }); const j = await r.json(); if (r.ok) setConf(j.data); else setMsg(j.error ?? "Tente de novo."); } catch { setConf("semRede"); }
    setIndo(false);
  }
  async function mandar() {
    setIndo(true); setMsg("");
    const r = await enviar({ chave: v.chave, rotulo: `Inventário de ${local!.nome}`, url: "/api/pdv/app/inventario", metodo: "POST", fotos: v.fotos, body: { acao: "enviar", chave: v.chave, localEstoqueId: local!.id, itens, obs: v.obs || null } });
    setIndo(false);
    if (!r.ok) { setMsg(r.erro); return; }
    await limpar(); avisar(r.guardado ? "Contagem guardada no celular. Envia quando a internet voltar." : "Contagem enviada ao gerente."); voltar();
  }
  if (conf) {
    const de = (id: string) => (conf === "semRede" ? undefined : conf.find((c) => c.itemId === id));
    const dif = feitos.filter((p) => (de(p.id)?.diferenca ?? 0) !== 0);
    return (
      <Tela titulo="Resumo do inventário" sub={`${local.nome} · confira antes de enviar`} voltar={() => setConf(null)} rodape={<><button type="button" className={BRANCO} onClick={() => setConf(null)}>Voltar</button><button type="button" disabled={indo} className={AZUL} onClick={() => void mandar()}>{indo ? "Enviando…" : "Confirmar e enviar"}</button></>}>
        <div className="flex flex-wrap gap-2"><Pilula cor="verde">{feitos.length} {feitos.length === 1 ? "contado" : "contados"}</Pilula>{conf !== "semRede" && <Pilula cor={dif.length ? "amarelo" : "verde"}>{dif.length ? `${dif.length} com diferença` : "nenhuma diferença"}</Pilula>}{faltam.length > 0 && <Pilula cor="cinza">{faltam.length} sem contar</Pilula>}</div>
        {conf === "semRede" && <Nota>Sem internet, não dá para comparar com o sistema agora. Pode enviar assim: o gerente vê as diferenças.</Nota>}
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">{feitos.map((p) => { const c = v.cont[p.id], x = de(p.id), u = unidadesDe(p).find((y) => y.sigla === c.u); return (
          <li key={p.id} className="space-y-1 px-3 py-2">
            <div className="flex items-start justify-between gap-3"><b className="min-w-0">{p.descricao}</b>{x && <b className={cn("whitespace-nowrap tabular-nums", x.diferenca < 0 ? "text-danger" : x.diferenca > 0 ? "text-amber-700 dark:text-amber-300" : "text-green-700 dark:text-green-400")}>{x.diferenca === 0 ? "certo" : `${x.diferenca > 0 ? "+" : ""}${num(x.diferenca)} ${p.un}`}</b>}</div>
            <p className="text-sm">Contado <b>{comoContou(p, c)}</b>{u && u.fator !== 1 && <> = {num(c.q)} {p.un}</>}{x && <span className="text-muted-foreground"> · sistema {num(x.sistema)} {p.un}{u && u.fator !== 1 && <> ({num(r3(x.sistema / u.fator))} {u.sigla})</>}</span>}</p>
            <button type="button" onClick={() => contarDeNovo(p.id)} className="text-sm font-semibold text-blue-700 dark:text-blue-300">Contar de novo</button>
          </li>); })}</ul>
        {faltam.length > 0 && <section className="space-y-1"><p className="font-semibold">Sem contar <span className="font-normal text-muted-foreground">o saldo deles não muda</span></p><p className="text-sm text-muted-foreground">{faltam.map((p) => p.descricao).join(" · ")}</p></section>}
        <label className="block space-y-1 font-semibold">Observação<input value={v.obs} maxLength={300} onChange={(e) => mudar({ obs: e.target.value })} className={cn(CAIXA, "font-normal")} /></label>
        <Fotografar titulo="Fotos (se precisar)" tipos={["Contagem"]} fotos={v.fotos} mudar={(fotos) => mudar({ fotos })} obrigatoria={false} />
        <Nota>O saldo só muda depois que o gerente aprovar.</Nota><Erro>{msg}</Erro>
      </Tela>
    );
  }
  return (
    <Tela titulo="Inventário" sub={`${local.nome} · ${feitos.length} de ${prods.length} contados`} voltar={voltar} acao={<button type="button" className={BRANCO} onClick={() => (contados ? setTrocando(true) : recomecar())}>Trocar local</button>} rodape={<button type="button" disabled={indo || !feitos.length} className={AZUL} onClick={() => void conferir()}>{indo ? "Conferindo…" : !feitos.length ? "Conte ao menos um produto" : "Ver resumo"}</button>}>
      <Barra feitos={feitos.length} total={prods.length} />
      {prods.map((p) => { const c = v.cont[p.id]; return p.id === atual ? (
        <Contar key={p.id} p={p} c={c} salvar={(x) => { mudar({ cont: { ...v.cont, [p.id]: x } }); setAberto(null); }} />
      ) : <button key={p.id} type="button" onClick={() => setAberto(p.id)} className={cn("flex min-h-14 w-full items-center gap-3 rounded-2xl border px-4 py-2 text-left", c ? "border-green-600 bg-green-50 dark:bg-green-500/10" : "border-border bg-card")}>{c && <Check className="h-5 w-5 shrink-0 text-green-700" />}<b className="min-w-0 flex-1">{p.descricao}</b><span className={c ? "whitespace-nowrap font-bold" : "whitespace-nowrap text-sm text-muted-foreground"}>{c ? comoContou(p, c) : "A contar"}</span></button>; })}
      <button type="button" className={cn(BRANCO, "w-full")} onClick={() => setBusca("")}><Plus className="h-5 w-5" />Contar outro produto</button>
      <p className="text-sm text-muted-foreground">O saldo do sistema não aparece, para não influenciar a contagem.</p><Erro>{msg}</Erro>
    </Tela>
  );
}
