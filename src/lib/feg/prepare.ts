import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { buildInquiry } from "@/lib/feg/payload";
import { buildCatalogMail, catalogPdf, emptyAnswers, interpretAnswers, type CatalogAnswers } from "@/lib/feg/catalog";
import { createPriceTemplate, fillPriceWorkbook } from "@/lib/offer/price-sheet";
import { categoryLabel } from "@/lib/eligibility/catalog";
import { recalculateTender } from "@/lib/tender/recalculate";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export async function prepareBrief(tenderId: string) {
  const tender = await prisma.tender.findUnique({
    where: { id: tenderId },
    include: { points: true, requirements: true, fegBrief: true },
  });
  if (!tender || !tender.included) return null;
  const supplier = (await prisma.supplier.findFirst({ where: { active: true, channel: "FEG" } })) ?? (await prisma.supplier.findFirst({ where: { active: true } }));
  if (!supplier) return null;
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
    tender.points.map((point) => ({
      energy: point.energy === "GAS" ? "GAS" : "STROM",
      name: point.name,
      street: point.street,
      postcode: point.postcode,
      city: point.city,
      malo: point.malo,
      meterNumber: point.meterNumber,
      annualKwh: point.annualKwh,
      voltageLevel: point.voltageLevel,
      loadProfile: point.loadProfile,
      gridOperator: point.gridOperator,
      currentSupplier: point.currentSupplier,
    })),
    [],
  );
  const mail = buildCatalogMail({
    title: tender.title,
    buyer: tender.buyer,
    buyerCountry: tender.buyerCountry,
    energy: tender.energy,
    deadline: tender.deadline,
    deadlineTime: tender.deadlineTime,
    volumeGwh: tender.volumeGwh,
    noticeUrl: tender.noticeUrl,
    requirements: tender.requirements.map((item) => ({ category: item.category, title: item.title, snippet: item.snippet })),
  });
  const previous = (tender.fegBrief?.answers as CatalogAnswers | null) ?? null;
  const answers = previous ?? emptyAnswers(tender.requirements);
  const brief = await prisma.fegBrief.upsert({
    where: { tenderId },
    create: {
      tenderId,
      inquiry: payload as unknown as Prisma.InputJsonValue,
      catalog: { topics: true } as Prisma.InputJsonValue,
      answers: answers as unknown as Prisma.InputJsonValue,
      status: "OFFEN",
      emailSubject: mail.subject,
      emailBody: mail.body,
    },
    update: {
      inquiry: payload as unknown as Prisma.InputJsonValue,
      emailSubject: mail.subject,
      emailBody: mail.body,
      answers: answers as unknown as Prisma.InputJsonValue,
    },
  });
  const existingInquiry = await prisma.inquiry.findFirst({ where: { tenderId, channel: "FEG" } });
  if (!existingInquiry) {
    await prisma.inquiry.create({
      data: {
        tenderId,
        supplierId: supplier.id,
        channel: "FEG",
        status: "ENTWURF",
        payload: payload as unknown as Prisma.InputJsonValue,
        draftNote: "Automatischer Entwurf. Nicht an FEG abgesendet.",
      },
    });
  }
  return brief;
}

export async function prepareIncludedBriefs() {
  const tenders = await prisma.tender.findMany({ where: { included: true }, select: { id: true } });
  let count = 0;
  for (const tender of tenders) {
    await prepareBrief(tender.id);
    count += 1;
  }
  return count;
}

