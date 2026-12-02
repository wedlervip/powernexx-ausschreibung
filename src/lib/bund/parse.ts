import { parseLooseDate } from "@/lib/format";
import { isSupplyNotice } from "@/lib/ted/filter";

export type BundHit = {
  externalId: string;
  title: string;
  buyer: string;
  deadline: Date | null;
  published: Date | null;
  url: string;
  cpvs: string[];
  procedureType: string;
  description: string;
};

function decode(html: string): string {
  return html
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\u00ad/g, "");
}

function strip(html: string): string {
  return decode(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function canonicalBundUrl(href: string): string {
  const url = new URL(href, "https://www.service.bund.de/");
  url.search = "";
  url.hash = "";
  url.pathname = url.pathname.replace(/;jsessionid=[^/]+/i, "");
  return url.toString();
}

export function bundExternalId(url: string): string {
  const path = new URL(url).pathname.replace(/\/+$/, "");
  const last = path.split("/").pop() || path;
  return `bund-${last.replace(/\.html$/i, "")}`;
}

export function parseBundSearch(html: string): BundHit[] {
  const hits: BundHit[] = [];
  const items = html.match(/<li\b[\s\S]*?<\/li>/gi) ?? [];
  for (const item of items) {
    const href = /href="([^"]*IMPORTE\/Ausschreibungen[^"]+)"/i.exec(item)?.[1];
    if (!href) continue;
    const url = canonicalBundUrl(href);
    const title = strip(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i.exec(item)?.[1] ?? "").replace(/^Ausschreibung/, "").trim();
    const buyer = strip(/<em>\s*Vergabestelle\s*<\/em>([\s\S]*?)<\/p>/i.exec(item)?.[1] ?? "").replace(/…$/, "").trim();
    const deadlineText = strip(/<em>\s*Angebotsfrist\s*<\/em>\s*([^<]+)/i.exec(item)?.[1] ?? "");
    const publishedText = strip(/<em>\s*Veröffentlicht\s*<\/em>\s*([^<]+)/i.exec(item)?.[1] ?? "");
    if (!title) continue;
    hits.push({
      externalId: bundExternalId(url),
      title,
      buyer,
      deadline: deadlineText ? parseLooseDate(deadlineText) : null,
      published: publishedText ? parseLooseDate(publishedText) : null,
      url,
      cpvs: [],
      procedureType: "",
      description: "",
    });
  }
  return hits;
}

export function parseBundDetail(html: string, url: string): BundHit {
  const titleTag = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "");
  const parts = titleTag.split(/\s+-\s+/).map((s) => s.trim()).filter(Boolean);
  const title = (parts.length ? parts[parts.length - 1] : "").replace(/\s+/g, " ");
  const text = strip(html);
  const deadline = /Angebotsfrist\s+(\d{1,2}\.\d{1,2}\.\d{2,4})/i.exec(text);
  const buyer = /Vergabestelle:\s+(.+?)\s+Kurzinfo/i.exec(text);
  const cpv = /CPV-Code\s+([0-9,\-\s]+)/i.exec(text);
  const procedure = /Vergabeart\s+(.+?)\s+Angebotsfrist/i.exec(text);
  const cpvs = (cpv?.[1] ?? "")
    .split(/[,\s]+/)
    .map((c) => c.replace(/\D/g, "").slice(0, 8))
    .filter((c) => c.length === 8);
  return {
    externalId: bundExternalId(url),
    title: title || bundExternalId(url),
    buyer: buyer?.[1]?.trim() ?? "",
    deadline: deadline ? parseLooseDate(deadline[1]) : null,
    published: null,
    url: canonicalBundUrl(url),
    cpvs: [...new Set(cpvs)],
    procedureType: procedure?.[1]?.trim() ?? "",
    description: text.slice(0, 4000),
  };
}

export function bundIsSupply(hit: BundHit): boolean {
  return isSupplyNotice(hit.title, hit.description, hit.cpvs);
}
