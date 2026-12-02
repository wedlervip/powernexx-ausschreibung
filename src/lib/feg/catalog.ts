import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { COMPANY, FEG_CONTACT } from "@/lib/company";
import { formatDate, formatGwh, parseGermanNumber } from "@/lib/format";
import { categoryLabel } from "@/lib/eligibility/catalog";

export const CATALOG_TOPICS = [
  { id: "lieferant", label: "Welcher Lieferant bietet?", hint: "Name des Partnerlieferanten, der das Angebot legen soll." },
  { id: "abgabe", label: "Wer gibt das Angebot ab?", hint: "Der Lieferant selbst, PowerNexx oder FEG." },
  { id: "preis", label: "Preise und Bindefrist", hint: "Arbeitspreis in ct/kWh, Grundpreis, und wie lange das Angebot bindet." },
  { id: "nachweise", label: "Nachweise", hint: "Wo liegen sie, wie werden sie beigebracht, und was genau ist gefordert?" },
  { id: "mustervertrag", label: "Mustervertrag", hint: "Wird der Mustervertrag unverändert akzeptiert? Änderungen führen meist zum Ausschluss." },
  { id: "portal", label: "Portalzugang", hint: "Welches Vergabeportal, und ist der Bieterzugang des Lieferanten vorhanden?" },
  { id: "provision", label: "Provision", hint: "Welche Provision gilt für PowerNexx?" },
] as const;

export type CatalogEvidence = {
  category: string;
  title: string;
  where: string;
  how: string;
  what: string;
  available: "" | "JA" | "NEIN";
};

export type CatalogAnswers = {
  supplierId: string;
  supplierName: string;
  submitter: "" | "LIEFERANT" | "POWERNEXX" | "FEG";
  workPriceCtKwh: string;
  basePriceEurMonth: string;
  bindingText: string;
  evidence: CatalogEvidence[];
  modelContractAccepted: "" | "JA" | "NEIN";
  modelContractNote: string;
  portalId: string;
  portalReady: "" | "JA" | "NEIN";
  commission: string;
};

export type CatalogTender = {
  title: string;
  buyer: string;
  buyerCountry: string;
  energy: string;
  deadline: Date | null;
  deadlineTime: string;
  volumeGwh: number | null;
  noticeUrl: string;
  requirements: { category: string; title: string; snippet: string }[];
};

export function emptyAnswers(requirements: { category: string; title: string }[]): CatalogAnswers {
  return {
    supplierId: "",
    supplierName: "",
    submitter: "",
    workPriceCtKwh: "",
    basePriceEurMonth: "",
    bindingText: "",
    evidence: requirements.map((item) => ({
      category: item.category,
      title: item.title || categoryLabel(item.category),
      where: "",
      how: "",
      what: "",
      available: "",
    })),
    modelContractAccepted: "",
    modelContractNote: "",
    portalId: "",
    portalReady: "",
    commission: "",
  };
}

export function buildCatalogMail(tender: CatalogTender): { subject: string; body: string } {
  const questions = CATALOG_TOPICS.map((topic, index) => `${index + 1}. ${topic.label}\n   ${topic.hint}`).join("\n\n");
  const proofs = tender.requirements.length
    ? tender.requirements.map((item) => `- ${item.title}: ${item.snippet}`).join("\n")
    : "- Im Bekanntmachungstext stehen noch keine einzelnen Nachweise.";
  const subject = `Fragen zur Ausschreibung: ${tender.buyer} – ${tender.title}`;
  const body = [
    `Guten Tag ${FEG_CONTACT.name},`,
    "",
    "für die folgende Lieferausschreibung brauche ich deine Rückmeldung, bevor wir einen Entwurf weitergeben. Diese Nachricht ist ein Entwurf und wird nicht automatisch versendet.",
    "",
    `Auftraggeber: ${tender.buyer}${tender.buyerCountry ? ` (${tender.buyerCountry})` : ""}`,
    `Gegenstand: ${tender.title}`,
    `Energie: ${tender.energy}`,
    `Menge: ${formatGwh(tender.volumeGwh)}`,
    `Frist: ${formatDate(tender.deadline)} ${tender.deadlineTime}`.trim(),
    tender.noticeUrl ? `Bekanntmachung: ${tender.noticeUrl}` : "",
    "",
    "Erkannte Nachweise:",
    proofs,
    "",
    "Bitte beantworte:",
    questions,
    "",
    "Mit freundlichen Grüßen",
    COMPANY.person,
    COMPANY.name,
    COMPANY.street,
    `${COMPANY.postcode} ${COMPANY.city}`,
    `Tel. ${COMPANY.phone}`,
    COMPANY.email,
  ]
    .filter((line) => line !== "")
    .join("\n");
  return { subject, body };
}

