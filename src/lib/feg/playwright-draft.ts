import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { InquiryPayload } from "@/lib/feg/payload";
import { fegTarget, isBindingFegAction, redactSecrets } from "@/lib/feg/safety";

export type DraftResult = {
  ok: boolean;
  note: string;
  screenshotPath: string;
  submitted: false;
  mode: "live" | "mock";
};

export async function fillFegDraft(payload: InquiryPayload, screenshotPath: string): Promise<DraftResult> {
  await mkdir(path.dirname(screenshotPath), { recursive: true });
  const target = fegTarget();
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  page.on("console", () => undefined);
  try {
    if (target.mode === "mock") {
      const local = path.join(process.cwd(), "public", "mock-feg.html");
      await page.goto(`file://${local}`, { waitUntil: "domcontentloaded" });
      await fillMock(page, payload);
      await clickAllowed(page, "[data-action=save-draft]");
      await assertNotSubmitted(page);
      await page.screenshot({ path: screenshotPath, fullPage: true });
      const missing = process.env.FEG_PASSWORD?.trim()
        ? ""
        : " FEG_PASSWORD ist nicht gesetzt, deshalb blieb es beim lokalen Nachbau. Die echte Seite ist https://feg.tools/.";
      return {
        ok: true,
        submitted: false,
        mode: "mock",
        screenshotPath,
        note: `Entwurf im lokalen Nachbau gespeichert, nichts abgesendet.${missing}`,
      };
    }

    const password = process.env.FEG_PASSWORD?.trim() ?? "";
    await page.goto(target.baseUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.locator("#usel").fill(target.username);
    await page.locator("#pin").fill(password);
    await page.locator("#loginbtn").click();
    const failed = page.getByText(/Anmeldung fehlgeschlagen/i);
    await page.waitForTimeout(1500);
    if (await failed.count()) {
      throw new Error("Anmeldung bei feg.tools abgelehnt. Passwort und Benutzername prüfen. Es wurde nichts angefragt.");
    }
    await openInquiry(page);
    await fillLive(page, payload);
    await assertNotSubmitted(page);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    return {
      ok: true,
      submitted: false,
      mode: "live",
      screenshotPath,
      note: "Auf https://feg.tools/ bis zum Entwurf von Individualanfrage Strom & Gas gefüllt. Absenden wurde nicht gedrückt.",
    };
  } catch (error) {
    const message = redactSecrets(error instanceof Error ? error.message : "FEG-Entwurf fehlgeschlagen");
    try {
      await page.screenshot({ path: screenshotPath, fullPage: true });
    } catch {
      /* Seite war noch nicht offen. */
    }
    return { ok: false, submitted: false, mode: target.mode, screenshotPath, note: message };
  } finally {
    await browser.close();
  }
}

async function openInquiry(page: import("playwright").Page) {
  const tools = page.getByRole("link", { name: /^Tools$/i }).or(page.getByRole("button", { name: /^Tools$/i })).or(page.getByText(/^Tools$/i));
  await tools.first().click({ timeout: 30000 });
  const inquiry = page.getByText(/Individualanfrage Strom\s*&\s*Gas/i);
  await inquiry.first().click({ timeout: 20000 });
  await page.getByText(/Individualanfrage Strom/i).first().waitFor({ timeout: 20000 });
}

async function fillLive(page: import("playwright").Page, payload: InquiryPayload) {
  await fillLabel(page, /Firma|Firmenname/i, payload.kunde.firma);
  await setCheck(page, /Hausverwaltung/i, payload.kunde.hausverwaltung);
  await fillLabel(page, /Ansprechpartner/i, payload.kunde.ansprechpartner);
  await fillLabel(page, /Telefon/i, payload.kunde.telefon);
  await fillLabel(page, /E-Mail/i, payload.kunde.email);
  await fillLabel(page, /Branche/i, payload.kunde.branche);
  await fillLabel(page, /Rechtsform/i, payload.kunde.rechtsform);
  await clickByName(page, /^Weiter$/i);
  const lines = payload.lieferstellen.map((point) => `${point.name}, ${point.postcode} ${point.city}, ${point.annualKwh ?? "?"} kWh`).join("\n");
  const area = page.locator("textarea").first();
  if (lines && (await area.count())) await area.fill(lines);
  await clickByName(page, /^Weiter$/i);
  const wishes = payload.angebotswuensche;
  await fillLabel(page, /Lieferbeginn/i, wishes.lieferbeginn);
  await fillLabel(page, /Lieferende|Lieferende/i, wishes.lieferende);
  await fillLabel(page, /Grünstrom|Gruenstrom/i, String(wishes.gruenstromPct));
  await fillLabel(page, /Bindefrist/i, wishes.bindefrist);
  await fillLabel(page, /Preisart|Bemerkung/i, `${wishes.preisart}. ${wishes.bemerkung}`);
  await clickByName(page, /^Weiter$/i);
  const draft = page.getByRole("button", { name: /Entwurf speichern|Als Entwurf|Speichern/i });
  if (await draft.count()) {
    const name = (await draft.first().innerText()).trim();
    if (isBindingFegAction(name)) throw new Error("Abbruch vor dem Absenden.");
    await draft.first().click();
  }
}

async function fillMock(page: import("playwright").Page, payload: InquiryPayload) {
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
  await clickAllowed(page, "[data-action=next]");
  const table = page.locator("[data-field=lieferstellen]");
  if (await table.count()) {
    await table.evaluate((el, points) => {
      el.textContent = (points as { name: string; energy: string; annualKwh: number | null; city: string }[])
        .map((point) => `${point.name} · ${point.energy} · ${point.city} · ${point.annualKwh ?? "?"} kWh`)
        .join("\n");
    }, payload.lieferstellen);
  }
  await clickAllowed(page, "[data-action=next]");
  const wishes = payload.angebotswuensche;
  await fill(page, "lieferbeginn", wishes.lieferbeginn);
  await fill(page, "lieferende", wishes.lieferende);
  await fill(page, "laufzeit", wishes.laufzeitMonate == null ? "" : String(wishes.laufzeitMonate));
  await fill(page, "gruenstrom", String(wishes.gruenstromPct));
  await fill(page, "bindefrist", wishes.bindefrist);
  await fill(page, "preisart", wishes.preisart);
  await fill(page, "bemerkung", wishes.bemerkung);
  await clickAllowed(page, "[data-action=next]");
}

async function clickAllowed(page: import("playwright").Page, selector: string) {
  const el = page.locator(selector).first();
  if (!(await page.locator(selector).count())) return;
  const action = (await el.getAttribute("data-action")) || "";
  const name = ((await el.innerText().catch(() => "")) || "").trim();
  if (action === "submit" || isBindingFegAction(name)) throw new Error("Abbruch: der Knopf würde absenden.");
  await el.click();
}

async function clickByName(page: import("playwright").Page, name: RegExp) {
  const button = page.getByRole("button", { name });
  if (!(await button.count())) return;
  const label = (await button.first().innerText()).trim();
  if (isBindingFegAction(label)) throw new Error("Abbruch vor dem Absenden.");
  await button.first().click();
}

async function fillLabel(page: import("playwright").Page, label: RegExp, value: string) {
  if (!value) return;
  const field = page.getByLabel(label).first();
  if (await page.getByLabel(label).count()) await field.fill(value);
}

async function setCheck(page: import("playwright").Page, label: RegExp, checked: boolean) {
  const box = page.getByRole("checkbox", { name: label });
  if (await box.count()) await box.first().setChecked(checked);
}

async function fill(page: import("playwright").Page, field: string, value: string) {
  const el = page.locator(`[data-field=${field}]`);
  if (await el.count()) await el.fill(value);
}

async function assertNotSubmitted(page: import("playwright").Page) {
  const flag = await page.locator("[data-submitted]").getAttribute("data-submitted").catch(() => null);
  if (flag === "true") throw new Error("Der Entwurf hat die verbindliche Abgabe ausgelöst.");
  const body = await page.locator("body").innerText().catch(() => "");
  if (/Anfrage (wurde|ist) (erfolgreich )?(gesendet|abgesendet|übermittelt)/i.test(body)) {
    throw new Error("Die Seite meldet eine abgesendete Anfrage. Das ist nicht erlaubt.");
  }
}
