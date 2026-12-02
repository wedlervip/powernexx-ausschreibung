import { prisma } from "@/lib/db";
import { Shell } from "@/components/shell";
import { COMPANY } from "@/lib/company";
import { credentialsKeyConfigured } from "@/lib/crypto/credentials";
import { formatDateTime } from "@/lib/format";

export default async function SettingsPage() {
  const [ted, bund, jobs, hooks] = await Promise.all([
    prisma.appSetting.findUnique({ where: { key: "ted.lastImport" } }),
    prisma.appSetting.findUnique({ where: { key: "bund.lastImport" } }),
    prisma.job.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
    prisma.webhookDelivery.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  return (
    <Shell current="/einstellungen">
      <h1>Einstellungen</h1>
      <div className="split">
        <section className="card">
          <h2>Absender</h2>
          <p>{COMPANY.name}<br />{COMPANY.person}<br />{COMPANY.street}<br />{COMPANY.postcode} {COMPANY.city}<br />Tel. {COMPANY.phone}<br />{COMPANY.email}</p>
          <p className="muted">Vertriebspartner von {COMPANY.partnerOf}. Oberfläche duzt dich, Schreiben an Auftraggeber und Lieferanten bleiben beim Sie.</p>
        </section>
        <section className="card">
          <h2>Sicherheit</h2>
          <p>Schlüssel für Portal-Zugänge: {credentialsKeyConfigured() ? "gesetzt" : "Entwicklungs-Schlüssel, bitte CREDENTIALS_KEY setzen."}</p>
          <p>API-Schlüssel: {process.env.API_KEY ? "aktiv" : "aus, lokal offen."}</p>
          <p>SMTP: {process.env.SMTP_HOST ? process.env.SMTP_HOST : "nicht gesetzt, Freigaben bleiben in der Anwendung."}</p>
          <p>FEG: {process.env.FEG_BASE_URL || "lokaler Nachbau, nichts wird an den Workspace gesendet."}</p>
          <p><a href="/api/openapi">Schnittstellenbeschreibung</a> · <a href="/api/export/tenders">CSV</a></p>
        </section>
      </div>
      <section className="card" style={{ marginTop: 14 }}>
        <h2>Letzte Importe</h2>
        <p>TED: {ted ? formatDateTime((ted.value as { at?: string }).at) : "noch keiner"}</p>
        <p>Bund: {bund ? formatDateTime((bund.value as { at?: string }).at) : "noch keiner"}</p>
      </section>
      <section className="card" style={{ marginTop: 14 }}>
        <h2>Jobs</h2>
        {jobs.map((job) => <p key={job.id}>{job.type} · {job.status} · {job.lastError || "ohne Fehler"}</p>)}
        {!jobs.length ? <p className="muted">Die Warteschlange ist leer. Der Worker stellt den Tagesimport selbst ein.</p> : null}
      </section>
      <section className="card" style={{ marginTop: 14 }}>
        <h2>Webhooks</h2>
        {hooks.map((hook) => <p key={hook.id}>{hook.event} · HTTP {hook.status ?? "–"} · {hook.error}</p>)}
        {!hooks.length ? <p className="muted">Noch keine Zustellung. Terminnexx und das Calling-Dashboard können einen Endpunkt über POST /api/webhooks eintragen.</p> : null}
      </section>
    </Shell>
  );
}
