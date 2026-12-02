import { berlinToday, ymdCompact } from "@/lib/format";

const CPV = "classification-cpv IN (09310000 09123000 09300000 65300000 09120000 65310000 65200000)";

/** EU-27, ISO-3166 alpha-3, so wie die TED-Search sie filtert. */
export const EU_BUYER_COUNTRIES = [
  "AUT", "BEL", "BGR", "HRV", "CYP", "CZE", "DNK", "EST", "FIN", "FRA", "DEU", "GRC", "HUN", "IRL", "ITA", "LVA", "LTU", "LUX", "MLT", "NLD", "POL", "PRT", "ROU", "SVK", "SVN", "ESP", "SWE",
] as const;

const COUNTRY = `buyer-country IN (${EU_BUYER_COUNTRIES.join(" ")})`;

export function competitionQueries(day = berlinToday()): { name: string; query: string }[] {
  const ymd = ymdCompact(day);
  const base = `${COUNTRY} AND form-type=competition AND ${CPV}`;
  return [
    { name: "angebotsfrist", query: `${base} AND deadline-receipt-tender-date-lot>=${ymd}` },
    { name: "teilnahmefrist", query: `${base} AND deadline-receipt-request-date-lot>=${ymd}` },
  ];
}

export function awardQuery(sinceIso: string): string {
  return `${COUNTRY} AND form-type=result AND ${CPV} AND publication-date>=${ymdCompact(sinceIso)}`;
}
