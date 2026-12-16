import type { Metadata } from "next";
import { PaginaLegal, H, PROVEDOR } from "../provedor";

export const metadata: Metadata = { title: "Exclusão de dados — Dyflow ERP", robots: { index: true } };

export default function ExclusaoDados() {
  return (
    <PaginaLegal titulo="Como pedir a exclusão dos seus dados">
      <H>Se você conversou com uma empresa pelo WhatsApp</H>
      <p className="mt-2">
        Envie um e-mail para <a href={`mailto:${PROVEDOR.email}`} className="underline">{PROVEDOR.email}</a> com o assunto
        “Exclusão de dados”, informando o número de telefone usado no WhatsApp e, se souber, o nome da empresa com quem conversou.
        Você também pode fazer o pedido diretamente à empresa.
      </p>
      <p className="mt-2">
        Confirmamos o pedido em até 5 dias úteis e apagamos o contato, as conversas e os arquivos ligados a esse número em até 15 dias,
        exceto dados que a lei obriga a guardar (por exemplo, documentos fiscais de uma compra). Você recebe a confirmação por e-mail.
      </p>

      <H>Se você é uma empresa cliente</H>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Para remover o acesso do {PROVEDOR.marca} à sua conta do WhatsApp Business: no Meta Business Suite, vá em Configurações › Integrações conectadas (ou Usuários › Parceiros) e remova o app {PROVEDOR.marca};</li>
        <li>Para desconectar e apagar as conversas já guardadas: no ERP, Marketing › WhatsApp › Conexão › “Desconectar e apagar histórico” (administrador da empresa). A exclusão é imediata. Também pode pedir pelo e-mail acima; apagamos em até 30 dias.</li>
      </ul>

      <H>Se você é usuário do ERP</H>
      <p className="mt-2">
        Peça ao administrador da sua empresa ou escreva para o e-mail acima. Excluímos seus dados de acesso, mantendo apenas o registro de
        autoria exigido para a segurança e a auditoria dos lançamentos da empresa.
      </p>
    </PaginaLegal>
  );
}
