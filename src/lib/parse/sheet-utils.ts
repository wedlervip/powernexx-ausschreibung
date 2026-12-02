import ExcelJS from "exceljs";

export function cellTextOf(value: ExcelJS.CellValue): string {
  if (value == null) return "";
  if (typeof value === "object" && "text" in value) return String(value.text ?? "").trim();
  if (typeof value === "object" && "result" in value) return cellTextOf(value.result as ExcelJS.CellValue);
  return String(value).trim();
}

export function sheetMatrix(ws: ExcelJS.Worksheet): string[][] {
  const rows: string[][] = [];
  ws.eachRow((row) => {
    const values = (row.values as ExcelJS.CellValue[]).slice(1).map(cellTextOf);
    rows.push(values);
  });
  return rows;
}

export async function workbookFrom(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  return wb;
}
