export const dynamic = "force-dynamic";
// App do estoquista › Estoque: no pátio, já vendido e disponível.
import { rotaPdv } from "@/lib/pdv/acesso";
import { estoqueDoApp } from "@/lib/pdv/estoque-app";

export const GET = () => rotaPdv(["expedicao", "estoquista", "gerente"], (a) => estoqueDoApp(a.empresaId));
