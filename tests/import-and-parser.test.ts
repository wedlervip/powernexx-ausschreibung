import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dedupeNotices, isSupplyNotice } from "@/lib/ted/filter";
import { mapTedNotice } from "@/lib/ted/map";
import { competitionQueries } from "@/lib/ted/queries";
import { parseDeliveryPointCount, parseVolumeGwh } from "@/lib/parse/volume";
import { parseBundDetail, parseBundSearch } from "@/lib/bund/parse";
import { extractRequirements } from "@/lib/eligibility/extract";
import { matchRequirements } from "@/lib/eligibility/match";
import { scoreFit } from "@/lib/score/fit";
import { DEMO_NOTICE } from "@/lib/demo/notice";
import { buildInquiry } from "@/lib/feg/payload";
import { createDeliveryWorkbook, parseDeliveryWorkbook, parseLoadProfileCsv, buildSimplePdf, extractPdfText, buildSimpleDocx, extractDocxText } from "@/lib/parse/documents";
import { createPriceTemplate, fillPriceWorkbook } from "@/lib/offer/price-sheet";
import { ApprovalRequiredError, submitPackage } from "@/lib/approval/gate";
import { encryptSecret, decryptSecret } from "@/lib/crypto/credentials";
import { DEMO_POINTS } from "@/lib/demo/notice";

const gesehen = JSON.parse(readFileSync(new URL("../data/gesehen.json", import.meta.url), "utf8")) as {
  ids: { id: string; title: string }[];
  superseded_ids: { id: string; replaced_by: string }[];
};

describe("Versorgung oder nicht", () => {
  it("behält die bekannten Lieferausschreibungen", () => {
    for (const item of gesehen.ids) {
      expect(isSupplyNotice(item.title, "", ["09310000"]), item.title).toBe(true);
    }
  });

  it("wirft PV, Baustrom, Installation, Tankkarten und Netzpacht hinaus", () => {
    expect(isSupplyNotice("Photovoltaikanlage Grundschule", "", ["09310000"])).toBe(false);
    expect(isSupplyNotice("Baustrom für den Neubau", "", ["45310000"])).toBe(false);
    expect(isSupplyNotice("Elektroinstallation Rathaus", "", ["45310000"])).toBe(false);
    expect(isSupplyNotice("Tankkarten für den Fuhrpark", "", ["09120000"])).toBe(false);
    expect(isSupplyNotice("Netzpacht Mittelspannung", "", ["65300000"])).toBe(false);
    expect(isSupplyNotice("Ausführung_PV-Anlage_Wimpasing", "", ["09310000"])).toBe(false);
    expect(isSupplyNotice("Residualstrom PV Lingen", "", ["09310000"])).toBe(true);
  });

  it("führt ersetzte Fassungen zusammen", () => {
    const rows = dedupeNotices(
      [
        { externalId: "818800-2026", source: "TED", title: "Strom", buyer: "Stadt Friedland", deadline: "2026-12-09", publicationDate: "2026-11-01", procedureId: "", noticeVersion: 1, included: true, filterReason: "", supersededByExternalId: "" },
        { externalId: "821598-2026", source: "TED", title: "Strom", buyer: "Stadt Friedland", deadline: "2026-12-09", publicationDate: "2026-11-20", procedureId: "", noticeVersion: 2, included: true, filterReason: "", supersededByExternalId: "" },
      ],
      gesehen.superseded_ids.map((item) => ({ id: item.id, replacedBy: item.replaced_by })),
    );
    expect(rows.find((row) => row.externalId === "818800-2026")?.included).toBe(false);
    expect(rows.find((row) => row.externalId === "821598-2026")?.included).toBe(true);
  });
});

