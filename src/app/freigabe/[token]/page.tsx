import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { Shell } from "@/components/shell";
import { ApprovalForm } from "@/components/actions";
import { formatDate, formatNumber } from "@/lib/format";

export default async function ApprovalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const submission = await prisma.submission.findUnique({
    where: { approvalToken: token },
    include: { tender: true, offer: true },
  });
  if (!submission) notFound();
  const summary = submission.summary as {
    warnings?: string[];
    blockers?: string[];
    missingFields?: { label: string }[];
    files?: string[];
    workPriceCtKwh?: number;
    basePriceEurMonth?: number;
    supplier?: string;
  };
  const result = submission.submitResult as { message?: string; submitted?: boolean; stub?: boolean } | null;
  return (
    <Shell current="/ueberwachung">
      <h1>Freigabe vor dem Absenden</h1>
      <p className="lead">Das ist die rechtsverbindliche Erklärung des Bieters. Solange du nicht freigibst, bleibt das Paket liegen. Ein Nachweis, eine Checkliste oder ein Entwurf können diese Stufe nicht überspringen.</p>
      <div className="card">
        <h2>{submission.tender.title}</h2>
        <p>{submission.tender.buyer}</p>
        <p>Frist {formatDate(submission.tender.deadline)} {submission.tender.deadlineTime}</p>
        <p>Lieferant {summary.supplier}. Arbeitspreis {formatNumber(summary.workPriceCtKwh)} ct/kWh, Grundpreis {formatNumber(summary.basePriceEurMonth)} € im Monat.</p>
        <p>Status: <strong>{submission.status}</strong></p>
        {summary.files?.length ? <p>Dateien: {summary.files.join(", ")}</p> : null}
        {summary.warnings?.length ? <div className="callout warn">{summary.warnings.map((line) => <p key={line}>{line}</p>)}</div> : null}
        {summary.missingFields?.length ? <p>Im Preisblatt markiert: {summary.missingFields.map((item) => item.label).join(", ")}</p> : null}
        {summary.blockers?.length ? <div className="callout">{summary.blockers.map((line) => <p key={line}>{line}</p>)}</div> : null}
        {submission.status === "WARTET_AUF_FREIGABE" ? <ApprovalForm token={token} /> : null}
        {result?.message ? <p>{result.message}</p> : null}
        {submission.status === "ABGELEHNT" ? <p>Abgelehnt. Es wurde nichts übergeben.</p> : null}
      </div>
    </Shell>
  );
}
