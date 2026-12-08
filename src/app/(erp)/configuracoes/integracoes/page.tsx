"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import PageHeader from "@/components/shared/PageHeader";
import { cn } from "@/lib/utils";
import {
  Loader2, MessageCircle, Send, Database, ChevronRight,
  Wifi, WifiOff, HelpCircle, CreditCard, Receipt, Megaphone, Landmark, ShieldCheck,
} from "lucide-react";

type ConnStatus = "idle" | "ok" | "error" | "unconfigured";

function StatusPill({ status }: { status: ConnStatus }) {
  if (status === "idle") return null;
  if (status === "ok") return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-success/15 text-success">
      <Wifi className="w-2.5 h-2.5" /> Conectado
    </span>
  );
  if (status === "error") return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-danger/15 text-danger">
      <WifiOff className="w-2.5 h-2.5" /> Erro
    </span>
  );
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-muted text-muted-foreground">
      <HelpCircle className="w-2.5 h-2.5" /> Não configurado
    </span>
  );
}

export default function IntegracoesPage() {
  const [loading,    setLoading]    = useState(true);
  const [waStatus,   setWaStatus]   = useState<ConnStatus>("idle");
  const [tgStatus,   setTgStatus]   = useState<ConnStatus>("idle");
  const [waProvider, setWaProvider] = useState("Evolution API");
  const [payStatus,  setPayStatus]  = useState<ConnStatus>("idle");
  const [nfeStatus,  setNfeStatus]  = useState<ConnStatus>("idle");
  const [adsStatus,  setAdsStatus]  = useState<ConnStatus>("idle");
  const [asaasStatus, setAsaasStatus] = useState<ConnStatus>("idle");

  const loadStatuses = useCallback(async () => {
    setLoading(true);
    try {
      const cfg = await fetch("/api/configuracoes/integracoes").then((r) => r.json());

      // WA status
      const prov = cfg.wa_provider ?? "evolution";
      const provLabels: Record<string, string> = {
        evolution: "Evolution API",
        meta:      "Meta Cloud API",
        zapi:      "Z-API",
      };
      setWaProvider(provLabels[prov] ?? prov);
      const hasWa =
        prov === "evolution" ? !!(cfg.wa_evolution_url && cfg.wa_evolution_instance && cfg.wa_evolution_apikey) :
        prov === "meta"      ? !!(cfg.wa_meta_phone_id && cfg.wa_meta_access_token) :
                               !!(cfg.wa_zapi_instance_id && cfg.wa_zapi_token);
      setWaStatus(hasWa ? "ok" : "unconfigured");

      // Telegram
      setTgStatus(!!(cfg.tg_bot_token && cfg.tg_chat_id) ? "ok" : "unconfigured");

      // Focus NFe (módulo Fiscal): "ok" se o master token da conta está salvo
      setNfeStatus(cfg.fiscal_master_token ? "ok" : "unconfigured");

      // Plataformas de Anúncios: "ok" se qualquer plataforma tem a credencial mínima
      const temAds =
        !!(cfg.ads_meta_access_token && cfg.ads_meta_ad_account_id) ||
        !!(cfg.ads_google_developer_token && cfg.ads_google_refresh_token && cfg.ads_google_customer_id) ||
        !!(cfg.ads_tiktok_access_token && cfg.ads_tiktok_advertiser_id);
      setAdsStatus(temAds ? "ok" : "unconfigured");

      // Pagamento (maquininha): "ok" se alguma empresa tem a cobrança ativa
      try {
        const pay = await fetch("/api/configuracoes/integracoes/pagamento").then((r) => r.json());
        const algumaAtiva = Array.isArray(pay.data) && pay.data.some((c: { ativo: boolean }) => c.ativo);
        setPayStatus(algumaAtiva ? "ok" : "unconfigured");
      } catch { setPayStatus("unconfigured"); }

      // Asaas (cobrança + NFS-e): "ok" se alguma empresa tem a integração ativa
      try {
        const as = await fetch("/api/configuracoes/integracoes/asaas").then((r) => r.json());
        setAsaasStatus(Array.isArray(as.data) && as.data.some((c: { ativo: boolean }) => c.ativo) ? "ok" : "unconfigured");
      } catch { setAsaasStatus("unconfigured"); }
    } catch {
      setWaStatus("unconfigured");
      setTgStatus("unconfigured");
      setPayStatus("unconfigured");
      setNfeStatus("unconfigured");
      setAdsStatus("unconfigured");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadStatuses(); }, [loadStatuses]);

  if (loading) return (
    <div className="px-8 pt-8 text-muted-foreground flex items-center gap-2 text-sm">
      <Loader2 className="w-4 h-4 animate-spin" /> Carregando integrações...
    </div>
  );

  const integrations = [
    {
      href:    "/configuracoes/integracoes/whatsapp",
      icon:    <MessageCircle className="w-5 h-5 text-success" />,
      bg:      "bg-success/10 border-emerald-100",
      title:   "WhatsApp Business",
      desc:    "Mensagens e aprovações de Solicitações de Compra via WhatsApp",
      badge:   waProvider,
      badgeCn: "bg-success/10 text-success border-success/30",
      status:  waStatus,
    },
    {
      href:    "/configuracoes/integracoes/telegram",
      icon:    <Send className="w-5 h-5 text-sky-500" />,
      bg:      "bg-sky-50 dark:bg-sky-500/15 border-sky-100",
      title:   "Telegram",
      desc:    "Notificações e aprovações via bot do Telegram",
      badge:   "Bot API",
      badgeCn: "bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-100",
      status:  tgStatus,
    },
    {
      href:    "/contabilidade/integracao-dexion",
      icon:    <Database className="w-5 h-5 text-warning" />,
      bg:      "bg-warning/10 border-warning/20",
      title:   "Banco Dexion (contador)",
      desc:    "Leitura da cópia do Firebird do escritório contábil — balancete e comparativo no módulo Contabilidade",
      badge:   "Firebird",
      badgeCn: "bg-warning/10 text-warning border-warning/20",
      status:  "idle" as const,
    },
    {
      href:    "/configuracoes/integracoes/pagamento",
      icon:    <CreditCard className="w-5 h-5 text-success" />,
      bg:      "bg-success/10 border-emerald-100",
      title:   "Maquininha / Pagamento",
      desc:    "Credenciais da adquirente por empresa para cobrança no Caixa",
      badge:   "Por empresa",
      badgeCn: "bg-success/10 text-success border-success/30",
      status:  payStatus,
    },
    {
      href:    "/configuracoes/integracoes/asaas",
      icon:    <Landmark className="w-5 h-5 text-info" />,
      bg:      "bg-info/10 border-info/20",
      title:   "Asaas",
      desc:    "Cobrança automática dos contratos (PIX, boleto, cartão), NFS-e e e-mail ao cliente, com baixa automática",
      badge:   "Por empresa",
      badgeCn: "bg-info/10 text-info border-info/30",
      status:  asaasStatus,
    },
    {
      href:    "/configuracoes/integracoes/focus-nfe",
      icon:    <Receipt className="w-5 h-5 text-violet-600 dark:text-violet-400" />,
      bg:      "bg-violet-50 dark:bg-violet-500/15 border-violet-100",
      title:   "Focus NFe",
      desc:    "Emissão e consulta de documentos fiscais — provedor do módulo Fiscal",
      badge:   "NF-e / SEFAZ",
      badgeCn: "bg-violet-50 dark:bg-violet-500/15 text-violet-600 dark:text-violet-400 border-violet-100",
      status:  nfeStatus,
    },
    {
      href:    "/configuracoes/integracoes/certificado",
      icon:    <ShieldCheck className="w-5 h-5 text-primary" />,
      bg:      "bg-primary/10 border-primary/20",
      title:   "Certificado digital A1",
      desc:    "e-CNPJ da empresa ativa — sela os PDFs assinados eletronicamente (termos de EPI)",
      badge:   "Por empresa",
      badgeCn: "bg-primary/10 text-primary border-primary/30",
      status:  "idle" as const,
    },
    {
      href:    "/configuracoes/integracoes/ads",
      icon:    <Megaphone className="w-5 h-5 text-fuchsia-600 dark:text-fuchsia-400" />,
      bg:      "bg-fuchsia-50 dark:bg-fuchsia-500/15 border-fuchsia-100",
      title:   "Plataformas de Anúncios",
      desc:    "Importação diária de investimento e métricas das campanhas de marketing",
      badge:   "Meta · Google · TikTok",
      badgeCn: "bg-fuchsia-50 dark:bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400 border-fuchsia-100",
      status:  adsStatus,
    },
  ];

  const comingSoon = [
    { icon: "🔄", name: "ERP Externo / SAP",  desc: "Sincronização de pedidos e estoque" },
    { icon: "🚚", name: "Transportadoras",     desc: "Rastreamento e cotação de frete" },
  ];

  return (
    <div>
      <PageHeader
        title="Integrações"
        breadcrumbs={[{ label: "Configurações" }, { label: "Integrações" }]}
        subtitle="Conecte o ERP a serviços externos de mensagens, banco de dados e mais"
      />

      <div className="px-8 pb-8 max-w-3xl space-y-3">

        {/* Active integrations */}
        {integrations.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="group block bg-card rounded-2xl border border-border hover:border-border hover:shadow-sm transition-all duration-150"
          >
            <div className="flex items-center gap-4 px-5 py-4">
              <div className={cn("w-10 h-10 rounded-xl border flex items-center justify-center shrink-0", item.bg)}>
                {item.icon}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-foreground text-sm">{item.title}</p>
                  <span className={cn("text-[10px] font-medium px-2 py-0.5 rounded-full border", item.badgeCn)}>
                    {item.badge}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">{item.desc}</p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <StatusPill status={item.status} />
                <ChevronRight className="w-4 h-4 text-muted-foreground/60 group-hover:text-muted-foreground transition-colors" />
              </div>
            </div>
          </Link>
        ))}

        {/* Divider */}
        <div className="pt-2 pb-1">
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Em breve</p>
        </div>

        {/* Coming soon */}
        {comingSoon.map((item) => (
          <div key={item.name} className="bg-card rounded-2xl border border-border border-dashed">
            <div className="flex items-center gap-4 px-5 py-4 opacity-50 cursor-not-allowed">
              <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center shrink-0 text-lg">
                {item.icon}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-foreground text-sm">{item.name}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{item.desc}</p>
              </div>
              <span className="text-[10px] font-medium px-2.5 py-1 rounded-full bg-muted text-muted-foreground shrink-0">
                Em breve
              </span>
            </div>
          </div>
        ))}

      </div>
    </div>
  );
}