describe("TED-Abbildung", () => {
  it("baut die beiden bewährten Abfragen", () => {
    const queries = competitionQueries("2026-12-02");
    expect(queries[0].query).toContain("deadline-receipt-tender-date-lot>=20261202");
    expect(queries[1].query).toContain("deadline-receipt-request-date-lot>=20261202");
    expect(queries[0].query).toContain("buyer-country IN (");
    expect(queries[0].query).toContain("DEU");
    expect(queries[0].query).toContain("FRA");
    expect(queries[0].query).not.toMatch(/buyer-country=DEU AND/);
  });

  it("liest Menge, Frist, Bindefrist und Eignung aus einer Search-Antwort", () => {
    const draft = mapTedNotice({
      "publication-number": "682093-2026",
      "notice-title": { deu: "Deutschland – Elektrizität – Stromlieferung 2028-2030" },
      "buyer-name": { deu: ["Klinikum Fürth"] },
      "classification-cpv": ["09310000"],
      "publication-date": "2026-10-05+02:00",
      "deadline-receipt-tender-date-lot": ["2026-12-03+01:00"],
      "deadline-receipt-tender-time-lot": ["10:00:00+01:00"],
      "tender-validity-deadline-value-lot": ["29"],
      "contract-duration-start-date-lot": ["2028-01-01+01:00"],
      "contract-duration-end-date-lot": ["2030-12-31+01:00"],
      "procedure-type": "open",
      "description-lot": { deu: ["Das Gesamtliefervolumen beträgt im Lieferjahr 2028 bis 2030: je ca. 7,0 Mio. kWh."] },
      "exclusion-grounds-description": { deu: ["Es gelten die gesetzlichen Ausschlussvoraussetzungen nach §§ 123 bis 126 GWB."] },
      "document-url-lot": ["https://www.meinauftrag.rib.de/public/DetailsByPlatformIdAndTenderId/platformId/1/tenderId/303913"],
    });
    expect(draft.title).toBe("Stromlieferung 2028-2030");
    expect(draft.buyer).toBe("Klinikum Fürth");
    expect(draft.volumeGwh).toBe(7);
    expect(draft.energy).toBe("STROM");
    expect(draft.deadline?.toISOString().slice(0, 10)).toBe("2026-12-03");
    expect(draft.bindingDays).toBe(29);
    expect(draft.performanceEnd?.toISOString().slice(0, 10)).toBe("2030-12-31");
    expect(draft.included).toBe(true);
    expect(draft.criteriaText).toMatch(/123/);
    expect(draft.documentUrls[0]).toContain("meinauftrag");
  });
});

describe("Mengen", () => {
  it("rechnet GWh, Mio. kWh, MWh und Tausender-kWh", () => {
    expect(parseVolumeGwh("ca. 2,5 GWh pro Jahr").gwh).toBe(2.5);
    expect(parseVolumeGwh("je ca. 7,0 Mio. kWh").gwh).toBe(7);
    expect(parseVolumeGwh("850 MWh/a").gwh).toBe(0.85);
    expect(parseVolumeGwh("2.420.000 kWh").gwh).toBe(2.42);
    expect(parseDeliveryPointCount("an 3 Abnahmestellen").count).toBe(3);
  });
});

