/** @type {import('next').NextConfig} */
const nextConfig = {
  // Versão do build (commit do deploy na Vercel): o cliente compara com
  // /api/versao para avisar "Nova versão disponível".
  env: {
    NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || "dev",
    // Data/hora do build (versão exibida no rodapé do menu do usuário).
    NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
  },
  typescript: {
    // Type errors will be shown as warnings in dev but won't fail the build.
    // Fix progressively as each module stabilizes.
    ignoreBuildErrors: true,
  },
  experimental: {
    // Clientes de e-mail (módulo /email): rodam como módulos Node, sem bundle.
    serverComponentsExternalPackages: ["imapflow", "mailparser", "nodemailer"],
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  async redirects() {
    return [
      // Rota renomeada: /contabilidade/custeio → /contabilidade/cpv (links antigos).
      { source: "/contabilidade/custeio", destination: "/contabilidade/cpv", permanent: true },
    ];
  },
};

export default nextConfig;
