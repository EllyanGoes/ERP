export const dynamic = "force-dynamic";
// App do estoquista › Histórico dos últimos 30 dias de quem está usando o celular.
import { rotaPdv } from "@/lib/pdv/acesso";
import { historicoDoApp } from "@/lib/pdv/historico-app";

export async function GET() {
  return rotaPdv(["estoquista", "expedicao"], (a) => historicoDoApp(a));
}