describe("Eignung", () => {
  it("zieht die geforderten Nachweise aus dem Bekanntmachungstext", () => {
    const requirements = extractRequirements(DEMO_NOTICE);
    const ids = requirements.map((item) => item.category);
    for (const category of ["MIN_VOLUME", "REFERENCES", "COMMERCIAL_REGISTER", "CENTRAL_TRADE_REGISTER", "LIABILITY_INSURANCE", "CREDIT_REPORT", "TAX_CLEARANCE", "HEALTH_INSURANCE_CLEARANCE", "ACCIDENT_INSURANCE_CLEARANCE", "SELF_DECLARATION_GWB", "RUS_SANCTIONS", "TARIFF_COMPLIANCE", "GREEN_ORIGIN", "MODEL_CONTRACT", "EEE", "DATA_PROTECTION"]) {
      expect(ids, category).toContain(category);
    }
    expect(requirements.find((item) => item.category === "CENTRAL_TRADE_REGISTER")?.maxAgeDays).toBe(90);
  });

  it("markiert fehlende, abgelaufene und nicht erfüllbare Punkte", () => {
    const requirements = extractRequirements(DEMO_NOTICE);
    const now = new Date("2026-12-02T12:00:00Z");
    const matches = matchRequirements(
      requirements,
      { name: "Elbe", maxGwhStrom: 10, maxGwhGas: 10, greenPower: true, newPlants: false, channel: "FEG", email: "", legalForm: "GmbH", registerId: "HRB 1" },
      [{ category: "CENTRAL_TRADE_REGISTER", title: "GZ", issuedAt: new Date("2026-06-01T12:00:00Z"), validUntil: null, maxAgeDays: 90 }],
      now,
    );
    expect(matches.find((item) => item.category === "ACCIDENT_INSURANCE_CLEARANCE")?.status).toBe("FEHLT");
    expect(matches.find((item) => item.category === "CENTRAL_TRADE_REGISTER")?.status).toBe("ABGELAUFEN");
    const blocked = matchRequirements(
      requirements,
      { name: "Main", maxGwhStrom: 10, maxGwhGas: 10, greenPower: false, newPlants: false, channel: "EMAIL", email: "", legalForm: "GmbH", registerId: "" },
      [],
      now,
    );
    expect(blocked.find((item) => item.category === "GREEN_ORIGIN")?.status).toBe("NICHT_ERFUELLBAR");
    const fit = scoreFit(
      { volumeGwh: 12, energy: "STROM", deadline: new Date("2027-01-20T12:00:00Z"), greenShareRequired: 0, newPlantsOnly: false, procedureType: "open", deliveryPointCount: 3 },
      { name: "Elbe", maxGwhStrom: 10, maxGwhGas: 10, greenPower: true, newPlants: false, channel: "FEG", email: "", legalForm: "", registerId: "" },
      [],
      now,
    );
    expect(fit.hardFail).toBe(true);
    expect(fit.score).toBeLessThanOrEqual(15);
  });

  it("nimmt fehlende Nachweise in die Lieferantenanfrage auf", () => {
    const payload = buildInquiry(
      { buyer: "Stadt Musterstadt", buyerCity: "Bad Kissingen", buyerPostcode: "97688", title: "Strom", energy: "STROM", performanceStart: new Date("2027-01-01"), performanceEnd: new Date("2028-12-31"), greenShareRequired: 100, bindingDays: 30, deadline: new Date("2027-01-20"), noticeUrl: "" },
      { name: "Elbe", maxGwhStrom: 10, maxGwhGas: 10, greenPower: true, newPlants: false, channel: "FEG", email: "a@example.invalid", legalForm: "GmbH", registerId: "HRB 1" },
      [],
      [{ category: "ACCIDENT_INSURANCE_CLEARANCE", title: "Unbedenklichkeit Berufsgenossenschaft", status: "FEHLT", note: "", mandatory: true, exclusionRisk: false, evidenceTitle: "" }],
    );
    expect(payload.fehlendeNachweise.join(" ")).toMatch(/Berufsgenossenschaft/);
    expect(payload.email.body).toMatch(/Berufsgenossenschaft/);
    expect(payload.kunde.firma).toBe("Stadt Musterstadt");
    expect(payload.berater).toBe("Sven Wedler");
  });
});

