import { importBund } from "../src/lib/bund/import-run";
import { scanAwards } from "../src/lib/acquisition/scan";
import { scanDeadlines, scanEvidenceReminders } from "../src/lib/monitor/scan";
import { importTed } from "../src/lib/ted/import-run";

async function main() {
  const since = new Date(Date.now() - 1000 * 60 * 60 * 24 * 180).toISOString().slice(0, 10);
  const ted = await importTed();
  const bund = await importBund();
  const deadlines = await scanDeadlines();
  const evidence = await scanEvidenceReminders();
  const awards = await scanAwards(since);
  console.log(JSON.stringify({
    ted: { created: ted.created, updated: ted.updated, total: ted.total },
    bund: { created: bund.created, updated: bund.updated },
    deadlines,
    evidence,
    awards: { stored: awards.stored, leads: awards.leads },
  }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
