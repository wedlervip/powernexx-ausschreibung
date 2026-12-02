import { berlinToday, ymdCompact } from "@/lib/format";

const CPV = "classification-cpv IN (09310000 09123000 09300000 65300000 09120000 65310000 65200000)";

export function competitionQueries(day = berlinToday()): { name: string; query: string }[] {
  const ymd = ymdCompact(day);
  const base = `buyer-country=DEU AND form-type=competition AND ${CPV}`;
  return [
    { name: "angebotsfrist", query: `${base} AND deadline-receipt-tender-date-lot>=${ymd}` },
    { name: "teilnahmefrist", query: `${base} AND deadline-receipt-request-date-lot>=${ymd}` },
  ];
}

export function awardQuery(sinceIso: string): string {
  return `buyer-country=DEU AND form-type=result AND ${CPV} AND publication-date>=${ymdCompact(sinceIso)}`;
}
