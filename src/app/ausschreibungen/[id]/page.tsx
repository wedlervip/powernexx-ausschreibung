import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { Shell } from "@/components/shell";
import { ApiButton } from "@/components/actions";
import { formatDate, formatGwh, formatNumber } from "@/lib/format";
import { contractRiskSentences } from "@/lib/eligibility/extract";
import { STATUS_LABEL } from "@/lib/eligibility/catalog";
import { PROCEDURE, scoreClass } from "@/lib/ui";
import { CatalogForm } from "@/components/catalog-form";
import { FEG_CONTACT } from "@/lib/company";
import type { CatalogAnswers } from "@/lib/feg/catalog";

export default async function DetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tender = await prisma.tender.findUnique({
    where: { id },
    include: {
      points: true,
      documents: true,
      requirements: { include: { matches: { include: { supplier: true } } } },
      inquiries: { orderBy: { createdAt: "desc" }, take: 1 },
      offers: { orderBy: { createdAt: "desc" }, take: 1 },
      submissions: { orderBy: { createdAt: "desc" }, take: 1 },
      runs: { orderBy: { createdAt: "desc" }, take: 1 },
      fegBrief: true,
    },
  });
  if (!tender) notFound();
  const partner = await prisma.supplier.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const answers = (tender.fegBrief?.answers as CatalogAnswers | null) ?? null;
  const suppliers = [...new Set(tender.requirements.flatMap((req) => req.matches.map((m) => m.supplier.name)))];
  const risks = contractRiskSentences(`${tender.description}\n${tender.criteriaText}`);
  const fit = tender.fitDetail as { suppliers?: { name: string; score: number; hardFail: boolean; summary: string }[] } | null;
  const inquiry = tender.inquiries[0];
  const payload = inquiry?.payload as { fehlendeNachweise?: string[]; email?: { subject: string; body: string }; angebotswuensche?: { gruenstromPct: number; bindefrist: string; preisart: string } } | undefined;
  const offer = tender.offers[0];
  const submission = tender.submissions[0];
  const steps = (tender.runs[0]?.steps as { step: string; ok: boolean; note: string }[] | undefined) ?? [];
  return (
    <Shell current="/ausschreibungen">
      <p className="muted"><Link href="/ausschreibungen">Zurück zur Liste</Link></p>
      <h1>{tender.title}</h1>
      <p className="lead">{tender.buyer} · {tender.externalId} · {PROCEDURE[tender.procedureType] || tender.procedureType || "Verfahren offen"}</p>
      <div className="grid">
        <div className="stat"><span>Fit</span><b className={scoreClass(tender.fitScore, tender.hardFail)}>{tender.hardFail ? "raus" : tender.fitScore ?? "–"}</b></div>
        <div className="stat"><span>Menge</span><b>{formatGwh(tender.volumeGwh)}</b></div>
        <div className="stat"><span>Abgabe</span><b>{formatDate(tender.deadline)}</b><span>{tender.deadlineTime}</span></div>
        <div className="stat"><span>Fragen bis</span><b>{formatDate(tender.questionsDeadline)}</b></div>
      </div>
      <p>{tender.fitSummary}</p>
      <div className="row" style={{ marginBottom: 16 }}>
        {tender.noticeUrl ? <a className="button ghost" href={tender.noticeUrl}>Bekanntmachung</a> : null}
        {tender.example ? <ApiButton href={`/api/tenders/${tender.id}/pipeline`} label="Beispiel-Durchlauf bis zur Freigabe" /> : <ApiButton href={`/api/tenders/${tender.id}/score`} label="Bewertung neu rechnen" ghost />}
      </div>
      <div className="split">
        <div className="stack">
          <section className="card">
            <h2>Eckdaten</h2>
            <p>Lieferung {formatDate(tender.performanceStart)} bis {formatDate(tender.performanceEnd)}. Bindefrist {tender.bindingDays ? `${tender.bindingDays} Tage` : "nicht genannt"}. Grünstrom {tender.greenShareRequired ?? 0} %. {tender.nLots} Los(e).</p>
            <p className="muted">{tender.volumeRaw}</p>
            {tender.documentUrls[0] ? <p>Unterlagen: <a href={tender.documentUrls[0]}>{tender.documentUrls[0]}</a></p> : <p className="muted">Kein öffentlicher Dokumentenlink. Login-Portale bleiben Stub, bis der Adapter steht.</p>}
          </section>
          <section className="card">
            <h2>Eignung und Nachweise</h2>
            {risks.map((line) => <p className="callout" key={line}>{line}</p>)}
            <table>
              <thead>
                <tr><th>Anforderung</th>{suppliers.map((name) => <th key={name}>{name}</th>)}</tr>
              </thead>
              <tbody>
                {tender.requirements.map((req) => (
                  <tr key={req.id}>
                    <td>{req.title}{req.exclusionRisk ? <div className="danger">Ausschlussrisiko</div> : null}<div className="muted">{req.snippet}</div></td>
                    {suppliers.map((name) => {
                      const match = req.matches.find((item) => item.supplier.name === name);
                      return <td key={name}><span className={`pill ${match?.status === "ERFUELLT" ? "ok" : match?.status === "NICHT_ERFUELLBAR" || match?.status === "ABGELAUFEN" ? "bad" : "warn"}`}>{STATUS_LABEL[match?.status ?? ""] ?? "–"}</span><div className="muted">{match?.note}</div></td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {!tender.requirements.length ? <p className="muted">Im Bekanntmachungstext stehen noch keine einzelnen Nachweise. Der TED-Import holt die Eignungskriterien aus der Search-API.</p> : null}
          </section>
          <section className="card">
            <h2>Lieferstellen</h2>
            <table>
              <thead><tr><th>Stelle</th><th>Ort</th><th>Zähler</th><th>kWh/a</th></tr></thead>
              <tbody>
                {tender.points.map((point) => (
                  <tr key={point.id}><td>{point.name}<div className="muted">{point.energy}</div></td><td>{point.postcode} {point.city}</td><td>{point.meterNumber}</td><td>{formatNumber(point.annualKwh, 0)}</td></tr>
                ))}
              </tbody>
            </table>
            {!tender.points.length ? <p className="muted">Noch keine Liste. Der Beispiel-Durchlauf erzeugt die Excel aus den Seed-Unterlagen.</p> : null}
          </section>
        </div>
        <div className="stack">
          <section className="card">
            <h2>Partner</h2>
            {(fit?.suppliers ?? []).map((item) => (
              <p key={item.name}><strong>{item.name}</strong> <span className={scoreClass(item.score, item.hardFail)}>{item.hardFail ? "nicht erfüllbar" : item.score}</span><br /><span className="muted">{item.summary}</span></p>
            ))}
          </section>
          <section className="card">
            <h2>FEG-Entwurf und Fragenkatalog</h2>
            <p className="muted">Entwurf an den Workspace und Fragen an {FEG_CONTACT.name} ({FEG_CONTACT.email}). Nichts davon wird von selbst verschickt oder in feg.tools abgesendet.</p>
            <div className="row">
              <a className="button ghost" href={`/api/tenders/${tender.id}/katalog.eml`}>E-Mail-Entwurf</a>
              <a className="button ghost" href={`/api/tenders/${tender.id}/katalog.pdf`}>PDF</a>
              <ApiButton href={`/api/tenders/${tender.id}/feg-entwurf`} label="In feg.tools als Entwurf füllen" ghost />
            </div>
            <CatalogForm
              tenderId={tender.id}
              suppliers={partner.map((item) => ({ id: item.id, name: item.name }))}
              requirements={tender.requirements.map((item) => ({ category: item.category, title: item.title }))}
              initial={answers}
            />
          </section>
          <section className="card">
            <h2>Anfrage</h2>
            {payload ? (
              <>
                <p>{payload.angebotswuensche?.preisart}, Grünstrom {payload.angebotswuensche?.gruenstromPct} %, {payload.angebotswuensche?.bindefrist}.</p>
                {payload.fehlendeNachweise?.length ? <p className="callout warn">An den Lieferanten: {payload.fehlendeNachweise.join("; ")}</p> : null}
                <pre className="muted" style={{ whiteSpace: "pre-wrap" }}>{payload.email?.body}</pre>
              </>
            ) : <p className="muted">Noch kein Entwurf.</p>}
          </section>
          <section className="card">
            <h2>Angebot und Freigabe</h2>
            {offer ? <p>Arbeitspreis {formatNumber(offer.workPriceCtKwh)} ct/kWh, Grundpreis {formatNumber(offer.basePriceEurMonth)} €/Monat. Unterschrift und andere Lücken bleiben markiert.</p> : <p className="muted">Noch kein Preis.</p>}
            {submission ? (
              <>
                <p>Status: <strong>{submission.status}</strong></p>
                <p><Link href={`/freigabe/${submission.approvalToken}`}>Freigabe öffnen</Link></p>
                <p className="muted">Ohne diese Freigabe geht nichts an ein Portal.</p>
              </>
            ) : null}
          </section>
          {steps.length ? (
            <section className="card">
              <h2>Letzter Lauf</h2>
              {steps.map((step) => <p key={step.step}><strong>{step.step}:</strong> {step.note}</p>)}
            </section>
          ) : null}
          {tender.documents.length ? (
            <section className="card">
              <h2>Unterlagen</h2>
              {tender.documents.map((doc) => <p key={doc.id}>{doc.filename}<br /><span className="muted">{doc.kind}</span></p>)}
            </section>
          ) : null}
        </div>
      </div>
    </Shell>
  );
}
