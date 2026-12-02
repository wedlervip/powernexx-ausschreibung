import type { EvidenceView, MatchDraft, RequirementDraft, SupplierView } from "@/lib/domain";
import { volumeThresholdGwh } from "@/lib/eligibility/extract";

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function evidenceFreshness(
  doc: EvidenceView,
  now: Date,
  requiredMaxAge: number | null,
): "GUELTIG" | "LAEUFT_AB" | "ABGELAUFEN" {
  const maxAge = doc.maxAgeDays ?? requiredMaxAge;
  let expiry: Date | null = doc.validUntil;
  if (doc.issuedAt && maxAge) {
    const byAge = addDays(doc.issuedAt, maxAge);
    expiry = expiry && expiry < byAge ? expiry : byAge;
  }
  if (expiry && expiry.getTime() < now.getTime()) return "ABGELAUFEN";
  const reminder = 21;
  if (expiry && expiry.getTime() - now.getTime() <= reminder * 86_400_000) return "LAEUFT_AB";
  return "GUELTIG";
}

export function matchRequirements(
  requirements: RequirementDraft[],
  supplier: SupplierView,
  evidence: EvidenceView[],
  now: Date,
  options?: { contractDeviations?: string[] },
): MatchDraft[] {
  const deviations = options?.contractDeviations ?? [];
  return requirements.map((req) => {
    if (req.category === "MIN_VOLUME") {
      const need = volumeThresholdGwh(req.threshold);
      const cap = Math.max(supplier.maxGwhStrom, supplier.maxGwhGas);
      if (need != null && need > cap) {
        return row(req, "NICHT_ERFUELLBAR", `Gefordert sind ${req.threshold}, die Partnergrenze liegt bei ${cap} GWh/a.`, "");
      }
      return row(req, "ERFUELLT", need == null ? "Mindestmenge ohne klaren Schwellenwert, im Partnerfenster prüfbar." : `Schwelle ${req.threshold} liegt im Partnerfenster.`, "");
    }
    if (req.category === "GREEN_ORIGIN" && !supplier.greenPower) {
      return row(req, "NICHT_ERFUELLBAR", "Dieser Partner liefert keinen Grünstrom.", "");
    }
    if (req.category === "MODEL_CONTRACT" && deviations.length) {
      return row(req, "NICHT_ERFUELLBAR", `Abweichung erfasst: ${deviations.join("; ")}. Das führt in der Regel zum Ausschluss.`, "");
    }
    if (req.category === "MODEL_CONTRACT") {
      return row(req, "ERFUELLT", "Der Mustervertrag wird unverändert akzeptiert. Jede Änderung wäre ein Ausschlussrisiko.", "");
    }
    const docs = evidence.filter((e) => e.category === req.category);
    if (!docs.length) return row(req, "FEHLT", "In der Nachweis-Bibliothek liegt nichts dazu.", "");
    const ranked = docs
      .map((doc) => ({ doc, freshness: evidenceFreshness(doc, now, req.maxAgeDays) }))
      .sort((a, b) => rank(a.freshness) - rank(b.freshness));
    const best = ranked[0];
    if (best.freshness === "ABGELAUFEN") {
      return row(req, "ABGELAUFEN", `${best.doc.title} ist abgelaufen oder älter als erlaubt.`, best.doc.title);
    }
    if (best.freshness === "LAEUFT_AB") {
      return row(req, "ERFUELLT", `${best.doc.title} ist noch gültig, läuft aber bald ab.`, best.doc.title);
    }
    return row(req, "ERFUELLT", "Liegt in der Bibliothek.", best.doc.title);
  });
}

function rank(value: string): number {
  if (value === "GUELTIG") return 0;
  if (value === "LAEUFT_AB") return 1;
  return 2;
}

function row(req: RequirementDraft, status: MatchDraft["status"], note: string, evidenceTitle: string): MatchDraft {
  return {
    category: req.category,
    title: req.title,
    status,
    note,
    mandatory: req.mandatory,
    exclusionRisk: req.exclusionRisk || status === "NICHT_ERFUELLBAR",
    evidenceTitle,
  };
}
