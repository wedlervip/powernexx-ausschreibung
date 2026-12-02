#!/usr/bin/env python3
"""Collect open DE electricity/gas supply tenders from TED, service.bund.de, bidfix, losweiser."""
import json, re, time, urllib.request, urllib.parse, urllib.error, ssl, os, html
from pathlib import Path
from datetime import date, datetime
from xml.etree import ElementTree as ET
from bs4 import BeautifulSoup

OUT = Path("/workspace/ausschreibungen")
TMP = Path("/tmp/tenders")
TMP.mkdir(exist_ok=True)
(OUT / "raw").mkdir(exist_ok=True)
TODAY = date(2026, 12, 2)
UA = "Mozilla/5.0 (compatible; tender-research/1.0)"

SUPPLY_TITLE_RE = re.compile(
    r"(stromlieferung|gaslieferung|erdgaslieferung|elektroenergie|"
    r"lieferung von (strom|erdgas|gas|elektrizit|elektrischer energie|elektrischer energie)|"
    r"lieferung (von )?(ökostrom|oekostrom|naturstrom|grünstrom|gruenstrom)|"
    r"(öko|oeko|natur|grün|gruen)?strom(liefer|bezugs|versorg)|"
    r"erdgas(lieferung|belieferung|versorg|bezugs)|"
    r"gasbelieferung|gasversorg|gasbezugs|"
    r"belieferung mit (strom|erdgas|gas|elektrizit)|"
    r"versorgung mit (strom|erdgas|gas|elektrizit)|"
    r"strom- und gas|strom und gas|strom/gas|"
    r"energielieferung|energieliefervertrag|"
    r"stromliefervertrag|erdgasliefervertrag|gaslieferungsvertrag|gasliefervertrag|"
    r"rahmenvertrag (über die )?(lieferung von )?(strom|erdgas|gas)|"
    r"rahmenvereinbarung über die lieferung von (strom|erdgas|gas))",
    re.I,
)

EXCLUDE_TITLE_RE = re.compile(
    r"(photovoltaik|\bpv[- ]?anlage|batteriespeicher|biomassekessel|"
    r"fernheizung|heizkessel|starkstrom|schwachstrom|"
    r"power distribution unit|\bpdus?\b|elektroanlage|"
    r"installation von elektro|stromversorgungsanlagen|"
    r"baustrom|zählerwechsel|zaehlerwechsel|stromzähler|gaszähler|"
    r"kanalreparatur|erp- und abrechnung|abrechnungssystem|"
    r"eigenstromversorgungsanlagen|neubau.{0,40}(pv|photovoltaik)|"
    r"msr-technik|elektroarbeiten|elektrotechnikwerke|"
    r"schmutzfangmatten)",
    re.I,
)

SUPPLY_CPV = {
    "09310000", "09300000", "09123000", "09120000", "09121000",
    "65300000", "65310000", "65200000", "09000000",
}

def get(url, dest=None, timeout=40, headers=None):
    h = {"User-Agent": UA, "Accept": "*/*"}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read()
        final = r.geturl()
        ctype = r.headers.get("Content-Type", "")
    if dest:
        Path(dest).write_bytes(data)
    return data, final, ctype

