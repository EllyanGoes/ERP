// App do estoquista e do motorista (docs/pdv-prd.md): um endereço só; o CPF diz o
// papel. A casca não tem dado nenhum e fica guardada no celular para abrir sem sinal.
import type { Metadata, Viewport } from "next";
import Campo from "@/components/campo/Campo";
import RecarregaVersaoNova from "@/components/shared/RecarregaVersaoNova";

export const metadata: Metadata = { title: "Pátio e entregas", manifest: "/campo.webmanifest", robots: { index: false, follow: false }, appleWebApp: { capable: true, title: "Entregas" }, icons: { apple: "/icons/apple-touch-icon.png" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1d4ed8", viewportFit: "cover" };

export default function CampoPage() { return <div data-campo><RecarregaVersaoNova /><Campo /></div>; }
