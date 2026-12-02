import Link from "next/link";
import { prisma } from "@/lib/db";
import { Shell } from "@/components/shell";
import { ApiButton } from "@/components/actions";
import { formatDateTime } from "@/lib/format";

export default async function WatchPage() {
  const events = await prisma.watchEvent.findMany({ orderBy: { createdAt: "desc" }, take: 80, include: { tender: true } });
  return (
    <Shell current="/ueberwachung">
      <h1>Fristen und Veränderungen</h1>
      <p className="lead">Angebotsfristen, ablaufende Nachweise, geänderte Bekanntmachungen und die Wartezeit auf die Bieterinformation nach § 134 GWB. Bieterfragen aus dem Portal kommen erst mit dem jeweiligen Adapter.</p>
      <ApiButton href="/api/watch/scan" label="Jetzt prüfen" />
      <div className="stack" style={{ marginTop: 16 }}>
        {events.map((event) => (
          <article className="card" key={event.id}>
            <span className={`pill ${event.severity === "bad" ? "bad" : event.severity === "warn" ? "warn" : "ok"}`}>{event.kind}</span>
            <h2 style={{ marginTop: 8 }}>{event.tender ? <Link href={`/ausschreibungen/${event.tenderId}`}>{event.title}</Link> : event.title}</h2>
            <p className="muted">{event.detail}</p>
            <p className="muted">{formatDateTime(event.createdAt)}</p>
          </article>
        ))}
        {!events.length ? <p>Noch keine Hinweise. Der tägliche Lauf legt sie an.</p> : null}
      </div>
    </Shell>
  );
}
