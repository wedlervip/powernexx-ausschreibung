import { prepareIncludedBriefs } from "../src/lib/feg/prepare";

async function main() {
  const count = await prepareIncludedBriefs();
  console.log(`FEG-Entwürfe und Fragenkataloge: ${count}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
