import type { PointDraft } from "@/lib/parse/documents";

export const DEMO_NOTICE = `Die Stadt Musterstadt schreibt die Lieferung von Strom für ihre Liegenschaften aus.
Das Gesamtliefervolumen beträgt ca. 2,7 GWh pro Jahr an 3 Abnahmestellen.
Lieferzeitraum 01.01.2027 bis 31.12.2028.
Angebotsfrist 20.01.2027, 10:00 Uhr.
Fragen der Bieter bis 08.01.2027.
Bindefrist 30 Tage.

Mindestjahresabgabe von 0,5 GWh in einem der letzten drei Jahre.
Mindestjahresumsatz 500.000 Euro.
Es sind zwei Referenzen über vergleichbare Stromlieferungen an öffentliche Auftraggeber vorzulegen.
Handelsregisterauszug, nicht älter als sechs Monate.
Gewerbezentralregisterauszug, nicht älter als drei Monate.
Nachweis einer Betriebshaftpflichtversicherung mit mindestens 2 Mio. Euro Deckung.
Bonitätsauskunft, zum Beispiel Creditreform.
Unbedenklichkeitsbescheinigung des Finanzamts.
Unbedenklichkeitsbescheinigung der Krankenkasse.
Unbedenklichkeitsbescheinigung der Berufsgenossenschaft.
Eigenerklärung zu den Ausschlussgründen nach §§ 123 und 124 GWB.
Eigenerklärung zu den Russland-Sanktionen (Verordnung (EU) Nr. 833/2014).
Erklärung zur Tariftreue und zum Mindestlohn.
Der Strom ist zu 100 Prozent Grünstrom mit Herkunftsnachweisen zu liefern.
Der Mustervertrag ist unverändert zu akzeptieren.
Änderungen am Mustervertrag führen zum Ausschluss.
Einheitliche Europäische Eigenerklärung (EEE) ist beizufügen.
Vertrag zur Auftragsverarbeitung (AVV) und ein Datenschutzkonzept sind einzureichen.`;

export const DEMO_POINTS: PointDraft[] = [
  {
    energy: "STROM",
    name: "Rathaus",
    street: "Marktplatz 1",
    postcode: "97688",
    city: "Bad Kissingen",
    malo: "DE0001111111111111111111111111111",
    meterNumber: "ST-1001",
    annualKwh: 185000,
    voltageLevel: "NS",
    loadProfile: "G0",
    gridOperator: "Bayernwerk",
    currentSupplier: "Altversorger",
  },
  {
    energy: "STROM",
    name: "Schule",
    street: "Schulstraße 4",
    postcode: "97688",
    city: "Bad Kissingen",
    malo: "DE0002222222222222222222222222222",
    meterNumber: "ST-1002",
    annualKwh: 420000,
    voltageLevel: "NS",
    loadProfile: "G1",
    gridOperator: "Bayernwerk",
    currentSupplier: "Altversorger",
  },
  {
    energy: "STROM",
    name: "Bauhof",
    street: "Industriestraße 9",
    postcode: "97688",
    city: "Bad Kissingen",
    malo: "DE0003333333333333333333333333333",
    meterNumber: "ST-1003",
    annualKwh: 2100000,
    voltageLevel: "MS",
    loadProfile: "G2",
    gridOperator: "Bayernwerk",
    currentSupplier: "Altversorger",
  },
];

export function demoLoadCsv(): string {
  const lines = ["Datum;Uhrzeit;kWh"];
  for (let i = 0; i < 96; i += 1) {
    const hour = Math.floor(i / 4);
    const minute = (i % 4) * 15;
    const kwh = (8 + Math.sin(i / 8) * 3).toFixed(1).replace(".", ",");
    lines.push(`01.01.2025;${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")};${kwh}`);
  }
  return lines.join("\n");
}
