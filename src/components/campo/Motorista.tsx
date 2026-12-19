"use client";

// App do motorista: só as cargas dele, entrega por entrega, e o dinheiro a entregar.
import { useState } from "react";
import { Check, MapPin, Phone, X } from "lucide-react";
import { Pilula } from "@/components/pdv/Pecas";
import type { CargaPdv, EntregaPdv } from "@/lib/pdv/tipos-expedicao";
import type { FotoPronta } from "@/lib/pdv/foto";
import { cn, formatBRL, parseDecimal } from "@/lib/utils";
import { saidaPrevista, useCargas } from "./Estoquista";
import { AZUL, Barra, BRANCO, CAIXA, CARTAO, Erro, Escolha, Fotografar, hora, Nota, num, Quantidade, r3, Tela, useCampo, useRascunho, Vazio, VERDE } from "./ui";

type Nav = { abrir: (t: string, id: string) => void; voltar: () => void };
const aFazer = (c: CargaPdv) => c.entregas.filter((e) => e.status === "SAIU_PARA_ENTREGA");
const vivas = (c: CargaPdv) => c.entregas.filter((e) => c.status !== "NA_RUA" || e.status !== "PENDENTE");

export function MinhasCargas({ abrir, acao }: Nav & { acao: React.ReactNode }) {
  const { eu, enviar, avisar } = useCampo();
  const { cargas, erro } = useCargas(true);
  const [indo, setIndo] = useState("");
  const [msg, setMsg] = useState("");
  const lista = cargas?.filter((c) => c.status !== "ENCERRADA") ?? [];
  const ordem = { NA_RUA: 0, CARREGADA: 1, MONTADA: 2, ENCERRADA: 3 };
  async function sair(c: CargaPdv) {
    setIndo(c.id); setMsg("");
    const chave = crypto.randomUUID();
    const r = await enviar({ chave, rotulo: `Saída do ${c.numero}`, url: `/api/pdv/cargas/${c.id}`, metodo: "POST", fotos: [], efeito: { t: "saiu", cargaId: c.id }, body: { acao: "sair", chave, feitoEm: new Date().toISOString(), app: true } });
    setIndo("");
    if (r.ok) { avisar(`${c.numero}: boa viagem.`); abrir("carga", c.id); } else setMsg(r.erro);
  }
  return (
    <Tela titulo="Minhas cargas" sub={eu.nome} acao={acao}>
      <Erro>{msg || erro}</Erro>
      {cargas && lista.length === 0 && <Vazio>Nenhuma carga para você agora.</Vazio>}
      {lista.sort((a, b) => ordem[a.status] - ordem[b.status]).map((c) => {
        const es = vivas(c), receber = es.reduce((s, e) => s + e.receber, 0), peso = es.reduce((s, e) => s + e.itens.reduce((t, i) => t + i.quantidade * (i.peso ?? 0), 0), 0);
        return (
          <article key={c.id} className={cn(CARTAO, "space-y-3")}>
            <div className="flex items-start justify-between gap-2"><div><h2 className="text-lg font-bold">{c.numero}</h2><p className="text-sm text-muted-foreground">{[c.veiculo, c.placa, peso ? `${Math.round(peso).toLocaleString("pt-BR")} kg` : null].filter(Boolean).join(" · ")}</p></div><Pilula cor={c.status === "MONTADA" ? "cinza" : c.status === "CARREGADA" ? (c.faltaNota.length ? "amarelo" : "verde") : "azul"}>{c.status === "MONTADA" ? "Sendo carregada" : c.status === "CARREGADA" ? (c.faltaNota.length ? "Falta a nota" : "Pronta para sair") : "Na rua"}</Pilula></div>
            <p>{es.length} {es.length === 1 ? "entrega" : "entregas"}: {es.map((e) => e.cliente.nome).join(", ")}</p>
            {c.status !== "NA_RUA" && <p className="text-sm text-muted-foreground">{saidaPrevista(c)}</p>}
            {receber > 0 && <p className="flex justify-between rounded-xl bg-blue-50 px-4 py-3 dark:bg-blue-500/10"><span>Receber na entrega</span><b>{formatBRL(receber)}</b></p>}
            {c.status === "MONTADA" && <p className="text-sm text-muted-foreground">Libera quando o estoquista confirmar o carregamento.</p>}
            {c.status === "CARREGADA" && (c.faltaNota.length ? <Nota><b>Falta a NF-e do {c.faltaNota.join(", ")}.</b> Peça à loja antes de sair.</Nota> : <button type="button" disabled={indo === c.id} className={cn(AZUL, "w-full")} onClick={() => void sair(c)}>{indo === c.id ? "Enviando…" : "Sair para entrega"}</button>)}
            <button type="button" className={cn(c.status === "NA_RUA" ? AZUL : BRANCO, "w-full")} onClick={() => abrir("carga", c.id)}>{c.status === "NA_RUA" ? `Continuar, faltam ${aFazer(c).length}` : "Ver entregas"}</button>
          </article>);
      })}
    </Tela>
  );
}

