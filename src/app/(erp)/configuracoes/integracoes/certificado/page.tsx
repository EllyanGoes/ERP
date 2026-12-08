import { redirect } from "next/navigation";

// Tela antiga: o certificado agora fica no gerenciador (Configurações → Sistema).
export default function Page() { redirect("/admin/certificados"); }
