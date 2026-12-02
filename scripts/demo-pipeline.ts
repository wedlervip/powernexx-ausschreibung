import { runExamplePipeline } from "../src/lib/pipeline/example";

async function main() {
  const result = await runExamplePipeline({ playwright: true });
  console.log(JSON.stringify(result, null, 2));
  if (result.steps.some((step) => !step.ok)) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
