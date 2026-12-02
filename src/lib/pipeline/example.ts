import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { COMPANY } from "@/lib/company";
import { DEMO_NOTICE, DEMO_POINTS, demoLoadCsv } from "@/lib/demo/notice";
import { buildSimpleDocx, buildSimplePdf, createDeliveryWorkbook, extractDocxText, extractPdfText, parseDeliveryWorkbook, parseLoadProfileCsv } from "@/lib/parse/documents";
import { createPriceTemplate, fillPriceWorkbook } from "@/lib/offer/price-sheet";
import { buildInquiry } from "@/lib/feg/payload";
import { categoryLabel, STATUS_LABEL } from "@/lib/eligibility/catalog";
import { recalculateTender } from "@/lib/tender/recalculate";
import { newApprovalToken, notifyApproval } from "@/lib/approval/flow";
import { dateOnlyUtc } from "@/lib/format";

const DEMO_EXTERNAL = "demo-musterstadt-strom-2027";

export async function ensureDemoTender() {
  const existing = await prisma.tender.findUnique({ where: { source_externalId: { source: "MANUAL", externalId: DEMO_EXTERNAL } } });
  if (existing) return existing;
  return prisma.tender.create({
    data: {
      externalId: DEMO_EXTERNAL,
      source: "MANUAL",
      title: "Stromlieferung Stadt Musterstadt 2027–2028",
      buyer: "Stadt Musterstadt",
      buyerCity: "Bad Kissingen",
      buyerPostcode: "97688",
      description: DEMO_NOTICE,
      criteriaText: DEMO_NOTICE,
      energy: "STROM",
      deadline: dateOnlyUtc("2027-01-20"),
      deadlineTime: "10:00",
      questionsDeadline: dateOnlyUtc("2027-01-08"),
      bindingDays: 30,
      performanceStart: dateOnlyUtc("2027-01-01"),
      performanceEnd: dateOnlyUtc("2028-12-31"),
      volumeGwh: 2.705,
      volumeRaw: "ca. 2,7 GWh pro Jahr",
      deliveryPointCount: 3,
      procedureType: "open",
      noticeUrl: "",
      documentUrls: [],
      greenShareRequired: 100,
      contractLocked: true,
      included: true,
      example: true,
      status: "NEU",
    },
  });
}

