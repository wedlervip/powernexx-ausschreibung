import { extractFileLinks, isProbablyFileUrl, looksLikeLoginWall } from "@/lib/parse/documents";
import type { DownloadResult, PortalAdapter } from "@/lib/portals/types";

const MAX_BYTES = 20 * 1024 * 1024;

async function fetchBuffer(url: string): Promise<{ status: number; mime: string; bytes: Buffer; finalUrl: string } | null> {
  const response = await fetch(url, {
    redirect: "follow",
    headers: { "User-Agent": "PowerNexxAusschreibung/0.1", Accept: "*/*" },
  });
  if (!response.ok) return { status: response.status, mime: "", bytes: Buffer.alloc(0), finalUrl: response.url };
  const mime = response.headers.get("content-type") ?? "";
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_BYTES) return null;
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_BYTES) return null;
  return { status: response.status, mime, bytes, finalUrl: response.url || url };
}

function filenameFrom(url: string, mime: string): string {
  try {
    const last = new URL(url).pathname.split("/").pop() || "unterlage";
    if (/\.[a-z0-9]{2,5}$/i.test(last)) return decodeURIComponent(last).slice(0, 120);
  } catch {
    /* ignore */
  }
  if (mime.includes("pdf")) return "unterlage.pdf";
  if (mime.includes("spreadsheet") || mime.includes("excel")) return "unterlage.xlsx";
  if (mime.includes("html")) return "portal.html";
  return "unterlage.bin";
}

function kindOf(name: string, mime: string): string {
  const n = name.toLowerCase();
  if (n.includes("preis")) return "preisblatt";
  if (n.includes("last")) return "lastgang";
  if (n.includes("liefer") || n.includes("zähl") || n.includes("zaehl")) return "lieferstellen";
  if (n.endsWith(".pdf") || mime.includes("pdf")) return "pdf";
  if (n.endsWith(".xlsx") || n.endsWith(".xls")) return "excel";
  if (mime.includes("html")) return "portal-html";
  return "sonstiges";
}

export const directFileAdapter: PortalAdapter = {
  id: "direkt",
  name: "Öffentliche Datei-Links",
  hosts: [],
  requiresLogin: false,
  status: "ready",
  documentation:
    "Lädt frei erreichbare PDF-, Excel-, Word-, CSV-, ZIP- und XML-Dateien. HTML-Seiten werden gespeichert und eine Ebene weiter nach Dateilinks durchsucht. Login-Wände werden erkannt und nicht umgangen.",
  async downloadPublic(url: string): Promise<DownloadResult> {
    const first = await fetchBuffer(url);
    if (!first || first.status >= 400) {
      return { files: [], needsLogin: first?.status === 401 || first?.status === 403, note: `Abruf fehlgeschlagen (${first?.status ?? "Netzwerk"}).` };
    }
    const files: DownloadResult["files"] = [];
    const mime = first.mime;
    const name = filenameFrom(first.finalUrl, mime);
    const html = mime.includes("html") || name.endsWith(".html");
    if (html) {
      const text = first.bytes.toString("utf8");
      if (looksLikeLoginWall(text)) {
        return { files: [], needsLogin: true, note: "Die Seite verlangt ein Passwort. Der Bieter-Zugang wird dafür nicht automatisch eingesetzt, solange der Portal-Adapter ein Stub ist." };
      }
      files.push({ filename: name, mime: mime || "text/html", bytes: first.bytes, sourceUrl: first.finalUrl, kind: "portal-html" });
      const links = extractFileLinks(text, first.finalUrl).slice(0, 6);
      for (const link of links) {
        const file = await fetchBuffer(link);
        if (!file || file.status >= 400 || !file.bytes.length) continue;
        const fileName = filenameFrom(file.finalUrl, file.mime);
        if (!isProbablyFileUrl(file.finalUrl) && !/pdf|excel|spreadsheet|word|zip/.test(file.mime)) continue;
        files.push({ filename: fileName, mime: file.mime, bytes: file.bytes, sourceUrl: file.finalUrl, kind: kindOf(fileName, file.mime) });
      }
      return { files, needsLogin: false, note: files.length > 1 ? `${files.length - 1} Datei(en) von der öffentlichen Seite geladen.` : "Öffentliche HTML-Seite gespeichert, keine direkte Datei gefunden." };
    }
    files.push({ filename: name, mime: mime || "application/octet-stream", bytes: first.bytes, sourceUrl: first.finalUrl, kind: kindOf(name, mime) });
    return { files, needsLogin: false, note: "Datei ohne Login geladen." };
  },
};
