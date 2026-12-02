import { prisma } from "@/lib/db";
import { Shell } from "@/components/shell";
import { ApiButton } from "@/components/actions";
import { formatDate, formatGwh, formatNumber } from "@/lib/format";

export default async function AcquisitionPage() {
  const leads = await prisma.acquisitionLead.findMany({ orderBy: { contractEnd: "asc" }, take: 80 });
  const awards = await prisma.awardNotice.findMany({ orderBy: { publicationDate: "desc" }, take: 12 });
  return (
    <Shell current="/akquise">
      <h1>Verträge, die auslaufen</h1>
      <p className="lead">Aus Vergabebekanntmachungen wird das Laufzeitende gelesen. Diesen Auftraggebern kannst du die nächste Ausschreibung als Dienstleistung anbieten.</p>
      <ApiButton href="/api/acquisition/scan" label="TED-Zuschläge lesen" />
      <div className="card" style={{ marginTop: 16 }}>
        <table>
          <thead><tr><th>Ende</th><th>Auftraggeber</th><th>Energie</th><th>Menge</th><th>Zuschlag</th><th>ct/kWh</th></tr></thead>
          <tbody>
            {leads.map((lead) => (
              <tr key={lead.id}>
                <td>{formatDate(lead.contractEnd)}{lead.example ? <div className="pill">Beispiel</div> : null}</td>
                <td>{lead.buyer}<div className="muted">{lead.winner}</div></td>
                <td>{lead.energy}</td>
                <td>{formatGwh(lead.volumeGwh)}</td>
                <td>{lead.awardValueEur ? `${formatNumber(lead.awardValueEur, 0)} €` : "–"}<div className="muted">{lead.offerCount ? `${lead.offerCount} Angebote` : ""}</div></td>
                <td>{lead.ctPerKwh ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 style={{ marginTop: 22 }}>Zuletzt gelesene Zuschläge</h2>
      <div className="card">
        {awards.map((award) => (
          <p key={award.id}><a href={award.noticeUrl}>{award.title}</a><br /><span className="muted">{award.buyer} · {award.winner || "Gewinner offen"} · {formatDate(award.publicationDate)}</span></p>
        ))}
        {!awards.length ? <p className="muted">Noch keine Vergabebekanntmachung. Der Scan holt die letzten Monate von TED.</p> : null}
      </div>
    </Shell>
  );
}
