"use client";

// Lista de presença do DDS (A4 retrato): tema, data/hora/duração, local,
// ministrante, conteúdo abordado e uma linha por participante (nome, CPF,
// função) com ASSINATURA + linhas em branco. O papel assinado volta pela aba
// "Lista de presença" do DDS. Mesmo cabeçalho da lista de treinamento.
import { useEffect, useState } from "react";
import { fmtData } from "@/components/sst/comum";

type Turma = {
  id: string; numero: string; data: string; horaInicio: string | null; duracaoMin: number | null; tema: string; conteudo: string | null; local: string | null; ministrante: string | null;
  empresa: { id: string; razaoSocial: string; nomeFantasia: string | null; cnpj: string; telefone: string | null; logradouro: string | null; numero: string | null; bairro: string | null; cidade: string | null; estado: string | null };
  temaCadastro: { conteudo: string | null } | null;
  instrutor: { nome: string; entidade: string | null } | null;
  participantes: { colaboradorId: string; colaborador: { nome: string; cpf: string | null; matricula: string | null; cargo: string | null; setor: { nome: string } | null; sstFuncoes: { funcao: { nome: string } }[] } }[];
};

const LOGOS: Record<string, string> = { emp_tramontin: "/logos/tramontin.png" };
const LINHAS_EXTRAS = 4;
const fmtCnpj = (v: string) => (v.replace(/\D/g, "").length === 14 ? v.replace(/\D/g, "").replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : v);
const fmtCpf = (v: string | null) => {
  const d = (v ?? "").replace(/\D/g, "");
  return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : v ?? "";
};

export default function ListaPresencaDds({ id }: { id: string }) {
  const [t, setT] = useState<Turma | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    fetch(`/api/sst/dds/${id}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErro(j.error ?? "Não foi possível carregar o DDS."); else setT(j.data);
    }).catch(() => setErro("Não foi possível carregar o DDS."));
  }, [id]);
  if (erro) return <div className="p-8 text-sm text-danger">{erro}</div>;
  if (!t) return <div className="p-8 text-sm text-muted-foreground">Carregando…</div>;

  const emp = t.empresa;
  const logo = LOGOS[emp.id];
  const endereco = [[emp.logradouro, emp.numero].filter(Boolean).join(", "), emp.bairro, [emp.cidade, emp.estado].filter(Boolean).join("/")].filter(Boolean).join(" · ");
  const instrutor = t.ministrante ?? t.instrutor?.nome ?? "";
  const conteudo = t.conteudo ?? t.temaCadastro?.conteudo ?? "";
  const participantes = t.participantes;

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
          <div style={{ fontSize: 14, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3 }}>Lista de Presença — DDS (Diálogo Diário de Segurança)</div>
          <div style={{ marginTop: 6 }}>
            <div style={{ fontWeight: 700, fontSize: 11.5 }}>{emp.razaoSocial.toUpperCase()}</div>
            <div style={{ fontSize: 10 }}>CNPJ: {fmtCnpj(emp.cnpj)}{endereco ? ` · ${endereco}` : ""}</div>
          </div>
        </div>
      </div>

      {/* Dados do DDS */}
      <div style={{ fontWeight: 700, fontSize: 11, margin: "9px 0 4px", borderBottom: "1px solid #000", paddingBottom: 2 }}>Dados do DDS — {t.numero}</div>
      <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr", columnGap: 18, rowGap: 2, fontSize: 10.5 }}>
        <div><span style={label}>Tema: </span><span style={val}>{t.tema.toUpperCase()}</span></div>
        <div><span style={label}>Data: </span><span style={val}>{fmtData(t.data)}</span></div>
        <div><span style={label}>Ministrado por: </span><span style={val}>{instrutor ? instrutor.toUpperCase() : "________________________________"}</span></div>
        <div><span style={label}>Horário: </span><span style={val}>{t.horaInicio ?? "____:____"}{t.duracaoMin ? ` · ${t.duracaoMin} min` : " · ____ min"}</span></div>
        <div><span style={label}>Local: </span><span style={val}>{t.local ? t.local.toUpperCase() : "________________________________"}</span></div>
      </div>
      <div style={{ marginTop: 6, fontSize: 10 }}>
        <span style={label}>Conteúdo abordado: </span>
        {conteudo ? <span style={{ whiteSpace: "pre-line" }}>{conteudo}</span> : <>
          <span style={{ display: "block", borderBottom: "1px solid #999", height: 14, marginTop: 2 }} />
          <span style={{ display: "block", borderBottom: "1px solid #999", height: 16 }} />
        </>}
      </div>

      <p style={{ fontSize: 9.5, margin: "8px 0 6px", textAlign: "justify" }}>
        Declaramos que participamos do Diálogo Diário de Segurança acima, recebendo as orientações sobre os riscos da atividade, as medidas de
        prevenção e os procedimentos de segurança (NR-01, item 1.7 — capacitação e informação aos trabalhadores).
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
          <div style={{ borderTop: "1px solid #000", paddingTop: 3, fontSize: 10 }}>{instrutor ? instrutor.toUpperCase() : "Ministrante"}</div>
          <div style={{ fontSize: 9, color: "#444" }}>Ministrante do DDS</div>
        </div>
        <div style={{ flex: 1, textAlign: "center" }}>
          <div style={{ borderTop: "1px solid #000", paddingTop: 3, fontSize: 10 }}>Responsável SST</div>
          <div style={{ fontSize: 9, color: "#444" }}>{emp.razaoSocial}</div>
        </div>
      </div>
    </div>
  );
}
