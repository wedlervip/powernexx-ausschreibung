export type NationalSource = {
  id: string;
  country: string;
  name: string;
  status: "bereit" | "stub";
  note: string;
};

export const NATIONAL_SOURCES: NationalSource[] = [
  {
    id: "bund",
    country: "DEU",
    name: "service.bund.de",
    status: "bereit",
    note: "Nationale deutsche Verfahren unterhalb und neben TED. Suche und Detailseiten werden gelesen.",
  },
  {
    id: "auftrag-at",
    country: "AUT",
    name: "auftrag.at / ANKÖ",
    status: "stub",
    note: "Nationale österreichische Verfahren, die nicht auf TED stehen. Noch kein Abruf.",
  },
  {
    id: "boamp",
    country: "FRA",
    name: "BOAMP",
    status: "stub",
    note: "Nationale französische Bekanntmachungen. EU-weite Verfahren kommen über TED.",
  },
  {
    id: "tenderned",
    country: "NLD",
    name: "TenderNed",
    status: "stub",
    note: "Nationale niederländische Verfahren. Noch kein Abruf.",
  },
  {
    id: "placsp",
    country: "ESP",
    name: "PLACE",
    status: "stub",
    note: "Nationale spanische Verfahren. Noch kein Abruf.",
  },
];
