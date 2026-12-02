import type { EnergyKind } from "@/lib/domain";
import {
  asStringList,
  cleanTedTitle,
  maxDate,
  minDate,
  parseTedDates,
  pickGerman,
} from "@/lib/format";
import { energyKind, mentionsNewPlants, parseBindingDays, parseDeliveryPointCount, parseGreenShare, parseVolumeGwh } from "@/lib/parse/volume";
import { isSupplyNotice } from "@/lib/ted/filter";

export type TedDraft = {
  externalId: string;
  source: "TED";
  title: string;
  buyer: string;
  buyerCountry: string;
  buyerCity: string;
  buyerPostcode: string;
  description: string;
  criteriaText: string;
  energy: EnergyKind;
  publicationDate: Date | null;
  deadline: Date | null;
  deadlineTime: string;
  questionsDeadline: Date | null;
  participationDeadline: Date | null;
  bindingDays: number | null;
  performanceStart: Date | null;
  performanceEnd: Date | null;
  volumeGwh: number | null;
  volumeRaw: string;
  deliveryPointCount: number | null;
  estimatedValueEur: number | null;
  cpvs: string[];
  procedureType: string;
  procedureId: string;
  noticeVersion: number;
  noticeType: string;
  formType: string;
  documentUrls: string[];
  submissionUrl: string;
  noticeUrl: string;
  nLots: number;
  greenShareRequired: number | null;
  newPlantsOnly: boolean;
  contractLocked: boolean;
  included: boolean;
  filterReason: string;
  supersededByExternalId: string;
  contentHash: string;
  queries: string[];
  raw: unknown;
};

function firstNumber(value: unknown): number | null {
  for (const item of asStringList(value)) {
    const n = Number(String(item).replace(",", "."));
    if (Number.isFinite(n)) return n;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (item && typeof item === "object" && "value" in item) {
        const n = Number((item as { value: unknown }).value);
        if (Number.isFinite(n)) return n;
      }
    }
  }
  return null;
}

function firstTime(value: unknown): string {
  const raw = asStringList(value)[0] ?? "";
  const m = /(\d{2}:\d{2})/.exec(raw);
  return m ? m[1] : "";
}

