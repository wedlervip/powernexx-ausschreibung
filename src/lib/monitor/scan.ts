import { prisma } from "@/lib/db";
import { daysUntil, formatDate } from "@/lib/format";
import { evidenceFreshness } from "@/lib/eligibility/match";
import { dispatchEvent, sendMail } from "@/lib/notify/dispatch";
import { COMPANY } from "@/lib/company";

export async function scanDeadlines(now = new Date()) {
  const tenders = await prisma.tender.findMany({
    where: { included: true, deadline: { not: null } },
    take: 300,
  });
  let created = 0;
  for (const tender of tenders) {
    const left = daysUntil(tender.deadline, now);
    if (left == null || left < 0 || left > 7) continue;
    const key = `deadline:${tender.id}:${left <= 1 ? "soon" : "week"}`;
    const exists = await prisma.watchEvent.findFirst({ where: { dedupeKey: key } });
    if (exists) continue;
    await prisma.watchEvent.create({
      data: {
        tenderId: tender.id,
        kind: "FRIST",
        severity: left <= 2 ? "bad" : "warn",
        title: left === 0 ? `Frist heute: ${tender.title}` : `Frist in ${left} Tagen: ${tender.title}`,
        detail: `${tender.buyer} · Abgabe ${formatDate(tender.deadline)} ${tender.deadlineTime}`.trim(),
        dueAt: tender.deadline,
        dedupeKey: key,
      },
    });
    created += 1;
  }
  const submitted = await prisma.submission.findMany({ where: { status: "ABGEGEBEN" }, include: { tender: true } });
  for (const submission of submitted) {
    const key = `gwb134:${submission.id}`;
    const exists = await prisma.watchEvent.findFirst({ where: { dedupeKey: key } });
    if (exists) continue;
    await prisma.watchEvent.create({
      data: {
        tenderId: submission.tenderId,
        kind: "GWB134",
        severity: "info",
        title: `Warte auf Bieterinformation nach § 134 GWB: ${submission.tender.title}`,
        detail: "Das Portal muss die Information an die Bieter ausspielen. Der Abruf der Bieterfragen und der Informationsschreiben ist an den Portal-Adapter gebunden und bei Stubs noch offen.",
        dedupeKey: key,
      },
    });
    created += 1;
  }
  if (created) await dispatchEvent("tender.deadline_soon", { created });
  return { created };
}

export async function scanEvidenceReminders(now = new Date()) {
  const docs = await prisma.evidenceDocument.findMany({ include: { supplier: true } });
  let created = 0;
  for (const doc of docs) {
    const freshness = evidenceFreshness(doc, now, doc.maxAgeDays);
    if (freshness === "GUELTIG") continue;
    const key = `evidence:${doc.id}:${freshness}:${now.toISOString().slice(0, 10)}`;
    const exists = await prisma.watchEvent.findFirst({ where: { dedupeKey: key } });
    if (exists) continue;
    const title = freshness === "ABGELAUFEN"
      ? `${doc.title} ist abgelaufen (${doc.supplier.name})`
      : `${doc.title} läuft bald ab (${doc.supplier.name})`;
    await prisma.watchEvent.create({
      data: {
        kind: "NACHWEIS",
        severity: freshness === "ABGELAUFEN" ? "bad" : "warn",
        title,
        detail: doc.maxAgeDays ? `Höchstalter ${doc.maxAgeDays} Tage.` : "Gültigkeitsdatum prüfen.",
        dedupeKey: key,
      },
    });
    created += 1;
  }
  if (created) {
    await dispatchEvent("evidence.expiring", { created });
    await sendMail(
      process.env.NOTIFY_EMAIL || COMPANY.email,
      "Nachweise laufen ab",
      `${created} Nachweis(e) sind abgelaufen oder laufen bald ab. Schau in die Nachweis-Bibliothek.`,
    );
  }
  return { created };
}
