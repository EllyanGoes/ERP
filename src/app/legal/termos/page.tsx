import type { Metadata } from "next";
import { PaginaLegal, H, PROVEDOR } from "../provedor";

export const metadata: Metadata = { title: "Termos de uso — Dyflow ERP", robots: { index: true } };

export default function Termos() {
  return (
    <PaginaLegal titulo="Termos de uso">
      <p className="mt-5">
        Estes termos regem o uso do {PROVEDOR.marca}, sistema de gestão empresarial da {PROVEDOR.razaoSocial}, por empresas clientes e seus usuários.
      </p>

      <H>O serviço</H>
      <p className="mt-2">
        O {PROVEDOR.marca} oferece módulos de gestão (compras, vendas, estoque, financeiro, marketing e outros). A integração com o WhatsApp
        Business permite que a empresa cliente conecte o próprio número e acompanhe as conversas dentro do sistema. O acesso é dado pela
        empresa cliente aos seus usuários, com login individual.
      </p>

      <H>Integração com o WhatsApp</H>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>A empresa cliente conecta a conta pelo cadastro oficial da Meta e pode remover o acesso a qualquer momento nas configurações da Meta;</li>
        <li>A conta do WhatsApp Business continua sendo da empresa cliente, no portfólio empresarial dela;</li>
        <li>A empresa cliente é responsável por cumprir as Políticas do WhatsApp Business e Comercial da Meta e a LGPD em relação aos seus contatos, incluindo ter base legal para tratar os dados das conversas;</li>
        <li>É proibido usar o sistema para spam, mensagens não solicitadas ou conteúdo ilícito.</li>
      </ul>

      <H>Responsabilidades</H>
      <p className="mt-2">
        Os usuários devem manter a senha em sigilo e usar o sistema apenas para as atividades da empresa. A {PROVEDOR.razaoSocial} mantém o
        serviço com cuidado razoável, mas não responde por indisponibilidade de serviços de terceiros, como a Plataforma do WhatsApp.
      </p>

      <H>Dados pessoais</H>
      <p className="mt-2">
        O tratamento de dados segue a <a href="/legal/privacidade" className="underline">política de privacidade</a>.
      </p>

      <H>Alterações e contato</H>
      <p className="mt-2">
        Estes termos podem ser atualizados; a data no topo indica a versão vigente. Dúvidas:{" "}
        <a href={`mailto:${PROVEDOR.email}`} className="underline">{PROVEDOR.email}</a>. Foro da comarca de Macapá/AP.
      </p>
    </PaginaLegal>
  );
}
