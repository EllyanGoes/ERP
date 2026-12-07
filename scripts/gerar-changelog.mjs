#!/usr/bin/env node
// Gera src/data/changelog.json (Histórico de atualizações do menu do usuário)
// a partir do git log. Roda no `prebuild` e pode rodar à mão.
//
// O arquivo fica versionado: na Vercel o clone é raso (poucos commits), então o
// script MESCLA o que o git enxerga com o que já está no arquivo (por hash) —
// nunca perde histórico. Se o git não existir, mantém o arquivo como está.
// Nunca derruba o build.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destino = path.join(raiz, "src/data/changelog.json");

// Tipos de commit que viram entrada para o usuário. Os demais (chore, docs,
// refactor, style, ci, wip, revert, test…) são internos e ficam de fora.
const TIPOS = { feat: "novo", fix: "correcao", perf: "melhoria", ui: "melhoria", ux: "melhoria", sec: "correcao" };

function parse(hash, data, assunto) {
  const m = assunto.match(/^([a-zA-Z]+)(?:\(([^)]*)\))?!?:\s*(.+)$/);
  if (!m) return null;
  const tipo = TIPOS[m[1].toLowerCase()];
  if (!tipo) return null;
  return { h: hash.slice(0, 7), d: data, t: tipo, s: (m[2] || "").trim(), m: m[3].trim() };
}

function lerAtual() {
  try { return JSON.parse(readFileSync(destino, "utf8")); } catch { return []; }
}

function lerGit() {
  const out = execFileSync("git", ["log", "--no-merges", "--format=%H%x1f%cI%x1f%s%x1e"], {
    cwd: raiz, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"],
  });
  return out.split("\x1e").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [h, d, s] = l.split("\x1f");
    return parse(h, d, s);
  }).filter(Boolean);
}

try {
  const atual = lerAtual();
  let doGit = [];
  try { doGit = lerGit(); } catch { /* sem git (ou sem .git): fica o arquivo versionado */ }

  const porHash = new Map(atual.map((e) => [e.h, e]));
  for (const e of doGit) porHash.set(e.h, e);
  const tudo = Array.from(porHash.values()).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));

  if (tudo.length !== atual.length || doGit.length > 0) {
    writeFileSync(destino, JSON.stringify(tudo).replace(/\},\{/g, "},\n{") + "\n");
  }
  console.log(`[changelog] ${tudo.length} entradas (${doGit.length} lidas do git).`);
} catch (e) {
  console.warn("[changelog] não gerado:", e?.message ?? e);
}
