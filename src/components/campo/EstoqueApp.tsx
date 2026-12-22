"use client";

// App do estoquista › Estoque: disponível, dar entrada, corrigir e inventário.
import { useState } from "react";
import { Check, ClipboardList, Plus } from "lucide-react";
import { Pilula } from "@/components/pdv/Pecas";
import type { FotoPronta } from "@/lib/pdv/foto";
import { cn } from "@/lib/utils";
import { AZUL, Barra, BRANCO, CAIXA, CARTAO, Erro, Escolha, Fotografar, hora, Nota, num, Observacao, Quantidade, r3, semAcento, Tela, useCampo, useDados, useRascunho, Vazio } from "./ui";

type Produto = { id: string; codigo: string; descricao: string; un: string; categoria: string | null; patio: number; vendido: number; disponivel: number; locais: Record<string, number> };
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
export function Inventario({ voltar }: Pick<Nav, "voltar">) {
  const { enviar, avisar } = useCampo();
  const { dados, erro } = useDados<Saldos>("/api/pdv/app/estoque");
  const { v, mudar, limpar, pronto } = useRascunho("inventario", () => ({ chave: crypto.randomUUID() as string, local: "", cont: {} as Record<string, { q: number; em: string }>, mais: [] as string[], obs: "", fotos: [] as FotoPronta[] }));
  const [aberto, setAberto] = useState<string | null>(null);
  const [q, setQ] = useState(0);
  const [busca, setBusca] = useState<string | null>(null);
  const [conf, setConf] = useState<Conferido[] | "semRede" | null>(null);
  const [trocando, setTrocando] = useState(false);
  const [indo, setIndo] = useState(false);
  const [msg, setMsg] = useState("");
  if (!dados || !pronto) return <Tela titulo="Inventário" voltar={voltar}><Erro>{erro}</Erro></Tela>;
  const local = dados.locais.find((l) => l.id === v.local);
  if (!local) return <Tela titulo="Inventário" sub="Onde você vai contar?" voltar={voltar}><Escolha valor="" mudar={(x) => mudar({ local: x })} opcoes={dados.locais.map((l) => { const n = dados.produtos.filter((p) => l.id in p.locais).length; return { v: l.id, t: l.nome, d: `${n} ${n === 1 ? "produto" : "produtos"}` }; })} /></Tela>;
  if (busca !== null) return <Tela titulo="Contar outro produto" voltar={() => setBusca(null)}><input type="search" autoFocus aria-label="Buscar produto" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Produto ou código" className={CAIXA} /><ul className="divide-y divide-border rounded-xl border border-border bg-card">{dados.produtos.filter((p) => !(local.id in p.locais) && !v.mais.includes(p.id) && (local.categorias.length === 0 || !p.categoria || local.categorias.includes(p.categoria)) && bate(p, busca)).slice(0, 60).map((p) => <li key={p.id}><button type="button" className="min-h-14 w-full px-4 py-2 text-left font-semibold active:bg-muted" onClick={() => { mudar({ mais: [...v.mais, p.id] }); setQ(0); setAberto(p.id); setBusca(null); }}>{p.descricao}</button></li>)}</ul></Tela>;
  const prods = dados.produtos.filter((p) => local.id in p.locais || v.mais.includes(p.id));
  const contados = Object.keys(v.cont).length;
  // Trocar de local recomeça: a contagem de um local não vale para outro.
  const recomecar = () => { mudar({ chave: crypto.randomUUID(), local: "", cont: {}, mais: [], obs: "", fotos: [] }); setAberto(null); setQ(0); setTrocando(false); };
  if (trocando) return (
    <Tela titulo="Trocar local?" sub={local.nome} voltar={() => setTrocando(false)} rodape={<><button type="button" className={BRANCO} onClick={() => setTrocando(false)}>Continuar contando</button><button type="button" className={cn(AZUL, "bg-red-700 active:bg-red-800")} onClick={recomecar}>Apagar e trocar</button></>}>
      <Nota>Você já contou {contados} {contados === 1 ? "produto" : "produtos"} em {local.nome}. Trocar de local apaga essa contagem.</Nota>
    </Tela>
  );
  const feitos = prods.filter((p) => v.cont[p.id]), atual = aberto ?? prods.find((p) => !v.cont[p.id])?.id;
  const itens = Object.entries(v.cont).map(([itemId, x]) => ({ itemId, contado: x.q, contadoEm: x.em }));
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
  if (conf) { const dif = conf === "semRede" ? [] : conf.filter((c) => c.diferenca !== 0); return (
    <Tela titulo="Diferenças" sub={`${local.nome} · ${itens.length} ${itens.length === 1 ? "produto contado" : "produtos contados"}`} voltar={() => setConf(null)} rodape={<button type="button" disabled={indo} className={AZUL} onClick={() => void mandar()}>{indo ? "Enviando…" : "Enviar para o gerente"}</button>}>
      {conf === "semRede" ? <Nota>Sem internet, não dá para comparar com o sistema agora. Pode enviar assim: o gerente vê as diferenças.</Nota> : <div className="flex gap-2"><Pilula cor="verde">{conf.length - dif.length} {conf.length - dif.length === 1 ? "certo" : "certos"}</Pilula>{dif.length > 0 && <Pilula cor="amarelo">{dif.length} com diferença</Pilula>}</div>}
      {dif.map((c) => <article key={c.itemId} className={cn(CARTAO, "space-y-3")}><div className="flex justify-between gap-3"><div><h2 className="font-bold">{c.descricao}</h2><p className="text-sm text-muted-foreground">Sistema {num(c.sistema)} · contado {num(c.contado)}</p></div><b className={cn("whitespace-nowrap text-lg", c.diferenca < 0 && "text-danger")}>{c.diferenca > 0 ? "+" : ""}{num(c.diferenca)} {c.un}</b></div><button type="button" className={cn(BRANCO, "w-full")} onClick={() => { setQ(0); setAberto(c.itemId); const cont = { ...v.cont }; delete cont[c.itemId]; mudar({ cont }); setConf(null); }}>Contar de novo</button></article>)}
      <label className="block space-y-1 font-semibold">Observação<input value={v.obs} maxLength={300} onChange={(e) => mudar({ obs: e.target.value })} className={cn(CAIXA, "font-normal")} /></label>
      <Fotografar titulo="Fotos (se precisar)" tipos={["Contagem"]} fotos={v.fotos} mudar={(fotos) => mudar({ fotos })} obrigatoria={false} />
      <Nota>O saldo só muda depois que o gerente aprovar.</Nota><Erro>{msg}</Erro>
    </Tela>); }
  return (
    <Tela titulo="Inventário" sub={`${local.nome} · ${feitos.length} de ${prods.length} contados`} voltar={voltar} acao={<button type="button" className={BRANCO} onClick={() => (contados ? setTrocando(true) : recomecar())}>Trocar local</button>} rodape={<button type="button" disabled={indo || !feitos.length} className={AZUL} onClick={() => void conferir()}>{indo ? "Conferindo…" : !feitos.length ? "Conte ao menos um produto" : feitos.length < prods.length ? `Conferir só os ${feitos.length} contados` : "Conferir contagem"}</button>}>
      <Barra feitos={feitos.length} total={prods.length} />
      {prods.map((p) => { const c = v.cont[p.id]; return p.id === atual ? (
        <article key={p.id} className={cn(CARTAO, "space-y-3 border-2 border-blue-700")}><div><h2 className="font-bold">{p.descricao}</h2><p className="text-sm text-muted-foreground">Quantos você contou?</p></div><Quantidade key={p.id} valor={q} mudar={setQ} un={p.un} rotulo={`Contado de ${p.descricao}`} /><button type="button" className={cn(AZUL, "w-full")} onClick={() => { mudar({ cont: { ...v.cont, [p.id]: { q, em: new Date().toISOString() } } }); setQ(0); setAberto(null); }}>Confirmar contagem</button></article>
      ) : <button key={p.id} type="button" onClick={() => { setQ(c?.q ?? 0); setAberto(p.id); }} className={cn("flex min-h-14 w-full items-center gap-3 rounded-2xl border px-4 py-2 text-left", c ? "border-green-600 bg-green-50 dark:bg-green-500/10" : "border-border bg-card")}>{c && <Check className="h-5 w-5 shrink-0 text-green-700" />}<b className="min-w-0 flex-1">{p.descricao}</b><span className={c ? "whitespace-nowrap font-bold" : "whitespace-nowrap text-sm text-muted-foreground"}>{c ? `${num(c.q)} ${p.un}` : "A contar"}</span></button>; })}
      <button type="button" className={cn(BRANCO, "w-full")} onClick={() => setBusca("")}><Plus className="h-5 w-5" />Contar outro produto</button>
      <p className="text-sm text-muted-foreground">O saldo do sistema não aparece, para não influenciar a contagem.</p><Erro>{msg}</Erro>
    </Tela>
  );
}