export function catalogEml(tender: CatalogTender): string {
  const mail = buildCatalogMail(tender);
  return [
    `To: ${FEG_CONTACT.name} <${FEG_CONTACT.email}>`,
    `From: ${COMPANY.person} <${COMPANY.email}>`,
    `Subject: ${mail.subject}`,
    "X-Unsent: 1",
    "X-PowerNexx-Auto-Send: no",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "",
    mail.body,
  ].join("\r\n");
}

export async function catalogPdf(tender: CatalogTender, answers: CatalogAnswers | null): Promise<Buffer> {
  const mail = buildCatalogMail(tender);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const lines = [...mail.body.split("\n"), "", "Antworten, die im Tool eingetragen sind:"];
  if (!answers) lines.push("Noch keine Antworten.");
  else {
    lines.push(`Lieferant: ${answers.supplierName || "offen"}`);
    lines.push(`Abgabe durch: ${answers.submitter || "offen"}`);
    lines.push(`Arbeitspreis: ${answers.workPriceCtKwh || "offen"} ct/kWh`);
    lines.push(`Grundpreis: ${answers.basePriceEurMonth || "offen"} EUR/Monat`);
    lines.push(`Bindefrist: ${answers.bindingText || "offen"}`);
    lines.push(`Mustervertrag akzeptiert: ${answers.modelContractAccepted || "offen"}`);
    lines.push(`Portal: ${answers.portalId || "offen"}, Zugang: ${answers.portalReady || "offen"}`);
    lines.push(`Provision: ${answers.commission || "offen"}`);
    for (const item of answers.evidence) {
      if (!item.available && !item.where && !item.how && !item.what) continue;
      lines.push(`${item.title}: ${item.available || "offen"} | wo ${item.where || "-"} | wie ${item.how || "-"} | was ${item.what || "-"}`);
    }
  }
  let page = pdf.addPage([595, 842]);
  let y = 800;
  const write = (line: string) => {
    const safe = line.replace(/[^\x09\x0a\x0d\x20-\xff]/g, "");
    if (y < 50) {
      page = pdf.addPage([595, 842]);
      y = 800;
    }
    page.drawText(safe.slice(0, 105), { x: 40, y, size: 10, font, color: rgb(0.1, 0.12, 0.16) });
    y -= 14;
  };
  for (const line of lines) write(line);
  return Buffer.from(await pdf.save());
}

export function interpretAnswers(answers: CatalogAnswers): {
  evidence: { category: string; status: "ERFUELLT" | "FEHLT"; note: string }[];
  workPrice: number | null;
  basePrice: number | null;
  bindingText: string;
  contractDeviation: string | null;
  commissionNote: string;
  supplierNote: string;
} {
  const evidence = answers.evidence
    .filter((item) => item.available === "JA" || item.available === "NEIN")
    .map((item) => ({
      category: item.category,
      status: item.available === "JA" ? ("ERFUELLT" as const) : ("FEHLT" as const),
      note: [`FEG: ${item.available === "JA" ? "vorhanden" : "fehlt"}`, item.where && `wo: ${item.where}`, item.how && `wie: ${item.how}`, item.what && `was: ${item.what}`]
        .filter(Boolean)
        .join(", "),
    }));
  return {
    evidence,
    workPrice: parseGermanNumber(answers.workPriceCtKwh),
    basePrice: parseGermanNumber(answers.basePriceEurMonth),
    bindingText: answers.bindingText,
    contractDeviation: answers.modelContractAccepted === "NEIN" ? answers.modelContractNote || "Mustervertrag wird nicht unverändert akzeptiert." : null,
    commissionNote: answers.commission,
    supplierNote: [
      answers.submitter ? `Abgabe durch ${answers.submitter}` : "",
      answers.portalId ? `Portal ${answers.portalId}` : "",
      answers.portalReady ? `Portalzugang ${answers.portalReady}` : "",
    ]
      .filter(Boolean)
      .join(". "),
  };
}
