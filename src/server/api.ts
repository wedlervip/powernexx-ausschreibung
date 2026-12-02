import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { importTed } from "@/lib/ted/import-run";
import { importBund } from "@/lib/bund/import-run";
import { scanAwards } from "@/lib/acquisition/scan";
import { scanDeadlines, scanEvidenceReminders } from "@/lib/monitor/scan";
import { runExamplePipeline } from "@/lib/pipeline/example";
import { approveByToken, rejectByToken } from "@/lib/approval/flow";
import { portalPublicView } from "@/lib/portals/registry";
import { encryptSecret } from "@/lib/crypto/credentials";
import { enqueue, processNextJob } from "@/lib/jobs/worker";
import { recalculateTender } from "@/lib/tender/recalculate";
import { berlinToday } from "@/lib/format";
import { COMPANY } from "@/lib/company";
import { catalogEml, catalogPdf, type CatalogAnswers } from "@/lib/feg/catalog";
import { prepareBrief, saveCatalogAnswers } from "@/lib/feg/prepare";
import { fillFegDraft } from "@/lib/feg/playwright-draft";
import type { InquiryPayload } from "@/lib/feg/payload";
import { redactSecrets } from "@/lib/feg/safety";
import path from "node:path";

export async function handleApi(method: string, parts: string[], request: Request): Promise<Response> {
  const key = parts.join("/");
  try {
    if (method === "GET" && key === "health") {
      await prisma.$queryRaw`SELECT 1`;
      return json({ ok: true, service: "powernexx-ausschreibung" });
    }
    if (method === "GET" && key === "openapi") return json(openapi());
    if (method === "POST" && key === "import/ted") {
      const body = await readBody(request);
      const result = await importTed(typeof body.day === "string" ? body.day : berlinToday());
      return json({ message: `${result.created} neu, ${result.updated} aktualisiert.`, ...result });
    }
    if (method === "POST" && key === "import/bund") return json({ message: "Bund-Import abgeschlossen.", ...(await importBund()) });
    if (method === "GET" && key === "tenders") {
      const url = new URL(request.url);
      const q = url.searchParams.get("q")?.trim();
      const rows = await prisma.tender.findMany({
        where: {
          included: url.searchParams.get("alle") === "1" ? undefined : true,
          ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { buyer: { contains: q, mode: "insensitive" } }, { externalId: { contains: q, mode: "insensitive" } }] } : {}),
        },
        orderBy: [{ deadline: "asc" }],
        take: 300,
      });
      return json({ tenders: rows });
    }
    if (method === "GET" && parts[0] === "tenders" && parts.length === 2) {
      const tender = await prisma.tender.findUnique({
        where: { id: parts[1] },
        include: { points: true, requirements: true, matches: true, inquiries: true, offers: true, submissions: true, documents: true },
      });
      if (!tender) return json({ error: "Nicht gefunden." }, 404);
      return json({ tender });
    }
    if (method === "POST" && parts[0] === "tenders" && parts[2] === "pipeline") {
      const result = await runExamplePipeline({ playwright: true });
      return json({ message: "Beispiel-Durchlauf liegt in der Freigabe. Nichts wurde abgesendet.", ...result });
    }
    if (method === "POST" && parts[0] === "tenders" && parts[2] === "score") {
      await recalculateTender(parts[1]);
      return json({ message: "Bewertung aktualisiert." });
    }
    if (method === "POST" && parts[0] === "tenders" && parts[2] === "katalog") {
      const body = await readBody(request);
      await prepareBrief(parts[1]);
      const result = await saveCatalogAnswers(parts[1], body as unknown as CatalogAnswers);
      return json({ message: "Antworten sind eingetragen. Es wurde keine E-Mail versendet.", ...result });
    }
    if (method === "GET" && parts[0] === "tenders" && parts[2] === "katalog.eml") {
      const brief = await loadBrief(parts[1]);
      return new Response(catalogEml(brief.tender), { headers: { "Content-Type": "message/rfc822; charset=utf-8", "Content-Disposition": "attachment; filename=fragenkatalog.eml" } });
    }
    if (method === "GET" && parts[0] === "tenders" && parts[2] === "katalog.pdf") {
      const brief = await loadBrief(parts[1]);
      const pdf = await catalogPdf(brief.tender, brief.answers);
      return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=fragenkatalog.pdf" } });
    }
    if (method === "POST" && parts[0] === "tenders" && parts[2] === "feg-entwurf") {
      await prepareBrief(parts[1]);
      const tender = await prisma.tender.findUnique({ where: { id: parts[1] }, include: { fegBrief: true, points: true } });
      if (!tender?.fegBrief) return json({ error: "Kein Entwurf." }, 404);
      const shot = path.join(process.cwd(), "data", "storage", tender.id, "feg-entwurf.png");
      const draft = await fillFegDraft(tender.fegBrief.inquiry as InquiryPayload, shot);
      return json({ message: draft.note, ok: draft.ok, submitted: draft.submitted, mode: draft.mode });
    }
    if (method === "POST" && parts[0] === "freigabe" && parts.length === 2) {
      const body = await readBody(request);
      if (body.decision === "reject") {
        await rejectByToken(parts[1], String(body.reason ?? ""));
        return json({ message: "Freigabe abgelehnt. Es wurde nichts abgesendet." });
      }
      const result = await approveByToken(parts[1], String(body.name ?? COMPANY.person));
      return json({ message: result.message ?? "Freigabe gespeichert.", ...result });
    }
    if (method === "GET" && key === "suppliers") {
      const suppliers = await prisma.supplier.findMany({ include: { credentials: true, evidence: true } });
      return json({
        suppliers: suppliers.map((supplier) => ({
          ...supplier,
          credentials: supplier.credentials.map((item) => ({ portalId: item.portalId, username: item.username, stored: true })),
        })),
      });
    }
    if (method === "POST" && parts[0] === "suppliers" && parts[2] === "credentials") {
      const body = await readBody(request);
      const portalId = String(body.portalId ?? "");
      const username = String(body.username ?? "");
      const password = String(body.password ?? "");
      if (!portalId || !username || !password) return json({ error: "Portal, Benutzername und Passwort werden gebraucht." }, 400);
      const box = encryptSecret(password);
      await prisma.portalCredential.upsert({
        where: { supplierId_portalId: { supplierId: parts[1], portalId } },
        create: { supplierId: parts[1], portalId, username, secretCipher: box.cipher, secretIv: box.iv, secretTag: box.tag },
        update: { username, secretCipher: box.cipher, secretIv: box.iv, secretTag: box.tag },
      });
      await prisma.auditLog.create({ data: { action: "credential.stored", entity: "supplier", entityId: parts[1], detail: { portalId, username } } });
      return json({ message: "Zugang verschlüsselt gespeichert.", portalId, username });
    }
    if (method === "GET" && key === "evidence") return json({ evidence: await prisma.evidenceDocument.findMany({ include: { supplier: true }, orderBy: { validUntil: "asc" } }) });
    if (method === "POST" && key === "evidence") {
      const body = await readBody(request);
      const row = await prisma.evidenceDocument.create({
        data: {
          supplierId: String(body.supplierId),
          category: String(body.category),
          title: String(body.title),
          issuedAt: body.issuedAt ? new Date(String(body.issuedAt)) : null,
          validUntil: body.validUntil ? new Date(String(body.validUntil)) : null,
          maxAgeDays: body.maxAgeDays ? Number(body.maxAgeDays) : null,
          notes: String(body.notes ?? ""),
        },
      });
      return json({ message: "Nachweis liegt in der Bibliothek.", evidence: row });
    }
    if (method === "GET" && key === "acquisition") return json({ leads: await prisma.acquisitionLead.findMany({ orderBy: { contractEnd: "asc" }, take: 200 }), awards: await prisma.awardNotice.findMany({ orderBy: { publicationDate: "desc" }, take: 50 }) });
    if (method === "POST" && key === "acquisition/scan") {
      const since = new Date(Date.now() - 1000 * 60 * 60 * 24 * 180).toISOString().slice(0, 10);
      return json({ message: "Vergabebekanntmachungen gelesen.", ...(await scanAwards(since)) });
    }
    if (method === "GET" && key === "watch") return json({ events: await prisma.watchEvent.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { tender: true } }) });
    if (method === "POST" && key === "watch/scan") return json({ deadlines: await scanDeadlines(), evidence: await scanEvidenceReminders() });
    if (method === "GET" && key === "jobs") return json({ jobs: await prisma.job.findMany({ orderBy: { createdAt: "desc" }, take: 30 }) });
    if (method === "POST" && key === "jobs/tick") {
      const did = await processNextJob();
      return json({ message: did ? "Ein Job wurde ausgeführt." : "Kein offener Job." });
    }
    if (method === "POST" && key === "jobs") {
      const body = await readBody(request);
      const job = await enqueue(String(body.type ?? ""), (body.payload as Record<string, unknown>) ?? {});
      return json({ message: "Job liegt in der Warteschlange.", jobId: job.id });
    }
    if (method === "GET" && key === "webhooks") return json({ endpoints: await prisma.webhookEndpoint.findMany(), deliveries: await prisma.webhookDelivery.findMany({ orderBy: { createdAt: "desc" }, take: 20 }) });
    if (method === "POST" && key === "webhooks") {
      const body = await readBody(request);
      const row = await prisma.webhookEndpoint.create({
        data: { url: String(body.url), secret: String(body.secret ?? "lokal"), events: Array.isArray(body.events) ? body.events.map(String) : ["*"], active: true },
      });
      return json({ message: "Webhook gespeichert.", endpoint: row });
    }
    if (method === "POST" && key === "hooks/inbox") {
      const body = await readBody(request);
      await prisma.auditLog.create({ data: { action: "webhook.inbox", entity: "webhook", detail: body as Prisma.InputJsonValue } });
      return json({ ok: true });
    }
    if (method === "GET" && key === "export/tenders") {
      const rows = await prisma.tender.findMany({ where: { included: true }, orderBy: { deadline: "asc" }, take: 500 });
      const header = ["id", "quelle", "titel", "auftraggeber", "energie", "menge_gwh", "frist", "fit", "status"];
      const lines = [header.join(";")];
      for (const row of rows) {
        lines.push([row.externalId, row.source, csv(row.title), csv(row.buyer), row.energy, row.volumeGwh ?? "", row.deadline?.toISOString().slice(0, 10) ?? "", row.fitScore ?? "", row.status].join(";"));
      }
      return new Response(`\uFEFF${lines.join("\n")}`, { headers: { "Content-Type": "text/csv; charset=utf-8" } });
    }
    if (method === "POST" && key === "export/google-sheets") {
      const hook = process.env.GOOGLE_SHEETS_WEBHOOK_URL;
      if (!hook) return json({ error: "GOOGLE_SHEETS_WEBHOOK_URL ist nicht gesetzt. Der CSV-Export unter /api/export/tenders ist nutzbar." }, 409);
      const rows = await prisma.tender.findMany({ where: { included: true }, take: 500 });
      const response = await fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows }) });
      return json({ message: response.ok ? "An Google Sheets übergeben." : "Sheets-Webhook hat abgelehnt.", status: response.status });
    }
    if (method === "GET" && key === "portals") return json({ portals: portalPublicView() });
    return json({ error: "Unbekannter Pfad.", path: key }, 404);
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error ? Number((error as { status: number }).status) : 500;
    return json({ error: redactSecrets(error instanceof Error ? error.message : "Fehler.") }, status || 500);
  }
}

