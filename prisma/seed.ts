import { readFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { categoryLabel } from "../src/lib/eligibility/catalog";
import { encryptSecret } from "../src/lib/crypto/credentials";
import { dateOnlyUtc } from "../src/lib/format";
import { recalculateTender } from "../src/lib/tender/recalculate";
import { runExamplePipeline } from "../src/lib/pipeline/example";

const prisma = new PrismaClient();

function daysFromNow(days: number) {
  return new Date(Date.now() + days * 86_400_000);
}

async function main() {
  await prisma.webhookEndpoint.upsert({
    where: { id: "seed-webhook" },
    update: {},
    create: {
      id: "seed-webhook",
      url: "http://127.0.0.1:3000/api/hooks/inbox",
      secret: "lokal-demo",
      events: ["*"],
      active: true,
    },
  });

  const elbe = await prisma.supplier.upsert({
    where: { slug: "elbe" },
    update: {},
    create: {
      slug: "elbe",
      name: "Beispielpartner Elbe",
      maxGwhStrom: 10,
      maxGwhGas: 10,
      greenPower: true,
      channel: "FEG",
      email: "angebote@example.invalid",
      legalForm: "GmbH",
      registerId: "HRB 00000 (Beispiel)",
      example: true,
      notes: "Beispieldaten, kein echter Lieferant. Grünstrom bis 10 GWh, Berufsgenossenschaft fehlt absichtlich.",
    },
  });
  const mainSupplier = await prisma.supplier.upsert({
    where: { slug: "main" },
    update: {},
    create: {
      slug: "main",
      name: "Beispielpartner Main",
      maxGwhStrom: 10,
      maxGwhGas: 10,
      greenPower: false,
      channel: "EMAIL",
      email: "main@example.invalid",
      legalForm: "GmbH",
      registerId: "HRB 00001 (Beispiel)",
      example: true,
      notes: "Beispieldaten. Kein Grünstrom, Gewerbezentralregister abgelaufen.",
    },
  });
  const ostsee = await prisma.supplier.upsert({
    where: { slug: "ostsee" },
    update: {},
    create: {
      slug: "ostsee",
      name: "Beispielpartner Ostsee",
      maxGwhStrom: 8,
      maxGwhGas: 10,
      greenPower: true,
      channel: "EMAIL",
      email: "ostsee@example.invalid",
      legalForm: "GmbH",
      registerId: "HRB 00002 (Beispiel)",
      example: true,
      notes: "Beispieldaten. Nachweise vollständig, Kanal E-Mail statt FEG.",
    },
  });

  const fresh = ["COMMERCIAL_REGISTER", "CENTRAL_TRADE_REGISTER", "LIABILITY_INSURANCE", "CREDIT_REPORT", "TAX_CLEARANCE", "HEALTH_INSURANCE_CLEARANCE", "SELF_DECLARATION_GWB", "RUS_SANCTIONS", "TARIFF_COMPLIANCE", "GREEN_ORIGIN", "MODEL_CONTRACT", "EEE", "DATA_PROTECTION", "REFERENCES", "MIN_TURNOVER"];
  async function addDocs(supplierId: string, categories: string[], gzIssuedDaysAgo: number) {
    for (const category of categories) {
      const exists = await prisma.evidenceDocument.findFirst({ where: { supplierId, category } });
      if (exists) continue;
      await prisma.evidenceDocument.create({
        data: {
          supplierId,
          category,
          title: categoryLabel(category),
          issuedAt: category === "CENTRAL_TRADE_REGISTER" ? daysFromNow(-gzIssuedDaysAgo) : daysFromNow(-20),
          validUntil: category === "CENTRAL_TRADE_REGISTER" ? null : daysFromNow(200),
          maxAgeDays: category === "CENTRAL_TRADE_REGISTER" ? 90 : category === "COMMERCIAL_REGISTER" ? 183 : null,
        },
      });
    }
  }
  await addDocs(elbe.id, fresh, 20);
  await addDocs(mainSupplier.id, ["CENTRAL_TRADE_REGISTER", "COMMERCIAL_REGISTER", "REFERENCES"], 140);
  await addDocs(ostsee.id, [...fresh, "ACCIDENT_INSURANCE", "CENTRAL_TRADE_REGISTER"], 12);

  const box = encryptSecret("demo-nicht-echt");
  await prisma.portalCredential.upsert({
    where: { supplierId_portalId: { supplierId: elbe.id, portalId: "vergabe-bayern" } },
    update: {},
    create: {
      supplierId: elbe.id,
      portalId: "vergabe-bayern",
      username: "demo-bieter",
      secretCipher: box.cipher,
      secretIv: box.iv,
      secretTag: box.tag,
    },
  });

  const gesehen = JSON.parse(readFileSync(path.join(process.cwd(), "data", "gesehen.json"), "utf8")) as {
    ids: { id: string; source: string; title: string; buyer: string; deadline: string; notice_link: string }[];
    superseded_ids: { id: string; replaced_by: string }[];
  };
  for (const item of gesehen.ids) {
    const source = item.source === "TED" ? "TED" : "BUND";
    await prisma.tender.upsert({
      where: { source_externalId: { source, externalId: item.id } },
      update: {},
      create: {
        source,
        externalId: item.id,
        title: item.title,
        buyer: item.buyer,
        deadline: dateOnlyUtc(item.deadline),
        noticeUrl: item.notice_link,
        included: true,
        status: "NEU",
        energy: /gas/i.test(item.title) && /strom/i.test(item.title) ? "BEIDE" : /gas/i.test(item.title) ? "GAS" : "STROM",
      },
    });
  }
  for (const item of gesehen.superseded_ids) {
    await prisma.tender.upsert({
      where: { source_externalId: { source: "TED", externalId: item.id } },
      update: { included: false, supersededByExternalId: item.replaced_by, filterReason: `Ersetzt durch ${item.replaced_by}.` },
      create: {
        source: "TED",
        externalId: item.id,
        title: `Ersetzt durch ${item.replaced_by}`,
        included: false,
        status: "VERWORFEN",
        supersededByExternalId: item.replaced_by,
        filterReason: `Ersetzt durch ${item.replaced_by}.`,
      },
    });
  }

  const known = await prisma.tender.findMany({ where: { source: { in: ["TED", "BUND"] }, description: "" } });
  for (const tender of known) await recalculateTender(tender.id);

  await prisma.acquisitionLead.upsert({
    where: { id: "seed-lead-nord" },
    update: {},
    create: {
      id: "seed-lead-nord",
      buyer: "Beispielkommune Nord",
      energy: "STROM",
      contractEnd: dateOnlyUtc("2027-03-31"),
      volumeGwh: 4.2,
      winner: "Beispielversorger",
      awardValueEur: 820000,
      ctPerKwh: 19.5,
      offerCount: 6,
      status: "OFFEN",
      example: true,
      note: "Beispieldatensatz, keine echte Vergabe. Der TED-Scan ersetzt das durch echte Zuschläge.",
    },
  });

  const result = await runExamplePipeline({ playwright: false });
  console.log(`Seed fertig. Beispiel-Freigabe: ${result.approvalUrl}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
