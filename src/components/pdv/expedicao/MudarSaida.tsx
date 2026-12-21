"use client";

// Mudar saída (Retira ↔ Entrega) do que ainda está na loja. O preço não muda.
import { useState } from "react";
import type { PendentePdv } from "@/lib/pdv/tipos-expedicao";
import { cn } from "@/lib/utils";
import Popup from "../Popup";
import { pedir } from "../Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "../estilos";
import { num } from "./comum";

export default function MudarSaida({ p, item, fechar, feito }: { p: PendentePdv; item: PendentePdv["itens"][number]; fechar: () => void; feito: (m: string) => void }) {
  const entrega = p.tipo === "RETIRADA"; // nova saída
  const [e, setE] = useState({ logradouro: p.endereco.rua ?? "", bairro: p.endereco.bairro ?? "", cidade: p.endereco.cidade ?? "", referencia: p.endereco.referencia ?? "" });
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  async function mudar() {
    setIndo(true); setErro("");
    const r = await pedir<{ aviso: string | null }>("/api/pdv/expedicao/saida", { itemId: item.id, saida: entrega ? "ENTREGA" : "DEPOSITO", ...(entrega ? { endereco: { ...e, estado: p.endereco.uf ?? "" } } : {}) });
    setIndo(false);
    if (r.ok) feito(r.data.aviso ?? `${item.descricao} (${p.numero}) agora é ${entrega ? "Entrega" : "Retira"}.`); else setErro(r.erro);
  }
  const campo = (k: keyof typeof e, r: string, cls = "") => <label className={cn("block space-y-1 text-sm font-semibold", cls)}>{r}<input value={e[k]} onChange={(x) => setE({ ...e, [k]: x.target.value })} className={cn(CAMPO, "h-11 font-normal")} /></label>;
  return (
    <Popup titulo="Mudar saída" descricao={`${num(item.saldo)} ${item.un} de ${item.descricao}, pedido ${p.numero}`} fechar={fechar}>
      <div className="space-y-4">
        <p className="rounded-lg bg-muted px-4 py-3 text-sm"><span className="font-semibold">{entrega ? "Retira" : "Entrega"}</span> passa a <span className="font-semibold">{entrega ? "Entrega" : "Retira"}</span>. O preço do material não muda.</p>
        {entrega && <div className="grid gap-3 sm:grid-cols-2">{campo("logradouro", "Endereço e número", "sm:col-span-2")}{campo("bairro", "Bairro")}{campo("cidade", "Cidade")}{campo("referencia", "Referência e quem recebe", "sm:col-span-2")}</div>}
        {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Cancelar</button><button type="button" disabled={indo || (entrega && (!e.logradouro.trim() || !e.cidade.trim()))} className={PRIMARIO} onClick={() => void mudar()}>{indo ? "Mudando…" : "Confirmar mudança"}</button></div>
      </div>
    </Popup>
  );
}
