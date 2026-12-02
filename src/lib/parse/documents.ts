import ExcelJS from "exceljs";
import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { parseGermanNumber } from "@/lib/format";

export type PointDraft = {
  energy: "STROM" | "GAS";
  name: string;
  street: string;
  postcode: string;
  city: string;
  malo: string;
  meterNumber: string;
  annualKwh: number | null;
  voltageLevel: string;
  loadProfile: string;
  gridOperator: string;
  currentSupplier: string;
};

export type LoadProfile = {
  rows: number;
  intervalMinutes: number | null;
  sumKwh: number;
  coverageDays: number | null;
  note: string;
};

const HEADER_ALIASES: Record<string, keyof PointDraft | "ignore"> = {
  bezeichnung: "name",
  lieferstelle: "name",
  name: "name",
  strasse: "street",
  straße: "street",
  strasze: "street",
  plz: "postcode",
  postleitzahl: "postcode",
  ort: "city",
  stadt: "city",
  energie: "energy",
  energieart: "energy",
  medium: "energy",
  zahlernummer: "meterNumber",
  zaehlernummer: "meterNumber",
  zaehler: "meterNumber",
  zählernummer: "meterNumber",
  zähler: "meterNumber",
  malo: "malo",
  "malo id": "malo",
  marktlokation: "malo",
  jahresverbrauch: "annualKwh",
  jahresmenge: "annualKwh",
  verbrauch: "annualKwh",
  "jahresverbrauch kwh": "annualKwh",
  kwh: "annualKwh",
  spannung: "voltageLevel",
  spannungsebene: "voltageLevel",
  druckstufe: "voltageLevel",
  lastprofil: "loadProfile",
  profil: "loadProfile",
  netzbetreiber: "gridOperator",
  versorger: "currentSupplier",
  "bisheriger versorger": "currentSupplier",
};

function normHeader(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function cellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "object" && value && "text" in value) return String((value as { text: unknown }).text ?? "");
  if (typeof value === "object" && value && "result" in value) return cellText((value as { result: unknown }).result);
  return String(value).trim();
}

export async function workbookFrom(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  return wb;
}

export function sheetMatrix(ws: ExcelJS.Worksheet): string[][] {
  const rows: string[][] = [];
  ws.eachRow((row) => {
    const values = (row.values as unknown[]).slice(1).map(cellText);
    rows.push(values);
  });
  return rows;
}

export function parseDeliveryMatrix(rows: string[][]): PointDraft[] {
  const headerIndex = rows.findIndex((row) => row.some((cell) => HEADER_ALIASES[normHeader(cell)] && HEADER_ALIASES[normHeader(cell)] !== "ignore"));
  if (headerIndex < 0) return [];
  const header = rows[headerIndex].map((cell) => HEADER_ALIASES[normHeader(cell)] ?? null);
  const points: PointDraft[] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    if (row.every((cell) => !cell)) continue;
    const point: PointDraft = {
      energy: "STROM",
      name: "",
      street: "",
      postcode: "",
      city: "",
      malo: "",
      meterNumber: "",
      annualKwh: null,
      voltageLevel: "",
      loadProfile: "",
      gridOperator: "",
      currentSupplier: "",
    };
    header.forEach((key, index) => {
      if (!key || key === "ignore") return;
      const raw = row[index] ?? "";
      if (key === "annualKwh") point.annualKwh = parseGermanNumber(raw);
      else if (key === "energy") point.energy = /gas/i.test(raw) ? "GAS" : "STROM";
      else point[key] = raw;
    });
    if (!point.name && !point.meterNumber && point.annualKwh == null) continue;
    if (!point.name) point.name = point.meterNumber || "Lieferstelle";
    points.push(point);
  }
  return points;
}

export async function parseDeliveryWorkbook(buffer: Buffer): Promise<PointDraft[]> {
  const wb = await workbookFrom(buffer);
  const points: PointDraft[] = [];
  for (const ws of wb.worksheets) {
    points.push(...parseDeliveryMatrix(sheetMatrix(ws)));
  }
  return points;
}

