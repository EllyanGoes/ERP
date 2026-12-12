import type { MetadataRoute } from "next";

// PWA do app mobile (docs/mobile-web-prd.md): "Adicionar à tela inicial" abre
// direto em /m, sem a barra do navegador.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ERP",
    short_name: "ERP",
    description: "Aprovações e consultas do ERP no celular",
    lang: "pt-BR",
    start_url: "/m",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#1d4ed8",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
