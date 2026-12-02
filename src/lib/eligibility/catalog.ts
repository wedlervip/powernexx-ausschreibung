export type CategoryMeta = {
  id: string;
  label: string;
  hint: string;
  defaultMaxAgeDays?: number;
};

export const CATEGORIES: CategoryMeta[] = [
  { id: "MIN_VOLUME", label: "Mindest-Jahresabgabe", hint: "Mindestmenge, die der Bieter in der Vergangenheit geliefert haben muss." },
  { id: "MIN_TURNOVER", label: "Mindestumsatz", hint: "Wirtschaftliche Leistungsfähigkeit, meist Umsatz der letzten Geschäftsjahre." },
  { id: "REFERENCES", label: "Referenzen", hint: "Vergleichbare Lieferungen an öffentliche oder gewerbliche Abnehmer." },
  { id: "COMMERCIAL_REGISTER", label: "Handelsregisterauszug", hint: "Aktueller Auszug, oft nicht älter als sechs Monate." },
  { id: "CENTRAL_TRADE_REGISTER", label: "Gewerbezentralregisterauszug", hint: "In der Regel höchstens drei Monate alt.", defaultMaxAgeDays: 90 },
  { id: "LIABILITY_INSURANCE", label: "Betriebshaftpflicht", hint: "Berufs- oder Betriebshaftpflicht mit geforderter Deckungssumme." },
  { id: "CREDIT_REPORT", label: "Bonitätsauskunft", hint: "Zum Beispiel Creditreform oder eine gleichwertige Auskunft." },
  { id: "TAX_CLEARANCE", label: "Unbedenklichkeit Finanzamt", hint: "Bescheinigung in Steuersachen." },
  { id: "HEALTH_INSURANCE_CLEARANCE", label: "Unbedenklichkeit Krankenkasse", hint: "Beitragsrückstand bei der Krankenversicherung." },
  { id: "ACCIDENT_INSURANCE_CLEARANCE", label: "Unbedenklichkeit Berufsgenossenschaft", hint: "Unbedenklichkeitsbescheinigung der Unfallversicherung." },
  { id: "SELF_DECLARATION_GWB", label: "Eigenerklärung §§ 123/124 GWB", hint: "Ausschlussgründe nach dem Gesetz gegen Wettbewerbsbeschränkungen." },
  { id: "RUS_SANCTIONS", label: "RUS-Sanktionen", hint: "Erklärung zu den Russland-Sanktionen, insbesondere Verordnung (EU) Nr. 833/2014." },
  { id: "TARIFF_COMPLIANCE", label: "Tariftreue und Mindestlohn", hint: "Erklärung zur Tariftreue, zum Mindestlohn oder zum Arbeitnehmer-Entsendegesetz." },
  { id: "GREEN_ORIGIN", label: "Grünstrom-Herkunftsnachweise", hint: "Anteil erneuerbarer Energie und Herkunftsnachweise." },
  { id: "MODEL_CONTRACT", label: "Mustervertrag akzeptieren", hint: "Änderungen am Mustervertrag führen meist zum Ausschluss." },
  { id: "EEE", label: "Einheitliche Europäische Eigenerklärung", hint: "EEE als vorläufiger Nachweis der Eignung." },
  { id: "DATA_PROTECTION", label: "Datenschutz / AVV", hint: "Auftragsverarbeitung und Datenschutzkonzept." },
];

export function categoryLabel(id: string): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? id;
}

export const STATUS_LABEL: Record<string, string> = {
  ERFUELLT: "erfüllt",
  FEHLT: "fehlt",
  ABGELAUFEN: "abgelaufen",
  NICHT_ERFUELLBAR: "nicht erfüllbar",
  UNBEKANNT: "unklar",
};