export async function saveCatalogAnswers(tenderId: string, answers: CatalogAnswers) {
  const effect = interpretAnswers(answers);
  let supplierId = answers.supplierId;
  if (!supplierId && answers.supplierName.trim()) {
    const slug = answers.supplierName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "lieferant";
    const created = await prisma.supplier.upsert({
      where: { slug },
      create: {
        slug,
        name: answers.supplierName.trim(),
        channel: "FEG",
        example: false,
        commissionNote: effect.commissionNote,
        notes: effect.supplierNote,
      },
      update: { commissionNote: effect.commissionNote, notes: effect.supplierNote },
    });
    supplierId = created.id;
  } else if (supplierId) {
    const current = await prisma.supplier.findUnique({ where: { id: supplierId } });
    const notes = current?.notes?.includes(effect.supplierNote)
      ? current.notes
      : [current?.notes, effect.supplierNote].filter(Boolean).join("\n");
    await prisma.supplier.update({
      where: { id: supplierId },
      data: { commissionNote: effect.commissionNote, notes },
    });
  }
  for (const item of effect.evidence) {
    if (!supplierId) continue;
    if (item.status === "ERFUELLT") {
      const existing = await prisma.evidenceDocument.findFirst({ where: { supplierId, category: item.category } });
      if (!existing) {
        await prisma.evidenceDocument.create({
          data: { supplierId, category: item.category, title: categoryLabel(item.category), notes: item.note, issuedAt: new Date() },
        });
      } else {
        await prisma.evidenceDocument.update({ where: { id: existing.id }, data: { notes: item.note, title: categoryLabel(item.category) } });
      }
    }
  }
  if (supplierId && (effect.workPrice != null || effect.basePrice != null)) {
    const tender = await prisma.tender.findUnique({ where: { id: tenderId }, include: { points: true } });
    const points = (tender?.points ?? []).map((point) => ({
      energy: point.energy === "GAS" ? "GAS" as const : "STROM" as const,
      name: point.name,
      street: point.street,
      postcode: point.postcode,
      city: point.city,
      malo: point.malo,
      meterNumber: point.meterNumber,
      annualKwh: point.annualKwh,
      voltageLevel: point.voltageLevel,
      loadProfile: point.loadProfile,
      gridOperator: point.gridOperator,
      currentSupplier: point.currentSupplier,
    }));
    const template = await createPriceTemplate(points.length ? points : [{
      energy: "STROM", name: tender?.buyer || "Lieferstelle", street: "", postcode: "", city: "", malo: "", meterNumber: "", annualKwh: null, voltageLevel: "", loadProfile: "", gridOperator: "", currentSupplier: "",
    }], tender?.title || "");
    const supplier = await prisma.supplier.findUnique({ where: { id: supplierId } });
    const filled = await fillPriceWorkbook(template, {
      bidderName: supplier?.name || answers.supplierName,
      registerId: supplier?.registerId || "",
      workPriceCtKwh: effect.workPrice,
      basePriceEurMonth: effect.basePrice,
      greenSharePct: tender?.greenShareRequired ?? null,
      bindingText: effect.bindingText,
      signatureDate: "",
    }, []);
    const dir = path.join(process.cwd(), "data", "storage", tenderId);
    await mkdir(dir, { recursive: true });
    const sheetPath = path.join(dir, "preisblatt-aus-katalog.xlsx");
    await writeFile(sheetPath, filled.buffer);
    await prisma.offer.create({
      data: {
        tenderId,
        supplierId,
        energy: tender?.energy || "STROM",
        workPriceCtKwh: effect.workPrice,
        basePriceEurMonth: effect.basePrice,
        bindingText: effect.bindingText,
        deviations: effect.contractDeviation ? [effect.contractDeviation] : [],
        filledSheetPath: sheetPath,
        missingFields: filled.missing as unknown as Prisma.InputJsonValue,
      },
    });
  } else if (effect.contractDeviation) {
    const offer = await prisma.offer.findFirst({ where: { tenderId }, orderBy: { createdAt: "desc" } });
    if (offer) {
      await prisma.offer.update({ where: { id: offer.id }, data: { deviations: [...offer.deviations, effect.contractDeviation] } });
    }
  }
  await prisma.fegBrief.upsert({
    where: { tenderId },
    create: {
      tenderId,
      inquiry: {},
      catalog: {},
      answers: answers as unknown as Prisma.InputJsonValue,
      status: "BEANTWORTET",
      emailSubject: "",
      emailBody: "",
    },
    update: { answers: answers as unknown as Prisma.InputJsonValue, status: "BEANTWORTET" },
  });
  await recalculateTender(tenderId);
  return { saved: true, sent: false };
}
