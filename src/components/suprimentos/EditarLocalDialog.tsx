"use client";

// Popup de edição do local de estoque — o MESMO na lista e dentro do local.
import { useEffect, useState } from "react";
import type { CategoriaEstoque } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import EscClose from "@/components/shared/EscClose";
import { Check, Loader2, X } from "lucide-react";
import { CATEGORIA_ESTOQUE_VALUES, CATEGORIA_ESTOQUE_LABELS, CATEGORIA_ESTOQUE_DESCRICOES } from "@/lib/categoria-estoque-ui";
import { invalidarJson } from "@/lib/cache-json";

type Filial = { id: string; razaoSocial: string; nomeFantasia: string | null };
export type LocalEditavel = { id: string; nome: string; descricao: string | null; ativo: boolean; filialId: string | null; categoriasAceitas?: CategoriaEstoque[] | null };

export function CategoriasPicker({
  value,
  onChange,
}: {
  value: CategoriaEstoque[];
  onChange: (next: CategoriaEstoque[]) => void;
}) {
  function toggle(cat: CategoriaEstoque) {
    onChange(value.includes(cat) ? value.filter((c) => c !== cat) : [...value, cat]);
  }
  return (
    <div className="space-y-1.5">
      <div className="space-y-1.5 rounded-lg border border-border p-2.5 max-h-52 overflow-auto">
        {CATEGORIA_ESTOQUE_VALUES.map((cat) => (
          <label key={cat} className="flex items-start gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={value.includes(cat)}
              onChange={() => toggle(cat)}
              className="mt-0.5 rounded border-border"
            />
            <span className="leading-tight">
              <span className="text-sm font-medium text-foreground">{CATEGORIA_ESTOQUE_LABELS[cat]}</span>
              <span className="block text-[11px] text-muted-foreground">{CATEGORIA_ESTOQUE_DESCRICOES[cat]}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {value.length === 0
          ? "Nenhuma marcada → o local aceita qualquer produto."
          : "Só produtos das categorias marcadas poderão entrar neste local."}
      </p>
    </div>
  );
}

export default function EditarLocalDialog({ local, onClose, onSaved }: { local: LocalEditavel; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const [form, setForm] = useState({ nome: local.nome, descricao: local.descricao ?? "", ativo: local.ativo, filialId: local.filialId ?? "", categoriasAceitas: (local.categoriasAceitas ?? []) as CategoriaEstoque[] });
  const [filiais, setFiliais] = useState<Filial[]>([]);
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    fetch("/api/empresa/filiais?ativo=true").then((r) => r.json()).then((d) => setFiliais(Array.isArray(d) ? d : [])).catch(() => {});
  }, []);

  async function salvar() {
    setSaving(true); setErro("");
    const res = await fetch(`/api/suprimentos/locais-estoque/${local.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nome: form.nome.trim(),
        descricao: form.descricao.trim() || null,
        ativo: form.ativo,
        filialId: form.filialId || null,
        categoriasAceitas: form.categoriasAceitas,
      }),
    });
    if (!res.ok) { setErro((await res.json().catch(() => ({}))).error || "Erro ao salvar"); setSaving(false); return; }
    invalidarJson("/api/suprimentos/locais-estoque");
    await onSaved();
    setSaving(false);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <EscClose onClose={() => { if (!saving) onClose(); }} />
      <div className="bg-card rounded-2xl shadow-xl p-6 max-w-sm w-full mx-4 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-foreground">Editar Local de Estoque</h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
        </div>
        <div className="space-y-3">
          <div>
            <Label>Nome <span className="text-red-500">*</span></Label>
            <Input value={form.nome} onChange={(e) => setForm((p) => ({ ...p, nome: e.target.value }))} className="mt-1" autoFocus />
          </div>
          <div>
            <Label>Filial</Label>
            <ComboboxWithCreate
              value={form.filialId}
              onChange={(v) => setForm((p) => ({ ...p, filialId: v }))}
              noneLabel="Sem filial"
              triggerClassName="mt-1 h-9 rounded-lg"
              options={filiais.map((f) => ({ value: f.id, label: f.nomeFantasia || f.razaoSocial }))}
            />
          </div>
          <div>
            <Label>Descrição</Label>
            <Input value={form.descricao} onChange={(e) => setForm((p) => ({ ...p, descricao: e.target.value }))} className="mt-1" />
          </div>
          <div className="flex items-center gap-2">
            <input id="ativo-edit-local" type="checkbox" checked={form.ativo} onChange={(e) => setForm((p) => ({ ...p, ativo: e.target.checked }))} className="rounded" />
            <Label htmlFor="ativo-edit-local" className="cursor-pointer">Ativo</Label>
          </div>
          <div>
            <Label>Categorias aceitas</Label>
            <div className="mt-1">
              <CategoriasPicker value={form.categoriasAceitas} onChange={(next) => setForm((p) => ({ ...p, categoriasAceitas: next }))} />
            </div>
          </div>
        </div>
        {erro && <p className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2">{erro}</p>}
        <div className="flex gap-2 justify-end">
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button size="sm" onClick={salvar} disabled={saving || !form.nome.trim()}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Check className="w-4 h-4 mr-1" />}Salvar
          </Button>
        </div>
      </div>
    </div>
  );
}
