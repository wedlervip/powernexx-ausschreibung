const TED_URL = "https://api.ted.europa.eu/v3/notices/search";

export type TedSearchPage = {
  notices: Record<string, unknown>[];
  total: number;
};

export async function tedSearch(query: string, fields: string[], page = 1, limit = 100): Promise<TedSearchPage> {
  const response = await fetch(TED_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "PowerNexxAusschreibung/0.1",
    },
    body: JSON.stringify({
      query,
      fields,
      limit,
      page,
      scope: "ALL",
      paginationMode: "PAGE_NUMBER",
    }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`TED ${response.status}: ${body.slice(0, 400)}`);
  }
  const data = (await response.json()) as { notices?: Record<string, unknown>[]; totalNoticeCount?: number };
  return { notices: data.notices ?? [], total: data.totalNoticeCount ?? 0 };
}

export async function tedSearchAll(query: string, fields: string[], maxPages = 8): Promise<{ notices: Record<string, unknown>[]; total: number }> {
  const all: Record<string, unknown>[] = [];
  let total = 0;
  for (let page = 1; page <= maxPages; page += 1) {
    const batch = await tedSearch(query, fields, page, 100);
    total = batch.total;
    all.push(...batch.notices);
    if (!batch.notices.length || all.length >= total) break;
  }
  return { notices: all, total };
}
