export type EnergyKind = "STROM" | "GAS" | "BEIDE" | "UNBEKANNT";

export type RequirementStatus = "ERFUELLT" | "FEHLT" | "ABGELAUFEN" | "NICHT_ERFUELLBAR" | "UNBEKANNT";

export type RequirementDraft = {
  category: string;
  title: string;
  detail: string;
  mandatory: boolean;
  exclusionRisk: boolean;
  snippet: string;
  maxAgeDays: number | null;
  threshold: string;
};

export type EvidenceView = {
  id?: string;
  category: string;
  title: string;
  issuedAt: Date | null;
  validUntil: Date | null;
  maxAgeDays: number | null;
};

export type SupplierView = {
  id?: string;
  name: string;
  maxGwhStrom: number;
  maxGwhGas: number;
  greenPower: boolean;
  newPlants: boolean;
  channel: "FEG" | "EMAIL" | string;
  email: string;
  legalForm: string;
  registerId: string;
};

export type MatchDraft = {
  category: string;
  title: string;
  status: RequirementStatus;
  note: string;
  mandatory: boolean;
  exclusionRisk: boolean;
  evidenceTitle: string;
};

export type FitResult = {
  score: number;
  hardFail: boolean;
  summary: string;
  reasons: string[];
  warnings: string[];
  blockers: string[];
};
