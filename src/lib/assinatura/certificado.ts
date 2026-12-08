// Certificado A1 (e-CNPJ) da empresa — guardado SÓ cifrado pelo cofre e usado
// para selar (PAdES) os PDFs assinados. O arquivo .pfx e a senha são enviados
// pelo próprio usuário na tela de configuração; nunca saem do servidor.
import forge from "node-forge";
import { prismaSemEscopo } from "@/lib/prisma";
import { cifrar, decifrar, cofreConfigurado } from "@/lib/processos-cofre";

export type InfoCertificado = { titular: string; documento: string | null; emissor: string | null; serial: string; validoDe: Date; validoAte: Date };

/** Abre o .pfx e devolve os dados do certificado do titular (erro amigável se a senha não bater). */
export function lerPfx(pfx: Buffer, senha: string): InfoCertificado {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(pfx.toString("binary"))), false, senha);
  } catch {
    throw new Error("Não foi possível abrir o certificado: senha errada ou arquivo não é um .pfx/.p12.");
  }
  const chaves = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ];
  if (!chaves.length) throw new Error("O arquivo não tem a chave privada (exporte o A1 com a chave).");
  const certs = (p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? []).map((b) => b.cert).filter((c): c is forge.pki.Certificate => !!c);
  // Certificado do titular = o que não é AC (sem basicConstraints cA).
  const cert = certs.find((c) => !(c.getExtension("basicConstraints") as { cA?: boolean } | null)?.cA) ?? certs[0];
  if (!cert) throw new Error("Certificado não encontrado no arquivo.");
  const cn = (cert.subject.getField("CN")?.value as string | undefined) ?? "";
  // e-CNPJ ICP-Brasil: CN = "RAZÃO SOCIAL:CNPJ"; senão procura 14 dígitos ASCII
  // no SubjectAltName (otherName 2.16.76.1.3.3).
  let documento: string | null = cn.match(/:(\d{14})$/)?.[1] ?? null;
  if (!documento) {
    const san = cert.getExtension("subjectAltName") as { value?: string } | null;
    documento = san?.value?.match(/\d{14}/)?.[0] ?? null;
  }
  return {
    titular: cn.replace(/:\d{11,14}$/, "") || "—",
    documento,
    emissor: (cert.issuer.getField("CN")?.value as string | undefined) ?? null,
    serial: cert.serialNumber,
    validoDe: cert.validity.notBefore,
    validoAte: cert.validity.notAfter,
  };
}

export async function salvarCertificado(p: { empresaId: string; pfx: Buffer; senha: string; enviadoPor: string }) {
  if (!cofreConfigurado()) throw new Error("O cofre de senhas não está configurado no servidor.");
  const info = lerPfx(p.pfx, p.senha);
  if (info.validoAte.getTime() < Date.now()) throw new Error(`Certificado vencido em ${info.validoAte.toLocaleDateString("pt-BR")}.`);
  return prismaSemEscopo.$transaction(async (tx) => {
    await tx.certificadoDigital.updateMany({ where: { empresaId: p.empresaId, ativo: true }, data: { ativo: false } });
    return tx.certificadoDigital.create({
      data: { empresaId: p.empresaId, ...info, pfx: cifrar(p.pfx.toString("base64")), senha: cifrar(p.senha), enviadoPor: p.enviadoPor },
      select: { id: true, titular: true, documento: true, emissor: true, validoDe: true, validoAte: true },
    });
  });
}

/** Certificado ativo e dentro da validade da empresa, decifrado (só p/ uso no servidor). */
export async function certificadoParaSelar(empresaId: string): Promise<{ pfx: Buffer; senha: string; titular: string } | null> {
  if (!cofreConfigurado()) return null;
  const c = await prismaSemEscopo.certificadoDigital.findFirst({ where: { empresaId, ativo: true }, orderBy: { createdAt: "desc" } });
  if (!c || c.validoAte.getTime() < Date.now()) return null;
  return { pfx: Buffer.from(decifrar(c.pfx), "base64"), senha: decifrar(c.senha), titular: c.titular };
}

/** Visão segura (sem pfx/senha) do certificado ativo. */
export async function certificadoAtivo(empresaId: string) {
  return prismaSemEscopo.certificadoDigital.findFirst({
    where: { empresaId, ativo: true }, orderBy: { createdAt: "desc" },
    select: { id: true, titular: true, documento: true, emissor: true, validoDe: true, validoAte: true, enviadoPor: true, createdAt: true },
  });
}
