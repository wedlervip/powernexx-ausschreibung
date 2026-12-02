import path from "node:path";
import type { InquiryPayload } from "@/lib/feg/payload";

export type DraftResult = {
  ok: boolean;
  note: string;
  screenshotPath: string;
  submitted: false;
};

export async function fillFegDraft(payload: InquiryPayload, screenshotPath: string): Promise<DraftResult> {
  const target = process.env.FEG_BASE_URL?.trim();
  const local = path.join(process.cwd(), "public", "mock-feg.html");
  const url = target || `file://${local}`;
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    const real = Boolean(target);
    if (real && process.env.FEG_USERNAME && process.env.FEG_PASSWORD) {
      const password = page.getByLabel(/Passwort/i);
      if (await password.count()) {
        await page.getByLabel(/E-Mail|Benutzer|Nutzer/i).first().fill(process.env.FEG_USERNAME);
        await password.first().fill(process.env.FEG_PASSWORD);
        const login = page.getByRole("button", { name: /Anmelden|Login|Einloggen/i });
        if (await login.count()) await login.first().click();
      }
    }
    await fill(page, "firma", payload.kunde.firma);
    await fill(page, "ansprechpartner", payload.kunde.ansprechpartner);
    await fill(page, "telefon", payload.kunde.telefon);
    await fill(page, "email", payload.kunde.email);
    await fill(page, "branche", payload.kunde.branche);
    await fill(page, "rechtsform", payload.kunde.rechtsform);
    await fill(page, "plz", payload.kunde.plz);
    await fill(page, "ort", payload.kunde.ort);
    const box = page.locator("[data-field=hausverwaltung]");
    if (await box.count()) await box.setChecked(payload.kunde.hausverwaltung);
    const next = page.locator("[data-action=next]");
    if (await next.count()) await next.first().click();
    const table = page.locator("[data-field=lieferstellen]");
    if (await table.count()) {
      await table.evaluate((el, points) => {
        el.textContent = (points as { name: string; energy: string; annualKwh: number | null; city: string }[])
          .map((p) => `${p.name} · ${p.energy} · ${p.city} · ${p.annualKwh ?? "?"} kWh`)
          .join("\n");
      }, payload.lieferstellen);
    }
    if (await next.count()) await next.first().click();
    const w = payload.angebotswuensche;
    await fill(page, "lieferbeginn", w.lieferbeginn);
    await fill(page, "lieferende", w.lieferende);
    await fill(page, "laufzeit", w.laufzeitMonate == null ? "" : String(w.laufzeitMonate));
    await fill(page, "gruenstrom", String(w.gruenstromPct));
    await fill(page, "bindefrist", w.bindefrist);
    await fill(page, "preisart", w.preisart);
    await fill(page, "bemerkung", w.bemerkung);
    if (await next.count()) await next.first().click();
    const save = page.locator("[data-action=save-draft]");
    if (await save.count()) await save.click();
    const submitted = await page.locator("[data-submitted]").getAttribute("data-submitted");
    if (submitted === "true") {
      throw new Error("Der Entwurf hat die verbindliche Abgabe ausgelöst. Das darf nicht passieren.");
    }
    await page.screenshot({ path: screenshotPath, fullPage: true });
    return {
      ok: true,
      submitted: false,
      screenshotPath,
      note: real
        ? "Playwright hat den FEG-Workspace bis zum Entwurf gefüllt und nicht abgesendet."
        : "Playwright hat den lokalen Nachbau der Individualanfrage als Entwurf gespeichert. Es wurde nichts an FEG gesendet.",
    };
  } finally {
    await browser.close();
  }
}

async function fill(page: import("playwright").Page, field: string, value: string) {
  const el = page.locator(`[data-field=${field}]`);
  if (await el.count()) await el.fill(value);
}