describe("Unterlagen", () => {
  it("schreibt und liest die Lieferstellen-Excel und den Lastgang", async () => {
    const buffer = await createDeliveryWorkbook(DEMO_POINTS, { buyer: "Stadt Musterstadt", tender: "Strom" });
    const points = await parseDeliveryWorkbook(buffer);
    expect(points).toHaveLength(3);
    expect(points[0].annualKwh).toBe(185000);
    expect(points[2].name).toBe("Bauhof");
    const load = parseLoadProfileCsv("Datum;Uhrzeit;kWh\n01.01.2025;00:00;1,5\n01.01.2025;00:15;2,0\n");
    expect(load.rows).toBe(2);
    expect(load.sumKwh).toBe(3.5);
  });

  it("liest PDF und Word", async () => {
    const pdf = await buildSimplePdf(["Mustervertrag", "Aenderungen am Mustervertrag fuehren zum Ausschluss."]);
    expect(await extractPdfText(pdf)).toMatch(/Ausschluss/);
    const docx = await buildSimpleDocx(["Eigenerklärung §§ 123 und 124 GWB"]);
    expect(await extractDocxText(docx)).toMatch(/GWB/);
  });

  it("füllt das Preisblatt und markiert die fehlende Unterschrift", async () => {
    const template = await createPriceTemplate(DEMO_POINTS, "Strom");
    const filled = await fillPriceWorkbook(template, {
      bidderName: "Beispielpartner Elbe",
      registerId: "HRB 1",
      workPriceCtKwh: 14.2,
      basePriceEurMonth: 8.5,
      greenSharePct: 100,
      bindingText: "30 Tage",
      signatureDate: "",
    }, []);
    expect(filled.recognized).toBe(true);
    expect(filled.missing.map((item) => item.label)).toContain("Unterschrift am");
  });
});

describe("Freigabe", () => {
  it("sendet nichts ohne Freigabe und ruft den Adapter nicht auf", async () => {
    let called = false;
    await expect(submitPackage({
      status: "WARTET_AUF_FREIGABE",
      files: ["angebot.xlsx"],
      portal: { id: "demo", status: "ready", submitBid: async () => { called = true; return { submitted: true, message: "" }; } },
    })).rejects.toBeInstanceOf(ApprovalRequiredError);
    expect(called).toBe(false);
  });

  it("lässt einen Stub auch nach Freigabe nichts abgeben", async () => {
    const result = await submitPackage({ status: "FREIGEGEBEN", files: [], portal: { id: "vergabe-bayern", status: "stub" } });
    expect(result.submitted).toBe(false);
    expect(result.stub).toBe(true);
  });

  it("speichert Portal-Passwörter nur verschlüsselt", () => {
    process.env.CREDENTIALS_KEY = "test-key";
    const box = encryptSecret("geheim");
    expect(box.cipher).not.toContain("geheim");
    expect(decryptSecret(box)).toBe("geheim");
  });
});

describe("service.bund.de", () => {
  it("liest ein Suchergebnis", () => {
    const html = `<ul class="result-list"><li><a href="IMPORTE/Ausschreibungen/healyhudson/2026/11/d0bd775c.html;jsessionid=ABC?nn=1"><h3>AusschreibungErdgasliefervertrag 2027</h3><p><em>Vergabestelle</em> Verbandsgemeinde Daun</p><div><p><em>Angebotsfrist</em> 03.12.26</p></div></a></li></ul>`;
    const hits = parseBundSearch(html);
    expect(hits[0].title).toMatch(/Erdgas/);
    expect(hits[0].url).toBe("https://www.service.bund.de/IMPORTE/Ausschreibungen/healyhudson/2026/11/d0bd775c.html");
    expect(hits[0].deadline?.toISOString().slice(0, 10)).toBe("2026-12-03");
  });

  it("liest die Detailseite", () => {
    const html = `<title>SERVICE.BUND.DE - Aktuelle Ausschreibungen - Rahmenvertrag Gaslieferung</title><body>Vergabestelle: Heiligengrabe Kurzinfo Leistungen Ausschreibungsweite Nationale Ausschreibung Vergabeart Öffentliche Ausschreibung Angebotsfrist 03.12.2026 CPV-Code 09123000-7, 09120000-6</body>`;
    const detail = parseBundDetail(html, "https://www.service.bund.de/IMPORTE/Ausschreibungen/vmp-bb/2026/11/263011.html");
    expect(detail.title).toBe("Rahmenvertrag Gaslieferung");
    expect(detail.cpvs).toContain("09123000");
    expect(detail.deadline?.toISOString().slice(0, 10)).toBe("2026-12-03");
  });
});
