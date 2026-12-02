import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { extractRequirements } from "@/lib/eligibility/extract";
import { matchRequirements } from "@/lib/eligibility/match";
import { bestFit, scoreFit } from "@/lib/score/fit";
import type { EvidenceView, RequirementDraft, SupplierView } from "@/lib/domain";

export async function recalculateTender(tenderId: string) {
  const tender = await prisma.tender.findUnique({ where: { id: tenderId } });
  if (!tender) throw new Error("Ausschreibung nicht gefunden.");
  const suppliers = await prisma.supplier.findMany({ where: { active: true }, include: { evidence: true } });
  const text = `${tender.title}\n${tender.description}\n${tender.criteriaText}`;
  const requirements = extractRequirements(text);
  await prisma.eligibilityRequirement.deleteMany({ where: { tenderId } });
  if (requirements.length) {
    await prisma.eligibilityRequirement.createMany({
      data: requirements.map((req) => ({ ...req, tenderId })),
    });
  }
  const stored = await prisma.eligibilityRequirement.findMany({ where: { tenderId } });
  const offer = await prisma.offer.findFirst({ where: { tenderId }, orderBy: { createdAt: "desc" } });
  const deviations = offer?.deviations ?? [];

  for (const supplier of suppliers) {
    const view = toSupplier(supplier);
    const evidence = supplier.evidence.map(toEvidence);
    const matches = matchRequirements(stored.map(toRequirement), view, evidence, new Date(), { contractDeviations: deviations });
    for (const match of matches) {
      const requirement = stored.find((item) => item.category === match.category);
      if (!requirement) continue;
      const evidenceRow = supplier.evidence.find((item) => item.title === match.evidenceTitle);
      await prisma.evidenceMatch.upsert({
        where: { tenderId_supplierId_requirementId: { tenderId, supplierId: supplier.id, requirementId: requirement.id } },
        create: {
          tenderId,
          supplierId: supplier.id,
          requirementId: requirement.id,
          evidenceId: evidenceRow?.id,
          status: match.status,
          note: match.note,
        },
        update: { evidenceId: evidenceRow?.id, status: match.status, note: match.note },
      });
    }
  }

  const fits = [];
  for (const supplier of suppliers) {
    const matches = await prisma.evidenceMatch.findMany({
      where: { tenderId, supplierId: supplier.id },
      include: { requirement: true },
    });
    const fit = scoreFit(
      {
        volumeGwh: tender.volumeGwh,
        energy: tender.energy,
        deadline: tender.deadline,
        greenShareRequired: tender.greenShareRequired,
        newPlantsOnly: tender.newPlantsOnly,
        procedureType: /dynamisch/i.test(tender.title) ? "dbs" : tender.procedureType,
        deliveryPointCount: tender.deliveryPointCount,
      },
      toSupplier(supplier),
      matches.map((m) => ({
        category: m.requirement.category,
        title: m.requirement.title,
        status: m.status as "ERFUELLT",
        note: m.note,
        mandatory: m.requirement.mandatory,
        exclusionRisk: m.requirement.exclusionRisk,
        evidenceTitle: "",
      })),
    );
    fits.push({ supplier, fit });
  }
  const best = bestFit(fits.map((item) => ({ supplier: toSupplier(item.supplier), fit: item.fit })));
  const progressed = ["ANFRAGE", "ANGEBOT", "FREIGABE", "ABGEGEBEN", "ZUSCHLAG", "KEIN_ZUSCHLAG"].includes(tender.status);
  await prisma.tender.update({
    where: { id: tenderId },
    data: {
      fitScore: best?.fit.score ?? null,
      hardFail: best?.fit.hardFail ?? false,
      fitSummary: best?.fit.summary ?? "",
      fitDetail: {
        bestSupplier: best?.supplier.name ?? "",
        suppliers: fits.map((item) => ({
          id: item.supplier.id,
          name: item.supplier.name,
          score: item.fit.score,
          hardFail: item.fit.hardFail,
          summary: item.fit.summary,
          reasons: item.fit.reasons,
          warnings: item.fit.warnings,
          blockers: item.fit.blockers,
        })),
      } as Prisma.InputJsonValue,
      status: progressed ? tender.status : !tender.included ? "VERWORFEN" : best?.fit.hardFail ? "AUSGESCHLOSSEN" : "BEWERTET",
    },
  });
  return best;
}

function toSupplier(supplier: {
  id: string;
  name: string;
  maxGwhStrom: number;
  maxGwhGas: number;
  greenPower: boolean;
  newPlants: boolean;
  channel: string;
  email: string;
  legalForm: string;
  registerId: string;
}): SupplierView {
  return supplier;
}

function toEvidence(doc: { id: string; category: string; title: string; issuedAt: Date | null; validUntil: Date | null; maxAgeDays: number | null }): EvidenceView {
  return doc;
}

function toRequirement(req: {
  category: string;
  title: string;
  detail: string;
  mandatory: boolean;
  exclusionRisk: boolean;
  snippet: string;
  maxAgeDays: number | null;
  threshold: string;
}): RequirementDraft {
  return req;
}
