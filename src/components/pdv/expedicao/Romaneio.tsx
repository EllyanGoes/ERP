"use client";

// Expedição › Expedição e romaneio: 1. a fila de itens para entrega; 2. os
// romaneios montados, com o carregamento que o estoquista vai confirmando.
import { useMemo, useState } from "react";
import DatePicker from "@/components/shared/DatePicker";
import SelectMenu from "@/components/shared/SelectMenu";
import { usePersistedState } from "@/lib/use-persisted-state";
import type { CargaPdv, PendentePdv } from "@/lib/pdv/tipos-expedicao";
import { cn, parseDecimal } from "@/lib/utils";
import Popup from "../Popup";
import { pedir, Pilula } from "../Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "../estilos";
import { acha, diaBr, Doc, hojeIso, imprimirRomaneio, kg, num, TH, type Painel, type PropsAba } from "./comum";
import MudarSaida from "./MudarSaida";

type Item = PendentePdv["itens"][number];
type Escolha = { p: PendentePdv; i: Item; q: number };

export default function Romaneio({ p, recarregar, avisar, busca, emitirNota }: PropsAba & { emitirNota: (pedidoId: string, numero: string) => void }) {
  const [bairro, setBairro] = usePersistedState("pdv.exp.bairro", "");
  const [qtd, setQtd] = useState<Record<string, string>>({}); // item → quantidade (marcado)
  const [montando, setMontando] = useState(false);
  const [mudar, setMudar] = useState<{ p: PendentePdv; item: Item } | null>(null);
  const fila = p.pendentes.filter((x) => x.tipo === "ENTREGA");
  const bairros = Array.from(new Set(fila.map((x) => x.endereco.bairro).filter((b): b is string => !!b))).sort((a, b) => a.localeCompare(b, "pt-BR"));
  const lista = fila.filter((x) => (!bairro || x.endereco.bairro === bairro) && acha(busca, x.numero, x.codigo, x.cliente.nome, x.endereco.texto, ...x.itens.map((i) => i.descricao)));
  const escolhas: Escolha[] = fila.flatMap((x) => x.itens.filter((i) => qtd[i.id] !== undefined).map((i) => ({ p: x, i, q: parseDecimal(qtd[i.id]) || 0 })));
  const ruim = escolhas.find((e) => !(e.q > 0) || e.q > e.i.saldo + 1e-6);
  const peso = escolhas.reduce((s, e) => s + e.q * (e.i.peso ?? 0), 0);
  const marcar = (itens: Item[], on: boolean) => setQtd((m) => { const n = { ...m }; for (const i of itens) { if (on) n[i.id] ??= num(i.saldo).replace(/\./g, ""); else delete n[i.id]; } return n; });
  const abertas = p.cargas.filter((c) => c.status === "MONTADA" || c.status === "CARREGADA");

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3"><h3 className="font-bold">1. Fila de itens para entrega</h3><div className="flex-1" />
          {bairros.length > 1 && <SelectMenu value={bairro} title="Bairro" className="w-52" triggerClassName="h-10 rounded-lg" onChange={setBairro} options={[{ value: "", label: "Todos os bairros" }, ...bairros.map((b) => ({ value: b, label: b }))]} />}</div>
        {lista.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">{fila.length ? "Nada com esse filtro." : "Nenhuma entrega esperando caminhão."}</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[1020px] text-left text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Levar</th><th className={TH}>Pedido</th><th className={TH}>Documento</th><th className={TH}>Cliente / Endereço</th><th className={TH}>Produto</th><th className={cn(TH, "text-right")}>Falta entregar</th><th className={cn(TH, "text-right")}>Peso</th><th className={cn(TH, "w-32 text-right")}>Levar agora</th><th className={TH} /></tr></thead>
            {lista.map((x) => (
              <tbody key={x.pedidoId} className="border-t border-border">{x.itens.map((i, k) => {
                const on = qtd[i.id] !== undefined;
                return (
                  <tr key={i.id} className={cn(on && "bg-blue-50 dark:bg-blue-500/10")}>
                    <td className="px-3 py-2"><input type="checkbox" disabled={!p.pode.expedir} aria-label={`Levar ${i.descricao} de ${x.cliente.nome}`} className="h-5 w-5 align-middle" checked={on} onChange={(e) => marcar([i], e.target.checked)} /></td>
                    {k === 0 && <><th scope="rowgroup" rowSpan={x.itens.length} className="whitespace-nowrap px-3 py-2 align-top font-bold">{x.numero}<span className="block text-xs font-normal text-muted-foreground">{x.codigo}</span></th><td rowSpan={x.itens.length} className="px-3 py-2 align-top"><Doc d={x.documento} /></td>
                      <td rowSpan={x.itens.length} className="px-3 py-2 align-top">{x.cliente.nome}<span className="block text-xs text-muted-foreground">{x.endereco.texto ?? "Sem endereço"}</span>{x.cobrarNaEntrega && <Pilula cor="azul">Recebe na entrega</Pilula>}</td></>}
                    <td className="px-3 py-2">{i.descricao}{i.emCarga > 0 && <span className="block text-xs text-muted-foreground">Mais {num(i.emCarga)} em outra carga</span>}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{num(i.saldo)} {i.un}</td><td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">{i.peso ? kg(i.saldo * i.peso) : "—"}</td>
                    <td className="px-3 py-1 text-right"><input inputMode="decimal" disabled={!on} aria-label={`Levar agora de ${i.descricao}`} value={qtd[i.id] ?? ""} placeholder="–" onChange={(e) => setQtd((m) => ({ ...m, [i.id]: e.target.value.replace(/[^0-9.,]/g, "") }))} className={cn(CAMPO, "h-9 w-24 text-right disabled:bg-muted", on && ruim?.i.id === i.id && "border-red-600")} /></td>
                    <td className="px-3 py-1 text-right">{p.pode.expedir && i.saiu === 0 && i.emCarga === 0 && <button type="button" onClick={() => setMudar({ p: x, item: i })} className={cn(SECUNDARIO, "min-h-9 px-3")}>Mudar saída</button>}</td>
                  </tr>);
              })}</tbody>))}
          </table></div>
        )}
        {p.pode.expedir && fila.length > 0 && (
          <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
            <span className="text-muted-foreground">{escolhas.length ? `${escolhas.length} ${escolhas.length === 1 ? "item" : "itens"}${peso ? `, ${kg(peso)}` : ""}${ruim ? ". Confira a quantidade marcada em vermelho." : ""}` : "Marque o que vai na mesma viagem."}</span>
            <button type="button" disabled={!escolhas.length || !!ruim} className={PRIMARIO} onClick={() => setMontando(true)}>{escolhas.length ? `Pôr ${escolhas.length} ${escolhas.length === 1 ? "item" : "itens"} no romaneio` : "Montar romaneio"}</button>
          </div>
        )}
      </section>
      <section className="space-y-3"><h3 className="font-bold">2. Romaneios para sair</h3>
        {abertas.length === 0 && <p className="text-sm text-muted-foreground">Nenhum romaneio montado.</p>}
        {abertas.map((c) => <Carga key={c.id} c={c} p={p} recarregar={recarregar} avisar={avisar} emitirNota={emitirNota} />)}
      </section>
      {montando && <Montar escolhas={escolhas} peso={peso} abertas={abertas.filter((c) => c.status === "MONTADA")} p={p} fechar={() => setMontando(false)} feito={async (m) => { setMontando(false); setQtd({}); avisar(m); await recarregar(); }} />}
      {mudar && <MudarSaida {...mudar} fechar={() => setMudar(null)} feito={async (m) => { setMudar(null); avisar(m); await recarregar(); }} />}
    </div>
  );
}

