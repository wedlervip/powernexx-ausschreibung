import { createHash } from "node:crypto";

export function berlinToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function ymdCompact(isoDate: string): string {
  return isoDate.replaceAll("-", "");
}

export function dateOnlyUtc(isoOrDate: string | Date): Date {
  if (isoOrDate instanceof Date) {
    return new Date(Date.UTC(isoOrDate.getUTCFullYear(), isoOrDate.getUTCMonth(), isoOrDate.getUTCDate(), 12, 0, 0));
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoOrDate.trim());
  if (!m) throw new Error(`Kein Datum: ${isoOrDate}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
}

export function parseLooseDate(value: string): Date | null {
  const s = value.trim();
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (iso) return dateOnlyUtc(iso[1]);
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/.exec(s);
  if (!de) return null;
  const day = Number(de[1]);
  const month = Number(de[2]);
  let year = Number(de[3]);
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatNumber(value: number | null | undefined, digits = 2): string {
  if (value == null || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("de-DE", { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(value);
}

export function formatGwh(value: number | null | undefined): string {
  if (value == null) return "—";
  return `${formatNumber(value, 2)} GWh/a`;
}

export function daysUntil(deadline: Date | null | undefined, now = new Date()): number | null {
  if (!deadline) return null;
  const a = dateOnlyUtc(now);
  const b = dateOnlyUtc(deadline);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

export function parseGermanNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;
  let s = value.trim().replace(/\s/g, "").replace(/kwh/i, "");
  if (!s || !/\d/.test(s)) return null;
  if (s.includes(",") && s.includes(".")) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function pickGerman(value: unknown, mode: "one" | "join" = "one"): string {
  const parts = collectGerman(value);
  const uniq = [...new Set(parts.map((p) => p.trim()).filter(Boolean))];
  if (mode === "join") return uniq.join("\n\n");
  return uniq[0] ?? "";
}

function collectGerman(value: unknown): string[] {
  if (value == null) return [];
  if (typeof value === "string" || typeof value === "number") return [String(value)];
  if (Array.isArray(value)) return value.flatMap((item) => collectGerman(item));
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const lang of ["deu", "de", "ger"]) {
      if (obj[lang] != null) return collectGerman(obj[lang]);
    }
    for (const lang of ["eng", "en", "mul"]) {
      if (obj[lang] != null) return collectGerman(obj[lang]);
    }
    for (const v of Object.values(obj)) {
      const found = collectGerman(v);
      if (found.length) return found;
    }
  }
  return [];
}

export function cleanTedTitle(raw: string): string {
  const t = raw.replace(/\u00ad/g, "").replace(/\s+/g, " ").trim();
  const parts = t.split(/\s[–—]\s/).map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2 && /^(deutschland|germany|nemecko|allemagne|alemania|tyskland|saksa)/i.test(parts[0])) {
    return parts[parts.length - 1];
  }
  return t;
}

export function asStringList(value: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (v == null) return;
    if (typeof v === "string" || typeof v === "number") {
      const s = String(v).trim();
      if (s && !out.includes(s)) out.push(s);
      return;
    }
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    if (typeof v === "object") {
      const text = pickGerman(v, "one");
      if (text) {
        if (!out.includes(text)) out.push(text);
        return;
      }
      Object.values(v as Record<string, unknown>).forEach(walk);
    }
  };
  walk(value);
  return out;
}

export function parseTedDates(value: unknown): Date[] {
  const out: Date[] = [];
  for (const item of asStringList(value)) {
    const d = parseLooseDate(item);
    if (d) out.push(d);
  }
  return out;
}

export function minDate(dates: Date[]): Date | null {
  if (!dates.length) return null;
  return dates.reduce((a, b) => (a.getTime() <= b.getTime() ? a : b));
}

export function maxDate(dates: Date[]): Date | null {
  if (!dates.length) return null;
  return dates.reduce((a, b) => (a.getTime() >= b.getTime() ? a : b));
}

export function monthsBetween(start: Date | null, end: Date | null): number | null {
  if (!start || !end) return null;
  const months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth());
  return Math.max(1, months || 1);
}

export function yearsBetween(start: Date | null, end: Date | null): number | null {
  if (!start || !end) return null;
  const days = (end.getTime() - start.getTime()) / 86_400_000;
  if (days <= 0) return null;
  return Math.round((days / 365.25) * 100) / 100;
}

export function snippet(text: string, max = 280): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1).trim()}…`;
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = /password|secret|cipher|token|authorization|api[-_]?key/i.test(key) ? "***" : redact(inner);
    }
    return out;
  }
  return value;
}
