import { notFound, redirect } from "next/navigation";
import { Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { Campo, Destaque, LinhaLink, Pill, Secao, SemAcesso, Vazio } from "@/components/mobile/Consulta";
import { prisma } from "@/lib/prisma";
import { whereClientesDoEscopo } from "@/lib/clientes-escopo";
import { ACESSO_CONSULTA, STATUS_CLIENTE, STATUS_PEDIDO, acessoApp, hojeUTC, num } from "@/lib/mobile-consulta";
import { formatBRL, formatCPFCNPJ, formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Cliente no app: contato com toque (ligar, WhatsApp, e-mail, mapa), em aberto
// e vencido (financeiro/comercial), títulos em aberto e últimos pedidos
// (comercial). Só clientes visíveis para a empresa ativa (clientes-escopo).

const soDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
function whatsapp(fone: string | null | undefined): string | null {
  const d = soDigitos(fone);
  if (d.length < 10) return null;
  return `https://wa.me/${d.startsWith("55") && d.length > 11 ? d : `55${d}`}`;
}

export default async function ClienteMobile({ params }: { params: { id: string } }) {
  const acesso = await acessoApp();
  if (!acesso) redirect(`/login?next=/m/clientes/${params.id}`);
  if (!acesso.podeAlgum(ACESSO_CONSULTA.cliente)) {
    return (<><MobileHeader title="Cliente" back /><SemAcesso texto="Você não tem acesso a clientes." /></>);
  }
  const verPedidos = acesso.pode("comercial");
  const verTitulos = acesso.pode("financeiro") || acesso.pode("comercial");

  const cliente = await prisma.cliente.findFirst({
    where: { AND: [{ id: params.id }, await whereClientesDoEscopo()] },
    select: {
      id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true, tipoPessoa: true, status: true,
      email: true, telefone: true, celular: true, observacoes: true,
      logradouro: true, numero: true, complemento: true, bairro: true, cidade: true, estado: true, cep: true,
      latitude: true, longitude: true,
    },
  });
  if (!cliente) notFound();

  const hoje = hojeUTC();
  const [titulos, pedidos] = await Promise.all([
    verTitulos
      ? prisma.contaReceber.findMany({
          where: { clienteId: cliente.id, status: { in: ["ABERTA", "VENCIDA", "PARCIAL"] } },
          orderBy: [{ dataVencimento: "asc" }],
          select: { id: true, numero: true, descricao: true, valorOriginal: true, valorPago: true, dataVencimento: true, parcelaNumero: true, parcelaTotal: true },
        })
      : Promise.resolve([]),
    verPedidos
      ? prisma.pedidoVenda.findMany({
          where: { OR: [{ clienteId: cliente.id }, { clienteFinalId: cliente.id }] },
          orderBy: { dataEmissao: "desc" },
          take: 10,
          select: { id: true, numero: true, status: true, dataEmissao: true, valorTotal: true },
        })
      : Promise.resolve([]),
  ]);

  const aberto = titulos.map((t) => ({ ...t, saldo: Math.max(0, num(t.valorOriginal) - num(t.valorPago)), vencido: !!t.dataVencimento && t.dataVencimento < hoje }));
  const totalAberto = aberto.reduce((s, t) => s + t.saldo, 0);
  const totalVencido = aberto.filter((t) => t.vencido).reduce((s, t) => s + t.saldo, 0);

  const nome = cliente.nomeFantasia || cliente.razaoSocial;
  const fone = cliente.celular || cliente.telefone;
  const wa = whatsapp(cliente.celular) ?? whatsapp(cliente.telefone);
  const endereco = [
    [cliente.logradouro, cliente.numero].filter(Boolean).join(", "),
    cliente.complemento, cliente.bairro,
    [cliente.cidade, cliente.estado].filter(Boolean).join("/"),
  ].filter(Boolean).join(" · ");
  const mapa = cliente.latitude != null && cliente.longitude != null
    ? `https://www.google.com/maps/search/?api=1&query=${cliente.latitude},${cliente.longitude}`
    : endereco ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(endereco)}` : null;
  const st = STATUS_CLIENTE[cliente.status];

  const acoes = [
    fone && { href: `tel:${soDigitos(fone)}`, label: "Ligar", icon: Phone },
    wa && { href: wa, label: "WhatsApp", icon: MessageCircle },
    cliente.email && { href: `mailto:${cliente.email}`, label: "E-mail", icon: Mail },
    mapa && { href: mapa, label: "Mapa", icon: MapPin },
  ].filter(Boolean) as { href: string; label: string; icon: typeof Phone }[];

  return (
    <>
      <MobileHeader title={nome} subtitle="Cliente" back />
      <div className="space-y-5 p-4">
        <div>
          <p className="text-lg font-semibold leading-snug">{nome}</p>
          {cliente.nomeFantasia && cliente.nomeFantasia !== cliente.razaoSocial && <p className="text-sm text-muted-foreground">{cliente.razaoSocial}</p>}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {st && <Pill tom={st.tom}>{st.label}</Pill>}
            {cliente.cpfCnpj && <span className="text-xs text-muted-foreground tabular-nums">{formatCPFCNPJ(cliente.cpfCnpj)}</span>}
          </div>
        </div>

        {acoes.length > 0 && (
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${acoes.length}, minmax(0, 1fr))` }}>
            {acoes.map((a) => (
              <a key={a.label} href={a.href} target={a.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer"
                className="flex flex-col items-center gap-1 rounded-2xl border border-border bg-card py-3 text-xs font-medium shadow-sm active:bg-muted">
                <a.icon className="h-5 w-5 text-primary" />{a.label}
              </a>
            ))}
          </div>
        )}

        {verTitulos && (
          <div className="grid grid-cols-2 gap-3">
            <Destaque rotulo="Em aberto" valor={formatBRL(totalAberto)} sub={`${aberto.length} título${aberto.length === 1 ? "" : "s"}`} />
            <Destaque rotulo="Vencido" valor={formatBRL(totalVencido)} tom={totalVencido > 0 ? "perigo" : "ok"} />
          </div>
        )}

        {verTitulos && aberto.length > 0 && (
          <Secao titulo="Títulos em aberto">
            {aberto.slice(0, 15).map((t) => (
              <div key={t.id} className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{t.numero}{t.parcelaTotal && t.parcelaTotal > 1 ? ` · ${t.parcelaNumero}/${t.parcelaTotal}` : ""}</p>
                  <p className={`text-xs ${t.vencido ? "font-medium text-danger" : "text-muted-foreground"}`}>
                    {t.dataVencimento ? `${t.vencido ? "venceu" : "vence"} ${formatDate(t.dataVencimento)}` : "sem vencimento"}
                  </p>
                </div>
                <span className="text-sm font-semibold tabular-nums">{formatBRL(t.saldo)}</span>
              </div>
            ))}
            {aberto.length > 15 && <Vazio>+ {aberto.length - 15} títulos na versão completa</Vazio>}
          </Secao>
        )}

        {verPedidos && (
          <Secao titulo="Últimos pedidos">
            {pedidos.length === 0 ? <Vazio>Nenhum pedido.</Vazio> : pedidos.map((p) => {
              const s = STATUS_PEDIDO[p.status];
              return (
                <LinhaLink key={p.id} href={`/m/pedidos/${p.id}`} direita={<span className="text-sm font-medium tabular-nums">{formatBRL(num(p.valorTotal))}</span>}>
                  <p className="text-sm font-medium">{p.numero}</p>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">{formatDate(p.dataEmissao)} {s && <Pill tom={s.tom}>{s.label}</Pill>}</p>
                </LinhaLink>
              );
            })}
          </Secao>
        )}

        <Secao titulo="Contato e endereço">
          {cliente.celular && <Campo rotulo="Celular">{cliente.celular}</Campo>}
          {cliente.telefone && <Campo rotulo="Telefone">{cliente.telefone}</Campo>}
          {cliente.email && <Campo rotulo="E-mail"><span className="break-all">{cliente.email}</span></Campo>}
          {endereco && <Campo rotulo="Endereço">{endereco}</Campo>}
          {cliente.cep && <Campo rotulo="CEP">{cliente.cep}</Campo>}
          {!cliente.celular && !cliente.telefone && !cliente.email && !endereco && <Vazio>Sem contato cadastrado.</Vazio>}
        </Secao>

        {cliente.observacoes && (
          <Secao titulo="Observações"><p className="whitespace-pre-line px-4 py-3 text-sm">{cliente.observacoes}</p></Secao>
        )}

        <a href={`/clientes/${cliente.id}`} className="block py-2 text-center text-sm text-muted-foreground underline-offset-4 active:underline">
          Abrir na versão completa
        </a>
      </div>
    </>
  );
}
