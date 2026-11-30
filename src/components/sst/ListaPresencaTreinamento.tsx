"use client";

// Lista de presença do treinamento (A4 retrato) — comprovação da turma: dados
// do treinamento (NR, carga, data, instrutor/entidade), conteúdo/observações e
// uma linha por participante (nome, CPF, função) com a coluna de ASSINATURA,
// além de linhas em branco para quem entrar na hora. Assinatura do instrutor no
// rodapé. O papel assinado volta pelo "Anexar lista assinada" da turma.
// Mesmo cabeçalho da cautela de EPI (logo/razão social/CNPJ).
import { useEffect, useState } from "react";
import { fmtData } from "@/components/sst/comum";

type Turma = {
  id: string; data: string; instrutor: string | null; entidade: string | null; cargaHoraria: number | null; observacoes: string | null;
  empresa: { id: string; razaoSocial: string; nomeFantasia: string | null; cnpj: string; telefone: string | null; logradouro: string | null; numero: string | null; bairro: string | null; cidade: string | null; estado: string | null };
  tipo: { nome: string; norma: string | null; cargaHoraria: number | null; validadeMeses: number | null };
  instrutorCadastro: { nome: string; entidade: string | null; registro: string | null } | null;
  participantes: { colaboradorId: string; aprovado: boolean; colaborador: { nome: string; cpf: string | null; matricula: string | null; cargo: string | null; setor: { nome: string } | null; sstFuncoes: { funcao: { nome: string } }[] } }[];
};

const LOGOS: Record<string, string> = { emp_tramontin: "/logos/tramontin.png" };
const LINHAS_EXTRAS = 4;
const fmtCnpj = (v: string) => (v.replace(/\D/g, "").length === 14 ? v.replace(/\D/g, "").replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : v);
const fmtCpf = (v: string | null) => {
  const d = (v ?? "").replace(/\D/g, "");
  return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : v ?? "";
};

