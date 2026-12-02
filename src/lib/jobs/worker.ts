import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { redact } from "@/lib/format";
import { importTed } from "@/lib/ted/import-run";
import { importBund } from "@/lib/bund/import-run";
import { scanAwards } from "@/lib/acquisition/scan";
import { scanDeadlines, scanEvidenceReminders } from "@/lib/monitor/scan";
import { runExamplePipeline } from "@/lib/pipeline/example";
import { berlinToday } from "@/lib/format";

export async function enqueue(type: string, payload: Record<string, unknown> = {}) {
  return prisma.job.create({ data: { type, payload: payload as Prisma.InputJsonValue, status: "PENDING" } });
}

export async function ensureDailyJobs() {
  const due = await prisma.job.findFirst({ where: { type: "ted.import", status: { in: ["PENDING", "RUNNING"] } } });
  const last = await prisma.appSetting.findUnique({ where: { key: "ted.lastImport" } });
  const at = last && typeof last.value === "object" && last.value && "at" in last.value ? String((last.value as { at: string }).at) : "";
  const old = !at || Date.now() - new Date(at).getTime() > 20 * 60 * 60 * 1000;
  if (!due && old) await enqueue("ted.import", { day: berlinToday() });
  const bundDue = await prisma.job.findFirst({ where: { type: "bund.import", status: { in: ["PENDING", "RUNNING"] } } });
  if (!bundDue && old) await enqueue("bund.import");
  const watchDue = await prisma.job.findFirst({ where: { type: "watch.scan", status: { in: ["PENDING", "RUNNING"] } } });
  if (!watchDue) await enqueue("watch.scan");
}

export async function processNextJob(): Promise<boolean> {
  const job = await prisma.job.findFirst({ where: { status: "PENDING", runAt: { lte: new Date() } }, orderBy: { createdAt: "asc" } });
  if (!job) return false;
  const locked = await prisma.job.updateMany({ where: { id: job.id, status: "PENDING" }, data: { status: "RUNNING", lockedAt: new Date(), attempts: { increment: 1 } } });
  if (!locked.count) return false;
  try {
    const result = await runJob(job.type, job.payload as Record<string, unknown>);
    await prisma.job.update({ where: { id: job.id }, data: { status: "DONE", finishedAt: new Date(), result: result as Prisma.InputJsonValue } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Job fehlgeschlagen";
    const again = job.attempts + 1 < job.maxAttempts;
    await prisma.job.update({
      where: { id: job.id },
      data: {
        status: again ? "PENDING" : "FAILED",
        lastError: message.slice(0, 1000),
        runAt: new Date(Date.now() + 60_000),
        result: redact({ message }) as Prisma.InputJsonValue,
      },
    });
  }
  return true;
}

async function runJob(type: string, payload: Record<string, unknown>) {
  if (type === "ted.import") return importTed(typeof payload.day === "string" ? payload.day : undefined);
  if (type === "bund.import") return importBund();
  if (type === "awards.scan") {
    const since = new Date(Date.now() - 1000 * 60 * 60 * 24 * 180);
    const iso = since.toISOString().slice(0, 10);
    return scanAwards(iso);
  }
  if (type === "watch.scan") {
    const deadlines = await scanDeadlines();
    const evidence = await scanEvidenceReminders();
    return { deadlines, evidence };
  }
  if (type === "pipeline.example") return runExamplePipeline({ playwright: Boolean(payload.playwright) });
  throw new Error(`Unbekannter Job ${type}`);
}
