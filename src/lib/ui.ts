import { daysUntil } from "@/lib/format";

export function scoreClass(score: number | null | undefined, hardFail = false): string {
  if (hardFail) return "score low";
  if (score == null) return "score";
  if (score >= 75) return "score high";
  if (score >= 45) return "score mid";
  return "score low";
}

export function deadlineLabel(date: Date | null | undefined): string {
  const left = daysUntil(date ?? null);
  if (left == null) return "ohne Frist";
  if (left < 0) return "abgelaufen";
  if (left === 0) return "heute";
  if (left === 1) return "morgen";
  return `in ${left} Tagen`;
}

export function energyClass(energy: string): string {
  if (energy === "GAS") return "pill gas";
  if (energy === "STROM") return "pill strom";
  return "pill";
}

export const PROCEDURE: Record<string, string> = {
  open: "Offenes Verfahren",
  restricted: "Nichtoffenes Verfahren",
  "neg-w-call": "Verhandlungsverfahren",
  "neg-wo-call": "Verhandlungsverfahren ohne Teilnahmewettbewerb",
  "comp-dial": "Wettbewerblicher Dialog",
  oth: "Sonstiges Verfahren",
};