export default function ListaPresencaTreinamento({ id }: { id: string }) {
  const [t, setT] = useState<Turma | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    fetch(`/api/sst/treinamentos/${id}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErro(j.error ?? "Não foi possível carregar a turma."); else setT(j.data);
    }).catch(() => setErro("Não foi possível carregar a turma."));
  }, [id]);
  if (erro) return <div className="p-8 text-sm text-danger">{erro}</div>;
  if (!t) return <div className="p-8 text-sm text-muted-foreground">Carregando…</div>;

  const emp = t.empresa;
  const logo = LOGOS[emp.id];
  const endereco = [[emp.logradouro, emp.numero].filter(Boolean).join(", "), emp.bairro, [emp.cidade, emp.estado].filter(Boolean).join("/")].filter(Boolean).join(" · ");
  const instrutor = t.instrutor ?? t.instrutorCadastro?.nome ?? "";
  const entidade = t.entidade ?? t.instrutorCadastro?.entidade ?? "";
  const carga = t.cargaHoraria ?? t.tipo.cargaHoraria;
  const participantes = t.participantes.filter((p) => p.aprovado);

  const label = { fontWeight: 400, color: "#444" } as const;
  const val = { fontWeight: 700 } as const;
  const th = { border: "1px solid #000", padding: "4px 5px", fontSize: 9.5, fontWeight: 700, background: "#e9e9e9", textAlign: "center" as const };
  const td = { border: "1px solid #000", padding: "0 5px", height: 26, fontSize: 10, verticalAlign: "middle" as const };

  return (
    <div className="print-area bg-white text-black mx-auto my-4" style={{ width: "190mm", padding: "8mm 9mm", fontFamily: "Arial, Helvetica, sans-serif", fontSize: 10.5, lineHeight: 1.35 }}>
      <style>{`@media print { @page { size: A4 portrait; margin: 9mm; } tr { page-break-inside: avoid; } }`}</style>
      <div className="no-print mb-3 flex items-center justify-between gap-3">
        <span className="text-sm text-gray-600">{participantes.length} participante(s) + {LINHAS_EXTRAS} linhas em branco</span>
        <button onClick={() => window.print()} className="border border-gray-400 rounded px-3 py-1 text-sm">Imprimir / Salvar PDF</button>
      </div>

      {/* Cabeçalho */}
      <div style={{ display: "flex", gap: 14, alignItems: "stretch", borderBottom: "2px solid #000", paddingBottom: 8 }}>
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- impressão: <img> simples sai no PDF sem depender do otimizador
          <img src={logo} alt={emp.nomeFantasia ?? emp.razaoSocial} style={{ width: 150, height: "auto", flexShrink: 0, objectFit: "contain", borderRadius: 4, alignSelf: "center" }} />
        ) : (
          <div style={{ width: 140, minHeight: 64, border: "1px solid #000", borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", padding: 6, textAlign: "center", fontWeight: 900, fontSize: 16 }}>
            {emp.nomeFantasia ?? emp.razaoSocial}
          </div>
        )}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div style={{ fontSize: 14, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3 }}>Lista de Presença — Treinamento</div>
          <div style={{ marginTop: 6 }}>
            <div style={{ fontWeight: 700, fontSize: 11.5 }}>{emp.razaoSocial.toUpperCase()}</div>
            <div style={{ fontSize: 10 }}>CNPJ: {fmtCnpj(emp.cnpj)}{endereco ? ` · ${endereco}` : ""}</div>
          </div>
        </div>
      </div>

      {/* Dados do treinamento */}
      <div style={{ fontWeight: 700, fontSize: 11, margin: "9px 0 4px", borderBottom: "1px solid #000", paddingBottom: 2 }}>Dados do Treinamento</div>
      <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr", columnGap: 18, rowGap: 2, fontSize: 10.5 }}>
        <div><span style={label}>Treinamento: </span><span style={val}>{t.tipo.nome.toUpperCase()}</span></div>
        <div><span style={label}>Norma: </span><span style={val}>{t.tipo.norma ?? "—"}</span></div>
        <div><span style={label}>Instrutor: </span><span style={val}>{instrutor ? instrutor.toUpperCase() : "________________________________"}</span></div>
        <div><span style={label}>Data: </span><span style={val}>{fmtData(t.data)}</span></div>
        <div><span style={label}>Entidade: </span><span style={val}>{entidade ? entidade.toUpperCase() : "—"}</span></div>
        <div><span style={label}>Carga horária: </span><span style={val}>{carga ? `${carga} h` : "______"}</span></div>
        {t.instrutorCadastro?.registro && <div><span style={label}>Registro do instrutor: </span><span style={val}>{t.instrutorCadastro.registro}</span></div>}
        <div><span style={label}>Horário: </span><span style={val}>____:____ às ____:____</span></div>
      </div>
      <div style={{ marginTop: 6, fontSize: 10 }}>
        <span style={label}>Conteúdo programático: </span>
        {t.observacoes ? <span>{t.observacoes}</span> : <span style={{ display: "block", borderBottom: "1px solid #999", height: 14, marginTop: 2 }} />}
        {!t.observacoes && <span style={{ display: "block", borderBottom: "1px solid #999", height: 16 }} />}
      </div>

      <p style={{ fontSize: 9.5, margin: "8px 0 6px", textAlign: "justify" }}>
        Declaramos, para os devidos fins, que participamos do treinamento acima, ministrado conforme a legislação vigente (NR-01 e norma
        regulamentadora correspondente), tendo recebido as orientações sobre os riscos, as medidas de prevenção e os procedimentos de segurança.
      </p>

      {/* Participantes */}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={{ ...th, width: 24 }}>Nº</th>
            <th style={{ ...th, textAlign: "left" }}>Nome</th>
            <th style={{ ...th, width: 92 }}>CPF</th>
            <th style={{ ...th, width: 120 }}>Função</th>
            <th style={{ ...th, width: 170 }}>Assinatura</th>
          </tr>
        </thead>
        <tbody>
          {participantes.map((p, i) => (
            <tr key={p.colaboradorId}>
              <td style={{ ...td, textAlign: "center" }}>{i + 1}</td>
              <td style={{ ...td, fontWeight: 700 }}>{p.colaborador.nome.toUpperCase()}</td>
              <td style={{ ...td, textAlign: "center", fontSize: 9.5 }}>{fmtCpf(p.colaborador.cpf)}</td>
              <td style={{ ...td, fontSize: 9 }}>{(p.colaborador.sstFuncoes[0]?.funcao.nome.split(" — ")[0] ?? p.colaborador.cargo ?? "").toUpperCase()}</td>
              <td style={td} />
            </tr>
          ))}
          {Array.from({ length: LINHAS_EXTRAS }).map((_, i) => (
            <tr key={`extra-${i}`}>
              <td style={{ ...td, textAlign: "center" }}>{participantes.length + i + 1}</td>
              <td style={td} /><td style={td} /><td style={td} /><td style={td} />
            </tr>
          ))}
        </tbody>
      </table>

      {/* Assinaturas */}
      <div style={{ display: "flex", gap: 40, marginTop: 34 }}>
        <div style={{ flex: 1, textAlign: "center" }}>
          <div style={{ borderTop: "1px solid #000", paddingTop: 3, fontSize: 10 }}>{instrutor ? instrutor.toUpperCase() : "Instrutor"}</div>
          <div style={{ fontSize: 9, color: "#444" }}>Instrutor{entidade ? ` — ${entidade}` : ""}</div>
        </div>
        <div style={{ flex: 1, textAlign: "center" }}>
          <div style={{ borderTop: "1px solid #000", paddingTop: 3, fontSize: 10 }}>Responsável SST</div>
          <div style={{ fontSize: 9, color: "#444" }}>{emp.razaoSocial}</div>
        </div>
      </div>
    </div>
  );
}