export async function createDeliveryWorkbook(points: PointDraft[], meta: { buyer: string; tender: string }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "PowerNexx";
  const ws = wb.addWorksheet("Lieferstellen");
  ws.addRow(["Auftraggeber", meta.buyer]);
  ws.addRow(["Ausschreibung", meta.tender]);
  ws.addRow([]);
  const header = ws.addRow([
    "Bezeichnung",
    "Straße",
    "PLZ",
    "Ort",
    "Energieart",
    "Zählernummer",
    "MaLo",
    "Jahresverbrauch kWh",
    "Spannungsebene",
    "Lastprofil",
    "Netzbetreiber",
    "Bisheriger Versorger",
  ]);
  header.font = { bold: true };
  for (const point of points) {
    ws.addRow([
      point.name,
      point.street,
      point.postcode,
      point.city,
      point.energy === "GAS" ? "Gas" : "Strom",
      point.meterNumber,
      point.malo,
      point.annualKwh,
      point.voltageLevel,
      point.loadProfile,
      point.gridOperator,
      point.currentSupplier,
    ]);
  }
  ws.columns.forEach((col) => {
    col.width = 22;
  });
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

export function parseLoadProfileCsv(text: string): LoadProfile {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return { rows: 0, intervalMinutes: null, sumKwh: 0, coverageDays: null, note: "Keine Lastgangzeilen." };
  const delimiter = lines[0].includes(";") ? ";" : ",";
  const header = lines[0].split(delimiter).map((c) => c.toLowerCase());
  const valueIndex = header.findIndex((h) => /kwh|wert|last|menge/.test(h));
  const idx = valueIndex >= 0 ? valueIndex : header.length - 1;
  let sum = 0;
  let rows = 0;
  for (const line of lines.slice(1)) {
    const cells = line.split(delimiter);
    const n = parseGermanNumber(cells[idx] ?? "");
    if (n == null) continue;
    sum += n;
    rows += 1;
  }
  const interval = /00:15|viertel/i.test(text) ? 15 : /00:60|stunde/i.test(header.join(" ")) ? 60 : rows > 80 ? 15 : null;
  const coverageDays = interval ? Math.round((rows * interval) / 60 / 24 * 10) / 10 : null;
  const note = coverageDays != null && coverageDays < 300
    ? `Nur etwa ${coverageDays} Tag(e) Lastgang. Die Summe ist kein Jahreswert.`
    : "Lastgang gelesen.";
  return { rows, intervalMinutes: interval, sumKwh: Math.round(sum * 1000) / 1000, coverageDays, note };
}

export async function extractPdfText(buffer: Buffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    disableWorker: true,
    isEvalSupported: false,
    useSystemFonts: true,
  } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  const pages: string[] = [];
  for (let index = 1; index <= doc.numPages; index += 1) {
    const page = await doc.getPage(index);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" "));
  }
  return pages.join("\n");
}

export async function extractDocxText(buffer: Buffer): Promise<string> {
  const loaded = await import("mammoth");
  const mammoth = (loaded as { default?: { extractRawText: (o: { buffer: Buffer }) => Promise<{ value: string }> } }).default ?? loaded;
  const result = await mammoth.extractRawText({ buffer });
  return result.value || "";
}

export async function buildSimplePdf(lines: string[]): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  let y = 800;
  for (const line of lines) {
    const safe = line.replace(/[^\x09\x0a\x0d\x20-\xff]/g, "");
    page.drawText(safe.slice(0, 110), { x: 48, y, size: 11, font, color: rgb(0.1, 0.12, 0.16) });
    y -= 18;
    if (y < 60) break;
  }
  return Buffer.from(await pdf.save());
}

export async function buildSimpleDocx(paragraphs: string[]): Promise<Buffer> {
  const zip = new JSZip();
  const body = paragraphs
    .map((p) => `<w:p><w:r><w:t xml:space="preserve">${escapeXml(p)}</w:t></w:r></w:p>`)
    .join("");
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`);
  zip.folder("_rels")!.file(".rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`);
  zip.folder("word")!.file("document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`);
  return zip.generateAsync({ type: "nodebuffer" });
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function isProbablyFileUrl(url: string): boolean {
  return /\.(pdf|xlsx?|xlsm|csv|docx?|zip|xml)(\?|$)/i.test(url);
}

export function extractFileLinks(html: string, baseUrl: string): string[] {
  const hrefs = [...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  const out: string[] = [];
  for (const href of hrefs) {
    if (/^javascript:/i.test(href) || href.startsWith("#")) continue;
    let abs: string;
    try {
      abs = new URL(href.replace(/&amp;/g, "&"), baseUrl).toString();
    } catch {
      continue;
    }
    if (isProbablyFileUrl(abs) && !out.includes(abs)) out.push(abs);
  }
  return out.slice(0, 12);
}

export function looksLikeLoginWall(html: string): boolean {
  const password = /type=["']password["']/i.test(html);
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return password && text.length < 800;
}
