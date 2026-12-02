import type { EnergyKind } from "@/lib/domain";

export type VolumeHit = { gwh: number; raw: string; confidence: number };

export function parseVolumeGwh(text: string | null | undefined): { gwh: number | null; raw: string } {
  if (!text) return { gwh: null, raw: "" };
  const t = text.replace(/\u00a0/g, " ").replace(/\u202f/g, " ");
  const hits: VolumeHit[] = [];
  const add = (gwh: number, raw: string, confidence: number) => {
    if (gwh >= 0.001 && gwh <= 50_000) hits.push({ gwh, raw: raw.trim(), confidence });
  };

  for (const m of t.matchAll(/(?:ca\.?\s*)?(\d{1,3}(?:[.,]\d+)?)\s*(?:GWh|GWH)\s*(?:pro Jahr|\/a|\/Jahr|je Jahr|p\.a\.|im Jahr|je Lieferjahr)?/gi)) {
    add(Number(m[1].replace(",", ".")), m[0], 3);
  }
  for (const m of t.matchAll(/(?:ca\.?\s*)?(\d{1,3}(?:[.,]\d+)?)\s*Mio\.?\s*kWh/gi)) {
    add(Number(m[1].replace(",", ".")), m[0], 3);
  }
  for (const m of t.matchAll(/(?:ca\.?\s*)?(\d{1,4}(?:[.,]\d+)?)\s*(?:MWh|MWH)\s*(?:pro Jahr|\/a|\/Jahr|je Jahr|im Jahr|je Lieferjahr)?/gi)) {
    add(Number(m[1].replace(",", ".")) / 1000, m[0], 2);
  }
  for (const m of t.matchAll(/(?:ca\.?\s*)?(\d{1,3}(?:\.\d{3})+|\d{5,10}|\d{1,4}(?:[.,]\d+)?)\s*kWh/gi)) {
    const num = m[1];
    let raw: number;
    if (/^\d{1,3}(?:\.\d{3})+$/.test(num)) raw = Number(num.replace(/\./g, ""));
    else if (num.includes(",") && !num.includes(".")) raw = Number(num.replace(",", "."));
    else raw = Number(num.replace(/,/g, ""));
    if (raw >= 10_000) add(raw / 1_000_000, m[0], raw >= 100_000 ? 2 : 1);
  }

  if (!hits.length) return { gwh: null, raw: "" };
  hits.sort((a, b) => b.confidence - a.confidence || b.gwh - a.gwh);
  return { gwh: Math.round(hits[0].gwh * 1000) / 1000, raw: hits[0].raw };
}

export function parseDeliveryPointCount(text: string | null | undefined): { count: number | null; raw: string } {
  if (!text) return { count: null, raw: "" };
  const patterns = [
    /(\d{1,4})\s*Abnahmestellen/i,
    /(\d{1,4})\s*Lieferstellen/i,
    /(\d{1,4})\s*Verbrauchsstellen/i,
    /(\d{1,4})\s*Entnahmestellen/i,
    /(\d{1,4})\s*Zählpunkte/i,
    /(\d{1,4})\s*Zaehlpunkte/i,
    /(\d{1,4})\s*Messstellen/i,
    /einer Abnahmestelle/i,
    /eine Abnahmestelle/i,
  ];
  for (const pattern of patterns) {
    const m = pattern.exec(text);
    if (!m) continue;
    if (m[1]) return { count: Number(m[1]), raw: m[0] };
    return { count: 1, raw: m[0] };
  }
  return { count: null, raw: "" };
}

const STROM_CPV = new Set(["09310000", "09300000", "65300000", "65310000"]);
const GAS_CPV = new Set(["09123000", "09120000", "65200000"]);

export function energyKind(title: string, description: string, cpvs: string[]): EnergyKind {
  const t = `${title}\n${description}`.toLowerCase();
  let strom = /strom|elektrizit|elektroenergie|ökostrom|oekostrom|naturstrom|grünstrom|gruenstrom|residualstrom/.test(t);
  let gas = /erdgas|gaslieferung|gasbeliefer|gasversorg|gasliefer|erdgaslieferung/.test(t);
  const set = new Set(cpvs);
  if ([...set].some((c) => STROM_CPV.has(c))) strom = true;
  if ([...set].some((c) => GAS_CPV.has(c))) gas = true;
  if (strom && gas) return "BEIDE";
  if (gas) return "GAS";
  if (strom) return "STROM";
  return "UNBEKANNT";
}

export function parseGreenShare(text: string): number | null {
  if (!text) return null;
  if (/100\s*(?:%|prozent)[^.]{0,40}(?:grün|gruen|öko|oeko|erneuerbar)/i.test(text)) return 100;
  if (/(?:grün|gruen|öko|oeko)strom[^.]{0,40}100\s*(?:%|prozent)/i.test(text)) return 100;
  const m = /(?:grünstrom|ökostrom|oekostrom)[^.]{0,40}?(\d{1,3})\s*(?:%|prozent)/i.exec(text);
  if (m) return Number(m[1]);
  if (/grünstrom|ökostrom|oekostrom|erneuerbaren energien/i.test(text)) return 100;
  return null;
}

export function parseBindingDays(text: string): number | null {
  const m = /Bindefrist[^.]{0,40}?(\d{1,3})\s*Tag/i.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  return n > 0 && n < 400 ? n : null;
}

export function mentionsNewPlants(text: string): boolean {
  return /nur aus Neuanlagen|ausschließlich Neuanlagen|Anlagen,? die nicht älter/i.test(text);
}
