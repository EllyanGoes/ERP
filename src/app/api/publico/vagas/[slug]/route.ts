export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { criarAnexoRh } from "@/lib/sst-anexo";
import { MAX_MB_CURRICULO } from "@/lib/rh-recrutamento-const";
import { hashIp, salvarCandidato } from "@/lib/rh-recrutamento";
import { cpfValido } from "@/lib/rh-admissao-const";

const LIMITE_POR_HORA = 5;
const TIPOS_OK = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"];

// POST multipart { nome, cpf?, email?, telefone, cidade, bairro?, pretensao?, mensagem?, consentimento=on, site (honeypot), file? }
// Página pública /vagas/<slug>. Sem sessão: grava na empresa da vaga.
export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  const vaga = await prismaSemEscopo.rhVaga.findUnique({ where: { slug: params.slug }, select: { id: true, empresaId: true, titulo: true, etapas: true, publicada: true, status: true } });
  if (!vaga || !vaga.publicada || vaga.status !== "ABERTA") return NextResponse.json({ error: "Esta vaga não está mais aberta." }, { status: 404 });
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Envio inválido." }, { status: 400 });
  // Honeypot: robô preenche o campo escondido → finge sucesso.
  if (String(form.get("site") ?? "").trim()) return NextResponse.json({ ok: true });

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "0";
  const ipHash = hashIp(ip);
  const recentes = await prismaSemEscopo.rhCandidatura.count({ where: { ipHash, createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
  if (recentes >= LIMITE_POR_HORA) return NextResponse.json({ error: "Muitos envios a partir desta conexão. Tente de novo mais tarde." }, { status: 429 });

  const g = (k: string) => String(form.get(k) ?? "").trim();
  const nome = g("nome"), telefone = g("telefone"), email = g("email"), cidade = g("cidade"), cpf = g("cpf");
  if (nome.length < 3) return NextResponse.json({ error: "Informe seu nome completo." }, { status: 400 });
  if (telefone.replace(/\D/g, "").length < 10) return NextResponse.json({ error: "Informe um telefone com DDD." }, { status: 400 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "E-mail inválido." }, { status: 400 });
  if (cpf && !cpfValido(cpf)) return NextResponse.json({ error: "CPF inválido." }, { status: 400 });
  if (!cidade) return NextResponse.json({ error: "Informe sua cidade." }, { status: 400 });
  if (form.get("consentimento") !== "on") return NextResponse.json({ error: "É preciso aceitar o termo de uso dos dados." }, { status: 400 });

  const file = form.get("file");
  let curriculoDocumentoId: string | null = null;
  if (file && typeof file !== "string" && file.size > 0) {
    if (file.size > MAX_MB_CURRICULO * 1024 * 1024) return NextResponse.json({ error: `O currículo pode ter até ${MAX_MB_CURRICULO} MB.` }, { status: 400 });
    if (file.type && !TIPOS_OK.includes(file.type)) return NextResponse.json({ error: "Envie o currículo em PDF ou foto (JPG/PNG)." }, { status: 400 });
    const r = await criarAnexoRh({ file, tipo: "curriculo", titulo: `Currículo — ${nome}`, empresaId: vaga.empresaId, usuarioNome: "Página de vagas", publico: true });
    if ("erro" in r) return NextResponse.json({ error: "Não foi possível receber o arquivo. Tente de novo." }, { status: 502 });
    curriculoDocumentoId = r.documentoId;
  }

  const candidato = await salvarCandidato({
    nome, cpf: cpf || null, email: email || null, telefone, cidade, bairro: g("bairro") || null, origem: "SITE_VAGAS",
    cargoInteresse: vaga.titulo, pretensaoSalarial: Number(g("pretensao").replace(/\./g, "").replace(",", ".")) || null,
    curriculoDocumentoId, consentimento: true,
  }, "Página de vagas");

  const ja = await prismaSemEscopo.rhCandidatura.findUnique({ where: { vagaId_candidatoId: { vagaId: vaga.id, candidatoId: candidato.id } } });
  const msg = g("mensagem").slice(0, 2000) || null;
  if (ja) {
    await prismaSemEscopo.rhCandidaturaEvento.create({ data: { candidaturaId: ja.id, tipo: "NOTA", texto: `Candidatou-se de novo pela página${msg ? `: ${msg}` : ""}${curriculoDocumentoId ? " (currículo atualizado)" : ""}`, autor: "Página de vagas" } });
    return NextResponse.json({ ok: true });
  }
  const ultimo = await prismaSemEscopo.rhCandidatura.aggregate({ where: { vagaId: vaga.id, etapa: vaga.etapas[0] }, _max: { ordem: true } });
  await prismaSemEscopo.rhCandidatura.create({
    data: {
      vagaId: vaga.id, candidatoId: candidato.id, etapa: vaga.etapas[0] ?? "Triagem", ordem: (ultimo._max.ordem ?? 0) + 1, origem: "SITE_VAGAS", ipHash, criadoPor: "Página de vagas",
      eventos: { create: { tipo: "CRIADA", texto: msg ? `Pela página de vagas: ${msg}` : "Pela página de vagas", autor: "Página de vagas" } },
    },
  });
  return NextResponse.json({ ok: true }, { status: 201 });
}
