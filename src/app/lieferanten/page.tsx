import { prisma } from "@/lib/db";
import { Shell } from "@/components/shell";
import { CredentialForm } from "@/components/actions";
import { portalPublicView } from "@/lib/portals/registry";

export default async function SuppliersPage() {
  const suppliers = await prisma.supplier.findMany({ include: { credentials: true }, orderBy: { name: "asc" } });
  const portals = portalPublicView();
  return (
    <Shell current="/lieferanten">
      <h1>Lieferanten und Portale</h1>
      <p className="lead">Die 24 Partner von Future Energy Germany pflegst du hier selbst. Die drei Einträge sind Beispieldaten, keine echten Lieferanten. Zugänge werden verschlüsselt gespeichert und nicht angezeigt.</p>
      <div className="stack">
        {suppliers.map((supplier) => (
          <section className="card" key={supplier.id}>
            <h2>{supplier.name}</h2>
            <p>Bis {supplier.maxGwhStrom} GWh Strom und {supplier.maxGwhGas} GWh Gas. {supplier.greenPower ? "Grünstrom ja." : "Kein Grünstrom."} Kanal: {supplier.channel}. {supplier.email}</p>
            <p className="muted">{supplier.notes}</p>
            <p>{supplier.credentials.length ? supplier.credentials.map((item) => `${item.portalId}: ${item.username} hinterlegt`).join(" · ") : "Noch kein Portalzugang."}</p>
            <CredentialForm supplierId={supplier.id} />
          </section>
        ))}
        <section className="card">
          <h2>Adapter</h2>
          {portals.map((portal) => (
            <p key={portal.id}><strong>{portal.name}</strong> <span className={`pill ${portal.status === "ready" ? "ok" : "warn"}`}>{portal.status === "ready" ? "bereit" : "Stub"}</span><br /><span className="muted">{portal.documentation}</span></p>
          ))}
        </section>
      </div>
    </Shell>
  );
}
