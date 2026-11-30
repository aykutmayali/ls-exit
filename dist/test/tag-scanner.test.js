import assert from "node:assert/strict";
import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, before, after } from "node:test";
import { fileURLToPath } from "node:url";
import { formatTagMarkdownReport, scanTags } from "../src/index.js";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
describe("scanTags", () => {
    let tempRepoPath;
    before(() => {
        tempRepoPath = fs.mkdtempSync(path.join(os.tmpdir(), "ls-exit-tag-test-"));
        execSync("git init", { cwd: tempRepoPath, stdio: "pipe" });
        execSync("git config user.email 'test@test.com'", { cwd: tempRepoPath, stdio: "pipe" });
        execSync("git config user.name 'Test'", { cwd: tempRepoPath, stdio: "pipe" });
        fs.writeFileSync(path.join(tempRepoPath, "clean.js"), 'export const greeting = "Hello World";\n');
        execSync("git add . && git commit -m 'v0.1.0 - initial'", { cwd: tempRepoPath, stdio: "pipe" });
        execSync("git tag v0.1.0", { cwd: tempRepoPath, stdio: "pipe" });
        fs.writeFileSync(path.join(tempRepoPath, "billing.ts"), `
import { lemonSqueezySetup } from "@lemonsqueezy/lemonsqueezy.js";

export async function validateLicense(key: string) {
  const response = await fetch("https://api.lemonsqueezy.com/v1/licenses/validate", {
    method: "POST",
    body: JSON.stringify({ license_key: key })
  });
  return response.json();
}

export function handleWebhook(event: any) {
  if (event.event_name === "order_created") {
    console.log("Order received");
  }
}
`);
        fs.writeFileSync(path.join(tempRepoPath, ".env"), "LEMONSQUEEZY_API_KEY=sk_live_xxx\nLEMONSQUEEZY_WEBHOOK_SECRET=whsec_xxx\n");
        execSync("git add . && git commit -m 'v1.0.0 - add billing'", { cwd: tempRepoPath, stdio: "pipe" });
        execSync("git tag v1.0.0", { cwd: tempRepoPath, stdio: "pipe" });
        fs.writeFileSync(path.join(tempRepoPath, "billing.ts"), `
// Migrated to Polar
import { Polar } from "@polar-sh/sdk";

export async function checkLicenseKey(key: string) {
  const polar = new Polar({ accessToken: process.env.POLAR_ACCESS_TOKEN });
  return polar.customerPortal.licenseKeys.validate({ key });
}
`);
        fs.writeFileSync(path.join(tempRepoPath, ".env"), "POLAR_ACCESS_TOKEN=pat_xxx\nPOLAR_WEBHOOK_SECRET=whsec_xxx\n");
        execSync("git add . && git commit -m 'v2.0.0 - migrate to Polar'", { cwd: tempRepoPath, stdio: "pipe" });
        execSync("git tag v2.0.0", { cwd: tempRepoPath, stdio: "pipe" });
    });
    after(() => {
        try {
            fs.rmSync(tempRepoPath, { recursive: true, force: true });
        }
        catch { }
    });
    it("scans all tags and identifies which versions have Lemon Squeezy", () => {
        const report = scanTags({
            rootPath: tempRepoPath,
            targetProvider: "polar"
        });
        assert.equal(report.summary.tagsScanned, 3);
        assert.equal(report.summary.tagsWithFindings, 1, "Only v1.0.0 should have LS findings");
        const v010 = report.tags.find(t => t.tag === "v0.1.0");
        assert.ok(v010);
        assert.equal(v010.summary.hasLemonSqueezy, false);
        const v100 = report.tags.find(t => t.tag === "v1.0.0");
        assert.ok(v100);
        assert.equal(v100.summary.hasLemonSqueezy, true);
        assert.ok(v100.summary.bySeverity.critical > 0, "v1.0.0 should have critical findings");
        const v200 = report.tags.find(t => t.tag === "v2.0.0");
        assert.ok(v200);
        assert.equal(v200.summary.hasLemonSqueezy, false);
    });
    it("filters tags by pattern", () => {
        const report = scanTags({
            rootPath: tempRepoPath,
            tagPattern: "v1.*"
        });
        assert.equal(report.summary.tagsScanned, 1);
        assert.equal(report.tags[0].tag, "v1.0.0");
        assert.equal(report.tags[0].summary.hasLemonSqueezy, true);
    });
    it("generates valid Markdown report with per-tag table", () => {
        const report = scanTags({ rootPath: tempRepoPath });
        const md = formatTagMarkdownReport(report);
        assert.match(md, /ls-exit Git Tag Scan Report/);
        assert.match(md, /Per-Tag Results/);
        assert.match(md, /v0\.1\.0/);
        assert.match(md, /v1\.0\.0/);
        assert.match(md, /v2\.0\.0/);
        assert.match(md, /Recommended Actions/);
    });
    it("CLI scan --tags outputs correct report", () => {
        const cliPath = path.join(REPO_ROOT, "dist", "src", "cli.js");
        const res = spawnSync(process.execPath, [cliPath, "scan", tempRepoPath, "--tags", "--format", "json"], { encoding: "utf8" });
        assert.equal(res.status, 0);
        const parsed = JSON.parse(res.stdout);
        assert.equal(parsed.schemaVersion, "1.0.0");
        assert.equal(parsed.summary.tagsScanned, 3);
    });
    it("CLI scan --tags with pattern filters correctly", () => {
        const cliPath = path.join(REPO_ROOT, "dist", "src", "cli.js");
        const res = spawnSync(process.execPath, [cliPath, "scan", tempRepoPath, "--tags", "v2.*", "--format", "json"], { encoding: "utf8" });
        assert.equal(res.status, 0);
        const parsed = JSON.parse(res.stdout);
        assert.equal(parsed.summary.tagsScanned, 1);
        assert.equal(parsed.tags[0].tag, "v2.0.0");
    });
    it("CLI scan --tags --fail-on critical exits 1 when LS found", () => {
        const cliPath = path.join(REPO_ROOT, "dist", "src", "cli.js");
        const res = spawnSync(process.execPath, [cliPath, "scan", tempRepoPath, "--tags", "v1.*", "--fail-on", "critical"], { encoding: "utf8" });
        assert.equal(res.status, 1, "Should fail when critical findings exist in tagged release");
    });
    it("throws error for non-git directory", () => {
        const nonGitPath = fs.mkdtempSync(path.join(os.tmpdir(), "ls-exit-nongit-"));
        try {
            assert.throws(() => scanTags({ rootPath: nonGitPath }), /not a git repository/i);
        }
        finally {
            fs.rmSync(nonGitPath, { recursive: true, force: true });
        }
    });
});
//# sourceMappingURL=tag-scanner.test.js.map