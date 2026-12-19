export const dynamic = "force-dynamic";
// PDV › Caixa › Receber do motorista: o que falta conferir.
import { rotaPdv } from "@/lib/pdv/acesso";
import { aReceberDosMotoristas } from "@/lib/pdv/acerto";

export const GET = () => rotaPdv(["caixa", "gerente"], (a) => aReceberDosMotoristas(a.empresaId));
