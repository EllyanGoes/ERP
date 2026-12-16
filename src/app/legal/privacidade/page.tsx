import type { Metadata } from "next";
import { PaginaLegal, H, PROVEDOR } from "../provedor";

export const metadata: Metadata = { title: "Política de privacidade — Dyflow ERP", robots: { index: true } };

export default function Privacidade() {
  return (
    <PaginaLegal titulo="Política de privacidade">
      <p className="mt-5">
        O {PROVEDOR.marca} é um sistema de gestão empresarial (ERP) oferecido pela {PROVEDOR.razaoSocial} a empresas clientes.
        Esta política explica como tratamos dados pessoais no sistema, em especial os recebidos pela integração com o WhatsApp Business
        (Plataforma do WhatsApp Business da Meta), conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018).
      </p>

      <H>Quem é responsável</H>
      <p className="mt-2">
        Cada empresa cliente que conecta o próprio número de WhatsApp ao {PROVEDOR.marca} é a <b>controladora</b> dos dados das suas conversas
        e decide para que eles são usados. A {PROVEDOR.razaoSocial} atua como <b>operadora</b>: armazena e processa esses dados apenas
        para prestar o serviço contratado, seguindo as instruções da empresa cliente. Quem conversa com uma empresa pelo WhatsApp deve
        consultar também a política de privacidade daquela empresa.
      </p>

      <H>Quais dados tratamos</H>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Dos usuários do ERP (funcionários das empresas clientes): nome, e-mail, login e registro das ações feitas no sistema;</li>
        <li>Da conta do WhatsApp Business conectada: identificação da conta e do número, nome verificado e o token de acesso concedido pela Meta (guardado cifrado);</li>
        <li>Das conversas no WhatsApp: nome do perfil e número de telefone do contato, conteúdo das mensagens (texto, fotos, áudios, documentos), data e hora, inclusive as respostas enviadas pela empresa pelo aplicativo WhatsApp Business e o histórico sincronizado na conexão.</li>
      </ul>

      <H>Para que usamos</H>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Mostrar as conversas do WhatsApp da empresa dentro do ERP, para que a equipe acompanhe o atendimento;</li>
        <li>Registrar o contato como lead ou cliente e identificar por qual canal de divulgação ele chegou;</li>
        <li>Apoiar orçamentos, pedidos e o histórico de atendimento da empresa cliente.</li>
      </ul>
      <p className="mt-2">
        Não vendemos, alugamos nem compartilhamos dados para publicidade, não usamos o conteúdo das conversas para treinar modelos
        e não enviamos mensagens em massa. Os dados de uma empresa cliente nunca ficam visíveis para outra.
      </p>

      <H>Dados recebidos da Meta</H>
      <p className="mt-2">
        Os dados obtidos pelas APIs da Meta (permissões whatsapp_business_management e whatsapp_business_messaging) são usados apenas
        para as finalidades acima, para a própria empresa que os autorizou, e seguem os Termos da Plataforma da Meta e as Políticas do WhatsApp Business.
      </p>

      <H>Com quem compartilhamos</H>
      <p className="mt-2">
        Com a Meta Platforms (WhatsApp), que transmite as mensagens; com nossos provedores de hospedagem e banco de dados (Vercel e Supabase),
        que tratam os dados apenas para manter o sistema funcionando; e com autoridades públicas quando a lei exigir.
      </p>

      <H>Segurança</H>
      <p className="mt-2">
        Acesso só com login e por permissão de módulo, conexões criptografadas (HTTPS), tokens de acesso guardados cifrados, verificação
        de assinatura nas notificações recebidas da Meta e arquivos em armazenamento privado.
      </p>

      <H>Por quanto tempo guardamos</H>
      <p className="mt-2">
        Enquanto a empresa cliente mantiver o serviço e a integração ativos, ou pelo prazo que ela definir. Quando a empresa desconecta o
        WhatsApp ou encerra o contrato, apagamos os dados das conversas em até 30 dias, salvo obrigação legal de guarda.
      </p>

      <H>Seus direitos</H>
      <p className="mt-2">
        Você pode pedir acesso, correção, portabilidade ou exclusão dos seus dados. Se você conversou com uma empresa que usa o {PROVEDOR.marca},
        o pedido pode ser feito à própria empresa ou diretamente a nós; veja <a href="/legal/exclusao-dados" className="underline">como pedir a exclusão</a>.
      </p>

      <H>Contato</H>
      <p className="mt-2">
        {PROVEDOR.razaoSocial} — {PROVEDOR.endereco}. E-mail: <a href={`mailto:${PROVEDOR.email}`} className="underline">{PROVEDOR.email}</a>.
      </p>
    </PaginaLegal>
  );
}
