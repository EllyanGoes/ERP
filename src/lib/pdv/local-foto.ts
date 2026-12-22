// Posição e endereço para o carimbo das fotos do app. Pede o GPS uma vez e
// reaproveita por 2 minutos; o endereço vem do ERP (sem internet, fica só a posição).
export type LocalFoto = { lat: number; lng: number; endereco: string | null };
let ultimo: { l: LocalFoto; em: number } | null = null;
let indo: Promise<LocalFoto | null> | null = null;

function posicao(): Promise<GeolocationPosition | null> {
  return new Promise((ok) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition(ok, () => ok(null), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 120_000 });
  });
}

async function endereco(lat: number, lng: number): Promise<string | null> {
  try {
    const r = await fetch(`/api/pdv/app/endereco?lat=${lat}&lng=${lng}`, { cache: "no-store" });
    if (!r.ok) return null;
    return ((await r.json()).data?.endereco as string | null) ?? null;
  } catch { return null; }
}

/** Começa a buscar (ao abrir a tela de fotos) e devolve a mais recente. */
export function buscarLocal(): Promise<LocalFoto | null> {
  if (ultimo && Date.now() - ultimo.em < 120_000) return Promise.resolve(ultimo.l);
  if (indo) return indo;
  indo = (async () => {
    const p = await posicao();
    if (!p) return ultimo?.l ?? null;
    const lat = p.coords.latitude, lng = p.coords.longitude;
    const mesmo = ultimo && Math.abs(ultimo.l.lat - lat) < 0.001 && Math.abs(ultimo.l.lng - lng) < 0.001 && ultimo.l.endereco;
    const l = { lat, lng, endereco: mesmo ? ultimo!.l.endereco : await endereco(lat, lng) };
    ultimo = { l, em: Date.now() };
    return l;
  })().finally(() => { indo = null; });
  return indo;
}

/** Espera o local no máximo `ms`; se não vier a tempo, segue sem. */
export async function localAgora(ms = 4000): Promise<LocalFoto | null> {
  return Promise.race([buscarLocal(), new Promise<LocalFoto | null>((ok) => setTimeout(() => ok(ultimo?.l ?? null), ms))]);
}