export function Carga({ id, abrir, voltar }: { id: string } & Nav) {
  const { cargas, erro } = useCargas(true);
  const c = cargas?.find((x) => x.id === id);
  if (!c) return <Tela titulo="Carga" voltar={voltar}><Erro>{erro}</Erro>{cargas && <Vazio>Esta carga não está mais com você.</Vazio>}</Tela>;
  const es = vivas(c), fila = aFazer(c), feitas = es.filter((e) => e.status === "ENTREGUE" || e.status === "NAO_ENTREGUE"), recebido = Object.values(c.recebido).reduce((a, b) => a + b, 0);
  return (
    <Tela titulo={c.numero} sub={c.status === "NA_RUA" || c.status === "ENCERRADA" ? `${feitas.length} de ${es.length} entregas feitas` : "Ainda não saiu"} voltar={voltar}>
      <Barra feitos={feitas.length} total={es.length} />
      {c.status === "ENCERRADA" && <section className={cn(CARTAO, "space-y-2 text-center")}><Check className="mx-auto h-10 w-10 text-green-700" /><h2 className="text-xl font-bold">Carga encerrada</h2><p className="text-muted-foreground">{recebido > 0 ? `Entregue ${formatBRL(c.recebido.DINHEIRO ?? 0)} em dinheiro no caixa.` : "Pode voltar para a loja."}{feitas.some((e) => e.status === "NAO_ENTREGUE") || c.aConferir ? " O material que voltou vai para o estoquista conferir." : ""}</p></section>}
      {[...fila, ...es.filter((e) => e.status === "PENDENTE"), ...feitas].map((e) => { const n = es.indexOf(e) + 1, abre = e.status === "SAIU_PARA_ENTREGA", feita = feitas.includes(e), end = [e.endereco.rua, e.endereco.bairro, e.endereco.cidade, e.endereco.uf].filter(Boolean).join(", "); return (
        <article key={e.id} className={cn(CARTAO, "space-y-3", e === fila[0] && "border-2 border-blue-700")}>
          <div className="flex items-start gap-3"><span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold", e.status === "ENTREGUE" ? "bg-green-100 text-green-800" : e.status === "NAO_ENTREGUE" ? "bg-amber-100 text-amber-900" : "bg-blue-100 text-blue-900")}>{e.status === "ENTREGUE" ? <Check className="h-5 w-5" /> : e.status === "NAO_ENTREGUE" ? <X className="h-5 w-5" /> : n}</span>
            <div className="min-w-0 flex-1"><h2 className="text-lg font-bold leading-tight">{e.cliente.nome}</h2><p className="text-sm text-muted-foreground">{e.endereco.texto} · {e.pedido.numero}</p>{e.endereco.referencia && <p className="text-sm">{e.endereco.referencia}</p>}</div>{feita && e.evento && <Pilula cor={e.status === "ENTREGUE" ? "verde" : "amarelo"}>{hora(e.evento.em)}</Pilula>}</div>
          <ul className={feita ? "text-sm text-muted-foreground" : ""}>{e.itens.map((i) => <li key={i.id}>{num(i.quantidade)} {i.un} {i.descricao}</li>)}</ul>
          {e.status === "NAO_ENTREGUE" && <p className="text-sm">Não entregue: {e.evento?.motivo}</p>}
          {!feita && <>{e.receber > 0 && <p className="flex justify-between rounded-xl bg-amber-100 px-4 py-3 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100"><span>Receber</span><b>{formatBRL(e.receber)}</b></p>}
            <div className="flex gap-2"><a aria-label="Abrir no mapa" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(end)}`} target="_blank" rel="noopener" className={cn(BRANCO, "w-14 px-0")}><MapPin className="h-5 w-5 text-blue-700" /></a>{e.cliente.fone && <a aria-label={`Ligar para ${e.cliente.nome}`} href={`tel:${e.cliente.fone.replace(/[^\d+]/g, "")}`} className={cn(BRANCO, "w-14 px-0")}><Phone className="h-5 w-5 text-blue-700" /></a>}{abre && <button type="button" className={cn(BRANCO, "flex-1")} onClick={() => abrir("nao", e.id)}>Não entregue</button>}</div>
            {abre && <button type="button" className={cn(e === fila[0] ? VERDE : BRANCO, "w-full")} onClick={() => abrir("entregar", e.id)}>Cliente recebeu</button>}</>}
        </article>); })}
    </Tela>
  );
}

function useEntrega(id: string) { const x = useCargas(true); const e = x.cargas?.flatMap((c) => c.entregas).find((y) => y.id === id); return { ...x, e }; }
const sobre = (e: EntregaPdv) => `${e.cliente.nome} · ${e.pedido.numero}`;

type Feita = { chave: string; passo: 1 | 2; q: Record<string, number>; m: Record<string, string>; pessoa: string; fotos: FotoPronta[]; pago: { DINHEIRO: string; PIX: string; CARTAO: string } };
export function Entregar({ id, voltar }: { id: string } & Pick<Nav, "voltar">) {
  const { eu, enviar, avisar } = useCampo();
  const { e, cargas, erro } = useEntrega(id);
  const { v, mudar, limpar, pronto } = useRascunho<Feita>(`entregar:${id}`, () => ({ chave: crypto.randomUUID(), passo: 1, q: {}, m: {}, pessoa: "", fotos: [], pago: { DINHEIRO: "", PIX: "", CARTAO: "" } }));
  const [indo, setIndo] = useState(false);
  const [msg, setMsg] = useState("");
  if (!e || !pronto || e.status !== "SAIU_PARA_ENTREGA") return <Tela titulo="Cliente recebeu" voltar={voltar}><Erro>{erro}</Erro>{cargas && pronto && <Vazio>Esta entrega já foi registrada.</Vazio>}</Tela>;
  const ls = e.itens.map((i) => { const q = v.q[i.id] ?? i.quantidade; return { ...i, q, falta: r3(i.quantidade - q), motivo: v.m[i.id] ?? "" }; });
  const semMotivo = ls.some((l) => l.falta > 0 && !l.motivo), nada = ls.every((l) => l.q <= 0);
  const val = (t: string) => Math.round((parseDecimal(t) || 0) * 100) / 100, pago = { DINHEIRO: val(v.pago.DINHEIRO), PIX: val(v.pago.PIX), CARTAO: val(v.pago.CARTAO) }, total = Math.round((pago.DINHEIRO + pago.PIX + pago.CARTAO) * 100) / 100;
  const itens = ls.map((l) => (
    <article key={l.id} className={cn(CARTAO, "space-y-3", l.falta > 0 && "border-2 border-amber-500")}>
      <div className="flex items-start justify-between gap-2"><div><h2 className="font-bold">{l.descricao}</h2><p className="text-sm text-muted-foreground">Enviados {num(l.quantidade)} {l.un}</p></div><Pilula cor={l.falta > 0 ? "amarelo" : "verde"}>{l.falta > 0 ? `Faltam ${num(l.falta)} ${l.un}` : "Recebeu tudo"}</Pilula></div>
      <Quantidade valor={l.q} mudar={(x) => mudar({ q: { ...v.q, [l.id]: x } })} un={l.un} maximo={l.quantidade} rotulo={`Recebido de ${l.descricao}`} />
      {l.falta > 0 && <><p className="font-semibold">O que houve com os {num(l.falta)} {l.un}?</p><Escolha lado valor={l.motivo} mudar={(x) => mudar({ m: { ...v.m, [l.id]: x } })} opcoes={[{ v: "Quebrou", t: "Quebrou" }, { v: "Faltou", t: "Faltou" }, { v: "Cliente recusou", t: "Recusou" }]} /></>}
    </article>));
  const impede = nada ? "Se não recebeu nada, use Não entregue" : semMotivo ? "Diga o que houve" : "";
  const dois = e.itens.length > 1;
  if (dois && v.passo === 1) return <Tela titulo="O que o cliente recebeu?" sub={sobre(e)} voltar={voltar} rodape={<button type="button" disabled={!!impede} className={AZUL} onClick={() => mudar({ passo: 2 })}>{impede || "Continuar"}</button>}><p className="font-semibold">Passo 1 de 2</p><p className="text-sm text-muted-foreground">Já vem preenchido com tudo. Mude só o que veio diferente.</p>{itens}</Tela>;
  async function confirmar() {
    setIndo(true); setMsg("");
    const recebido = total > 0 ? pago : null;
    const r = await enviar({ chave: v.chave, rotulo: `Entrega do ${e!.pedido.numero}, ${e!.cliente.nome}`, url: `/api/pdv/entregas/${e!.id}`, metodo: "POST", fotos: v.fotos, efeito: { t: "entrega", id: e!.id, status: "ENTREGUE", pessoa: v.pessoa, recebido }, body: { acao: "entregue", chave: v.chave, feitoEm: new Date().toISOString(), fotos: v.fotos.length, app: true, pessoa: v.pessoa, recebido, itens: ls.map((l) => ({ id: l.id, recebida: l.q, motivo: l.falta > 0 ? l.motivo : null })) } });
    setIndo(false);
    if (!r.ok) { setMsg(r.erro); return; }
    await limpar(); avisar(r.guardado ? "Entrega guardada no celular. Envia quando a internet voltar." : `${e!.cliente.nome}: entrega confirmada.`); voltar();
  }
  const passa = total > e.receber + 0.005, falta = impede || (v.pessoa.trim().length < 2 ? "Falta o nome de quem recebeu" : eu.fotoObrigatoria && !v.fotos.length ? "Falta 1 foto" : passa ? "O valor passa do que ele deve" : "");
  return (
    <Tela titulo={dois ? "Quem recebeu?" : "Cliente recebeu"} sub={sobre(e)} voltar={dois ? () => mudar({ passo: 1 }) : voltar} rodape={<button type="button" disabled={indo || !!falta} className={VERDE} onClick={() => void confirmar()}>{indo ? "Enviando…" : falta || "Confirmar entrega"}</button>}>
      {dois ? <><p className="font-semibold">Passo 2 de 2</p><section className={CARTAO}>{ls.map((l) => <p key={l.id} className="flex justify-between gap-3 py-1"><span>{l.descricao}</span><b className="whitespace-nowrap">{l.falta > 0 ? `${num(l.q)} de ${num(l.quantidade)}` : num(l.q)} {l.un}</b></p>)}</section></> : itens}
      {ls.some((l) => l.falta > 0) && <p className="text-sm text-muted-foreground">O que o cliente não recebeu volta com você, e o estoquista confere.</p>}
      <label className="block space-y-1 font-semibold">Quem recebeu<input value={v.pessoa} maxLength={120} autoComplete="off" onChange={(x) => mudar({ pessoa: x.target.value })} className={cn(CAIXA, "font-normal")} /></label>
      <Fotografar titulo="Fotos da entrega" tipos={["Material no local", "Canhoto assinado", ...(ls.some((l) => l.falta > 0) ? ["Material com problema"] : [])]} fotos={v.fotos} mudar={(fotos) => mudar({ fotos })} obrigatoria={eu.fotoObrigatoria} />
      {e.receber > 0 ? <section className={cn(CARTAO, "space-y-3")}><p className="flex justify-between"><span>Cobrar do cliente</span><b className="text-xl">{formatBRL(e.receber)}</b></p>
        <div className="grid grid-cols-3 gap-2">{(["DINHEIRO", "PIX", "CARTAO"] as const).map((f) => <label key={f} className="space-y-1 text-sm font-semibold">{f === "PIX" ? "Pix" : f === "CARTAO" ? "Cartão" : "Dinheiro"}<input inputMode="decimal" placeholder="0,00" value={v.pago[f]} onChange={(x) => mudar({ pago: { ...v.pago, [f]: x.target.value.replace(/[^0-9.,]/g, "") } })} className={cn(CAIXA, "px-2 text-right text-lg font-bold")} /></label>)}</div>
        {total > 0 && <p className="text-sm">{passa ? <span className="font-semibold text-danger">Passa {formatBRL(total - e.receber)} do que ele deve.</span> : total < e.receber - 0.005 ? `${formatBRL(e.receber - total)} ficam em aberto na conta do cliente.` : <Pilula cor="verde">Fecha certo</Pilula>}</p>}{total === 0 && <p className="text-sm text-muted-foreground">Se ele não pagar agora, fica em aberto na conta dele.</p>}</section>
        : <p className={cn(CARTAO, "flex justify-between")}><span>Receber do cliente</span><b>Nada</b></p>}
      <Erro>{msg}</Erro>
    </Tela>
  );
}

export function NaoEntregue({ id, voltar }: { id: string } & Pick<Nav, "voltar">) {
  const { eu, enviar, avisar } = useCampo();
  const { e, cargas, erro } = useEntrega(id);
  const { v, mudar, limpar, pronto } = useRascunho(`nao:${id}`, () => ({ chave: crypto.randomUUID() as string, motivo: "", obs: "", fotos: [] as FotoPronta[] }));
  const [indo, setIndo] = useState(false);
  const [msg, setMsg] = useState("");
  if (!e || !pronto || e.status !== "SAIU_PARA_ENTREGA") return <Tela titulo="Não entregue" voltar={voltar}><Erro>{erro}</Erro>{cargas && pronto && <Vazio>Esta entrega já foi registrada.</Vazio>}</Tela>;
  async function confirmar() {
    setIndo(true); setMsg("");
    const motivo = v.motivo === "Outro motivo" ? v.obs.trim() : v.motivo;
    const r = await enviar({ chave: v.chave, rotulo: `Não entregue: ${e!.pedido.numero}, ${e!.cliente.nome}`, url: `/api/pdv/entregas/${e!.id}`, metodo: "POST", fotos: v.fotos, efeito: { t: "entrega", id: e!.id, status: "NAO_ENTREGUE", motivo }, body: { acao: "nao_entregue", chave: v.chave, feitoEm: new Date().toISOString(), fotos: v.fotos.length, app: true, motivo, obs: v.motivo === "Outro motivo" ? null : v.obs || null } });
    setIndo(false);
    if (!r.ok) { setMsg(r.erro); return; }
    await limpar(); avisar(r.guardado ? "Guardado no celular. Envia quando a internet voltar." : `${e!.cliente.nome}: registrado como não entregue.`); voltar();
  }
  const falta = !v.motivo ? "Escolha o motivo" : v.motivo === "Outro motivo" && v.obs.trim().length < 3 ? "Diga o motivo" : eu.fotoObrigatoria && !v.fotos.length ? "Falta 1 foto" : "";
  return (
    <Tela titulo="Não entregue" sub={sobre(e)} voltar={voltar} rodape={<button type="button" disabled={indo || !!falta} className={AZUL} onClick={() => void confirmar()}>{indo ? "Enviando…" : falta || "Confirmar"}</button>}>
      <p className="font-semibold">O que aconteceu?</p>
      <Escolha valor={v.motivo} mudar={(motivo) => mudar({ motivo })} opcoes={["Cliente ausente", "Cliente recusou", "Não achei o endereço", "Outro motivo"].map((x) => ({ v: x, t: x }))} />
      {v.motivo && <label className="block space-y-1 font-semibold">{v.motivo === "Outro motivo" ? "Qual motivo?" : "Observação"}<input value={v.obs} maxLength={200} onChange={(x) => mudar({ obs: x.target.value })} className={cn(CAIXA, "font-normal")} /></label>}
      <Fotografar titulo="Foto do local" tipos={["Frente do endereço"]} fotos={v.fotos} mudar={(fotos) => mudar({ fotos })} obrigatoria={eu.fotoObrigatoria} />
      <Nota>{e.itens.map((i) => `${num(i.quantidade)} ${i.un} de ${i.descricao}`).join(", ")} {e.itens.length === 1 ? "volta" : "voltam"} com você. O estoquista confere na chegada.</Nota>
      <Erro>{msg}</Erro>
    </Tela>
  );
}

export function Dinheiro() {
  const { eu } = useCampo();
  const { cargas, erro } = useCargas(true);
  const com = (cargas ?? []).filter((c) => !c.dinheiroEm && Object.values(c.recebido).some((v) => v > 0));
  const l = (r: string, v: number, forte = false) => v > 0 && <p className="flex items-baseline justify-between"><span>{r}</span><b className={forte ? "text-xl" : ""}>{formatBRL(v)}</b></p>;
  return (
    <Tela titulo="Dinheiro para entregar" sub={eu.nome}>
      <Erro>{erro}</Erro>{cargas && com.length === 0 && <Vazio>Você não tem dinheiro para entregar no caixa.</Vazio>}
      {com.map((c) => { const n = c.entregas.filter((e) => e.status === "ENTREGUE").length; return <article key={c.id} className={cn(CARTAO, "space-y-2")}><div className="flex items-start justify-between"><div><h2 className="text-lg font-bold">{c.numero}</h2><p className="text-sm text-muted-foreground">{n} {n === 1 ? "entrega feita" : "entregas feitas"}</p></div><Pilula cor={c.status === "ENCERRADA" ? "verde" : "azul"}>{c.status === "ENCERRADA" ? "Carga encerrada" : "Na rua"}</Pilula></div>{l("Dinheiro com você", c.recebido.DINHEIRO ?? 0, true)}{l("Pix do cliente", c.recebido.PIX ?? 0)}{l("Cartão", c.recebido.CARTAO ?? 0)}<div className="border-t border-border pt-2">{l("Total recebido", Object.values(c.recebido).reduce((a, b) => a + b, 0))}</div></article>; })}
      {com.length > 0 && <Nota>Entregue o dinheiro no caixa da loja. Esta tela zera quando o caixa confirmar.</Nota>}
    </Tela>
  );
}
