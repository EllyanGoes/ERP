// Páginas legais PÚBLICAS do Dyflow ERP como Provedor de Tecnologia da Meta
// (app "Dyflow ERP"). Exigidas pela Análise do App: política de privacidade,
// termos e instruções de exclusão de dados. O controlador dos dados das
// conversas é a empresa cliente; a AD Tech é operadora (LGPD art. 5º, VII).
import Link from "next/link";

export const PROVEDOR = {
  razaoSocial: "AMAZONIA DIGITAL TECNOLOGIA LTDA",
  marca: "Dyflow ERP",
  cnpj: "51.483.369/0001-33",
  endereco: "Av. Maria Lúcia Brasão, 483, Jardim Marco Zero, Macapá/AP, CEP 68903-390",
  email: "ellyan.goes@dyflow.com.br",
  atualizada: "16/12/2026",
};

export function H({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-7 text-base font-semibold text-neutral-900">{children}</h2>;
}

export function PaginaLegal({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10 text-[15px] leading-relaxed text-neutral-800">
      <p className="text-sm font-semibold text-neutral-500">{PROVEDOR.marca}</p>
      <h1 className="mt-1 text-2xl font-bold text-neutral-900">{titulo}</h1>
      <p className="mt-1 text-sm text-neutral-500">
        {PROVEDOR.razaoSocial} · CNPJ {PROVEDOR.cnpj} · atualizada em {PROVEDOR.atualizada}
      </p>
      {children}
      <nav className="mt-10 flex flex-wrap gap-4 border-t pt-4 text-sm text-neutral-500">
        <Link href="/legal/privacidade" className="hover:underline">Política de privacidade</Link>
        <Link href="/legal/termos" className="hover:underline">Termos de uso</Link>
        <Link href="/legal/exclusao-dados" className="hover:underline">Exclusão de dados</Link>
      </nav>
    </main>
  );
}
