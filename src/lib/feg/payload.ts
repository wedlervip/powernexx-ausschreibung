import { COMPANY } from "@/lib/company";
import type { MatchDraft, SupplierView } from "@/lib/domain";
import { formatDate, monthsBetween } from "@/lib/format";
import type { PointDraft } from "@/lib/parse/documents";

export type InquiryPayload = {
  berater: string;
  kanal: "FEG" | "EMAIL";
  kunde: {
    firma: string;
    hausverwaltung: boolean;
    ansprechpartner: string;
    telefon: string;
    email: string;
    branche: string;
    rechtsform: string;
    strasse: string;
    plz: string;
    ort: string;
  };
  lieferstellen: PointDraft[];
  angebotswuensche: {
    energie: string;
    lieferbeginn: string;
    lieferende: string;
    laufzeitMonate: number | null;
    gruenstromPct: number;
    bindefrist: string;
    preisart: string;
    bemerkung: string;
  };
  fehlendeNachweise: string[];
  email: { to: string; subject: string; body: string };
};

export type InquirySource = {
  buyer: string;
  buyerCity: string;
  buyerPostcode: string;
  title: string;
  energy: string;
  performanceStart: Date | null;
  performanceEnd: Date | null;
  greenShareRequired: number | null;
  bindingDays: number | null;
  deadline: Date | null;
  noticeUrl: string;
};

export function inferRechtsform(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("ggmbh")) return "gGmbH";
  if (n.includes("gmbh")) return "GmbH";
  if (/\bag\b/.test(n)) return "AG";
  if (n.includes("zweckverband")) return "Zweckverband";
  if (/stadt|gemeinde|landkreis|\bamt\b/.test(n)) return "Körperschaft des öffentlichen Rechts";
  return "Körperschaft des öffentlichen Rechts";
}

export function inferBranche(name: string, title: string): string {
  const n = `${name} ${title}`.toLowerCase();
  if (/klinik|krankenhaus/.test(n)) return "Gesundheitswesen";
  if (/wohn/.test(n)) return "Wohnungswirtschaft";
  if (/wasser/.test(n)) return "Wasserversorgung";
  if (/polizei|ministerium|schule|universit/.test(n)) return "Öffentliche Verwaltung";
  return "Öffentliche Auftraggeber";
}

export function isHausverwaltung(name: string, title: string): boolean {
  return /hausverwaltung|wohnungsverwalt|\bweg\b/i.test(`${name} ${title}`);
}

export function buildInquiry(source: InquirySource, supplier: SupplierView, points: PointDraft[], matches: MatchDraft[]): InquiryPayload {
  const missing = matches.filter((m) => m.status === "FEHLT" || m.status === "ABGELAUFEN").map((m) => `${m.title} (${m.status === "ABGELAUFEN" ? "abgelaufen" : "fehlt"})`);
  const start = formatDate(source.performanceStart);
  const end = formatDate(source.performanceEnd);
  const green = source.greenShareRequired ?? 0;
  const binding = source.bindingDays ? `${source.bindingDays} Tage ab Angebotsabgabe` : "aus der Bekanntmachung übernehmen, sonst 30 Tage annehmen und kennzeichnen";
  const energie = source.energy === "BEIDE" ? "Strom und Gas" : source.energy === "GAS" ? "Gas" : "Strom";
  const bemerkung = [
    `Öffentliche Ausschreibung: ${source.title}.`,
    source.noticeUrl ? `Bekanntmachung: ${source.noticeUrl}` : "",
    missing.length ? `Bitte diese Nachweise mit dem Angebot mitschicken: ${missing.join("; ")}.` : "Die hinterlegten Nachweise decken die erkannten Anforderungen.",
    "Mustervertrag unverändert akzeptieren, sonst droht der Ausschluss.",
  ]
    .filter(Boolean)
    .join(" ");
  const kunde = {
    firma: source.buyer,
    hausverwaltung: isHausverwaltung(source.buyer, source.title),
    ansprechpartner: "Vergabestelle",
    telefon: "",
    email: "",
    branche: inferBranche(source.buyer, source.title),
    rechtsform: inferRechtsform(source.buyer),
    strasse: "",
    plz: source.buyerPostcode,
    ort: source.buyerCity,
  };
  const wishes = {
    energie,
    lieferbeginn: start,
    lieferende: end,
    laufzeitMonate: monthsBetween(source.performanceStart, source.performanceEnd),
    gruenstromPct: green,
    bindefrist: binding,
    preisart: "Festpreis über die Laufzeit",
    bemerkung,
  };
  const subject = `Anfrage ${energie}: ${source.buyer} – Frist ${formatDate(source.deadline)}`;
  const body = [
    "Guten Tag,",
    "",
    "wir möchten ein Angebot für eine öffentliche Lieferausschreibung anfragen. Die Kundendaten und Lieferstellen stehen im Anhang (Excel).",
    "",
    `Auftraggeber: ${source.buyer}`,
    `Gegenstand: ${source.title}`,
    `Energie: ${energie}`,
    `Lieferzeitraum: ${start} bis ${end}`,
    `Grünstrom: ${green} %`,
    `Bindefrist: ${binding}`,
    `Preisart: ${wishes.preisart}`,
    source.noticeUrl ? `Bekanntmachung: ${source.noticeUrl}` : "Bekanntmachung: siehe Ausschreibung",
    "",
    missing.length ? `Bitte legt diese Nachweise bei:\n${missing.map((m) => `- ${m}`).join("\n")}` : "Die bei uns hinterlegten Nachweise decken die erkannten Anforderungen.",
    "",
    "Der Mustervertrag des Auftraggebers soll unverändert akzeptiert werden.",
    "",
    "Mit freundlichen Grüßen",
    COMPANY.person,
    COMPANY.name,
    COMPANY.street,
    `${COMPANY.postcode} ${COMPANY.city}`,
    `Tel. ${COMPANY.phone}`,
    COMPANY.email,
  ]
    .join("\n");
  return {
    berater: COMPANY.person,
    kanal: supplier.channel === "FEG" ? "FEG" : "EMAIL",
    kunde,
    lieferstellen: points,
    angebotswuensche: wishes,
    fehlendeNachweise: missing,
    email: { to: supplier.email, subject, body },
  };
}
