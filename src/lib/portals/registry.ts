import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { directFileAdapter } from "@/lib/portals/direct";
import type { PortalAdapter } from "@/lib/portals/types";

function stub(id: string, name: string, hosts: string[], documentation: string): PortalAdapter {
  return { id, name, hosts, requiresLogin: true, status: "stub", documentation };
}

export const demoPortal: PortalAdapter = {
  id: "demo",
  name: "Lokales Demo-Portal",
  hosts: [],
  requiresLogin: false,
  status: "ready",
  documentation: "Schreibt das freigegebene Angebotspaket in den lokalen Speicher. Es gibt kein echtes Vergabeportal und keine rechtsverbindliche Abgabe nach außen.",
  async submitBid({ files, targetDir }) {
    await mkdir(targetDir, { recursive: true });
    for (const file of files) {
      await writeFile(path.join(targetDir, file.filename), file.bytes);
    }
    const receiptPath = path.join(targetDir, "empfang.json");
    await writeFile(
      receiptPath,
      JSON.stringify({ submittedAt: new Date().toISOString(), files: files.map((f) => f.filename), note: "Lokale Demo-Abgabe nach Freigabe." }, null, 2),
    );
    return { submitted: true, message: "Lokal als freigegebene Demo-Abgabe abgelegt. An ein echtes Vergabeportal wurde nichts gesendet.", receiptPath };
  },
};

const STUBS: PortalAdapter[] = [
  stub(
    "vergabe-bayern",
    "vergabe.bayern.de",
    ["vergabe.bayern.de", "my.vergabe.bayern.de"],
    "Stub. Öffentliche Bekanntmachungen kann der direkte Adapter lesen. Vergabeunterlagen und die Abgabe laufen über das Bieterkonto. Ein fertiger Adapter müsste: Login mit dem verschlüsselten Zugang, ZIP der Unterlagen, Upload der Angebotsdateien, und erst nach Freigabe den Button zur verbindlichen Abgabe. Bekannte Hürde: Sitzungscookies und fallweise TAN.",
  ),
  stub(
    "dtvp",
    "DTVP / Deutsches Vergabeportal",
    ["dtvp.de", "deutsche-evergabe.de"],
    "Stub. DTVP verlangt ein Bieterkonto. Der Adapter soll Unterlagen aus dem Projektraum laden und Angebote als Dateipaket hochladen. Die finale Abgabe bleibt hinter der Freigabe-Stufe.",
  ),
  stub(
    "evergabe-online",
    "evergabe-online.de",
    ["evergabe-online.de"],
    "Stub. Login des Lieferanten, Download der Vergabeunterlagen, Upload in die Angebotsmaske. Formulare sind oft eine Mischung aus Excel und Portalformular. Absenden nur nach Freigabe.",
  ),
  stub(
    "enportal",
    "enPORTAL",
    ["enportal.de"],
    "Stub. enPORTAL-Projekträume sind login-pflichtig. Adapter-Schnittstelle: Dokumentenliste, Angebotsupload, keine Abgabe ohne Freigabe.",
  ),
  stub(
    "subreport",
    "Subreport ELViS",
    ["subreport.de", "subreport-elvis.de"],
    "Stub. Subreport ELViS nutzt ein Bieterkonto und oft signierte Angebote. Der Stub lädt nichts hoch. Eine Umsetzung muss die Portal-API oder die Bieteroberfläche und die Signaturanforderung abbilden.",
  ),
  stub(
    "meinauftrag",
    "meinauftrag.rib.de",
    ["meinauftrag.rib.de"],
    "Stub für Login und Abgabe. Die öffentliche Detailseite kann der direkte Adapter speichern. Die eigentlichen Vergabeunterlagen und die Angebotsabgabe brauchen das Bieterkonto.",
  ),
  stub(
    "evergabe",
    "evergabe.de",
    ["evergabe.de"],
    "Stub. Gleicher Ablauf wie die anderen Bieterportale: öffentlicher Hinweis, Unterlagen nach Login, Upload, Abgabe nur nach Freigabe.",
  ),
  stub(
    "bi-medien",
    "BI Medien / Vergabemarktplatz",
    ["bi-medien.de", "bi-medien-prod"],
    "Stub. Viele kommunale Verfahren verlinken auf BI-Medien-Vergabemarktplätze. Öffentliche HTML-Seiten kann der direkte Adapter lesen, die Abgabe nicht.",
  ),
];

export const PORTALS: PortalAdapter[] = [directFileAdapter, demoPortal, ...STUBS];

export function resolvePortal(url: string): PortalAdapter {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const named = STUBS.find((portal) => portal.hosts.some((item) => host === item || host.endsWith(`.${item}`) || host.includes(item)));
    if (named) return named;
  } catch {
    /* ignore */
  }
  return directFileAdapter;
}

export function getPortal(id: string): PortalAdapter | undefined {
  return PORTALS.find((portal) => portal.id === id);
}

export function portalPublicView() {
  return PORTALS.map((portal) => ({
    id: portal.id,
    name: portal.name,
    hosts: portal.hosts,
    requiresLogin: portal.requiresLogin,
    status: portal.status,
    documentation: portal.documentation,
  }));
}
