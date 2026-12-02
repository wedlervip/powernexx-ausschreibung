import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { asStringList, cleanTedTitle, maxDate, minDate, parseTedDates, pickGerman, yearsBetween } from "@/lib/format";
import { energyKind, parseVolumeGwh } from "@/lib/parse/volume";
import { isSupplyNotice } from "@/lib/ted/filter";
import { TED_AWARD_FIELDS } from "@/lib/ted/map";
import { awardQuery } from "@/lib/ted/queries";
import { tedSearch } from "@/lib/ted/client";
import { dispatchEvent } from "@/lib/notify/dispatch";

function offerCount(raw: Record<string, unknown>): number | null {
  const codes = asStringList(raw["received-submissions-type-code"]);
  const values = asStringList(raw["received-submissions-type-val"]);
  const counts: number[] = [];
  codes.forEach((code, index) => {
    if (code !== "tenders") return;
    const n = Number(values[index]);
    if (Number.isFinite(n)) counts.push(n);
  });
  if (!counts.length) return null;
  return Math.max(...counts);
}

function money(value: unknown): number | null {
  const n = Number(asStringList(value)[0]);
  if (!Number.isFinite(n) || n < 100) return null;
  return n;
}

export async function scanAwards(sinceIso: string) {
  const page = await tedSearch(awardQuery(sinceIso), TED_AWARD_FIELDS, 1, 40);
  let stored = 0;
  let leads = 0;
  for (const raw of page.notices) {
    const externalId = String(raw["publication-number"] ?? "");
    if (!externalId) continue;
    const title = cleanTedTitle(pickGerman(raw["notice-title"], "one"));
    const description = pickGerman(raw["description-lot"], "join");
    const cpvs = asStringList(raw["classification-cpv"]).map((c) => c.replace(/\D/g, "").slice(0, 8));
    if (!isSupplyNotice(title, description, cpvs)) continue;
    const start = minDate(parseTedDates(raw["contract-duration-start-date-lot"]));
    const end = maxDate(parseTedDates(raw["contract-duration-end-date-lot"]));
    const volume = parseVolumeGwh(`${title}\n${description}`);
    const years = yearsBetween(start, end);
    const value = money(raw["result-value-notice"]) ?? money(raw["result-value-lot"]);
    const kwh = volume.gwh && years ? volume.gwh * 1_000_000 * years : null;
    const ct = value && kwh ? Math.round((value / kwh) * 100 * 1000) / 1000 : null;
    const data = {
      title,
      buyer: pickGerman(raw["buyer-name"], "one"),
      energy: energyKind(title, description, cpvs),
      winner: pickGerman(raw["winner-name"], "one"),
      offerCount: offerCount(raw),
      valueEur: value,
      volumeGwh: volume.gwh,
      years,
      ctPerKwh: ct,
      performanceStart: start,
      performanceEnd: end,
      publicationDate: minDate(parseTedDates(raw["publication-date"])),
      noticeUrl: `https://ted.europa.eu/de/notice/-/detail/${externalId}`,
      raw: { publicationNumber: externalId } as Prisma.InputJsonValue,
    };
    const award = await prisma.awardNotice.upsert({
      where: { externalId },
      create: { externalId, ...data },
      update: data,
    });
    stored += 1;
    if (!end) continue;
    const within = end.getTime() - Date.now() < 1000 * 60 * 60 * 24 * 540 && end.getTime() > Date.now() - 1000 * 60 * 60 * 24 * 90;
    if (!within) continue;
    const existingLead = await prisma.acquisitionLead.findFirst({ where: { sourceNoticeId: externalId } });
    if (existingLead) continue;
    await prisma.acquisitionLead.create({
      data: {
        buyer: data.buyer,
        energy: data.energy,
        contractEnd: end,
        volumeGwh: volume.gwh,
        winner: data.winner,
        awardValueEur: value,
        ctPerKwh: ct,
        offerCount: data.offerCount,
        sourceNoticeId: externalId,
        sourceUrl: data.noticeUrl,
        awardId: award.id,
        status: "OFFEN",
        note: "Aus einer Vergabebekanntmachung. Laufzeitende ableiten und die nächste Ausschreibung als Dienstleistung anbieten.",
      },
    });
    leads += 1;
  }
  if (leads) await dispatchEvent("acquisition.lead", { leads });
  await prisma.appSetting.upsert({
    where: { key: "awards.lastScan" },
    create: { key: "awards.lastScan", value: { at: new Date().toISOString(), seen: page.total, stored, leads } },
    update: { value: { at: new Date().toISOString(), seen: page.total, stored, leads } },
  });
  return { seen: page.total, fetched: page.notices.length, stored, leads };
}
