import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it, before } from "node:test";
import { fileURLToPath } from "node:url";
import { formatArtifactMarkdownReport, scanArtifacts } from "../src/index.js";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const FIXTURES_DIR = path.join(REPO_ROOT, "fixtures", "artifacts");
describe("scanArtifacts", () => {
    before(() => {
        if (!fs.existsSync(path.join(FIXTURES_DIR, "app.asar"))) {
            execFileSync(process.execPath, [
                path.join(FIXTURES_DIR, "generate-fixtures.mjs")
            ], { cwd: REPO_ROOT });
        }
    });
    it("detects Lemon Squeezy indicators in .asar Electron archive", () => {
        const report = scanArtifacts({
            rootPath: FIXTURES_DIR,
            targetProvider: "polar"
        });
        const asarFindings = report.findings.filter(f => f.artifactPath === "app.asar");
        assert.ok(asarFindings.length > 0, "Should find LS indicators in app.asar");
        const licenseApiFind = asarFindings.find(f => f.ruleId === "LS-LIC-001");
        assert.ok(licenseApiFind, "Should detect license API endpoint in asar");
        assert.match(licenseApiFind.matchedText, /api\.lemonsqueezy\.com\/v1\/licenses\/validate/i);
        const webhookFind = asarFindings.find(f => f.ruleId === "LS-WHK-001");
        assert.ok(webhookFind, "Should detect webhook event name in asar");
        const envFind = asarFindings.find(f => f.ruleId === "LS-ENV-001");
        assert.ok(envFind, "Should detect LEMONSQUEEZY env var in asar");
    });
    it("detects Lemon Squeezy indicators in .jar Java archive", () => {
        const report = scanArtifacts({
            rootPath: FIXTURES_DIR,
            targetProvider: "generic"
        });
        const jarFindings = report.findings.filter(f => f.artifactPath === "ls-app.jar");
        assert.ok(jarFindings.length > 0, "Should find LS indicators in ls-app.jar");
        const licenseFind = jarFindings.find(f => f.ruleId === "LS-LIC-001");
        assert.ok(licenseFind, "Should detect license API in jar");
        assert.ok(licenseFind.innerPath?.includes("License.java"), "Should report inner path");
    });
    it("detects Lemon Squeezy indicators in nested zip archives", () => {
        const report = scanArtifacts({
            rootPath: FIXTURES_DIR,
            targetProvider: "generic",
            maxDepth: 3
        });
        const nestedFindings = report.findings.filter(f => f.artifactPath === "nested-package.zip");
        assert.ok(nestedFindings.length > 0, "Should find LS indicators in nested archive");
    });
    it("extracts UTF-16LE strings from .exe binaries", () => {
        const report = scanArtifacts({
            rootPath: FIXTURES_DIR,
            targetProvider: "polar"
        });
        const exeFindings = report.findings.filter(f => f.artifactPath === "ls-desktop.exe");
        assert.ok(exeFindings.length > 0, "Should find LS indicators in .exe via UTF-16LE extraction");
        const licenseFind = exeFindings.find(f => f.ruleId === "LS-LIC-001");
        assert.ok(licenseFind, "Should detect license API in UTF-16 binary");
    });
    it("produces no findings for clean artifacts", () => {
        const report = scanArtifacts({
            rootPath: FIXTURES_DIR,
            targetProvider: "generic"
        });
        const cleanFindings = report.findings.filter(f => f.artifactPath === "clean-app.zip");
        assert.equal(cleanFindings.length, 0, "Should not find LS indicators in clean archive");
    });
    it("includes proper summary statistics", () => {
        const report = scanArtifacts({
            rootPath: FIXTURES_DIR,
            targetProvider: "polar"
        });
        assert.ok(report.summary.artifactsScanned >= 4, "Should scan multiple artifacts");
        assert.ok(report.summary.artifactsWithFindings >= 3, "Should have findings in multiple artifacts");
        assert.ok(report.summary.bySeverity.critical > 0, "Should have critical findings");
        assert.ok(report.summary.byArtifactKind.asar || 0 > 0, "Should track asar findings");
    });
    it("generates valid Markdown report with limitations section", () => {
        const report = scanArtifacts({ rootPath: FIXTURES_DIR });
        const md = formatArtifactMarkdownReport(report);
        assert.match(md, /ls-exit Artifact Scan Report/);
        assert.match(md, /Limitations/);
        assert.match(md, /obfuscated/i);
        assert.match(md, /Hard-coded endpoints.*cannot be redirected/i);
    });
    it("CLI scan-artifacts command outputs JSON", () => {
        const cliPath = path.join(REPO_ROOT, "dist", "src", "cli.js");
        const res = spawnSync(process.execPath, [cliPath, "scan-artifacts", FIXTURES_DIR, "--format", "json"], { encoding: "utf8" });
        assert.equal(res.status, 0);
        const parsed = JSON.parse(res.stdout);
        assert.equal(parsed.schemaVersion, "1.0.0");
        assert.ok(parsed.summary.artifactsScanned > 0);
    });
    it("CLI scan-artifacts --fail-on critical exits with code 1", () => {
        const cliPath = path.join(REPO_ROOT, "dist", "src", "cli.js");
        const res = spawnSync(process.execPath, [cliPath, "scan-artifacts", FIXTURES_DIR, "--format", "json", "--fail-on", "critical"], { encoding: "utf8" });
        assert.equal(res.status, 1, "Should exit 1 when critical findings exist");
    });
});
//# sourceMappingURL=artifact-scanner.test.js.map