// Política de privacidade pública da empresa dona da página de links
// (exigida pela Meta para publicar o app do WhatsApp). Em
// link.<dominio>/privacidade (o middleware reescreve para /l/d.<host>/privacidade).
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { prismaSemEscopo as db } from "@/lib/prisma";

export const dynamic = "force-dynamic";
type P = { params: { slug: string } };

async function empresaDa(slug: string) {
  const s = decodeURIComponent(slug);
  const pagina = await db.linkPagina.findFirst({ where: s.startsWith("d.") ? { dominio: s.slice(2) } : { slug: s }, select: { empresaId: true } });
  if (!pagina) return null;
  return db.empresa.findUnique({ where: { id: pagina.empresaId }, select: { razaoSocial: true, nomeFantasia: true, cnpj: true, email: true, telefone: true, logradouro: true, numero: true, cidade: true, estado: true } });
}
const cnpjFmt = (c: string) => c.replace(/\D/g, "").replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const e = await empresaDa(params.slug);
  return { title: `Política de privacidade — ${e?.nomeFantasia || e?.razaoSocial || ""}`, robots: { index: true } };
}

export default async function Privacidade({ params }: P) {
  const e = await empresaDa(params.slug);
  if (!e) notFound();
  const nome = e.nomeFantasia || e.razaoSocial;
  const H = ({ children }: { children: React.ReactNode }) => <h2 className="mt-6 text-base font-semibold">{children}</h2>;
  return (
    <main className="mx-auto max-w-2xl px-5 py-10 text-[15px] leading-relaxed text-neutral-800">
      <h1 className="text-2xl font-bold">Política de privacidade</h1>
      <p className="mt-1 text-sm text-neutral-500">{e.razaoSocial} · CNPJ {cnpjFmt(e.cnpj)} · atualizada em 15/12/2026</p>

      <p className="mt-5">Esta política explica como a {nome} trata os dados pessoais de quem fala com a empresa pelo WhatsApp, pela página de links e pelos demais canais de atendimento, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018).</p>

      <H>Quais dados coletamos</H>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Nome do perfil e número de telefone do WhatsApp;</li>
        <li>O conteúdo das mensagens, fotos, áudios e documentos que você nos envia e as nossas respostas;</li>
        <li>Na página de links: o canal pelo qual você chegou (ex.: Instagram, anúncio), o tipo de aparelho e o site de origem, de forma anônima;</li>
        <li>Dados que você informar para orçamento ou compra (endereço de entrega, CPF/CNPJ).</li>
      </ul>

      <H>Para que usamos</H>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Responder ao seu contato, fazer orçamentos, vendas e entregas;</li>
        <li>Registrar o atendimento no nosso sistema de gestão, para que qualquer atendente dê continuidade;</li>
        <li>Saber quais canais de divulgação trazem clientes (estatística interna).</li>
      </ul>
      <p className="mt-2">Não vendemos nem alugamos seus dados e não enviamos mensagens em massa sem o seu pedido.</p>

      <H>Base legal</H>
      <p className="mt-2">Execução de contrato e de procedimentos preliminares a pedido do titular (orçamento e venda), cumprimento de obrigação legal (fiscal) e legítimo interesse (estatística de canais e histórico de atendimento).</p>

      <H>Com quem compartilhamos</H>
      <p className="mt-2">Com a Meta Platforms (WhatsApp), que transmite as mensagens; com provedores de hospedagem e banco de dados do nosso sistema; e com órgãos públicos quando a lei exigir (ex.: nota fiscal). Esses provedores tratam os dados apenas para prestar o serviço.</p>

      <H>Por quanto tempo guardamos</H>
      <p className="mt-2">Conversas e cadastros de quem não se tornou cliente: até 2 anos após o último contato. Dados de clientes e de vendas: pelo prazo exigido pela legislação fiscal e comercial.</p>

      <H>Seus direitos</H>
      <p className="mt-2">Você pode pedir a qualquer momento acesso, correção, ou exclusão dos seus dados, e saber com quem foram compartilhados. Basta pedir pelo próprio WhatsApp ou pelo contato abaixo; respondemos em até 15 dias.</p>

      <H>Exclusão de dados</H>
      <p className="mt-2">Para excluir seus dados, envie &quot;excluir meus dados&quot; no nosso WhatsApp ou escreva para o e-mail abaixo. Apagamos as conversas e o cadastro, exceto o que a lei obriga a manter.</p>

      <H>Contato</H>
      <p className="mt-2">{e.razaoSocial}<br />{[e.logradouro, e.numero].filter(Boolean).join(", ")}{e.cidade ? ` — ${e.cidade}/${e.estado ?? ""}` : ""}<br />{e.email && <>E-mail: {e.email}<br /></>}{e.telefone && <>Telefone: {e.telefone}</>}</p>
    </main>
  );
}
