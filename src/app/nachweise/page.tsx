import { prisma } from "@/lib/db";
import { Shell } from "@/components/shell";
import { categoryLabel } from "@/lib/eligibility/catalog";
import { evidenceFreshness } from "@/lib/eligibility/match";
import { formatDate } from "@/lib/format";

export default async function EvidencePage() {
  const docs = await prisma.evidenceDocument.findMany({ include: { supplier: true }, orderBy: [{ supplierId: "asc" }, { category: "asc" }] });
  const now = new Date();
  return (
    <Shell current="/nachweise">
      <h1>Nachweis-Bibliothek</h1>
      <p className="lead">Pro Lieferant liegen die Unterlagen mit Gültigkeit. Ein Gewerbezentralregisterauszug gilt hier höchstens 90 Tage. Abgelaufene Stücke kommen in die Anfrage und senken den Fit.</p>
      <div className="card">
        <table>
          <thead><tr><th>Lieferant</th><th>Nachweis</th><th>Ausgestellt</th><th>Gültig bis / Alter</th><th>Stand</th></tr></thead>
          <tbody>
            {docs.map((doc) => {
              const state = evidenceFreshness(doc, now, doc.maxAgeDays);
              return (
                <tr key={doc.id}>
                  <td>{doc.supplier.name}</td>
                  <td>{doc.title}<div className="muted">{categoryLabel(doc.category)}</div></td>
                  <td>{formatDate(doc.issuedAt)}</td>
                  <td>{formatDate(doc.validUntil)}{doc.maxAgeDays ? <div className="muted">höchstens {doc.maxAgeDays} Tage alt</div> : null}</td>
                  <td><span className={`pill ${state === "GUELTIG" ? "ok" : state === "ABGELAUFEN" ? "bad" : "warn"}`}>{state === "GUELTIG" ? "gültig" : state === "ABGELAUFEN" ? "abgelaufen" : "läuft ab"}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
