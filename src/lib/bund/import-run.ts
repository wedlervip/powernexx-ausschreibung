import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { bundIsSupply, parseBundDetail, parseBundSearch, type BundHit } from "@/lib/bund/parse";
import { energyKind, parseDeliveryPointCount, parseGreenShare, parseVolumeGwh } from "@/lib/parse/volume";
import { recalculateTender } from "@/lib/tender/recalculate";

const TERMS = ["Stromlieferung", "Erdgaslieferung", "Gaslieferung", "Ökostrom", "Elektroenergie"];

async function fetchHtml(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: { "User-Agent": "PowerNexxAusschreibung/0.1", Accept: "text/html" },
    redirect: "follow",
  });
  if (!response.ok) throw new Error(`service.bund.de ${response.status}`);
  return response.text();
}

export async function importBund() {
  const found = new Map<string, BundHit>();
  const errors: string[] = [];
  for (const term of TERMS) {
    const url = `https://www.service.bund.de/Content/DE/Ausschreibungen/Suche/Formular.html?searchTerm=${encodeURIComponent(term)}`;
    try {
      const html = await fetchHtml(url);
      for (const hit of parseBundSearch(html)) {
        if (!found.has(hit.url)) found.set(hit.url, hit);
      }
    } catch (error) {
      errors.push(`${term}: ${error instanceof Error ? error.message : "fehlgeschlagen"}`);
    }
  }
  const candidates = [...found.values()].filter((hit) => bundIsSupply(hit)).slice(0, 20);
  let created = 0;
  let updated = 0;
  for (const hit of candidates) {
    let detail = hit;
    try {
      detail = parseBundDetail(await fetchHtml(hit.url), hit.url);
      if (!detail.title || detail.title.length < 3) detail = { ...detail, title: hit.title };
      if (!detail.buyer) detail.buyer = hit.buyer;
      if (!detail.deadline) detail.deadline = hit.deadline;
    } catch (error) {
      errors.push(`${hit.externalId}: ${error instanceof Error ? error.message : "Detail fehlgeschlagen"}`);
    }
    if (!bundIsSupply(detail) && !bundIsSupply(hit)) continue;
    const blob = `${detail.title}\n${detail.description}`;
    const volume = parseVolumeGwh(blob);
    const points = parseDeliveryPointCount(blob);
    const data: Prisma.TenderCreateInput = {
      externalId: detail.externalId,
      source: "BUND",
      title: detail.title,
      buyer: detail.buyer,
      description: detail.description,
      energy: energyKind(detail.title, detail.description, detail.cpvs),
      deadline: detail.deadline,
      publicationDate: detail.published,
      volumeGwh: volume.gwh,
      volumeRaw: volume.raw,
      deliveryPointCount: points.count,
      cpvs: detail.cpvs,
      procedureType: detail.procedureType,
      noticeUrl: detail.url,
      documentUrls: [detail.url],
      greenShareRequired: parseGreenShare(blob),
      included: true,
      status: "NEU",
      noticeType: "national",
      buyerCountry: "DEU",
    };
    const existing = await prisma.tender.findUnique({ where: { source_externalId: { source: "BUND", externalId: detail.externalId } } });
    const row = existing
      ? await prisma.tender.update({ where: { id: existing.id }, data })
      : await prisma.tender.create({ data });
    if (existing) updated += 1;
    else created += 1;
    await recalculateTender(row.id);
  }
  await prisma.appSetting.upsert({
    where: { key: "bund.lastImport" },
    create: { key: "bund.lastImport", value: { at: new Date().toISOString(), created, updated, seen: found.size, errors } },
    update: { value: { at: new Date().toISOString(), created, updated, seen: found.size, errors } },
  });
  return { created, updated, seen: found.size, kept: candidates.length, errors };
}
