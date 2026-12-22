"use client";

// Expedição › Entregas: cada motorista na rua, com a carga dele num popup, e as
// cargas encerradas. O que voltou espera a conferência do estoquista.
import { useState } from "react";
import type { FotoPronta } from "@/lib/pdv/foto";
import type { CargaPdv, EntregaPdv, RetornoPdv } from "@/lib/pdv/tipos-expedicao";
import { cn, formatBRL, parseDecimal } from "@/lib/utils";
import SelectMenu from "@/components/shared/SelectMenu";
import { Fotos } from "../DetalhePedidoErp";
import FotosMini from "../FotosMini";
import Popup from "../Popup";
import { pedir, Pilula } from "../Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "../estilos";
import { acha, Anexos, diaBr, imprimirRomaneio, kg, mandarFotos, num, quando, TH, type Painel, type PropsAba } from "./comum";

const ha = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000)); return m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.floor(m / 60)} h` : `há ${Math.floor(m / 1440)} ${m < 2880 ? "dia" : "dias"}`; };
const pesoDa = (c: CargaPdv) => c.entregas.reduce((s, e) => s + e.itens.reduce((t, i) => t + i.quantidade * (i.peso ?? 0), 0), 0);
const feitas = (c: CargaPdv) => c.entregas.filter((e) => e.status === "ENTREGUE" || e.status === "NAO_ENTREGUE").length;

export default function Entregas({ p, recarregar, avisar, busca, dias, mudarDias, abrirPedido }: PropsAba & { dias: string; mudarDias: (v: string) => void; abrirPedido?: (id: string) => void }) {
  const [aberta, setAberta] = useState<string | null>(null);
  const filtro = (c: CargaPdv) => acha(busca, c.numero, c.motorista.nome, c.placa, ...c.entregas.flatMap((e) => [e.pedido.numero, e.pedido.codigo, e.cliente.nome]));
  const rua = p.cargas.filter((c) => c.status === "NA_RUA" && filtro(c)), fim = p.cargas.filter((c) => c.status === "ENCERRADA" && filtro(c)).slice().reverse();
  const carga = p.cargas.find((c) => c.id === aberta);
  const barra = (c: CargaPdv) => <span className="flex items-center gap-2 whitespace-nowrap font-semibold">{feitas(c)} de {c.entregas.length}<span className="h-2 w-20 overflow-hidden rounded-full bg-muted"><span className="block h-full bg-green-600" style={{ width: `${(feitas(c) / Math.max(1, c.entregas.length)) * 100}%` }} /></span></span>;
  const tabela = (cs: CargaPdv[], naRua: boolean) => (
    <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[860px] text-left text-sm">
      <thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Motorista / Veículo</th><th className={TH}>Romaneio</th><th className={TH}>Saída</th><th className={cn(TH, "text-right")}>Carga</th><th className={TH}>Entregas</th><th className={TH}>{naRua ? "Falta entregar" : "Situação"}</th><th className={cn(TH, "text-right")}>Ação</th></tr></thead>
      <tbody className="divide-y divide-border">{cs.map((c) => { const nao = c.entregas.filter((e) => e.status === "NAO_ENTREGUE").length; return (
        <tr key={c.id}><td className="px-3 py-2 font-semibold">{c.motorista.nome}<span className="block text-xs font-normal text-muted-foreground">{[c.veiculo, c.placa].filter(Boolean).join(", ")}</span></td><td className="px-3 py-2">{c.numero}</td>
          <td className="whitespace-nowrap px-3 py-2">{c.saiuEm ? quando(c.saiuEm) : diaBr(c.data)}<span className={cn("block text-xs", c.esquecida ? "font-semibold text-amber-800 dark:text-amber-200" : "text-muted-foreground")}>{naRua && c.saiuEm ? `${ha(c.saiuEm)}${c.esquecida ? ", não foi encerrada" : ""}` : c.encerradaEm ? `encerrada ${quando(c.encerradaEm)}` : ""}</span></td>
          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pesoDa(c) ? kg(pesoDa(c)) : "—"}</td><td className="px-3 py-2">{barra(c)}</td>
          <td className="px-3 py-2">{naRua ? c.entregas.filter((e) => e.status === "SAIU_PARA_ENTREGA").map((e) => e.cliente.nome).join(", ") || "Nada: pode voltar" : <span className="flex flex-wrap gap-1"><Pilula cor={nao ? "amarelo" : "verde"}>{nao ? `${nao} não ${nao === 1 ? "entregue" : "entregues"}` : "Tudo entregue"}</Pilula>{c.aConferir > 0 && <Pilula cor="amarelo">Material a conferir</Pilula>}{Object.values(c.recebido).some((v) => v > 0) && !c.dinheiroEm && <Pilula cor="amarelo">Dinheiro a conferir</Pilula>}</span>}</td>
          <td className="px-3 py-1.5 text-right"><button type="button" className={cn(SECUNDARIO, "min-h-10")} onClick={() => setAberta(c.id)}>Ver carga</button></td></tr>); })}</tbody></table></div>
  );
  return (
    <div className="space-y-5">
      <section className="space-y-2"><h3 className="font-bold">Na rua <span className="font-normal text-muted-foreground">{rua.length ? `${rua.length} ${rua.length === 1 ? "motorista" : "motoristas"}, ${rua.reduce((s, c) => s + c.entregas.length - feitas(c), 0)} entregas por fazer` : ""}</span></h3>
        {rua.length ? tabela(rua, true) : <p className="text-sm text-muted-foreground">Nenhum motorista em entrega agora.</p>}</section>
      {p.retornos.length > 0 && <Retornos rs={p.retornos} p={p} feito={async (m) => { avisar(m); await recarregar(); }} />}
      <section className="space-y-2"><div className="flex items-center gap-3"><h3 className="flex-1 font-bold">Cargas encerradas</h3><SelectMenu value={dias} title="Período" className="w-44" triggerClassName="h-10 rounded-lg" onChange={mudarDias} options={[{ value: "2", label: "Últimos 2 dias" }, { value: "7", label: "Últimos 7 dias" }, { value: "30", label: "Últimos 30 dias" }, { value: "90", label: "Últimos 90 dias" }]} /></div>
        {fim.length ? tabela(fim, false) : <p className="text-sm text-muted-foreground">Nenhuma carga encerrada no período.</p>}</section>
      {carga && <Carga c={carga} p={p} fechar={() => setAberta(null)} recarregar={recarregar} abrirPedido={abrirPedido} />}
    </div>
  );
}

export function Carga({ c, p, fechar, recarregar, abrirPedido }: { c: CargaPdv; p: Painel; fechar: () => void; recarregar: () => Promise<void>; abrirPedido?: (id: string) => void }) {
  const [recebeu, setRecebeu] = useState<EntregaPdv | null>(null);
  const [nao, setNao] = useState<EntregaPdv | null>(null);
  const [fotos, setFotos] = useState(false);
  const [volta, setVolta] = useState(false);
  const [msg, setMsg] = useState("");
  const abertas = c.entregas.filter((e) => e.status === "SAIU_PARA_ENTREGA"), receber = c.entregas.reduce((s, e) => s + e.receber, 0);
  const pronto = async (m: string) => { setRecebeu(null); setNao(null); setVolta(false); setMsg(m); await recarregar(); };
  const quadro = (r: string, v: string) => <div className="rounded-lg bg-muted px-4 py-2"><dt className="text-xs text-muted-foreground">{r}</dt><dd className="font-semibold">{v}</dd></div>;
  return (
    <Popup titulo={`Carga de ${c.motorista.nome}`} descricao={[c.numero, c.veiculo, c.placa].filter(Boolean).join(" · ")} fechar={fechar} largura="max-w-5xl">
      <div className="space-y-4">
        <dl className="grid gap-2 sm:grid-cols-4">{quadro("Saída", c.saiuEm ? `${quando(c.saiuEm)}, ${ha(c.saiuEm)}` : "Ainda não saiu")}{quadro("Entregas feitas", `${feitas(c)} de ${c.entregas.length}`)}{quadro("Peso da carga", pesoDa(c) ? `${kg(pesoDa(c))}${c.pesoMax ? ` de ${kg(c.pesoMax)}` : ""}` : "—")}{quadro(Object.keys(c.recebido).length ? "Motorista recebeu" : "Motorista recebe", Object.keys(c.recebido).length ? formatBRL(Object.values(c.recebido).reduce((a, b) => a + b, 0)) : receber > 0 ? formatBRL(receber) : "Nada")}</dl>
        {msg && <p role="status" className="rounded-lg bg-green-100 px-4 py-2 text-sm text-green-900 dark:bg-green-500/20 dark:text-green-100">{msg}</p>}
        <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[820px] text-left text-sm">
          <thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Ordem</th><th className={TH}>Pedido</th><th className={TH}>Cliente / Endereço</th><th className={TH}>Material</th><th className={TH}>Receber</th><th className={TH}>Fotos</th><th className={cn(TH, "text-right")}>Situação</th></tr></thead>
          <tbody className="divide-y divide-border">{c.entregas.map((e, i) => (
            <tr key={e.id} className="align-top"><td className="px-3 py-2 font-bold">{i + 1}ª</td><td className="px-3 py-2 font-semibold">{abrirPedido ? <button type="button" className="text-blue-700 hover:underline dark:text-blue-300" onClick={() => abrirPedido(e.pedido.id)}>{e.pedido.numero}</button> : e.pedido.numero}<span className="block text-xs font-normal text-muted-foreground">{e.documento.rotulo}</span></td>
              <td className="px-3 py-2">{e.cliente.nome}<span className="block text-xs text-muted-foreground">{e.endereco.texto}{e.cliente.fone ? ` · ${e.cliente.fone}` : ""}</span></td><td className="px-3 py-2">{e.itens.map((x) => <span key={x.id} className="block">{num(x.quantidade)} {x.un} {x.descricao}</span>)}</td><td className="px-3 py-2">{e.receber > 0 ? formatBRL(e.receber) : "Não"}</td><td className="px-3 py-2"><FotosMini fotos={e.evento?.fotos ?? []} /></td>
              <td className="px-3 py-1.5 text-right">{e.status === "SAIU_PARA_ENTREGA" ? (p.pode.expedir ? <span className="inline-flex gap-2"><button type="button" className={cn(SECUNDARIO, "min-h-10 px-3")} onClick={() => setNao(e)}>Não entregue</button><button type="button" className={cn(PRIMARIO, "min-h-10 px-3")} onClick={() => setRecebeu(e)}>Cliente recebeu</button></span> : <Pilula cor="azul">Na rua</Pilula>)
                : <span><Pilula cor={e.status === "ENTREGUE" ? "verde" : e.status === "PENDENTE" ? "cinza" : "amarelo"}>{e.status === "ENTREGUE" ? "Entregue" : e.status === "PENDENTE" ? "Não saiu" : "Não entregue"}</Pilula><span className="mt-1 block text-xs text-muted-foreground">{e.evento && `${quando(e.evento.em)}, ${e.status === "ENTREGUE" ? e.evento.pessoa : e.evento.motivo}`}</span>{abrirPedido && e.evento && <button type="button" className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300" onClick={() => abrirPedido(e.pedido.id)}>Comprovante</button>}</span>}</td></tr>))}</tbody></table></div>
        <div className="flex flex-wrap gap-2"><button type="button" className={SECUNDARIO} onClick={() => imprimirRomaneio(c)}>Reimprimir romaneio</button>
          {c.fotosCarregamento.length + c.fotosSaida.length > 0 && <button type="button" className={SECUNDARIO} onClick={() => setFotos(true)}>Fotos do carregamento ({c.fotosCarregamento.length + c.fotosSaida.length})</button>}
          {p.pode.expedir && abertas.length > 1 && <button type="button" className={SECUNDARIO} onClick={() => setVolta(true)}>Lançar a volta de uma vez</button>}
          <div className="flex-1" /><button type="button" className={PRIMARIO} onClick={fechar}>Fechar</button></div>
      </div>
      {recebeu && <Recebeu e={recebeu} fechar={() => setRecebeu(null)} feito={pronto} />}
      {nao && <NaoEntregue e={nao} fechar={() => setNao(null)} feito={pronto} />}
      {volta && <Volta c={c} abertas={abertas} fechar={() => setVolta(false)} feito={pronto} />}
      {fotos && <Popup titulo={`Fotos do carregamento, ${c.numero}`} fechar={() => setFotos(false)} largura="max-w-2xl"><Fotos fotos={[...c.fotosCarregamento, ...c.fotosSaida]} /></Popup>}
    </Popup>
  );
}

const HOUVE = ["Quebrou", "Faltou", "Cliente recusou"];
type Rec = { q: string; motivo: string };
const rec0 = (e: EntregaPdv): Record<string, Rec> => Object.fromEntries(e.itens.map((i) => [i.id, { q: num(i.quantidade).replace(/\./g, ""), motivo: "" }]));
const itensDe = (e: EntregaPdv, r: Record<string, Rec>) => e.itens.map((i) => { const q = Math.max(0, parseDecimal(r[i.id]?.q ?? "") || 0); return { ...i, recebida: q, falta: Math.round((i.quantidade - q) * 1000) / 1000, motivo: r[i.id]?.motivo ?? "" }; });
const erroItens = (ls: ReturnType<typeof itensDe>) => { const m = ls.find((l) => l.falta < -1e-6); if (m) return `${m.descricao}: saíram ${num(m.quantidade)}.`; if (ls.every((l) => l.recebida <= 0)) return "Se o cliente não recebeu nada, use Não entregue."; return ls.some((l) => l.falta > 1e-6 && !l.motivo) ? "Diga o que houve com o que faltou." : ""; };

function LinhasRecebidas({ e, r, mudar }: { e: EntregaPdv; r: Record<string, Rec>; mudar: (r: Record<string, Rec>) => void }) {
  return <>{itensDe(e, r).map((l) => (
    <tr key={l.id}><td className="px-3 py-2 font-semibold">{l.descricao}</td><td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{num(l.quantidade)} {l.un}</td>
      <td className="px-3 py-1 text-right"><input inputMode="decimal" aria-label={`Recebido de ${l.descricao}`} value={r[l.id].q} onFocus={(x) => x.target.select()} onChange={(x) => mudar({ ...r, [l.id]: { ...r[l.id], q: x.target.value.replace(/[^0-9.,]/g, "") } })} className={cn(CAMPO, "h-10 w-28 text-right font-semibold", l.falta < -1e-6 && "border-red-600")} /></td>
      <td className="px-3 py-1">{l.falta > 1e-6 ? <span className="flex items-center gap-2"><Pilula cor="amarelo">Faltam {num(l.falta)}</Pilula><SelectMenu value={l.motivo} title="O que houve" placeholder="O que houve?" triggerClassName="h-10 w-40 rounded-lg" onChange={(v) => mudar({ ...r, [l.id]: { ...r[l.id], motivo: v } })} options={HOUVE.map((h) => ({ value: h, label: h }))} /></span> : <span className="text-muted-foreground">Recebeu tudo</span>}</td></tr>))}</>;
}

function Recebeu({ e, fechar, feito }: { e: EntregaPdv; fechar: () => void; feito: (m: string) => Promise<void> }) {
  const [chave] = useState(() => crypto.randomUUID());
  const [r, setR] = useState(() => rec0(e));
  const [pessoa, setPessoa] = useState("");
  const [pago, setPago] = useState({ DINHEIRO: "", PIX: "", CARTAO: "" });
  const [fotos, setFotos] = useState<FotoPronta[]>([]);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const ls = itensDe(e, r), ruim = erroItens(ls), v = (t: string) => Math.round((parseDecimal(t) || 0) * 100) / 100, total = v(pago.DINHEIRO) + v(pago.PIX) + v(pago.CARTAO);
  async function confirmar() {
    setIndo(true); setErro("");
    const x = await pedir(`/api/pdv/entregas/${e.id}`, { acao: "entregue", chave, feitoEm: new Date().toISOString(), fotos: fotos.length, pessoa, itens: ls.map((l) => ({ id: l.id, recebida: l.recebida, motivo: l.motivo || null })), recebido: total > 0 ? { DINHEIRO: v(pago.DINHEIRO), PIX: v(pago.PIX), CARTAO: v(pago.CARTAO) } : null });
    if (!x.ok) { setIndo(false); setErro(x.erro); return; }
    await feito(`${e.pedido.numero}: entrega confirmada.${ls.some((l) => l.falta > 0) ? " O que voltou espera a conferência do estoquista." : ""}${await mandarFotos(fotos, chave)}`);
  }
  return (
    <Popup titulo={`Cliente recebeu, ${e.pedido.numero}`} descricao={[e.cliente.nome, e.endereco.texto].filter(Boolean).join(", ")} fechar={fechar} largura="max-w-3xl">
      <div className="space-y-4">
        <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full text-left text-sm"><thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Item</th><th className={cn(TH, "text-right")}>Enviado</th><th className={cn(TH, "text-right")}>Recebido</th><th className={TH}>Diferença</th></tr></thead><tbody className="divide-y divide-border"><LinhasRecebidas e={e} r={r} mudar={setR} /></tbody></table></div>
        <label className="block space-y-1 text-sm font-semibold">Quem recebeu *<input autoFocus value={pessoa} maxLength={120} onChange={(x) => setPessoa(x.target.value)} className={cn(CAMPO, "h-11 font-normal")} /></label>
        {e.receber > 0 && <div className="space-y-2 rounded-xl border border-border p-4"><p className="text-sm font-semibold">O cliente pagou ao motorista? Deve {formatBRL(e.receber)}.</p><div className="grid grid-cols-3 gap-2">{(["DINHEIRO", "PIX", "CARTAO"] as const).map((f) => <label key={f} className="space-y-1 text-sm">{f === "PIX" ? "Pix" : f === "CARTAO" ? "Cartão" : "Dinheiro"}<input inputMode="decimal" placeholder="0,00" value={pago[f]} onChange={(x) => setPago({ ...pago, [f]: x.target.value.replace(/[^0-9.,]/g, "") })} className={cn(CAMPO, "h-11 text-right")} /></label>)}</div>
          {total > 0 && total < e.receber && <p className="text-sm text-muted-foreground">{formatBRL(e.receber - total)} ficam em aberto na conta do cliente.</p>}{total > e.receber + 0.005 && <p className="text-sm text-danger">Passa do que o cliente deve.</p>}</div>}
        <Anexos fotos={fotos} mudar={setFotos} rotulo="Canhoto" />
        {(erro || ruim) && <p role="alert" className="text-sm text-danger">{erro || ruim}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Voltar para a carga</button><button type="button" disabled={indo || !!ruim || pessoa.trim().length < 2 || total > e.receber + 0.005} className={PRIMARIO} onClick={() => void confirmar()}>{indo ? "Registrando…" : "Confirmar recebimento"}</button></div>
      </div>
    </Popup>
  );
}

const MOTIVOS = ["Ninguém no local", "Endereço errado", "Cliente recusou", "Não deu tempo", "Problema no caminhão"];
function NaoEntregue({ e, fechar, feito }: { e: EntregaPdv; fechar: () => void; feito: (m: string) => Promise<void> }) {
  const [chave] = useState(() => crypto.randomUUID());
  const [motivo, setMotivo] = useState("");
  const [obs, setObs] = useState("");
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  async function confirmar() { setIndo(true); setErro(""); const r = await pedir(`/api/pdv/entregas/${e.id}`, { acao: "nao_entregue", chave, feitoEm: new Date().toISOString(), motivo, obs: obs || null }); if (r.ok) await feito(`${e.pedido.numero}: não entregue. O pedido voltou para a fila de entrega.`); else { setIndo(false); setErro(r.erro); } }
  return (
    <Popup titulo={`Não entregue, ${e.pedido.numero}`} descricao={[e.cliente.nome, e.endereco.texto].filter(Boolean).join(", ")} fechar={fechar}>
      <div className="space-y-4">
        <div className="space-y-2"><p className="text-sm font-semibold">Motivo *</p><SelectMenu value={motivo} title="Motivo" placeholder="Escolha" triggerClassName="h-11 w-full rounded-lg" options={MOTIVOS.map((m) => ({ value: m, label: m }))} onChange={setMotivo} /></div>
        <label className="block space-y-1 text-sm font-semibold">Observação<input value={obs} maxLength={300} onChange={(x) => setObs(x.target.value)} className={cn(CAMPO, "h-11 font-normal")} /></label>
        <p className="text-sm text-muted-foreground">O pedido volta para a fila de entrega. Se o cliente preferir buscar, use Mudar saída; se desistir, cancele o pedido. O material volta ao estoque quando o estoquista conferir.</p>
        {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Voltar para a carga</button><button type="button" disabled={indo || !motivo} className={PRIMARIO} onClick={() => void confirmar()}>{indo ? "Registrando…" : "Registrar"}</button></div>
      </div>
    </Popup>
  );
}

/** Sem o app do motorista: a carga inteira lançada numa tela só, pelo papel. */
function Volta({ c, abertas, fechar, feito }: { c: CargaPdv; abertas: EntregaPdv[]; fechar: () => void; feito: (m: string) => Promise<void> }) {
  const [st, setSt] = useState(() => Object.fromEntries(abertas.map((e) => [e.id, { chave: crypto.randomUUID(), r: rec0(e), pessoa: "", nao: "", fotos: [] as FotoPronta[], dinheiro: "", pix: "" }])));
  const muda = (id: string, m: Partial<(typeof st)[string]>) => setSt((s) => ({ ...s, [id]: { ...s[id], ...m } }));
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const ruins = abertas.map((e) => { const s = st[e.id]; return s.nao ? "" : erroItens(itensDe(e, s.r)) || (s.pessoa.trim().length < 2 ? `${e.pedido.numero}: diga quem recebeu.` : ""); }).filter(Boolean);
  const v = (t: string) => Math.round((parseDecimal(t) || 0) * 100) / 100;
  async function encerrar() {
    setIndo(true); setErro("");
    let aviso = "";
    for (const e of abertas) {
      const s = st[e.id];
      const r = await pedir(`/api/pdv/entregas/${e.id}`, s.nao ? { acao: "nao_entregue", chave: s.chave, motivo: s.nao } : { acao: "entregue", chave: s.chave, pessoa: s.pessoa, itens: itensDe(e, s.r).map((l) => ({ id: l.id, recebida: l.recebida, motivo: l.motivo || null })), recebido: v(s.dinheiro) + v(s.pix) > 0 ? { DINHEIRO: v(s.dinheiro), PIX: v(s.pix) } : null });
      if (!r.ok) { setIndo(false); setErro(`${e.pedido.numero}: ${r.erro}`); return; }
      aviso += await mandarFotos(s.fotos, s.chave);
    }
    await feito(`${c.numero} encerrada.${aviso}`);
  }
  return (
    <Popup titulo={`Volta da carga ${c.numero}`} descricao={`${c.motorista.nome}. Lance pelo que está anotado no romaneio.`} fechar={fechar} largura="max-w-5xl">
      <div className="space-y-4">
        {abertas.map((e) => { const s = st[e.id]; return (
          <section key={e.id} className="space-y-3 rounded-xl border border-border p-4">
            <header className="flex flex-wrap items-center gap-3"><p className="flex-1 font-bold">{e.pedido.numero} <span className="font-normal">{e.cliente.nome}</span></p><SelectMenu value={s.nao} title="Resultado" className="w-64" triggerClassName="h-10 rounded-lg" onChange={(x) => muda(e.id, { nao: x })} options={[{ value: "", label: "Cliente recebeu" }, ...MOTIVOS.map((m) => ({ value: m, label: `Não entregue: ${m.toLowerCase()}` }))]} /></header>
            {!s.nao && <><table className="w-full text-left text-sm"><tbody className="divide-y divide-border"><LinhasRecebidas e={e} r={s.r} mudar={(r) => muda(e.id, { r })} /></tbody></table>
              <div className="flex flex-wrap items-end gap-3"><label className="block min-w-48 flex-1 space-y-1 text-sm font-semibold">Quem recebeu *<input value={s.pessoa} onChange={(x) => muda(e.id, { pessoa: x.target.value })} className={cn(CAMPO, "h-10 font-normal")} /></label>
                {e.receber > 0 && <><label className="block space-y-1 text-sm font-semibold">Dinheiro<input inputMode="decimal" value={s.dinheiro} placeholder="0,00" onChange={(x) => muda(e.id, { dinheiro: x.target.value.replace(/[^0-9.,]/g, "") })} className={cn(CAMPO, "block h-10 w-28 text-right font-normal")} /></label><label className="block space-y-1 text-sm font-semibold">Pix<input inputMode="decimal" value={s.pix} placeholder="0,00" onChange={(x) => muda(e.id, { pix: x.target.value.replace(/[^0-9.,]/g, "") })} className={cn(CAMPO, "block h-10 w-28 text-right font-normal")} /></label></>}
                <Anexos fotos={s.fotos} mudar={(f) => muda(e.id, { fotos: f })} rotulo="Canhoto" /></div></>}
          </section>); })}
        <p className="text-sm text-muted-foreground">Depois, confira em Entregas o material que voltou e, no Caixa, o dinheiro do motorista.</p>
        {(erro || ruins[0]) && <p role="alert" className="text-sm text-danger">{erro || ruins[0]}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Voltar</button><button type="button" disabled={indo || ruins.length > 0} className={PRIMARIO} onClick={() => void encerrar()}>{indo ? "Registrando…" : "Encerrar carga"}</button></div>
      </div>
    </Popup>
  );
}

export function Retornos({ rs, p, feito }: { rs: RetornoPdv[]; p: Painel; feito: (m: string) => Promise<void> }) {
  const [boa, setBoa] = useState<Record<string, string>>({});
  const [indo, setIndo] = useState<string | null>(null);
  async function conferir(r: RetornoPdv) {
    const b = boa[r.id] === undefined ? r.quantidade : parseDecimal(boa[r.id]) || 0;
    setIndo(r.id); const x = await pedir("/api/pdv/retornos", { itens: [{ id: r.id, boa: Math.min(b, r.quantidade) }] }); setIndo(null);
    await feito(x.ok ? `${r.item.descricao}: ${num(Math.min(b, r.quantidade))} voltaram ao estoque${b < r.quantidade ? `, ${num(Math.round((r.quantidade - b) * 1000) / 1000)} são perda` : ""}.` : x.erro);
  }
  return (
    <section className="space-y-2"><h3 className="font-bold">Voltou do caminhão <span className="font-normal text-muted-foreground">falta conferir{p.config.appEstoquista ? ": o estoquista confirma no celular, ou confirme aqui" : ""}</span></h3>
      <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Carga</th><th className={TH}>Pedido</th><th className={TH}>Material</th><th className={TH}>Motivo</th><th className={cn(TH, "text-right")}>Voltou</th><th className={cn(TH, "text-right")}>Está bom</th><th /></tr></thead>
        <tbody className="divide-y divide-border">{rs.map((r) => <tr key={r.id}><td className="px-3 py-2">{r.carga ?? "—"}</td><td className="px-3 py-2">{r.pedido}<span className="block text-xs text-muted-foreground">{r.cliente}</span></td><td className="px-3 py-2 font-semibold">{r.item.descricao}</td><td className="px-3 py-2">{r.motivo}</td><td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{num(r.quantidade)} {r.item.un}</td>
          <td className="px-3 py-1 text-right"><input inputMode="decimal" disabled={!p.pode.expedir} aria-label={`Está bom: ${r.item.descricao}`} value={boa[r.id] ?? num(r.quantidade).replace(/\./g, "")} onChange={(e) => setBoa((b) => ({ ...b, [r.id]: e.target.value.replace(/[^0-9.,]/g, "") }))} className={cn(CAMPO, "h-9 w-24 text-right")} /></td><td className="px-3 py-1 text-right">{p.pode.expedir && <button type="button" disabled={indo === r.id} className={cn(SECUNDARIO, "min-h-9")} onClick={() => void conferir(r)}>Conferir</button>}</td></tr>)}</tbody></table></div></section>
  );
}
