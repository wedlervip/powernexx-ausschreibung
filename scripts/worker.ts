import { ensureDailyJobs, processNextJob } from "../src/lib/jobs/worker";

async function loop() {
  try {
    await ensureDailyJobs();
    const did = await processNextJob();
    setTimeout(loop, did ? 300 : 8000);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    setTimeout(loop, 15000);
  }
}

console.log("PowerNexx Worker gestartet.");
loop();
