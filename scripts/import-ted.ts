import { importTed } from "../src/lib/ted/import-run";

async function main() {
  const result = await importTed(process.argv[2]);
  console.log(JSON.stringify({ stats: result.stats, created: result.created, updated: result.updated, total: result.total, changed: result.changed }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
