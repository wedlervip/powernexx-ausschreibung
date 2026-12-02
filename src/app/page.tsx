import Link from "next/link";
import { prisma } from "@/lib/db";
import { Shell } from "@/components/shell";
import { ApiButton } from "@/components/actions";
import { formatDate, formatGwh } from "@/lib/format";
import { deadlineLabel, energyClass, scoreClass } from "@/lib/ui";

export default async function HomePage() {
  const now = new Date();
  const week = new Date(now.getTime() + 7 * 86_400_000);
  const [open, soon, waiting, evidence, leads, latest] = await Promise.all([
    prisma.tender.count({ where: { included: true, hardFail: false } }),
    prisma.tender.count({ where: { included: true, deadline: { gte: now, lte: week } } }),
    prisma.submission.count({ where: { status: "WARTET_AUF_FREIGABE" } }),
    prisma.watchEvent.count({ where: { kind: "NACHWEIS", read: false } }),
    prisma.acquisitionLead.count({ where: { status: "OFFEN" } }),
    prisma.tender.findMany({ where: { included: true }, orderBy: { deadline: "asc" }, take: 6 }),
  ]);
  return (
    <Shell current="/">
      <h1>Was heute auf dem Tisch liegt</h1>
      <p className="lead">Öffentliche Strom- und Gaslieferungen, an denen du über die Partnerlieferanten teilnehmen kannst. Die Grenze liegt bei 10 GWh je Energieart.</p>
      <div className="grid">
        <div className="stat"><span>Passende Verfahren</span><b>{open}</b></div>
        <div className="stat"><span>Frist in 7 Tagen</span><b>{soon}</b></div>
        <div className="stat"><span>Freigaben offen</span><b>{waiting}</b></div>
        <div className="stat"><span>Akquise-Chancen</span><b>{leads}</b></div>
      </div>
      <div className="row" style={{ marginBottom: 18 }}>
        <ApiButton href="/api/import/ted" label="TED jetzt einlesen" />
        <ApiButton href="/api/import/bund" label="service.bund.de" ghost />
        <ApiButton href="/api/watch/scan" label="Fristen prüfen" ghost />
      </div>
      {evidence > 0 ? <p className="callout warn">{evidence} Hinweis(e) zu Nachweisen. Schau in die Bibliothek, bevor ein Angebot rausgeht.</p> : null}
      <div className="card">
        <h2>Nächste Fristen</h2>
        <table>
          <thead>
            <tr><th>Frist</th><th>Auftraggeber</th><th>Gegenstand</th><th>Menge</th><th>Fit</th></tr>
          </thead>
          <tbody>
            {latest.map((tender) => (
              <tr key={tender.id}>
                <td>{formatDate(tender.deadline)}<div className="muted">{deadlineLabel(tender.deadline)}</div></td>
                <td>{tender.buyer}</td>
                <td><Link href={`/ausschreibungen/${tender.id}`}>{tender.title}</Link><div className={energyClass(tender.energy)}>{tender.energy}</div></td>
                <td>{formatGwh(tender.volumeGwh)}</td>
                <td className={scoreClass(tender.fitScore, tender.hardFail)}>{tender.hardFail ? "raus" : tender.fitScore ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