function Montar({ escolhas, peso, abertas, p, carga, fechar, feito }: { escolhas: Escolha[]; peso: number; abertas: CargaPdv[]; p: Painel; carga?: CargaPdv; fechar: () => void; feito: (m: string) => Promise<void> }) {
  const [alvo, setAlvo] = useState(carga?.id ?? "");
  const base = abertas.find((c) => c.id === alvo) ?? carga;
  const [f, setF] = useState({ motoristaId: carga?.motorista.id ?? "", veiculo: carga?.veiculo ?? "", placa: carga?.placa ?? "", pesoMax: carga?.pesoMax ? String(carga.pesoMax) : "", data: carga?.data ?? hojeIso(), hora: carga?.hora ?? "" });
  const pedidos = useMemo(() => Array.from(new Map(escolhas.map((e) => [e.p.pedidoId, e.p])).values()), [escolhas]);
  const [ordem, setOrdem] = useState(() => pedidos.map((x) => x.pedidoId));
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const mover = (i: number, d: number) => setOrdem((o) => { const n = [...o], j = i + d; if (j < 0 || j >= n.length) return o; [n[i], n[j]] = [n[j], n[i]]; return n; });
  // Últimos veículos usados, para não digitar de novo.
  const veiculos = Array.from(new Map(p.cargas.filter((c) => c.placa).map((c) => [c.placa, c])).values());
  const dados = alvo && !carga && base ? { motoristaId: base.motorista.id, veiculo: base.veiculo, placa: base.placa, pesoMax: base.pesoMax, data: base.data, hora: base.hora } : { ...f, pesoMax: parseDecimal(f.pesoMax) || null, hora: f.hora || null };
  async function salvar() {
    setIndo(true); setErro("");
    const r = await pedir<{ numero: string }>("/api/pdv/cargas", { cargaId: alvo || null, ...dados, entregas: ordem.map((id) => ({ pedidoId: id, itens: escolhas.filter((e) => e.p.pedidoId === id).map((e) => ({ id: e.i.id, quantidade: e.q })) })) });
    setIndo(false);
    if (r.ok) await feito(`Romaneio ${r.data.numero} ${alvo ? "atualizado" : `montado para ${p.motoristas.find((m) => m.id === f.motoristaId)?.nome}`}.${p.config.appEstoquista ? " Já apareceu para o estoquista." : ""}`); else setErro(r.erro);
  }
  const L = "block space-y-1 text-sm font-semibold", C = cn(CAMPO, "h-11 font-normal");
  return (
    <Popup titulo={carga ? `Dados do ${carga.numero}` : "Montar romaneio"} descricao={carga ? undefined : `${escolhas.length} ${escolhas.length === 1 ? "item" : "itens"} de ${pedidos.length} ${pedidos.length === 1 ? "pedido" : "pedidos"}${peso ? `, ${kg(peso)}` : ""}`} fechar={fechar} largura="max-w-2xl">
      <div className="space-y-4">
        {!carga && abertas.length > 0 && <SelectMenu value={alvo} title="Romaneio" triggerClassName="h-11 w-full rounded-lg" onChange={setAlvo} options={[{ value: "", label: "Romaneio novo" }, ...abertas.map((c) => ({ value: c.id, label: `Juntar ao ${c.numero}, ${c.motorista.nome}, ${diaBr(c.data)}` }))]} />}
        {(!alvo || carga) && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className={L}><span>Motorista *</span><SelectMenu value={f.motoristaId} title="Motorista" placeholder={p.motoristas.length ? "Escolha" : "Nenhum motorista cadastrado"} triggerClassName="h-11 w-full rounded-lg font-normal" onChange={(v) => setF({ ...f, motoristaId: v })} options={p.motoristas.map((m) => ({ value: m.id, label: p.config.appMotorista && !m.usaApp ? `${m.nome} (sem acesso ao app)` : m.nome }))} /></div>
            <div className={L}><span>Veículo</span><input list="veiculos" value={f.veiculo} onChange={(e) => { const v = veiculos.find((x) => x.veiculo === e.target.value); setF({ ...f, veiculo: e.target.value, ...(v ? { placa: v.placa ?? "", pesoMax: v.pesoMax ? String(v.pesoMax) : f.pesoMax } : {}) }); }} placeholder="Ex.: Caminhão toco" className={C} /><datalist id="veiculos">{veiculos.map((v) => v.veiculo && <option key={v.placa} value={v.veiculo}>{v.placa}</option>)}</datalist></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className={L}>Placa<input value={f.placa} maxLength={10} onChange={(e) => setF({ ...f, placa: e.target.value.toUpperCase() })} className={cn(C, "uppercase")} /></label>
            <label className={L}>Capacidade (kg)<input inputMode="numeric" value={f.pesoMax} onChange={(e) => setF({ ...f, pesoMax: e.target.value.replace(/[^0-9.,]/g, "") })} className={cn(C, "text-right")} /></label>
            <div className={L}><span>Data de saída *</span><DatePicker value={f.data} onChange={(v) => v && setF({ ...f, data: v })} allowClear={false} className="w-full" /></div>
            <label className={L}>Hora prevista<input type="time" value={f.hora} onChange={(e) => setF({ ...f, hora: e.target.value })} className={C} /></label>
          </div></>}
        {pedidos.length > 1 && <div className="space-y-1"><p className="text-sm font-semibold">Ordem de entrega</p><ol className="divide-y divide-border rounded-lg border border-border text-sm">{ordem.map((id, i) => { const x = pedidos.find((y) => y.pedidoId === id)!; return (
          <li key={id} className="flex items-center gap-3 px-3 py-1.5"><span className="w-6 font-bold">{i + 1}ª</span><span className="min-w-0 flex-1 truncate"><span className="font-semibold">{x.cliente.nome}</span> <span className="text-muted-foreground">{x.endereco.texto}</span></span>
            <button type="button" aria-label={`Antes: ${x.cliente.nome}`} disabled={i === 0} onClick={() => mover(i, -1)} className="h-9 w-9 rounded hover:bg-muted disabled:opacity-30">↑</button><button type="button" aria-label={`Depois: ${x.cliente.nome}`} disabled={i === ordem.length - 1} onClick={() => mover(i, 1)} className="h-9 w-9 rounded hover:bg-muted disabled:opacity-30">↓</button></li>); })}</ol></div>}
        {!!dados.pesoMax && peso > dados.pesoMax && <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">São {kg(peso)} para um veículo de {kg(dados.pesoMax)}.</p>}
        {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Cancelar</button><button type="button" disabled={indo || !dados.motoristaId} className={PRIMARIO} onClick={() => void salvar()}>{indo ? "Salvando…" : carga ? "Salvar" : alvo ? "Juntar ao romaneio" : "Montar romaneio"}</button></div>
      </div>
    </Popup>
  );
}

function Carga({ c, p, recarregar, avisar, emitirNota }: { c: CargaPdv; p: Painel; recarregar: () => Promise<void>; avisar: (m: string) => void; emitirNota: (pedidoId: string, numero: string) => void }) {
  const [editando, setEditando] = useState(false);
  const [saindo, setSaindo] = useState(false);
  const [desfazer, setDesfazer] = useState(false);
  const entregas = c.entregas.filter((e) => e.status === "PENDENTE");
  const peso = entregas.reduce((s, e) => s + e.itens.reduce((t, i) => t + i.quantidade * (i.peso ?? 0), 0), 0);
  const montada = c.status === "MONTADA", falta = c.progresso.total - c.progresso.feitos;
  const semNota = entregas.filter((e) => !e.documento.liberado);
  async function agir(body: unknown, msg: string) { const r = await pedir(`/api/pdv/cargas/${c.id}`, body); avisar(r.ok ? msg : r.erro); await recarregar(); }
  const trocar = (i: number, d: number) => { const ids = entregas.map((e) => e.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; void agir({ acao: "ordenar", minutaIds: ids }, "Ordem de entrega trocada."); };
  const pendencias = [montada && falta > 0 && `falta carregar ${falta} ${falta === 1 ? "item" : "itens"}`, montada && falta === 0 && "falta o estoquista confirmar o carregamento", semNota.length > 0 && `falta emitir a NF-e de ${semNota.map((e) => e.pedido.numero).join(", ")}`].filter(Boolean).join(" e ");
  return (
    <article className="space-y-3 rounded-xl border border-border bg-card p-4">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h4 className="text-lg font-bold">{c.numero}</h4><span className="text-sm">{c.motorista.nome}{c.veiculo ? ` · ${c.veiculo}` : ""}{c.placa ? ` · ${c.placa}` : ""} · {diaBr(c.data)}{c.hora ? ` às ${c.hora}` : ""}</span>
        <Pilula cor={montada ? "azul" : "verde"}>{montada ? `Carregados ${c.progresso.feitos} de ${c.progresso.total}` : `Carregado por ${c.carregadaPor}`}</Pilula><div className="flex-1" />
        {peso > 0 && <span className="flex items-center gap-2 text-sm text-muted-foreground">{kg(peso)}{c.pesoMax ? ` de ${kg(c.pesoMax)}` : ""}{c.pesoMax && <span className="h-2 w-28 overflow-hidden rounded-full bg-muted"><span className={cn("block h-full", peso > c.pesoMax ? "bg-red-600" : "bg-blue-700")} style={{ width: `${Math.min(100, (peso / c.pesoMax) * 100)}%` }} /></span>}</span>}
        {montada && p.pode.expedir && <button type="button" className={cn(SECUNDARIO, "min-h-9 px-3")} onClick={() => setEditando(true)}>Mudar dados</button>}
      </header>
      <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-left text-sm">
        <thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Ordem</th><th className={TH}>Pedido</th><th className={TH}>Documento</th><th className={TH}>Cliente / Endereço</th><th className={TH}>Item</th><th className={cn(TH, "text-right")}>A carregar</th><th className={TH}>Carregado</th><th className={TH} /></tr></thead>
        {entregas.map((e, n) => (
          <tbody key={e.id} className="border-t border-border">{e.itens.map((i, k) => (
            <tr key={i.id}>{k === 0 && <><td rowSpan={e.itens.length} className="whitespace-nowrap px-3 py-2 align-top font-bold">{n + 1}ª{montada && p.pode.expedir && entregas.length > 1 && <span className="ml-1 inline-flex font-normal"><button type="button" aria-label="Entregar antes" disabled={n === 0} onClick={() => trocar(n, -1)} className="h-7 w-7 rounded hover:bg-muted disabled:opacity-30">↑</button><button type="button" aria-label="Entregar depois" disabled={n === entregas.length - 1} onClick={() => trocar(n, 1)} className="h-7 w-7 rounded hover:bg-muted disabled:opacity-30">↓</button></span>}</td>
              <td rowSpan={e.itens.length} className="px-3 py-2 align-top font-semibold">{e.pedido.numero}</td><td rowSpan={e.itens.length} className="px-3 py-2 align-top"><Doc d={e.documento} /></td><td rowSpan={e.itens.length} className="px-3 py-2 align-top">{e.cliente.nome}<span className="block text-xs text-muted-foreground">{e.endereco.texto}</span></td></>}
              <td className="px-3 py-2">{i.descricao}</td><td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{num(i.quantidade)} {i.un}</td><td className="px-3 py-2"><Pilula cor={i.carregado || !montada ? "verde" : "amarelo"}>{i.carregado || !montada ? "Sim" : "Falta"}</Pilula></td>
              {k === 0 && <td rowSpan={e.itens.length} className="px-3 py-1 text-right align-top">{p.pode.expedir && <button type="button" className="rounded px-2 py-1 text-xs font-semibold text-muted-foreground underline hover:text-foreground" onClick={() => void agir({ acao: "tirar", minutaId: e.id }, `${e.pedido.numero} saiu do ${c.numero} e voltou para a fila.`)}>Tirar</button>}</td>}</tr>))}</tbody>))}
      </table></div>
      <footer className="flex flex-wrap items-center gap-2 text-sm">
        <p className="min-w-48 flex-1 text-muted-foreground">{pendencias ? <><span className="font-semibold text-foreground">{pendencias.replace(/^./, (x) => x.toUpperCase())}.</span> {p.config.appMotorista ? "Com tudo pronto, o motorista sai pelo aplicativo." : ""}</> : p.config.appMotorista ? "Pronto. O motorista confirma a saída no aplicativo, ou confirme aqui." : "Pronto para sair."}</p>
        {semNota[0] && <button type="button" className={SECUNDARIO} onClick={() => emitirNota(semNota[0].pedido.id, semNota[0].pedido.numero)}>Emitir NF-e</button>}
        {p.pode.expedir && <button type="button" className={SECUNDARIO} onClick={() => setDesfazer(true)}>Desfazer</button>}
        <button type="button" className={SECUNDARIO} onClick={() => imprimirRomaneio(c)}>Imprimir romaneio</button>
        {p.pode.expedir && <button type="button" disabled={semNota.length > 0} className={PRIMARIO} onClick={() => setSaindo(true)}>{montada ? "Carregado: confirmar aqui" : "Confirmar saída"}</button>}
      </footer>
      {editando && <Montar escolhas={[]} peso={0} abertas={[]} p={p} carga={c} fechar={() => setEditando(false)} feito={async (m) => { setEditando(false); avisar(m); await recarregar(); }} />}
      {saindo && <Saida c={c} fechar={() => setSaindo(false)} feito={async (m) => { setSaindo(false); avisar(m); await recarregar(); }} />}
      {desfazer && <Popup titulo={`Desfazer o ${c.numero}?`} fechar={() => setDesfazer(false)}><p>As entregas voltam para a fila. {montada ? "" : "O material já foi carregado: peça ao estoquista para descarregar."}</p><div className="mt-4 flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={() => setDesfazer(false)}>Voltar</button><button type="button" className={PRIMARIO} onClick={() => { setDesfazer(false); void agir({ acao: "tirar", minutaId: null }, `${c.numero} desfeito. As entregas voltaram para a fila.`); }}>Desfazer romaneio</button></div></Popup>}
    </article>
  );
}

/** Saída pelo computador: lança o que foi marcado no papel e baixa o estoque. */
function Saida({ c, fechar, feito }: { c: CargaPdv; fechar: () => void; feito: (m: string) => Promise<void> }) {
  const montada = c.status === "MONTADA";
  // Carrega primeiro o que sai por último.
  const itens = c.entregas.filter((e) => e.status === "PENDENTE").slice().reverse().flatMap((e) => e.itens.map((i) => ({ ...i, e })));
  const [qtd, setQtd] = useState<Record<string, string>>(() => Object.fromEntries(itens.map((i) => [i.id, num(i.quantidade).replace(/\./g, "")])));
  const [chaves] = useState(() => [crypto.randomUUID(), crypto.randomUUID()]);
  const [indo, setIndo] = useState("");
  const [erro, setErro] = useState("");
  const linhas = itens.map((i) => ({ ...i, q: parseDecimal(qtd[i.id] ?? "") || 0 })), demais = linhas.find((l) => l.q > l.quantidade + 1e-6), faltou = linhas.filter((l) => l.q < l.quantidade - 1e-6);
  async function confirmar(sair: boolean) {
    setIndo(sair ? "sair" : "carregar"); setErro("");
    if (montada) { const r = await pedir(`/api/pdv/cargas/${c.id}`, { acao: "carregar", chave: chaves[0], itens: linhas.map((l) => ({ id: l.id, quantidade: l.q })) }); if (!r.ok && !/já foi carregado/.test(r.erro)) { setIndo(""); setErro(r.erro); return; } }
    if (sair) { const r = await pedir(`/api/pdv/cargas/${c.id}`, { acao: "sair", chave: chaves[1] }); if (!r.ok) { setIndo(""); setErro(r.erro); return; } }
    await feito(sair ? `${c.numero} saiu com ${c.motorista.nome}. Estoque baixado.` : `${c.numero} carregado. Falta confirmar a saída.`);
  }
  return (
    <Popup titulo={montada ? `Carregamento do ${c.numero}` : `Saída do ${c.numero}`} descricao={`${c.motorista.nome}${c.placa ? ` · ${c.placa}` : ""}`} fechar={fechar} largura="max-w-3xl">
      <div className="space-y-4">
        {montada ? <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full text-left text-sm"><thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Entrega</th><th className={TH}>Item</th><th className={cn(TH, "text-right")}>A carregar</th><th className={cn(TH, "text-right")}>Foi no caminhão</th></tr></thead>
          <tbody className="divide-y divide-border">{linhas.map((l) => <tr key={l.id}><td className="px-3 py-2">{l.e.pedido.numero}<span className="block text-xs text-muted-foreground">{l.e.cliente.nome}</span></td><td className="px-3 py-2">{l.descricao}</td><td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{num(l.quantidade)} {l.un}</td><td className="px-3 py-1 text-right"><input inputMode="decimal" aria-label={`Foi no caminhão: ${l.descricao}`} value={qtd[l.id]} onFocus={(e) => e.target.select()} onChange={(e) => setQtd((q) => ({ ...q, [l.id]: e.target.value.replace(/[^0-9.,]/g, "") }))} className={cn(CAMPO, "h-10 w-28 text-right font-semibold", l.q > l.quantidade + 1e-6 && "border-red-600")} /></td></tr>)}</tbody></table></div>
          : <p>O estoque das {c.entregas.filter((e) => e.status === "PENDENTE").length} entregas sai agora, e o motorista passa a aparecer em Entregas.</p>}
        {faltou.length > 0 && !demais && <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">O que faltou volta para a fila de entrega e fica em Ocorrências.</p>}
        {(erro || demais) && <p role="alert" className="text-sm text-danger">{erro || `${demais!.descricao}: o romaneio pede ${num(demais!.quantidade)}.`}</p>}
        <div className="flex flex-wrap justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Cancelar</button>
          {montada && <button type="button" disabled={!!indo || !!demais} className={SECUNDARIO} onClick={() => void confirmar(false)}>{indo === "carregar" ? "Registrando…" : "Só o carregamento"}</button>}
          <button type="button" disabled={!!indo || !!demais} className={PRIMARIO} onClick={() => void confirmar(true)}>{indo === "sair" ? "Registrando…" : montada ? "Carregou e saiu" : "Confirmar saída"}</button></div>
      </div>
    </Popup>
  );
}
