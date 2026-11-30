#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { formatArtifactJsonReport, formatArtifactMarkdownReport, scanArtifacts } from "./scanner/artifact-scanner.js";
import { formatJsonReport, formatMarkdownReport } from "./scanner/reporters.js";
import { scanRepository, shouldFailForSeverity } from "./scanner/scanner.js";
import { formatTagJsonReport, formatTagMarkdownReport, scanTags } from "./scanner/tag-scanner.js";
const VALID_TARGETS = new Set([
    "polar",
    "paddle",
    "creem",
    "dodo",
    "generic"
]);
const VALID_SEVERITIES = new Set([
    "critical",
    "high",
    "medium",
    "low",
    "none"
]);
function printHelp() {
    console.log(`ls-exit — Lemon Squeezy migration scanner (deadline: March 31, 2027)

Usage:
  ls-exit scan [path] [options]        Scan source files for LS touchpoints
  ls-exit scan-artifacts [path] [opts] Scan build outputs/installers for LS indicators
  ls-exit scan --tags [pattern] [opts] Scan git tags/releases for LS touchpoints

Scan Options:
  --format <markdown|json|both>   Output format (default: markdown)
  --out <file>                    Write report to file (for 'both', writes .md and .json)
  --target <provider>             Target MoR for tailored hints: polar | paddle | creem | dodo | generic
  --fail-on <severity|none>       Exit 1 if findings >= severity exist: critical | high | medium | low | none
  --github-summary                Append Markdown summary to GITHUB_STEP_SUMMARY if set
  --tags [pattern]                Scan git tags (default: '*', e.g. --tags 'v1.*')

Artifact Scan Options:
  --format, --out, --target, --fail-on, --github-summary (same as above)
  --max-depth <n>                 Max nested archive depth (default: 3)

Examples:
  ls-exit scan .                              # Scan current directory
  ls-exit scan . --target polar --fail-on critical
  ls-exit scan-artifacts ./dist              # Scan build artifacts
  ls-exit scan-artifacts ./release --format json --out artifacts.json
  ls-exit scan . --tags                      # Scan all git tags
  ls-exit scan . --tags 'v1.*'               # Scan tags matching pattern

Supported Artifacts:
  .asar (Electron), .jar/.war/.ear (Java), .zip/.nupkg, .dll/.exe (.NET)
  Binary string extraction (ASCII + UTF-16LE) for obfuscation detection

General Options:
  --help, -h                      Show this help
  --version, -v                   Show version
`);
}
function parseArgs(args) {
    let command = "scan";
    let idx = 0;
    if (args[0] === "scan") {
        command = "scan";
        idx = 1;
    }
    else if (args[0] === "scan-artifacts") {
        command = "scan-artifacts";
        idx = 1;
    }
    else if (args[0] && !args[0].startsWith("-")) {
        command = "scan";
        idx = 0;
    }
    let targetPath = ".";
    if (idx < args.length && !args[idx].startsWith("-")) {
        targetPath = args[idx];
        idx++;
    }
    const result = {
        command,
        targetPath,
        format: "markdown",
        targetProvider: "generic",
        failOn: "none",
        githubSummary: false,
        maxDepth: 3
    };
    while (idx < args.length) {
        const flag = args[idx];
        if (flag === "--format") {
            const val = args[++idx];
            if (val !== "markdown" && val !== "json" && val !== "both") {
                console.error(`Invalid --format value: ${val}`);
                return null;
            }
            result.format = val;
        }
        else if (flag === "--out") {
            result.outFile = args[++idx];
            if (!result.outFile) {
                console.error("--out requires a file path");
                return null;
            }
        }
        else if (flag === "--target") {
            const val = args[++idx];
            if (!VALID_TARGETS.has(val)) {
                console.error(`Invalid --target value: ${val}`);
                return null;
            }
            result.targetProvider = val;
        }
        else if (flag === "--fail-on") {
            const val = args[++idx];
            if (!VALID_SEVERITIES.has(val)) {
                console.error(`Invalid --fail-on value: ${val}`);
                return null;
            }
            result.failOn = val;
        }
        else if (flag === "--github-summary") {
            result.githubSummary = true;
        }
        else if (flag === "--tags") {
            const nextArg = args[idx + 1];
            if (nextArg && !nextArg.startsWith("-")) {
                result.tags = nextArg;
                idx++;
            }
            else {
                result.tags = "*";
            }
        }
        else if (flag === "--max-depth") {
            const val = parseInt(args[++idx], 10);
            if (isNaN(val) || val < 0) {
                console.error("--max-depth requires a non-negative integer");
                return null;
            }
            result.maxDepth = val;
        }
        else {
            console.error(`Unknown option: ${flag}`);
            return null;
        }
        idx++;
    }
    return result;
}
function runScan(parsed) {
    const report = scanRepository({
        rootPath: parsed.targetPath,
        targetProvider: parsed.targetProvider
    });
    const md = formatMarkdownReport(report);
    const json = formatJsonReport(report);
    outputReport(md, json, parsed);
    if (process.env.GITHUB_OUTPUT) {
        const lines = [
            `total-findings=${report.summary.totalFindings}`,
            `critical-count=${report.summary.bySeverity.critical}`,
            `estimated-hours=${report.summary.estimatedEffortHours}`,
            `estimated-tier=${report.summary.estimatedTier}`
        ];
        fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`, "utf8");
    }
    return shouldFailForSeverity(report, parsed.failOn) ? 1 : 0;
}
function runTagScan(parsed) {
    const report = scanTags({
        rootPath: parsed.targetPath,
        tagPattern: parsed.tags,
        targetProvider: parsed.targetProvider
    });
    const md = formatTagMarkdownReport(report);
    const json = formatTagJsonReport(report);
    outputReport(md, json, parsed);
    if (process.env.GITHUB_OUTPUT) {
        const lines = [
            `tags-scanned=${report.summary.tagsScanned}`,
            `tags-with-findings=${report.summary.tagsWithFindings}`,
            `total-findings=${report.summary.totalFindings}`
        ];
        fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`, "utf8");
    }
    const failThreshold = parsed.failOn === "none" ? undefined : parsed.failOn;
    if (failThreshold) {
        const severityRank = {
            critical: 0,
            high: 1,
            medium: 2,
            low: 3
        };
        const threshold = severityRank[failThreshold];
        for (const tag of report.tags) {
            for (const f of tag.findings) {
                if (severityRank[f.severity] <= threshold) {
                    return 1;
                }
            }
        }
    }
    return 0;
}
function runArtifactScan(parsed) {
    const report = scanArtifacts({
        rootPath: parsed.targetPath,
        targetProvider: parsed.targetProvider,
        maxDepth: parsed.maxDepth
    });
    const md = formatArtifactMarkdownReport(report);
    const json = formatArtifactJsonReport(report);
    outputReport(md, json, parsed);
    if (process.env.GITHUB_OUTPUT) {
        const lines = [
            `artifacts-scanned=${report.summary.artifactsScanned}`,
            `artifacts-with-findings=${report.summary.artifactsWithFindings}`,
            `total-findings=${report.summary.totalFindings}`,
            `critical-count=${report.summary.bySeverity.critical}`
        ];
        fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`, "utf8");
    }
    const failThreshold = parsed.failOn === "none" ? undefined : parsed.failOn;
    if (failThreshold) {
        const severityRank = {
            critical: 0,
            high: 1,
            medium: 2,
            low: 3
        };
        const threshold = severityRank[failThreshold];
        for (const f of report.findings) {
            if (severityRank[f.severity] <= threshold) {
                return 1;
            }
        }
    }
    return 0;
}
function outputReport(md, json, parsed) {
    if (parsed.outFile) {
        const absOut = path.resolve(parsed.outFile);
        fs.mkdirSync(path.dirname(absOut), { recursive: true });
        if (parsed.format === "both") {
            const base = absOut.replace(/\.(md|json)$/i, "");
            fs.writeFileSync(`${base}.md`, md, "utf8");
            fs.writeFileSync(`${base}.json`, json, "utf8");
        }
        else {
            fs.writeFileSync(absOut, parsed.format === "json" ? json : md, "utf8");
        }
    }
    else {
        if (parsed.format === "json") {
            process.stdout.write(`${json}\n`);
        }
        else if (parsed.format === "both") {
            process.stdout.write(`${md}\n\n---\n\n${json}\n`);
        }
        else {
            process.stdout.write(`${md}\n`);
        }
    }
    if (parsed.githubSummary && process.env.GITHUB_STEP_SUMMARY) {
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`, "utf8");
    }
}
function main() {
    const args = process.argv.slice(2);
    if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
        printHelp();
        return 0;
    }
    if (args.includes("--version") || args.includes("-v")) {
        console.log("0.1.0");
        return 0;
    }
    const parsed = parseArgs(args);
    if (!parsed) {
        return 2;
    }
    if (parsed.command === "scan-artifacts") {
        return runArtifactScan(parsed);
    }
    if (parsed.tags !== undefined) {
        return runTagScan(parsed);
    }
    return runScan(parsed);
}
process.exitCode = main();
//# sourceMappingURL=cli.js.map