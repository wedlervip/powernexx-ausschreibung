import { describe, expect, it } from "vitest";
import { buildCatalogMail, catalogEml, emptyAnswers, interpretAnswers } from "@/lib/feg/catalog";
import { FEG_WORKSPACE_URL, FEG_WORKSPACE_USERNAME, fegTarget, isBindingFegAction, redactSecrets } from "@/lib/feg/safety";

const tender = {
  title: "Stromlieferung Stadt Musterstadt",
  buyer: "Stadt Musterstadt",
  buyerCountry: "DEU",
  energy: "STROM",
  deadline: new Date("2027-01-20T12:00:00Z"),
  deadlineTime: "10:00",
  volumeGwh: 2.7,
  noticeUrl: "https://ted.europa.eu/de/notice/-/detail/demo",
  requirements: [{ category: "ACCIDENT_INSURANCE_CLEARANCE", title: "Unbedenklichkeit Berufsgenossenschaft", snippet: "Bescheinigung der Berufsgenossenschaft." }],
};

describe("Fragenkatalog", () => {
  it("adressiert Roman und versendet nichts", () => {
    const mail = buildCatalogMail(tender);
    expect(mail.body).toContain("Roman Velovov");
    expect(mail.body).toContain("nicht automatisch versendet");
    expect(mail.body).toContain("Welcher Lieferant bietet?");
    expect(mail.body).toContain("Provision");
    const eml = catalogEml(tender);
    expect(eml).toContain("rv@feg-energy.de");
    expect(eml).toContain("X-PowerNexx-Auto-Send: no");
  });

  it("schreibt Antworten in Nachweis, Preis und Provision", () => {
    const answers = emptyAnswers(tender.requirements);
    answers.supplierName = "Beispielpartner Elbe";
    answers.workPriceCtKwh = "14,2";
    answers.basePriceEurMonth = "8,50";
    answers.bindingText = "30 Tage";
    answers.commission = "1,5 Prozent";
    answers.modelContractAccepted = "NEIN";
    answers.modelContractNote = "Zahlungsziel geändert";
    answers.evidence[0].available = "JA";
    answers.evidence[0].where = "Bibliothek";
    answers.evidence[0].how = "PDF anhängen";
    answers.evidence[0].what = "Berufsgenossenschaft";
    const effect = interpretAnswers(answers);
    expect(effect.workPrice).toBe(14.2);
    expect(effect.basePrice).toBe(8.5);
    expect(effect.evidence[0].status).toBe("ERFUELLT");
    expect(effect.evidence[0].note).toContain("Bibliothek");
    expect(effect.contractDeviation).toMatch(/Zahlungsziel/);
    expect(effect.commissionNote).toBe("1,5 Prozent");
  });
});

describe("FEG-Zugang", () => {
  it("kennt die Workspace-Adresse und sperrt das Absenden", () => {
    expect(FEG_WORKSPACE_URL).toBe("https://feg.tools/");
    expect(FEG_WORKSPACE_USERNAME).toBe("info@powernexx.de");
    expect(isBindingFegAction("Verbindlich absenden")).toBe(true);
    expect(isBindingFegAction("Anfrage absenden")).toBe(true);
    expect(isBindingFegAction("Als Entwurf speichern")).toBe(false);
    expect(isBindingFegAction("Weiter")).toBe(false);
  });

  it("geht ohne Passwort nicht auf die echte Seite und loggt das Secret nicht", () => {
    const previous = process.env.FEG_PASSWORD;
    delete process.env.FEG_PASSWORD;
    expect(fegTarget().mode).toBe("mock");
    expect(fegTarget().baseUrl).toBe("https://feg.tools/");
    process.env.FEG_PASSWORD = "sehr-geheim-beispiel";
    expect(fegTarget().mode).toBe("live");
    expect(redactSecrets("Login mit sehr-geheim-beispiel fehlgeschlagen")).toBe("Login mit *** fehlgeschlagen");
    expect(redactSecrets("Login mit sehr-geheim-beispiel fehlgeschlagen")).not.toContain("sehr-geheim-beispiel");
    if (previous) process.env.FEG_PASSWORD = previous;
    else delete process.env.FEG_PASSWORD;
  });
});
