import type { RequirementDraft } from "@/lib/domain";
import { parseGermanNumber, snippet } from "@/lib/format";
import { CATEGORIES } from "@/lib/eligibility/catalog";

type Rule = {
  category: string;
  title: string;
  pattern: RegExp;
  exclusionRisk?: boolean;
  maxAgeDays?: number | null;
};

const RULES: Rule[] = [
  { category: "MIN_VOLUME", title: "Mindest-Jahresabgabe", pattern: /Mindest(?:jahres)?(?:abgabe|menge|liefermenge)/i },
  { category: "MIN_TURNOVER", title: "Mindestumsatz", pattern: /Mindestjahresumsatz|Umsatz des Unternehmens|wirtschaftliche und finanzielle Leistungsfähigkeit/i },
  { category: "REFERENCES", title: "Referenzen", pattern: /Referenz(?:en|auftrag|leistungen)?/i },
  { category: "COMMERCIAL_REGISTER", title: "Handelsregisterauszug", pattern: /Handelsregister(?:auszug)?/i },
  { category: "CENTRAL_TRADE_REGISTER", title: "Gewerbezentralregisterauszug", pattern: /Gewerbezentralregister/i, maxAgeDays: 90 },
  { category: "LIABILITY_INSURANCE", title: "Betriebshaftpflicht", pattern: /(?:Berufs|Betriebs)haftpflicht/i },
  { category: "CREDIT_REPORT", title: "Bonitätsauskunft", pattern: /Bonität|Creditreform|Crefo/i },
  { category: "TAX_CLEARANCE", title: "Unbedenklichkeit Finanzamt", pattern: /Finanzamt/i },
  { category: "HEALTH_INSURANCE_CLEARANCE", title: "Unbedenklichkeit Krankenkasse", pattern: /Krankenkasse/i },
  { category: "ACCIDENT_INSURANCE_CLEARANCE", title: "Unbedenklichkeit Berufsgenossenschaft", pattern: /Berufsgenossenschaft/i },
  { category: "SELF_DECLARATION_GWB", title: "Eigenerklärung §§ 123/124 GWB", pattern: /§§?\s*123[^.]{0,40}124\s*GWB|Ausschlussgründe nach §§?\s*123/i, exclusionRisk: true },
  { category: "RUS_SANCTIONS", title: "RUS-Sanktionen", pattern: /Russland-Sanktion|RUS-Sanktion|Verordnung\s*\(EU\)\s*Nr?\.?\s*833|Sanktionen gegen Russland/i, exclusionRisk: true },
  { category: "TARIFF_COMPLIANCE", title: "Tariftreue und Mindestlohn", pattern: /Tariftreue|Mindestlohngesetz|Arbeitnehmer-?Entsendegesetz/i },
  { category: "GREEN_ORIGIN", title: "Grünstrom-Herkunftsnachweise", pattern: /Grünstrom|Ökostrom|Oekostrom|Herkunftsnachweis|erneuerbaren Energien/i },
  { category: "MODEL_CONTRACT", title: "Mustervertrag akzeptieren", pattern: /Mustervertrag|Änderungen am (?:Muster)?[Vv]ertrag|Abweichungen führen zum Ausschluss|unverändert zu akzeptieren/i, exclusionRisk: true },
  { category: "EEE", title: "Einheitliche Europäische Eigenerklärung", pattern: /Einheitliche Europäische Eigenerklärung|\bEEE\b/i },
  { category: "DATA_PROTECTION", title: "Datenschutz / AVV", pattern: /Auftragsverarbeitung|\bAVV\b|Datenschutzkonzept|Datenschutz/i },
];

function sentences(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split(/\n+|(?<=[.!;])\s+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 8);
}

function thresholdFor(category: string, sentence: string): string {
  if (category === "MIN_VOLUME") {
    const m = /(\d{1,3}(?:\.\d{3})+|\d+(?:[.,]\d+)?)\s*(GWh|MWh|kWh|Mio\.?\s*kWh)/i.exec(sentence);
    if (!m) return "";
    return `${m[1]} ${m[2].replace(/\s+/g, " ")}`;
  }
  if (category === "MIN_TURNOVER" || category === "LIABILITY_INSURANCE") {
    const m = /(\d{1,3}(?:\.\d{3})+|\d+(?:[.,]\d+)?)\s*(Mio\.?)?\s*(?:Euro|EUR|€)/i.exec(sentence);
    if (!m) return "";
    return `${m[1]}${m[2] ? " Mio." : ""} Euro`;
  }
  if (category === "GREEN_ORIGIN") {
    if (/100\s*(?:%|Prozent)/i.test(sentence)) return "100 %";
    const m = /(\d{1,3})\s*(?:%|Prozent)/.exec(sentence);
    if (m) return `${m[1]} %`;
  }
  return "";
}

export function volumeThresholdGwh(threshold: string): number | null {
  if (!threshold) return null;
  const m = /(\d{1,3}(?:\.\d{3})+|\d+(?:[.,]\d+)?)\s*(GWh|MWh|kWh|Mio\.?\s*kWh)/i.exec(threshold);
  if (!m) return null;
  let n = parseGermanNumber(m[1]);
  if (n == null) return null;
  const unit = m[2].toLowerCase();
  if (unit.startsWith("mwh")) n /= 1000;
  else if (unit.includes("kwh") && unit.includes("mio")) {
    /* already GWh */
  } else if (unit.includes("kwh")) n /= 1_000_000;
  return n;
}

export function extractRequirements(text: string): RequirementDraft[] {
  const body = text || "";
  const lines = sentences(body);
  const found: RequirementDraft[] = [];
  for (const rule of RULES) {
    const line = lines.find((s) => rule.pattern.test(s)) ?? (rule.pattern.test(body) ? snippet(body, 400) : "");
    if (!line) continue;
    const meta = CATEGORIES.find((c) => c.id === rule.category);
    let maxAge = rule.maxAgeDays ?? meta?.defaultMaxAgeDays ?? null;
    if (rule.category === "CENTRAL_TRADE_REGISTER" && /drei Monate|3 Monate/i.test(line)) maxAge = 90;
    if (rule.category === "COMMERCIAL_REGISTER" && /sechs Monate|6 Monate/i.test(line)) maxAge = 183;
    found.push({
      category: rule.category,
      title: rule.title,
      detail: line,
      mandatory: true,
      exclusionRisk: Boolean(rule.exclusionRisk) || rule.category === "MODEL_CONTRACT" || rule.category === "SELF_DECLARATION_GWB",
      snippet: snippet(line, 360),
      maxAgeDays: maxAge,
      threshold: thresholdFor(rule.category, line),
    });
  }
  return found;
}

export function contractRiskSentences(text: string): string[] {
  const found = sentences(text).filter((s) =>
    /Änderungen am (?:Muster)?[Vv]ertrag|unverändert zu akzeptieren|Abweichungen führen zum Ausschluss|führt zum Ausschluss/i.test(s),
  );
  return [...new Set(found)];
}