function json(data: unknown, status = 200) {
  return Response.json(data, { status });
}

async function loadBrief(tenderId: string) {
  const tender = await prisma.tender.findUnique({
    where: { id: tenderId },
    include: { requirements: true, fegBrief: true },
  });
  if (!tender) {
    const error = new Error("Ausschreibung nicht gefunden.") as Error & { status: number };
    error.status = 404;
    throw error;
  }
  return {
    tender: {
      title: tender.title,
      buyer: tender.buyer,
      buyerCountry: tender.buyerCountry,
      energy: tender.energy,
      deadline: tender.deadline,
      deadlineTime: tender.deadlineTime,
      volumeGwh: tender.volumeGwh,
      noticeUrl: tender.noticeUrl,
      requirements: tender.requirements.map((item) => ({ category: item.category, title: item.title, snippet: item.snippet })),
    },
    answers: (tender.fegBrief?.answers as CatalogAnswers | null) ?? null,
  };
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
}

function csv(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

function openapi() {
  return {
    openapi: "3.0.3",
    info: {
      title: "PowerNexx Ausschreibung",
      version: "0.1.0",
      description: "REST-Schnittstelle für das Calling-Dashboard und Terminnexx. Schreibende Aufrufe legen Entwürfe an oder stellen Jobs ein. Die verbindliche Angebotsabgabe geht nur über die Freigabe.",
    },
    paths: {
      "/api/health": { get: { summary: "Lebenszeichen und Datenbank" } },
      "/api/tenders": { get: { summary: "Ausschreibungen" } },
      "/api/tenders/{id}": { get: { summary: "Eine Ausschreibung mit Stellen, Eignung, Angebot und Freigabe" } },
      "/api/import/ted": { post: { summary: "TED-Search-API importieren" } },
      "/api/import/bund": { post: { summary: "service.bund.de importieren" } },
      "/api/tenders/{id}/pipeline": { post: { summary: "Beispiel-Durchlauf bis zur Freigabe, ohne Absenden" } },
      "/api/freigabe/{token}": { post: { summary: "Freigeben oder ablehnen. Nur Freigabe darf den Portal-Adapter aufrufen." } },
      "/api/suppliers": { get: { summary: "Partnerlieferanten ohne Geheimnisse" } },
      "/api/suppliers/{id}/credentials": { post: { summary: "Portalzugang verschlüsselt speichern" } },
      "/api/evidence": { get: { summary: "Nachweis-Bibliothek" }, post: { summary: "Nachweis anlegen" } },
      "/api/acquisition": { get: { summary: "Akquise-Leads und Zuschläge" } },
      "/api/acquisition/scan": { post: { summary: "TED-Vergabebekanntmachungen lesen" } },
      "/api/watch": { get: { summary: "Fristen, Nachweise, Freigaben" } },
      "/api/webhooks": { get: { summary: "Endpunkte und letzte Zustellungen" }, post: { summary: "Webhook anlegen" } },
      "/api/export/tenders": { get: { summary: "CSV" } },
      "/api/export/google-sheets": { post: { summary: "Optionaler Sheets-Webhook" } },
      "/api/portals": { get: { summary: "Portal-Adapter und ihre Stubs" } },
      "/api/jobs": { get: { summary: "Job-Queue" }, post: { summary: "Job einstellen" } },
    },
  };
}