export function mapTedNotice(raw: Record<string, unknown>, queryName = ""): TedDraft {
  const externalId = String(raw["publication-number"] ?? "").trim();
  const title = cleanTedTitle(pickGerman(raw["notice-title"], "one") || pickGerman(raw["title-proc"], "one") || pickGerman(raw["title-lot"], "one"));
  const description = [pickGerman(raw["description-proc"], "join"), pickGerman(raw["description-lot"], "join"), pickGerman(raw["description-glo"], "join")]
    .filter(Boolean)
    .filter((text, index, all) => all.indexOf(text) === index)
    .join("\n\n");
  const criteriaText = [
    pickGerman(raw["selection-criterion-name-lot"], "join"),
    pickGerman(raw["selection-criterion-description-lot"], "join"),
    pickGerman(raw["exclusion-grounds-description"], "join"),
    pickGerman(raw["contract-conditions-description-lot"], "join"),
    pickGerman(raw["guarantee-required-description-lot"], "join"),
  ]
    .filter(Boolean)
    .join("\n\n");
  const blob = `${title}\n${description}\n${criteriaText}`;
  const cpvs = asStringList(raw["classification-cpv"]).map((c) => c.replace(/\D/g, "").slice(0, 8)).filter((c) => c.length >= 8);
  const uniqueCpv = [...new Set(cpvs)];
  const volume = parseVolumeGwh(blob);
  const points = parseDeliveryPointCount(blob);
  const supply = isSupplyNotice(title, `${description}\n${criteriaText}`, uniqueCpv);
  const bindingFromField = firstNumber(raw["tender-validity-deadline-value-lot"]);
  const deadline = minDate(parseTedDates(raw["deadline-receipt-tender-date-lot"]));
  const participation = minDate(parseTedDates(raw["deadline-receipt-request-date-lot"]));
  const value = firstNumber(raw["estimated-value-lot"]) ?? firstNumber(raw["estimated-value-proc"]);
  const lotTitles = asStringList(pickGerman(raw["title-lot"], "join").split("\n")).filter(Boolean);
  return {
    externalId,
    source: "TED",
    title: title || externalId,
    buyer: pickGerman(raw["buyer-name"], "one") || pickGerman(raw["organisation-name-buyer"], "one"),
    buyerCountry: asStringList(raw["buyer-country"])[0] ?? "",
    buyerCity: pickGerman(raw["buyer-city"], "one"),
    buyerPostcode: asStringList(raw["buyer-post-code"])[0] ?? "",
    description,
    criteriaText,
    energy: energyKind(title, description, uniqueCpv),
    publicationDate: minDate(parseTedDates(raw["publication-date"])),
    deadline: deadline ?? participation,
    deadlineTime: firstTime(raw["deadline-receipt-tender-time-lot"]) || firstTime(raw["deadline-receipt-request-time-lot"]),
    questionsDeadline: minDate(parseTedDates(raw["deadline-receipt-answers-date-lot"])),
    participationDeadline: participation,
    bindingDays: bindingFromField && bindingFromField > 0 && bindingFromField < 400 ? bindingFromField : parseBindingDays(blob),
    performanceStart: minDate(parseTedDates(raw["contract-duration-start-date-lot"])),
    performanceEnd: maxDate(parseTedDates(raw["contract-duration-end-date-lot"])),
    volumeGwh: volume.gwh,
    volumeRaw: volume.raw,
    deliveryPointCount: points.count,
    estimatedValueEur: value && value > 100 ? value : null,
    cpvs: uniqueCpv,
    procedureType: String(raw["procedure-type"] ?? ""),
    procedureId: String(raw["procedure-identifier"] ?? ""),
    noticeVersion: Number(raw["notice-version"] ?? raw["change-notice-version-identifier"] ?? 0) || 0,
    noticeType: String(raw["notice-type"] ?? ""),
    formType: String(raw["form-type"] ?? ""),
    documentUrls: [...new Set([...asStringList(raw["document-url-lot"]), ...asStringList(raw["document-url-part"])])].filter((u) => u.startsWith("http")),
    submissionUrl: asStringList(raw["submission-url-lot"])[0] ?? "",
    noticeUrl: externalId ? `https://ted.europa.eu/de/notice/-/detail/${externalId}` : "",
    nLots: Math.max(1, lotTitles.length),
    greenShareRequired: parseGreenShare(blob),
    newPlantsOnly: mentionsNewPlants(blob),
    contractLocked: /Mustervertrag|unverändert zu akzeptieren|Änderungen am (?:Muster)?Vertrag/i.test(blob),
    included: supply,
    filterReason: supply ? "" : "Keine Strom- oder Gaslieferung (PV, Baustrom, Installation, Tankkarten, Netzpacht oder anderes Gewerk).",
    supersededByExternalId: "",
    contentHash: "",
    queries: queryName ? [queryName] : [],
    raw,
  };
}

export const TED_FIELDS = [
  "publication-number",
  "notice-title",
  "title-lot",
  "buyer-name",
  "buyer-country",
  "organisation-name-buyer",
  "buyer-city",
  "buyer-post-code",
  "classification-cpv",
  "publication-date",
  "notice-type",
  "form-type",
  "procedure-type",
  "procedure-identifier",
  "notice-version",
  "change-notice-version-identifier",
  "description-lot",
  "description-proc",
  "description-glo",
  "selection-criterion-name-lot",
  "selection-criterion-description-lot",
  "exclusion-grounds-description",
  "contract-conditions-description-lot",
  "guarantee-required-description-lot",
  "deadline-receipt-tender-date-lot",
  "deadline-receipt-tender-time-lot",
  "deadline-receipt-request-date-lot",
  "deadline-receipt-request-time-lot",
  "deadline-receipt-answers-date-lot",
  "deadline-receipt-answers-time-lot",
  "tender-validity-deadline-value-lot",
  "tender-validity-deadline-unit-lot",
  "contract-duration-start-date-lot",
  "contract-duration-end-date-lot",
  "estimated-value-lot",
  "estimated-value-cur-lot",
  "document-url-lot",
  "submission-url-lot",
  "document-restricted-lot",
];

export const TED_AWARD_FIELDS = [
  "publication-number",
  "notice-title",
  "buyer-name",
  "winner-name",
  "description-lot",
  "classification-cpv",
  "publication-date",
  "notice-type",
  "form-type",
  "procedure-type",
  "result-value-notice",
  "result-value-cur-notice",
  "result-value-lot",
  "received-submissions-type-code",
  "received-submissions-type-val",
  "contract-duration-start-date-lot",
  "contract-duration-end-date-lot",
];