export async function runExamplePipeline(options: { playwright?: boolean } = {}) {
  const steps: { step: string; ok: boolean; note: string }[] = [];
  const tender = await ensureDemoTender();
  const dir = path.join(process.cwd(), "data", "storage", tender.id);
  await mkdir(dir, { recursive: true });
  const supplier = await prisma.supplier.findFirst({ where: { slug: "elbe" }, include: { evidence: true } });
  if (!supplier) throw new Error("Beispielpartner Elbe fehlt. Bitte den Seed ausführen.");

  const lieferstellen = await createDeliveryWorkbook(DEMO_POINTS, { buyer: tender.buyer, tender: tender.title });
  const lieferPath = path.join(dir, "lieferstellen.xlsx");
  await writeFile(lieferPath, lieferstellen);
  const parsedPoints = await parseDeliveryWorkbook(lieferstellen);
  await prisma.deliveryPoint.deleteMany({ where: { tenderId: tender.id } });
  await prisma.deliveryPoint.createMany({
    data: parsedPoints.map((point) => ({ ...point, tenderId: tender.id, sourceFile: "lieferstellen.xlsx" })),
  });
  steps.push({ step: "Lieferstellen-Excel", ok: parsedPoints.length === 3, note: `${parsedPoints.length} Stellen gelesen und geschrieben.` });

  const csv = demoLoadCsv();
  const csvPath = path.join(dir, "lastgang.csv");
  await writeFile(csvPath, csv, "utf8");
  const load = parseLoadProfileCsv(csv);
  steps.push({ step: "Lastgang", ok: load.rows === 96, note: load.note });

  const pdf = await buildSimplePdf([
    "Mustervertrag Stromlieferung Stadt Musterstadt",
    "Der Mustervertrag ist unveraendert zu akzeptieren.",
    "Aenderungen am Mustervertrag fuehren zum Ausschluss.",
    "Lieferzeitraum 01.01.2027 bis 31.12.2028.",
  ]);
  const pdfPath = path.join(dir, "mustervertrag.pdf");
  await writeFile(pdfPath, pdf);
  const pdfText = await extractPdfText(pdf);
  steps.push({ step: "PDF", ok: /Ausschluss|ausschliess|Mustervertrag/i.test(pdfText), note: "Mustervertrag gelesen." });

  const docx = await buildSimpleDocx([
    "Eigenerklärung §§ 123 und 124 GWB",
    "Erklärung zu den Russland-Sanktionen nach Verordnung (EU) Nr. 833/2014.",
    "Gewerbezentralregisterauszug nicht älter als drei Monate.",
  ]);
  const docxPath = path.join(dir, "eigenerklaerung.docx");
  await writeFile(docxPath, docx);
  const docxText = await extractDocxText(docx);
  steps.push({ step: "Word", ok: /GWB/.test(docxText), note: "Eigenerklärung gelesen." });

  await prisma.tenderDocument.deleteMany({ where: { tenderId: tender.id } });
  await prisma.tenderDocument.createMany({
    data: [
      { tenderId: tender.id, filename: "lieferstellen.xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", storagePath: lieferPath, kind: "lieferstellen", bytes: lieferstellen.length },
      { tenderId: tender.id, filename: "lastgang.csv", mime: "text/csv", storagePath: csvPath, kind: "lastgang", bytes: Buffer.byteLength(csv), parsed: load as unknown as Prisma.InputJsonValue },
      { tenderId: tender.id, filename: "mustervertrag.pdf", mime: "application/pdf", storagePath: pdfPath, kind: "vertrag", bytes: pdf.length, textExcerpt: pdfText.slice(0, 500) },
      { tenderId: tender.id, filename: "eigenerklaerung.docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", storagePath: docxPath, kind: "eigenerklaerung", bytes: docx.length, textExcerpt: docxText.slice(0, 500) },
    ],
  });

  await recalculateTender(tender.id);
  const matches = await prisma.evidenceMatch.findMany({ where: { tenderId: tender.id, supplierId: supplier.id }, include: { requirement: true } });
  const missing = matches.filter((m) => m.status === "FEHLT" || m.status === "ABGELAUFEN");
  steps.push({ step: "Eignung", ok: matches.length >= 10, note: `${matches.length} Punkte, ${missing.length} offen.` });

  const payload = buildInquiry(
    {
      buyer: tender.buyer,
      buyerCity: tender.buyerCity,
      buyerPostcode: tender.buyerPostcode,
      title: tender.title,
      energy: tender.energy,
      performanceStart: tender.performanceStart,
      performanceEnd: tender.performanceEnd,
      greenShareRequired: tender.greenShareRequired,
      bindingDays: tender.bindingDays,
      deadline: tender.deadline,
      noticeUrl: tender.noticeUrl,
    },
    supplier,
    parsedPoints,
    matches.map((m) => ({
      category: m.requirement.category,
      title: m.requirement.title,
      status: m.status as "FEHLT",
      note: m.note,
      mandatory: m.requirement.mandatory,
      exclusionRisk: m.requirement.exclusionRisk,
      evidenceTitle: "",
    })),
  );
  const inquiry = await prisma.inquiry.create({
    data: {
      tenderId: tender.id,
      supplierId: supplier.id,
      channel: "FEG",
      status: "ENTWURF",
      payload: payload as unknown as Prisma.InputJsonValue,
      excelPath: lieferPath,
      draftNote: payload.fehlendeNachweise.join("; "),
    },
  });
  steps.push({ step: "FEG-Entwurf", ok: payload.fehlendeNachweise.length > 0, note: `Fehlende Nachweise im Entwurf: ${payload.fehlendeNachweise.join(", ") || "keine"}.` });

  if (options.playwright) {
    try {
      const { fillFegDraft } = await import("@/lib/feg/playwright-draft");
      const shot = path.join(dir, "feg-entwurf.png");
      const draft = await fillFegDraft(payload, shot);
      steps.push({ step: "Playwright", ok: draft.ok && draft.submitted === false, note: draft.note });
    } catch (error) {
      steps.push({ step: "Playwright", ok: false, note: error instanceof Error ? error.message : "Playwright nicht verfügbar." });
    }
  } else {
    steps.push({ step: "Playwright", ok: true, note: "Übersprungen. Mit npm run demo oder der Schaltfläche wird der lokale FEG-Nachbau gefüllt." });
  }

  const template = await createPriceTemplate(parsedPoints, tender.title);
  const declarations = matches.map((m) => ({
    label: categoryLabel(m.requirement.category),
    status: STATUS_LABEL[m.status] ?? m.status,
    note: m.note,
  }));
  const filled = await fillPriceWorkbook(
    template,
    {
      bidderName: supplier.name,
      registerId: supplier.registerId,
      workPriceCtKwh: 14.2,
      basePriceEurMonth: 8.5,
      greenSharePct: 100,
      bindingText: "30 Tage",
      signatureDate: "",
    },
    declarations,
  );
  const sheetPath = path.join(dir, "preisblatt-ausgefuellt.xlsx");
  await writeFile(sheetPath, filled.buffer);
  steps.push({
    step: "Preisblatt",
    ok: filled.recognized && filled.missing.some((m) => /Unterschrift/i.test(m.label)),
    note: filled.missing.length ? `Offen: ${filled.missing.map((m) => m.label).join(", ")}` : "Preisblatt vollständig.",
  });

  const offer = await prisma.offer.create({
    data: {
      tenderId: tender.id,
      inquiryId: inquiry.id,
      supplierId: supplier.id,
      energy: "STROM",
      workPriceCtKwh: 14.2,
      basePriceEurMonth: 8.5,
      greenSharePct: 100,
      bindingText: "30 Tage",
      deviations: [],
      filledSheetPath: sheetPath,
      declarationsPath: sheetPath,
      missingFields: filled.missing as unknown as Prisma.InputJsonValue,
    },
  });
  const summary = {
    buyer: tender.buyer,
    title: tender.title,
    supplier: supplier.name,
    workPriceCtKwh: 14.2,
    basePriceEurMonth: 8.5,
    greenSharePct: 100,
    warnings: missing.map((m) => `${m.requirement.title}: ${m.note}`),
    blockers: [],
    missingFields: filled.missing,
    files: ["lieferstellen.xlsx", "preisblatt-ausgefuellt.xlsx", "lastgang.csv"],
    advisor: COMPANY.person,
  };
  const submission = await prisma.submission.create({
    data: {
      tenderId: tender.id,
      offerId: offer.id,
      supplierId: supplier.id,
      portalId: "demo",
      status: "ENTWURF",
      approvalToken: newApprovalToken(),
      summary: summary as unknown as Prisma.InputJsonValue,
    },
  });
  const approval = await notifyApproval(submission.id);
  await prisma.tender.update({ where: { id: tender.id }, data: { status: "FREIGABE" } });
  steps.push({ step: "Freigabe", ok: true, note: `Wartet auf Freigabe. Nichts wurde abgesendet. ${approval.url}` });
  await prisma.pipelineRun.create({ data: { tenderId: tender.id, steps: steps as unknown as Prisma.InputJsonValue } });
  return { tenderId: tender.id, submissionId: submission.id, steps, approvalUrl: approval.url };
}
