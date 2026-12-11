export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { colaboradorDoTokenMinhasOS } from "@/lib/manutencao/backlog-executante";

// Manifest do "Minhas OS" — cada mecânico instala o PRÓPRIO app (o link pessoal
// é o start_url). Escopo "/" para as páginas das OS (/os/…) abrirem dentro do
// app; o id separa do app do ERP (/m).
export async function GET(_req: Request, { params }: { params: { token: string } }) {
  if (!colaboradorDoTokenMinhasOS(params.token)) return NextResponse.json({ error: "Link inválido." }, { status: 404 });
  const inicio = `/minhas-os/${params.token}`;
  return NextResponse.json(
    {
      id: inicio,
      name: "Minhas OS",
      short_name: "Minhas OS",
      description: "Ordens de serviço da Manutenção",
      start_url: inicio,
      scope: "/",
      display: "standalone",
      orientation: "portrait",
      background_color: "#ffffff",
      theme_color: "#c2410c",
      lang: "pt-BR",
      // Toque longo no ícone (Android): atalhos.
      shortcuts: [
        { name: "Pedir serviço", short_name: "Pedir", url: `${inicio}/nova-ss`, icons: [{ src: "/icons/os-192.png", sizes: "192x192" }] },
        { name: "Ler QR da máquina", short_name: "Ler QR", url: `${inicio}/nova-ss?qr=1`, icons: [{ src: "/icons/os-192.png", sizes: "192x192" }] },
        { name: "Minhas solicitações", short_name: "Minhas SS", url: `${inicio}/ss`, icons: [{ src: "/icons/os-192.png", sizes: "192x192" }] },
      ],
      icons: [
        { src: "/icons/os-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icons/os-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icons/os-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-store" } },
  );
}
