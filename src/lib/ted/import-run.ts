import { readFile } from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { sha256 } from "@/lib/format";
import { dedupeNotices, type Supersession } from "@/lib/ted/filter";
import { TED_FIELDS, mapTedNotice, type TedDraft } from "@/lib/ted/map";
import { tedSearchAll } from "@/lib/ted/client";
import { competitionQueries } from "@/lib/ted/queries";
import { recalculateTender } from "@/lib/tender/recalculate";
import { dispatchEvent } from "@/lib/notify/dispatch";
import { prepareIncludedBriefs } from "@/lib/feg/prepare";

export async function loadSupersessions(): Promise<Supersession[]> {
  const file = path.join(process.cwd(), "data", "gesehen.json");
  const json = JSON.parse(await readFile(file, "utf8")) as { superseded_ids?: { id: string; replaced_by: string }[] };
  return (json.superseded_ids ?? []).map((item) => ({ id: item.id, replacedBy: item.replaced_by }));
}

export async function importTed(day?: string) {
  const queries = competitionQueries(day);
  const byId = new Map<string, TedDraft>();
  const stats: { name: string; query: string; total: number; fetched: number }[] = [];
  for (const query of queries) {
    const page = await tedSearchAll(query.query, TED_FIELDS, 12);
    stats.push({ name: query.name, query: query.query, total: page.total, fetched: page.notices.length });
    for (const notice of page.notices) {
      const draft = mapTedNotice(notice, query.name);
      if (!draft.externalId) continue;
      const existing = byId.get(draft.externalId);
      if (existing) {
        existing.queries = [...new Set([...existing.queries, ...draft.queries])];
        continue;
      }
      byId.set(draft.externalId, draft);
    }
  }
  const meta = [...byId.values()].map((draft) => ({
    externalId: draft.externalId,
    source: draft.source,
    title: draft.title,
    buyer: draft.buyer,
    deadline: draft.deadline ? draft.deadline.toISOString().slice(0, 10) : null,
    publicationDate: draft.publicationDate ? draft.publicationDate.toISOString().slice(0, 10) : null,
    procedureId: draft.procedureId,
    noticeVersion: draft.noticeVersion,
    included: draft.included,
    filterReason: draft.filterReason,
    supersededByExternalId: draft.supersededByExternalId,
  }));
  dedupeNotices(meta, await loadSupersessions());
  for (const item of meta) {
    const draft = byId.get(item.externalId);
    if (!draft) continue;
    draft.included = item.included;
    draft.filterReason = item.filterReason;
    draft.supersededByExternalId = item.supersededByExternalId;
  }

  let created = 0;
  let updated = 0;
  const changed: string[] = [];
  for (const draft of byId.values()) {
    const hash = sha256(`${draft.title}\n${draft.description}\n${draft.criteriaText}\n${draft.deadline?.toISOString() ?? ""}`);
    draft.contentHash = hash;
    const existing = await prisma.tender.findUnique({ where: { source_externalId: { source: "TED", externalId: draft.externalId } } });
    const data = draftData(draft);
    if (!existing) {
      const tender = await prisma.tender.create({ data });
      created += 1;
      if (draft.included) await recalculateTender(tender.id);
      continue;
    }
    const progressed = ["ANFRAGE", "ANGEBOT", "FREIGABE", "ABGEGEBEN", "ZUSCHLAG", "KEIN_ZUSCHLAG"].includes(existing.status);
    await prisma.tender.update({
      where: { id: existing.id },
      data: {
        ...data,
        status: progressed ? existing.status : data.status,
        example: existing.example,
      },
    });
    updated += 1;
    if (existing.contentHash && existing.contentHash !== hash) {
      changed.push(draft.externalId);
      await prisma.watchEvent.create({
        data: {
          tenderId: existing.id,
          kind: "UNTERLAGEN",
          title: `Bekanntmachung geändert: ${draft.title}`,
          detail: "Beschreibung, Eignung oder Frist weicht von der gespeicherten Fassung ab.",
          severity: "warn",
          dedupeKey: `change:${draft.externalId}:${hash.slice(0, 12)}`,
        },
      });
    }
    if (draft.included) await recalculateTender(existing.id);
  }
  await prisma.appSetting.upsert({
    where: { key: "ted.lastImport" },
    create: { key: "ted.lastImport", value: { at: new Date().toISOString(), stats, created, updated } },
    update: { value: { at: new Date().toISOString(), stats, created, updated } },
  });
  const briefs = await prepareIncludedBriefs();
  if (created) await dispatchEvent("tender.imported", { created, updated, source: "TED" });
  return { stats, created, updated, changed, total: byId.size, briefs };
}

function draftData(draft: TedDraft): Prisma.TenderCreateInput {
  return {
    externalId: draft.externalId,
    source: "TED",
    title: draft.title,
    buyer: draft.buyer,
    buyerCountry: draft.buyerCountry,
    buyerCity: draft.buyerCity,
    buyerPostcode: draft.buyerPostcode,
    description: draft.description,
    criteriaText: draft.criteriaText,
    energy: draft.energy,
    publicationDate: draft.publicationDate,
    deadline: draft.deadline,
    deadlineTime: draft.deadlineTime,
    questionsDeadline: draft.questionsDeadline,
    participationDeadline: draft.participationDeadline,
    bindingDays: draft.bindingDays,
    performanceStart: draft.performanceStart,
    performanceEnd: draft.performanceEnd,
    volumeGwh: draft.volumeGwh,
    volumeRaw: draft.volumeRaw,
    deliveryPointCount: draft.deliveryPointCount,
    estimatedValueEur: draft.estimatedValueEur,
    cpvs: draft.cpvs,
    procedureType: draft.procedureType,
    procedureId: draft.procedureId,
    noticeVersion: draft.noticeVersion,
    noticeType: draft.noticeType,
    formType: draft.formType,
    documentUrls: draft.documentUrls,
    submissionUrl: draft.submissionUrl,
    noticeUrl: draft.noticeUrl,
    nLots: draft.nLots,
    greenShareRequired: draft.greenShareRequired,
    newPlantsOnly: draft.newPlantsOnly,
    contractLocked: draft.contractLocked,
    included: draft.included,
    filterReason: draft.filterReason,
    supersededByExternalId: draft.supersededByExternalId,
    contentHash: draft.contentHash,
    status: draft.included ? "NEU" : "VERWORFEN",
    raw: { queries: draft.queries } as Prisma.InputJsonValue,
  };
}
