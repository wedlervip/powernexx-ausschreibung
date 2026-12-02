import { importBund } from "../src/lib/bund/import-run";

async function main() {
  const result = await importBund();
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
