import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const scripts = [
  "deploy/oracle/setup.sh",
  "deploy/oracle/firewall.sh",
  "deploy/oracle/backup.sh",
  "deploy/oracle/keepalive.sh",
];

describe("Oracle-Deploy", () => {
  it("enthält Cloud-init, Dienste und Timer", () => {
    for (const file of [
      "deploy/oracle/cloud-init.yaml",
      "deploy/oracle/Caddyfile",
      "deploy/oracle/powernexx-web.service",
      "deploy/oracle/powernexx-scheduler.service",
      "deploy/oracle/powernexx-scheduler.timer",
      "deploy/oracle/powernexx-backup.timer",
      "deploy/oracle/powernexx-keepalive.timer",
    ]) {
      expect(existsSync(path.join(root, file)), file).toBe(true);
    }
  });

  it("hat ausführbare Shell-Skripte ohne Syntaxfehler", () => {
    for (const file of scripts) {
      execFileSync("bash", ["-n", path.join(root, file)], { stdio: "pipe" });
    }
  });
});
