import { redirect } from "next/navigation";

// O crédito fica na ficha do cliente, em PDV › Clientes.
export default function Page() { redirect("/pdv/clientes"); }
