import ExcelJS from "exceljs";
import type { PointDraft } from "@/lib/parse/documents";
import { CATEGORIES } from "@/lib/eligibility/catalog";
import { cellTextOf, sheetMatrix, workbookFrom } from "@/lib/parse/sheet-utils";

export type PriceFill = {
  bidderName: string;
  registerId: string;
  workPriceCtKwh: number | null;
  basePriceEurMonth: number | null;
  greenSharePct: number | null;
  bindingText: string;
  signatureDate: string;
};

export type MissingField = { field: string; label: string };

export type FillResult = {
  buffer: Buffer;
  missing: MissingField[];
  recognized: boolean;
  priceColumns: string[];
};

const MASTER: { field: keyof PriceFill; label: string; required: boolean }[] = [
  { field: "bidderName", label: "Bieter", required: true },
  { field: "registerId", label: "Handelsregister", required: true },
  { field: "bindingText", label: "Bindefrist", required: true },
  { field: "signatureDate", label: "Unterschrift am", required: true },
];

export async function createPriceTemplate(points: PointDraft[], title: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Preisblatt");
  ws.addRow(["Preisblatt", title]);
  ws.addRow([]);
  for (const row of MASTER) ws.addRow([row.label, ""]);
  ws.addRow([]);
  const header = ws.addRow(["Lieferstelle", "Energieart", "Jahresmenge kWh", "Arbeitspreis ct/kWh", "Grundpreis EUR/Monat", "Grünstrom %", "Prüfung"]);
  header.font = { bold: true };
  for (const point of points) {
    ws.addRow([point.name, point.energy === "GAS" ? "Gas" : "Strom", point.annualKwh ?? "", "", "", "", ""]);
  }
  ws.columns.forEach((col) => {
    col.width = 24;
  });
  const decl = wb.addWorksheet("Eigenerklärungen");
  decl.addRow(["Nachweis", "Status", "Hinweis"]);
  decl.getRow(1).font = { bold: true };
  for (const category of CATEGORIES) decl.addRow([category.label, "", ""]);
  decl.getColumn(1).width = 48;
  decl.getColumn(2).width = 18;
  decl.getColumn(3).width = 56;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function fillPriceWorkbook(
  buffer: Buffer,
  fill: PriceFill,
  declarations: { label: string; status: string; note: string }[],
): Promise<FillResult> {
  const wb = await workbookFrom(buffer);
  const ws = wb.worksheets.find((sheet) => /preis/i.test(sheet.name)) ?? wb.worksheets[0];
  const matrix = sheetMatrix(ws);
  const headerRow = matrix.findIndex((row) => row.some((cell) => /arbeitspreis/i.test(cell)));
  const recognized = headerRow >= 0;
  const priceColumns = recognized ? matrix[headerRow].filter((cell) => /arbeitspreis|grundpreis|grünstrom|gruenstrom/i.test(cell)) : [];
  const missing: MissingField[] = [];

  ws.eachRow((row) => {
    const label = cellTextOf(row.getCell(1).value);
    const master = MASTER.find((item) => label.toLowerCase().startsWith(item.label.toLowerCase()));
    if (!master) return;
    const value = fill[master.field];
    if (value == null || value === "") {
      if (master.required) {
        markMissing(row.getCell(2), master.label);
        missing.push({ field: master.field, label: master.label });
      }
      return;
    }
    row.getCell(2).value = value as string | number;
  });

  if (recognized) {
    const headers = matrix[headerRow];
    const col = (pattern: RegExp) => headers.findIndex((cell) => pattern.test(cell)) + 1;
    const workCol = col(/arbeitspreis/i);
    const baseCol = col(/grundpreis/i);
    const greenCol = col(/grünstrom|gruenstrom/i);
    const checkCol = col(/prüfung|pruefung/i);
    for (let offset = headerRow + 2; offset <= ws.rowCount; offset += 1) {
      const row = ws.getRow(offset);
      if (!cellTextOf(row.getCell(1).value)) continue;
      writeOrMissing(row, workCol, fill.workPriceCtKwh, "Arbeitspreis ct/kWh", missing);
      writeOrMissing(row, baseCol, fill.basePriceEurMonth, "Grundpreis EUR/Monat", missing);
      writeOrMissing(row, greenCol, fill.greenSharePct, "Grünstrom %", missing);
      if (checkCol > 0) {
        const rowMissing = missing.some((item) => item.field.endsWith(`#${offset}`));
        row.getCell(checkCol).value = rowMissing ? "FEHLT" : "gesetzt";
      }
    }
  } else {
    missing.push({ field: "sheet", label: "Preisblatt-Struktur nicht erkannt" });
  }

  const decl = wb.worksheets.find((sheet) => /eigenerkl/i.test(sheet.name));
  if (decl) {
    decl.eachRow((row, index) => {
      if (index === 1) return;
      const label = cellTextOf(row.getCell(1).value);
      const hit = declarations.find((item) => item.label.toLowerCase() === label.toLowerCase());
      if (!hit) return;
      row.getCell(2).value = hit.status;
      row.getCell(3).value = hit.note;
      if (hit.status !== "erfüllt") markMissing(row.getCell(2), hit.label);
    });
  }

  const out = Buffer.from(await wb.xlsx.writeBuffer());
  const unique = new Map<string, MissingField>();
  for (const item of missing) unique.set(item.label, { field: item.field.replace(/#\d+$/, ""), label: item.label });
  return { buffer: out, missing: [...unique.values()], recognized, priceColumns };
}

function writeOrMissing(row: ExcelJS.Row, col: number, value: number | null, label: string, missing: MissingField[]) {
  if (col <= 0) return;
  if (value == null) {
    markMissing(row.getCell(col), label);
    missing.push({ field: `${label}#${row.number}`, label });
    return;
  }
  row.getCell(col).value = value;
}

function markMissing(cell: ExcelJS.Cell, _label: string) {
  cell.value = "FEHLT";
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6C9C4" } };
  cell.font = { color: { argb: "FF8A2B2B" }, bold: true };
}
