import type { FitResult, MatchDraft, SupplierView } from "@/lib/domain";
import { daysUntil } from "@/lib/format";

export type TenderFacts = {
  volumeGwh: number | null;
  energy: string;
  deadline: Date | null;
  greenShareRequired: number | null;
  newPlantsOnly: boolean;
  procedureType: string;
  deliveryPointCount: number | null;
};

export function scoreFit(tender: TenderFacts, supplier: SupplierView, matches: MatchDraft[], now = new Date()): FitResult {
  const reasons: string[] = [];
  const warnings: string[] = [];
  const blockers: string[] = [];
  let score = 0;
  let hardFail = false;

  const cap = tender.energy === "GAS" ? supplier.maxGwhGas : tender.energy === "STROM" ? supplier.maxGwhStrom : Math.min(supplier.maxGwhStrom, supplier.maxGwhGas);
  if (tender.volumeGwh == null) {
    score += 12;
    reasons.push("Jahresmenge steht noch nicht fest. Vor dem Angebot in den Unterlagen prüfen.");
  } else if (tender.volumeGwh > cap) {
    hardFail = true;
    const msg = `Jahresmenge ${tender.volumeGwh} GWh liegt über der Partnergrenze von ${cap} GWh.`;
    reasons.push(msg);
    blockers.push(msg);
  } else if (tender.volumeGwh >= 5) {
    score += 25;
    reasons.push(`Jahresmenge ${tender.volumeGwh} GWh passt ins obere Partnerfenster.`);
  } else if (tender.volumeGwh >= 0.5) {
    score += 25;
    reasons.push(`Jahresmenge ${tender.volumeGwh} GWh passt.`);
  } else {
    score += 18;
    reasons.push(`Kleine Menge ${tender.volumeGwh} GWh, für die Partner darstellbar.`);
  }

  const left = daysUntil(tender.deadline, now);
  if (left == null) {
    score += 6;
    reasons.push("Keine Angebotsfrist erkannt.");
  } else if (left < 0) {
    reasons.push("Die Frist ist abgelaufen.");
  } else if (left <= 2) {
    score += 6;
    reasons.push(`Nur noch ${left} Tag(e) bis zur Frist.`);
  } else if (left <= 14) {
    score += 15;
    reasons.push(`Frist in ${left} Tagen, noch machbar.`);
  } else {
    score += 12;
    reasons.push(`Frist in ${left} Tagen.`);
  }

  const mandatory = matches.filter((m) => m.mandatory);
  if (!mandatory.length) {
    score += 16;
    reasons.push("Aus dem Bekanntmachungstext sind noch keine Einzelnachweise erkannt.");
  } else {
    const ok = mandatory.filter((m) => m.status === "ERFUELLT").length;
    score += Math.round((40 * ok) / mandatory.length);
    reasons.push(`Eignung: ${ok} von ${mandatory.length} Pflichtpunkten erfüllt.`);
  }
  for (const m of matches) {
    if (m.status === "FEHLT") warnings.push(`${m.title} fehlt und kommt in die Lieferantenanfrage.`);
    if (m.status === "ABGELAUFEN") warnings.push(`${m.title} ist abgelaufen.`);
    if (m.status === "NICHT_ERFUELLBAR") {
      hardFail = true;
      blockers.push(`${m.title}: ${m.note}`);
    }
  }

  if (tender.newPlantsOnly && !supplier.newPlants) {
    hardFail = true;
    blockers.push("Die Ausschreibung verlangt Neuanlagen, der Partner deckt das nicht.");
  }
  const green = tender.greenShareRequired ?? 0;
  if (green >= 50 && !supplier.greenPower) {
    hardFail = true;
    blockers.push(`Gefordert sind ${green} % Grünstrom, der Partner liefert das nicht.`);
  } else if (green > 0 && supplier.greenPower) {
    score += 10;
    reasons.push(`Grünstrom ${green} % ist beim Partner darstellbar.`);
  } else {
    score += 6;
  }

  const procedure = tender.procedureType.toLowerCase();
  if (procedure.includes("dbs") || procedure.includes("dynamic")) {
    score += 6;
    reasons.push("Dynamisches Beschaffungssystem: Teilnahme statt eines einzelnen Jahresangebots.");
  } else if (procedure === "open" || procedure.includes("offen")) {
    score += 10;
    reasons.push("Offenes Verfahren, direktes Angebot möglich.");
  } else if (procedure) {
    score += 7;
    reasons.push("Teilnahmewettbewerb oder Verhandlung, erst qualifizieren.");
  }

  if ((tender.deliveryPointCount ?? 0) > 400) {
    score -= 5;
    warnings.push("Sehr viele Lieferstellen, die Liste vor der Anfrage sichten.");
  }

  score = Math.max(0, Math.min(100, score));
  if (hardFail) score = Math.min(score, 15);
  const summary = hardFail
    ? blockers[0] ?? "Für diesen Partner nicht erfüllbar."
    : warnings.length
      ? `${score} Punkte, ${warnings.length} offene Nachweise.`
      : `${score} Punkte, Nachweise passen.`;
  return { score, hardFail, summary, reasons, warnings, blockers };
}

export function bestFit(results: { supplier: SupplierView; fit: FitResult }[]): { supplier: SupplierView; fit: FitResult } | null {
  const ranked = [...results].sort((a, b) => Number(a.fit.hardFail) - Number(b.fit.hardFail) || b.fit.score - a.fit.score);
  return ranked[0] ?? null;
}
