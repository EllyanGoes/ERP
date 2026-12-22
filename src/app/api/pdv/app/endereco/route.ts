export const dynamic = "force-dynamic";
// App de campo › endereço da posição do GPS, para o carimbo das fotos. Usa o
// OpenStreetMap (Nominatim) e guarda o resultado por ~100 m para não repetir.
import { NextRequest } from "next/server";
import { ErroPdv, rotaPdv } from "@/lib/pdv/acesso";

type End = { road?: string; house_number?: string; suburb?: string; neighbourhood?: string; village?: string; hamlet?: string; city?: string; town?: string; municipality?: string; postcode?: string; "ISO3166-2-lvl4"?: string; state?: string };
const cache = new Map<string, string>();

function montarEndereco(a: End): string {
  const rua = [a.road, a.house_number].filter(Boolean).join(", ");
  const bairro = a.suburb ?? a.neighbourhood ?? a.village ?? a.hamlet;
  const cidade = a.city ?? a.town ?? a.municipality;
  const uf = a["ISO3166-2-lvl4"]?.split("-")[1] ?? a.state;
  const lugar = [cidade, uf].filter(Boolean).join(" - ");
  return [[rua, bairro].filter(Boolean).join(" - "), lugar, a.postcode].filter(Boolean).join(", ");
}

export async function GET(req: NextRequest) {
  return rotaPdv(["estoquista", "motorista", "expedicao"], async () => {
    const sp = new URL(req.url).searchParams, lat = Number(sp.get("lat")), lng = Number(sp.get("lng"));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new ErroPdv("Posição inválida.", 400);
    const k = `${lat.toFixed(3)},${lng.toFixed(3)}`;
    const ja = cache.get(k);
    if (ja !== undefined) return { endereco: ja };
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 5000);
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=pt-BR&lat=${lat}&lon=${lng}`, { headers: { "User-Agent": "ERP-Tramontin/1.0 (carimbo de fotos)" }, signal: ctl.signal });
      if (!r.ok) return { endereco: null };
      const j = (await r.json()) as { address?: End };
      const e = j.address ? montarEndereco(j.address) : "";
      if (cache.size > 2000) cache.clear();
      cache.set(k, e);
      return { endereco: e || null };
    } catch { return { endereco: null }; } finally { clearTimeout(t); }
  });
}
