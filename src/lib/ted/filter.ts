const SUPPLY_TITLE_RE =
  /(stromlieferung|gaslieferung|erdgaslieferung|elektroenergie|lieferung von (?:strom|erdgas|gas|elektrizit|elektrischer energie|elektrische energie)|lieferung (?:von )?(?:ökostrom|oekostrom|naturstrom|grünstrom|gruenstrom)|(?:öko|oeko|natur|grün|gruen)?strom(?:liefer|bezugs|versorg)|erdgas(?:lieferung|belieferung|versorg|bezugs)|gasbelieferung|gasversorg|gasbezugs|belieferung mit (?:strom|erdgas|gas|elektrizit)|versorgung mit (?:strom|erdgas|gas|elektrizit)|strom- und gas|strom und gas|strom\/gas|energielieferung|energieliefervertrag|stromliefervertrag|erdgasliefervertrag|gaslieferungsvertrag|gasliefervertrag|rahmenvertrag (?:über die )?(?:lieferung von )?(?:strom|erdgas|gas)|rahmenvereinbarung über die lieferung von (?:strom|erdgas|gas)|stromausschreibung|gasausschreibung|spotmarktbeschaffung|residualstrom|dynamisches beschaffungssystem[^.]{0,80}(?:strom|erdgas|gas|öko)|dbs\b[^.]{0,40}\b(?:strom|erdgas|gas)\b|\bstrom\b[^.]{0,20}\bdbs\b)/i;

const EXCLUDE_TITLE_RE =
  /(photovoltaik|pv[- ]?anlage|batteriespeicher|biomassekessel|fernheizung|heizkessel|starkstrom|schwachstrom|power distribution unit|\bpdus?\b|elektroanlage|installation von elektro|stromversorgungsanlagen|baustrom|zählerwechsel|zaehlerwechsel|stromzähler|gaszähler|kanalreparatur|erp- und abrechnung|abrechnungssystem|eigenstromversorgungsanlagen|neubau.{0,40}(?:pv|photovoltaik)|msr-technik|elektroarbeiten|elektrotechnikwerke|schmutzfangmatten|tankkarte|kraftstoffkarte|flottenkarte|netzpacht|elektroinstallation|ladeinfrastruktur|wallbox|herkunftsnachweis)/i;

const SUPPLY_CPV = new Set(["09310000", "09123000", "65300000", "65200000", "09120000", "65310000", "09300000"]);

export function isExcludedTitle(title: string): boolean {
  return EXCLUDE_TITLE_RE.test(title || "");
}

export function isSupplyTitle(text: string): boolean {
  return SUPPLY_TITLE_RE.test(text || "");
}

export function isSupplyNotice(title: string, description = "", cpvs: string[] = []): boolean {
  if (isExcludedTitle(title) && !isSupplyTitle(title)) return false;
  if (isSupplyTitle(title) || isSupplyTitle(description)) return true;
  const hasSupplyCpv = cpvs.some((c) => SUPPLY_CPV.has(c));
  if (!hasSupplyCpv) return false;
  const blob = `${title}\n${description}`;
  if (!/liefer|beliefer|versorg|bezugsvertrag|abnahmestelle|ausschreibung/i.test(blob)) return false;
  if (isExcludedTitle(title) && !isSupplyTitle(title)) return false;
  return true;
}

export type Supersession = { id: string; replacedBy: string };

export type DedupeInput = {
  externalId: string;
  source: string;
  title: string;
  buyer: string;
  deadline: string | null;
  publicationDate: string | null;
  procedureId: string;
  noticeVersion: number;
  included: boolean;
  filterReason: string;
  supersededByExternalId: string;
};

function norm(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9äöüß]+/gi, " ").replace(/\s+/g, " ").trim();
}

export function dedupeNotices<T extends DedupeInput>(items: T[], supersessions: Supersession[] = []): T[] {
  const replaced = new Map(supersessions.map((s) => [s.id, s.replacedBy]));
  for (const item of items) {
    const by = replaced.get(item.externalId);
    if (!by) continue;
    item.included = false;
    item.supersededByExternalId = by;
    item.filterReason = `Ersetzt durch ${by}.`;
  }

  const byProcedure = new Map<string, T[]>();
  for (const item of items) {
    if (!item.procedureId || !item.included) continue;
    const key = `${item.source}|${item.procedureId}`;
    const group = byProcedure.get(key) ?? [];
    group.push(item);
    byProcedure.set(key, group);
  }
  for (const group of byProcedure.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => b.noticeVersion - a.noticeVersion || (b.publicationDate ?? "").localeCompare(a.publicationDate ?? "") || b.externalId.localeCompare(a.externalId));
    const keep = group[0];
    for (const old of group.slice(1)) {
      old.included = false;
      old.supersededByExternalId = keep.externalId;
      old.filterReason = `Ältere Fassung desselben Verfahrens, geführt unter ${keep.externalId}.`;
    }
  }

  const byFingerprint = new Map<string, T[]>();
  for (const item of items) {
    if (!item.included) continue;
    const key = [item.source, norm(item.buyer), norm(item.title), item.deadline ?? ""].join("|");
    const group = byFingerprint.get(key) ?? [];
    group.push(item);
    byFingerprint.set(key, group);
  }
  for (const group of byFingerprint.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => (b.publicationDate ?? "").localeCompare(a.publicationDate ?? "") || b.externalId.localeCompare(a.externalId));
    const keep = group[0];
    for (const old of group.slice(1)) {
      old.included = false;
      old.supersededByExternalId = keep.externalId;
      old.filterReason = `Doppelte Fassung, geführt unter ${keep.externalId}.`;
    }
  }
  return items;
}
