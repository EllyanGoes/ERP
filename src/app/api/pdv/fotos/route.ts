export const dynamic = "force-dynamic";
// PDV › foto tirada no app (carregamento, retirada, entrega, entrada). Chega depois
// do registro quando o aparelho estava sem sinal; `chave` impede repetir.
import { NextRequest } from "next/server";
import { ErroPdv, rotaPdv } from "@/lib/pdv/acesso";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { uploadBlob } from "@/lib/blob";

const UUID = /^[0-9a-f-]{36}$/i;

export async function POST(req: NextRequest) {
  return rotaPdv(["expedicao", "estoquista", "motorista"], async (a) => {
    const f = await req.formData().catch(() => null);
    const txt = (k: string) => String(f?.get(k) ?? "").trim();
    const arquivo = f?.get("arquivo"), chave = txt("chave"), eventoChave = txt("eventoChave");
    if (!(arquivo instanceof Blob) || !UUID.test(chave) || !UUID.test(eventoChave)) throw new ErroPdv("Foto inválida.", 400);
    if (!["image/jpeg", "image/webp", "image/png"].includes(arquivo.type) || arquivo.size > 4_000_000) throw new ErroPdv("A foto precisa ser uma imagem de até 4 MB.", 400);
    const ja = await db.pdvFoto.findUnique({ where: { chave }, select: { id: true } });
    if (ja) return ja;
    const tirada = new Date(Math.min(Date.parse(txt("tiradaEm")) || Date.now(), Date.now()));
    const { url } = await uploadBlob(`pdv/fotos/${a.empresaId}/${eventoChave}/${chave}.${arquivo.type.split("/")[1]}`, arquivo, arquivo.type);
    return db.pdvFoto.create({ data: { chave, eventoChave, empresaId: a.empresaId, tipo: txt("tipo").slice(0, 60) || "Foto", url, contentType: arquivo.type, tiradaEm: tirada, autor: a.nome }, select: { id: true } });
  });
}
