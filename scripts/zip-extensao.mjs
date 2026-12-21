#!/usr/bin/env node
// Empacota extensao-whatsapp/ em public/extensao/pdv-whatsapp.zip (link
// "Baixar extensão" na aba WhatsApp do PDV). Roda no `prebuild`; o zip não é
// versionado. Nunca derruba o build.
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { zipSync } from "fflate";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const origem = path.join(raiz, "extensao-whatsapp");
const destino = path.join(raiz, "public/extensao/pdv-whatsapp.zip");

try {
  const arquivos = {};
  for (const nome of readdirSync(origem)) {
    if (nome.startsWith(".")) continue;
    // Arquivos na raiz do zip: o "Extrair tudo" do Windows e o Utilitário de
    // Compactação do Mac já criam a pasta pdv-whatsapp; com pasta dentro do zip
    // ficava pdv-whatsapp/pdv-whatsapp e o Chrome não achava o manifest.json.
    arquivos[nome] = new Uint8Array(readFileSync(path.join(origem, nome)));
  }
  mkdirSync(path.dirname(destino), { recursive: true });
  writeFileSync(destino, zipSync(arquivos, { level: 9 }));
  const versao = JSON.parse(readFileSync(path.join(origem, "manifest.json"), "utf8")).version;
  writeFileSync(path.join(path.dirname(destino), "versao.json"), JSON.stringify({ versao }));
  console.log(`extensão ${versao} empacotada (${Object.keys(arquivos).length} arquivos)`);
} catch (e) {
  console.warn("não empacotei a extensão:", e?.message ?? e);
}
