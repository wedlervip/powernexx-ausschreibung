import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/db";
import { COMPANY } from "@/lib/company";
import { formatDate } from "@/lib/format";
import { approvalBlockers, assertApproved } from "@/lib/approval/gate";
import { getPortal } from "@/lib/portals/registry";
import { dispatchEvent, sendMail } from "@/lib/notify/dispatch";

export function newApprovalToken(): string {
  return randomBytes(24).toString("hex");
}

export async function notifyApproval(submissionId: string) {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: { tender: true, offer: true },
  });
  if (!submission) throw new Error("Freigabe nicht gefunden.");
  const base = process.env.APP_BASE_URL || "http://127.0.0.1:3000";
  const url = `${base}/freigabe/${submission.approvalToken}`;
  const summary = submission.summary as { warnings?: string[]; blockers?: string[]; workPriceCtKwh?: number | null };
  const text = [
    `Hallo ${COMPANY.person.split(" ")[0]},`,
    "",
    "ein Angebot liegt zur Freigabe bereit. Ohne deine Freigabe wird nichts abgesendet und nichts ins Vergabeportal geladen.",
    "",
    `Auftraggeber: ${submission.tender.buyer}`,
    `Gegenstand: ${submission.tender.title}`,
    `Frist: ${formatDate(submission.tender.deadline)} ${submission.tender.deadlineTime}`.trim(),
    summary.workPriceCtKwh != null ? `Arbeitspreis: ${summary.workPriceCtKwh} ct/kWh` : "",
    summary.warnings?.length ? `Offene Punkte:\n${summary.warnings.map((w) => `- ${w}`).join("\n")}` : "Keine offenen Nachweislücken im Auszug.",
    summary.blockers?.length ? `Ausschlussgründe:\n${summary.blockers.map((w) => `- ${w}`).join("\n")}` : "",
    "",
    `Freigabe ansehen: ${url}`,
    "",
    "Das Absenden ist eine rechtsverbindliche Erklärung des Bieters.",
  ]
    .filter(Boolean)
    .join("\n");
  const mail = await sendMail(process.env.NOTIFY_EMAIL || COMPANY.email, `Freigabe: ${submission.tender.buyer}`, text);
  await dispatchEvent("submission.approval_requested", {
    submissionId: submission.id,
    tenderId: submission.tenderId,
    buyer: submission.tender.buyer,
    url,
    warnings: summary.warnings ?? [],
    blockers: summary.blockers ?? [],
  });
  await prisma.submission.update({ where: { id: submission.id }, data: { notifiedAt: new Date(), status: "WARTET_AUF_FREIGABE" } });
  await prisma.watchEvent.create({
    data: {
      tenderId: submission.tenderId,
      kind: "FREIGABE",
      severity: "warn",
      title: `Freigabe offen: ${submission.tender.title}`,
      detail: mail.note,
      dedupeKey: `approval:${submission.id}`,
    },
  });
  return { url, mail };
}

export async function approveByToken(token: string, name: string) {
  const submission = await prisma.submission.findUnique({
    where: { approvalToken: token },
    include: { tender: true, offer: true },
  });
  if (!submission) throw new Error("Freigabe-Link ist ungültig.");
  if (submission.status === "ABGELEHNT") throw new Error("Diese Freigabe wurde abgelehnt.");
  if (submission.status === "ABGEGEBEN") return { submission, already: true };
  const matches = await prisma.evidenceMatch.findMany({
    where: { tenderId: submission.tenderId, supplierId: submission.supplierId },
    include: { requirement: true },
  });
  const blockers = approvalBlockers({
    hardFail: submission.tender.hardFail,
    summary: submission.tender.fitSummary,
    matches: matches.map((m) => ({
      title: m.requirement.title,
      status: m.status,
      note: m.note,
      exclusionRisk: m.requirement.exclusionRisk,
    })),
  });
  if (blockers.length) {
    const error = new Error(blockers.join(" "));
    (error as Error & { status: number }).status = 409;
    throw error;
  }
  if (submission.status !== "FREIGEGEBEN") {
    await prisma.submission.update({
      where: { id: submission.id },
      data: { status: "FREIGEGEBEN", approvedAt: new Date(), approvedBy: name || COMPANY.person },
    });
  }
  const fresh = await prisma.submission.findUniqueOrThrow({ where: { id: submission.id }, include: { offer: true, tender: true } });
  assertApproved(fresh.status);
  const portal = getPortal(fresh.portalId);
  if (!portal || portal.status !== "ready" || !portal.submitBid) {
    const message = portal?.documentation ?? "Kein Portal-Adapter.";
    await prisma.submission.update({
      where: { id: fresh.id },
      data: { submitResult: { submitted: false, stub: true, message } },
    });
    await dispatchEvent("submission.approved", { submissionId: fresh.id, submitted: false, stub: true });
    return { submission: await prisma.submission.findUniqueOrThrow({ where: { id: fresh.id } }), already: false, submitted: false, stub: true, message };
  }
  const files = await loadFiles(fresh.offer.filledSheetPath, fresh.offer.declarationsPath);
  const targetDir = path.join(process.cwd(), "data", "storage", "abgaben", fresh.id);
  const result = await portal.submitBid({ files, targetDir });
  if (result.submitted) {
    await prisma.submission.update({
      where: { id: fresh.id },
      data: { status: "ABGEGEBEN", submittedAt: new Date(), submitResult: result },
    });
    await prisma.tender.update({ where: { id: fresh.tenderId }, data: { status: "ABGEGEBEN" } });
  } else {
    await prisma.submission.update({ where: { id: fresh.id }, data: { submitResult: result } });
  }
  await dispatchEvent("submission.submitted", { submissionId: fresh.id, submitted: result.submitted });
  return { submission: await prisma.submission.findUniqueOrThrow({ where: { id: fresh.id } }), already: false, submitted: result.submitted, stub: false, message: result.message };
}

export async function rejectByToken(token: string, reason: string) {
  const submission = await prisma.submission.findUnique({ where: { approvalToken: token } });
  if (!submission) throw new Error("Freigabe-Link ist ungültig.");
  if (submission.status === "ABGEGEBEN") throw new Error("Das Angebot ist schon abgegeben.");
  return prisma.submission.update({
    where: { id: submission.id },
    data: { status: "ABGELEHNT", rejectedAt: new Date(), rejectReason: reason || "Abgelehnt." },
  });
}

async function loadFiles(sheet: string, declarations: string) {
  const files = [];
  for (const filePath of [sheet, declarations]) {
    if (!filePath) continue;
    const bytes = await readFile(filePath);
    files.push({ filename: path.basename(filePath), bytes });
  }
  return files;
}