def ted_search(query, fields, limit=100, page=1):
    body = json.dumps({
        "query": query,
        "fields": fields,
        "limit": limit,
        "page": page,
        "scope": "ALL",
        "paginationMode": "PAGE_NUMBER",
    }).encode()
    req = urllib.request.Request(
        "https://api.ted.europa.eu/v3/notices/search",
        data=body,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        body=e.read().decode(errors="replace")
        raise RuntimeError(f"TED {e.code}: {body[:500]}") from e

def local(tag):
    return tag.split("}", 1)[-1] if tag else tag

def lang_of(el):
    return (el.attrib.get("{http://www.w3.org/XML/1998/namespace}lang")
            or el.attrib.get("languageID") or "").lower()

def text_pref(elements):
    """Prefer German text, else English, else first."""
    texts = []
    for el in elements:
        t = (el.text or "").strip()
        if not t:
            continue
        texts.append((lang_of(el), t))
    for want in ("deu", "de", "ger"):
        for lang, t in texts:
            if lang == want:
                return t
    for want in ("eng", "en"):
        for lang, t in texts:
            if lang == want:
                return t
    return texts[0][1] if texts else ""

def all_texts(root, tag_local):
    out = []
    for el in root.iter():
        if local(el.tag) == tag_local:
            t = (el.text or "").strip()
            if t:
                out.append(el)
    return out

def parse_date(s):
    if not s:
        return None
    s = s.strip()
    m = re.match(r"(\d{4}-\d{2}-\d{2})", s)
    if m:
        return date.fromisoformat(m.group(1))
    m = re.match(r"(\d{1,2})\.(\d{1,2})\.(\d{2,4})", s)
    if m:
        d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if y < 100:
            y += 2000
        return date(y, mo, d)
    return None

def fmt_date(d):
    if not d:
        return ""
    if isinstance(d, date):
        return d.strftime("%d.%m.%Y")
    return str(d)

def parse_volume_gwh_year(text):
    """Extract annual volume in GWh from German notice text. Return (gwh, raw_snip) or (None, '')."""
    if not text:
        return None, ""
    t = text.replace("\xa0", " ").replace("\u202f", " ")
    # normalize decimal comma later
    candidates = []

    def add(val_gwh, snip, conf=1):
        if val_gwh and 0.001 <= val_gwh <= 50000:
            candidates.append((conf, val_gwh, snip.strip()))

    # GWh / a or je Jahr
    for m in re.finditer(r"(?:ca\.?\s*)?(\d{1,3}(?:[.,]\d+)?)\s*(?:GWh|GWH)\s*(?:pro Jahr|/a|/Jahr|je Jahr|p\.a\.|im Jahr|je Lieferjahr)?", t, re.I):
        v = float(m.group(1).replace(",", "."))
        add(v, m.group(0), 3)

    # Mio. kWh / million kWh
    for m in re.finditer(r"(?:ca\.?\s*)?(\d{1,3}(?:[.,]\d+)?)\s*Mio\.?\s*kWh", t, re.I):
        v = float(m.group(1).replace(",", "."))  # already GWh (1 Mio kWh = 1 GWh)
        add(v, m.group(0), 3)

    # MWh
    for m in re.finditer(r"(?:ca\.?\s*)?(\d{1,4}(?:[.,]\d+)?)\s*(?:MWh|MWH)\s*(?:pro Jahr|/a|/Jahr|je Jahr|im Jahr|je Lieferjahr)?", t, re.I):
        raw = float(m.group(1).replace(",", "."))
        add(raw / 1000.0, m.group(0), 2)

    # kWh with thousand separators: 2.420.000 kWh or 2,420,000 or 7000000
    for m in re.finditer(
        r"(?:ca\.?\s*)?(\d{1,3}(?:\.\d{3})+|\d{5,10}|\d{1,4}(?:[.,]\d+)?)\s*kWh",
        t, re.I,
    ):
        num = m.group(1)
        if re.match(r"\d{1,3}(?:\.\d{3})+$", num):
            raw = float(num.replace(".", ""))
        elif "," in num and "." not in num:
            raw = float(num.replace(",", "."))
        else:
            raw = float(num.replace(",", ""))
        # skip tiny like 100 kWh unless clearly annual large
        if raw >= 10000:  # 0.01 GWh
            add(raw / 1_000_000.0, m.group(0), 2 if raw >= 100000 else 1)

    if not candidates:
        return None, ""
    # prefer higher confidence, then first mentioned? For multiple lots/years, if similar values (per year repeated), take one.
    candidates.sort(key=lambda x: (-x[0], -x[1]))
    # If several "je ca. X" yearly, same value - ok.
    return candidates[0][1], candidates[0][2]

def parse_points(text):
    if not text:
        return None, ""
    for pat in [
        r"(\d{1,4})\s*Abnahmestellen",
        r"(\d{1,4})\s*Lieferstellen",
        r"(\d{1,4})\s*Verbrauchsstellen",
        r"(\d{1,4})\s*Entnahmestellen",
        r"(\d{1,4})\s*Zählpunkte",
        r"(\d{1,4})\s*Zaehlpunkte",
        r"(\d{1,4})\s*Messstellen",
        r"einer Abnahmestelle",
        r"eine Abnahmestelle",
        r"1 Abnahmestelle",
    ]:
        m = re.search(pat, text, re.I)
        if m:
            if m.lastindex:
                return int(m.group(1)), m.group(0)
            return 1, m.group(0)
    return None, ""

def energy_kind(title, cpvs, text):
    t = f"{title} {text}".lower()
    has_strom = bool(re.search(r"strom|elektrizit|elektroenergie|ökostrom|oekostrom|naturstrom|grünstrom", t))
    has_gas = bool(re.search(r"erdgas|\bgaslieferung|\bgasbeliefer|\bgasversorg|gasliefer|09123000|09120000", t))
    # CPV
    cpvset = set(cpvs or [])
    if "09310000" in cpvset or "65300000" in cpvset or "65310000" in cpvset:
        has_strom = True
    if "09123000" in cpvset or "09120000" in cpvset or "65200000" in cpvset:
        has_gas = True
    if has_strom and has_gas:
        return "Strom und Gas"
    if has_gas and not has_strom:
        return "Gas"
    if has_strom:
        return "Strom"
    return ""

def parse_ted_xml(xml_bytes, pub_no):
    root = ET.fromstring(xml_bytes)
    # collect descriptions, names
    names = []
    descs = []
    for el in root.iter():
        tag = local(el.tag)
        lang = lang_of(el)
        txt = (el.text or "").strip()
        if not txt:
            continue
        if tag == "Name" and (not lang or lang in ("deu", "de", "ger", "eng", "en", "")):
            names.append((lang, txt))
        if tag == "Description" and (not lang or lang in ("deu", "de", "ger", "eng", "en", "")):
            descs.append((lang, txt))

    def pick(pairs):
        for w in ("deu", "de", "ger"):
            for lang, t in pairs:
                if lang == w:
                    return t
        for w in ("eng", "en", ""):
            for lang, t in pairs:
                if lang == w:
                    return t
        return pairs[0][1] if pairs else ""

    title = ""
    # prefer short Name that looks like title (first procurement project name)
    for lang, t in names:
        if lang in ("deu", "de", "ger") and 5 < len(t) < 300:
            title = t
            break
    if not title:
        title = pick(names)

    desc_de = "\n".join(t for lang, t in descs if lang in ("deu", "de", "ger") or not lang)
    if not desc_de:
        desc_de = "\n".join(t for lang, t in descs)

    # periods
    starts, ends = [], []
    for el in root.iter():
        tag = local(el.tag)
        parent = None
        txt = (el.text or "").strip()
        if tag == "StartDate" and txt:
            starts.append(txt)
        if tag == "EndDate" and txt:
            ends.append(txt)

    # tender deadline and questions deadline from periods by parent
    deadline = None
    deadline_time = None
    questions = None
    questions_time = None
    # Walk with parent map
    parent_map = {c: p for p in root.iter() for c in p}
    for el in root.iter():
        tag = local(el.tag)
        if tag not in ("EndDate", "EndTime"):
            continue
        # climb
        p = parent_map.get(el)
        period_name = None
        for _ in range(4):
            if p is None:
                break
            period_name = local(p.tag)
            if period_name.endswith("Period") or "Deadline" in period_name or "Request" in period_name:
                break
            p = parent_map.get(p)
        val = (el.text or "").strip()
        if period_name == "TenderSubmissionDeadlinePeriod":
            if tag == "EndDate":
                deadline = val
            else:
                deadline_time = val
        elif period_name in ("AdditionalInformationRequestPeriod",):
            if tag == "EndDate":
                questions = val
            else:
                questions_time = val

    # duration start/end of performance: PlannedPeriod often
    perf_start = perf_end = None
    for el in root.iter():
        if local(el.tag) != "PlannedPeriod":
            continue
        sd = ed = None
        for c in el.iter():
            if local(c.tag) == "StartDate" and c.text:
                sd = c.text.strip()
            if local(c.tag) == "EndDate" and c.text:
                ed = c.text.strip()
        if sd and (perf_start is None or sd < perf_start):
            perf_start = sd
        if ed and (perf_end is None or ed > perf_end):
            perf_end = ed

    # estimated value
    values = []
    for el in root.iter():
        if local(el.tag) in ("ValueAmount", "Amount", "EstimatedOverallContractAmount") and (el.text or "").strip():
            try:
                values.append((float(el.text.strip()), el.attrib.get("currencyID", "EUR")))
            except ValueError:
                pass

    # CPV
    cpvs = []
    for el in root.iter():
        if local(el.tag) in ("ItemClassificationCode",) and (el.text or "").strip():
            code = re.sub(r"[^0-9]", "", el.text.strip())[:8]
            if code:
                cpvs.append(code)

    # document URLs
    urls = []
    for el in root.iter():
        tag = local(el.tag)
        txt = (el.text or "").strip()
        if tag in ("URI", "WebsiteURI", "URL") and txt.startswith("http"):
            urls.append(txt)
        # ExternalReference
        if "http" in txt and tag in ("ID", "URI"):
            if txt.startswith("http"):
                urls.append(txt)

    # selection criteria
    criteria = []
    for el in root.iter():
        if local(el.tag) in ("SelectionCriteria", "TendererQualificationRequest", "SpecificTendererRequirement"):
            for d in el.iter():
                if local(d.tag) in ("Description", "Name") and (d.text or "").strip():
                    lang = lang_of(d)
                    if not lang or lang in ("deu", "de", "ger", ""):
                        criteria.append((d.text or "").strip())
    # unique preserve order
    seen_c = set()
    crit_u = []
    for c in criteria:
        k = re.sub(r"\s+", " ", c)
        if k not in seen_c and len(k) > 20:
            seen_c.add(k)
            crit_u.append(k)

    # buyer
    buyers = []
    for el in root.iter():
        if local(el.tag) in ("PartyName",):
            for n in el:
                if local(n.tag) == "Name":
                    lang = lang_of(n)
                    t = (n.text or "").strip()
                    if t and (not lang or lang in ("deu", "de", "ger", "eng", "en", "")):
                        buyers.append(t)
    # first unique
    buyer = ""
    seenb = set()
    for b in buyers:
        if b not in seenb:
            seenb.add(b)
            if not buyer:
                buyer = b

    # lots count: ProcurementProjectLot
    lots = [el for el in root.iter() if local(el.tag) == "ProcurementProjectLot"]
    n_lots = len(lots)

    return {
        "publication_number": pub_no,
        "title": title,
        "buyer": buyer,
        "description": desc_de,
        "deadline": deadline,
        "deadline_time": deadline_time,
        "questions": questions,
        "questions_time": questions_time,
        "perf_start": perf_start,
        "perf_end": perf_end,
        "values": values,
        "cpvs": sorted(set(cpvs)),
        "urls": list(dict.fromkeys(urls)),
        "criteria": crit_u,
        "n_lots": n_lots,
        "all_text": desc_de + "\n" + "\n".join(crit_u) + "\n" + title,
    }

FIELDS = [
    "publication-number", "notice-title", "buyer-name", "buyer-country",
    "classification-cpv", "publication-date", "deadline-receipt-tender-date-lot",
    "deadline-receipt-tender-time-lot", "deadline-receipt-answers-date-lot",
    "deadline-receipt-answers-time-lot", "notice-type", "form-type",
    "procedure-type", "document-url-lot", "submission-url-lot",
    "place-of-performance-country-proc", "organisation-name-buyer",
    "description-glo",
]

QUERIES = {
    "cpv_core": "buyer-country=DEU AND form-type=competition AND classification-cpv IN (09310000 09123000 09300000 65300000 09120000 65310000 65200000) AND deadline-receipt-tender-date-lot>=20261202",
    "cpv_broad": "buyer-country=DEU AND form-type=competition AND classification-cpv IN (09* 65*) AND deadline-receipt-tender-date-lot>=20261202",
    "keywords": 'buyer-country=DEU AND form-type=competition AND (FT~Stromlieferung OR FT~Erdgaslieferung OR FT~Elektroenergie OR FT~"elektrischer Energie" OR FT~"elektrische Energie" OR FT~Gaslieferung OR FT~"Lieferung von Strom" OR FT~"Lieferung von Erdgas" OR FT~"Lieferung von Gas" OR FT~Ökostrom OR FT~Oekostrom OR FT~Erdgasbelieferung OR FT~Gasbelieferung OR FT~Stromversorg OR FT~"Versorgung mit Strom") AND deadline-receipt-tender-date-lot>=20261202',
}


def pick_ml(obj, langs=("deu", "eng")):
    if obj is None:
        return ""
    if isinstance(obj, str):
        return obj
    if isinstance(obj, list):
        if not obj:
            return ""
        if isinstance(obj[0], str):
            return obj[0]
        # list of lang maps?
        return pick_ml(obj[0], langs)
    if isinstance(obj, dict):
        for lang in langs:
            if lang in obj:
                return pick_ml(obj[lang], langs)
        # first value
        for v in obj.values():
            return pick_ml(v, langs)
    return str(obj)


def first_date(val):
    if val is None:
        return None
    if isinstance(val, list):
        dates = [parse_date(x) for x in val]
        dates = [d for d in dates if d]
        return min(dates) if dates else None
    return parse_date(str(val))


def uniq_list(val):
    if val is None:
        return []
    if isinstance(val, list):
        out = []
        for x in val:
            if isinstance(x, dict):
                x = pick_ml(x)
            x = str(x).strip()
            if x and x not in out:
                out.append(x)
        return out
    return [str(val)]


def is_supply_notice(title, desc, cpvs):
    blob = f"{title}\n{desc}"
    if EXCLUDE_TITLE_RE.search(title or ""):
        # allow if clearly supply + exclude term is incidental? usually exclude
        if not SUPPLY_TITLE_RE.search(title or ""):
            return False
    if SUPPLY_TITLE_RE.search(title or "") or SUPPLY_TITLE_RE.search(desc or ""):
        return True
    # main CPV electricity/gas AND description about delivery/supply
    main = (cpvs or [None])[0] if cpvs else None
    # classification may have procedure then lot; prefer 09310000/09123000 presence plus lieferung/beliefer/versorgung
    if set(cpvs or []) & {"09310000", "09123000", "65300000", "65200000", "09120000"}:
        if re.search(r"liefer|beliefer|versorg|bezugsvertrag|abnahmestelle", blob, re.I):
            # exclude installation/construction even with 09310000 as additional CPV
            if EXCLUDE_TITLE_RE.search(title or "") and not SUPPLY_TITLE_RE.search(title or ""):
                return False
            return True
    return False


def main_ted():
    all_notices = {}
    query_stats = {}
    for name, q in QUERIES.items():
        page = 1
        total = None
        got = 0
        notices = []
        while True:
            data = ted_search(q, FIELDS, limit=100, page=page)
            if "notices" not in data:
                query_stats[name] = {"error": data, "query": q}
                break
            total = data.get("totalNoticeCount")
            batch = data.get("notices") or []
            notices.extend(batch)
            got += len(batch)
            if not batch or got >= (total or 0):
                break
            page += 1
            if page > 20:
                break
        query_stats[name] = {"query": q, "total": total, "fetched": len(notices)}
        for n in notices:
            pub = n.get("publication-number")
            if pub:
                all_notices.setdefault(pub, {"api": n, "queries": []})
                all_notices[pub]["queries"].append(name)
    (OUT / "raw" / "ted-search.json").write_text(json.dumps(
        {"stats": query_stats, "notices": {k: v["api"] for k, v in all_notices.items()}},
        ensure_ascii=False, indent=2))
    print("TED unique notices", len(all_notices), "stats", query_stats)

    xml_dir = TMP / "ted-xml"
    xml_dir.mkdir(exist_ok=True)
    parsed = []
    for pub, rec in all_notices.items():
        api = rec["api"]
        title = pick_ml(api.get("notice-title"))
        # strip "Deutschland – xxx – " prefix often
        xml_path = xml_dir / f"{pub}.xml"
        if not xml_path.exists():
            url = f"https://ted.europa.eu/en/notice/{pub}/xml"
            try:
                data, _, _ = get(url, xml_path)
                time.sleep(0.15)
            except Exception as e:
                print("XML fail", pub, e)
                data = None
        else:
            data = xml_path.read_bytes()
        px = None
        if data:
            try:
                px = parse_ted_xml(data, pub)
            except Exception as e:
                print("parse fail", pub, e)
        parsed.append({"pub": pub, "api": api, "xml": px, "queries": rec["queries"]})
    (OUT / "raw" / "ted-parsed.json").write_text(json.dumps(parsed, ensure_ascii=False, indent=2, default=str))
    return parsed, query_stats


if __name__ == "__main__":
    parsed, stats = main_ted()
    print("done ted", len(parsed))
