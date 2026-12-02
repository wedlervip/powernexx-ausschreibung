import Link from "next/link";
import { prisma } from "@/lib/db";
import { Shell } from "@/components/shell";
import { formatDate, formatGwh } from "@/lib/format";
import { deadlineLabel, energyClass, scoreClass } from "@/lib/ui";

export default async function ListPage({ searchParams }: { searchParams: Promise<{ q?: string; energie?: string; alle?: string }> }) {
  const query = await searchParams;
  const q = query.q?.trim();
  const rows = await prisma.tender.findMany({
    where: {
      included: query.alle === "1" ? undefined : true,
      ...(query.energie ? { energy: query.energie } : {}),
      ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { buyer: { contains: q, mode: "insensitive" } }, { externalId: { contains: q, mode: "insensitive" } }] } : {}),
    },
    orderBy: [{ deadline: "asc" }],
    take: 300,
  });
  return (
    <Shell current="/ausschreibungen">
      <h1>Ausschreibungen</h1>
      <p className="lead">{rows.length} Verfahren in dieser Ansicht. Ausgefiltert bleiben PV, Baustrom, Elektroinstallation, Tankkarten und Netzpacht.</p>
      <form className="filters" method="get">
        <input name="q" defaultValue={q} placeholder="Auftraggeber, Titel oder ID" />
        <select name="energie" defaultValue={query.energie || ""}>
          <option value="">Strom und Gas</option>
          <option value="STROM">Strom</option>
          <option value="GAS">Gas</option>
          <option value="BEIDE">Beides</option>
        </select>
        <label className="muted"><input type="checkbox" name="alle" value="1" defaultChecked={query.alle === "1"} /> auch Ausgeschiedene</label>
        <button type="submit">Filtern</button>
      </form>
      <div className="card">
        <table>
          <thead>
            <tr><th>Frist</th><th>Quelle</th><th>Auftraggeber</th><th>Gegenstand</th><th>Menge</th><th>Fit</th></tr>
          </thead>
          <tbody>
            {rows.map((tender) => (
              <tr key={tender.id}>
                <td>{formatDate(tender.deadline)}<div className="muted">{deadlineLabel(tender.deadline)} {tender.deadlineTime}</div></td>
                <td>{tender.source}{tender.example ? <div className="pill">Beispiel</div> : null}</td>
                <td>{tender.buyer}<div className="muted">{tender.buyerPostcode} {tender.buyerCity}</div></td>
                <td>
                  <Link href={`/ausschreibungen/${tender.id}`}>{tender.title}</Link>
                  <div className={energyClass(tender.energy)}>{tender.energy}</div>
                  {tender.filterReason ? <div className="muted">{tender.filterReason}</div> : null}
                </td>
                <td>{formatGwh(tender.volumeGwh)}<div className="muted">{tender.deliveryPointCount ? `${tender.deliveryPointCount} Stellen` : ""}</div></td>
                <td className={scoreClass(tender.fitScore, tender.hardFail)}>{tender.hardFail ? "raus" : tender.fitScore ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
