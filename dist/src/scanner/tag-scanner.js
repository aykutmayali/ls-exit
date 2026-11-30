import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanRepository } from "./scanner.js";
function isGitRepository(dirPath) {
    const result = spawnSync("git", ["rev-parse", "--git-dir"], {
        cwd: dirPath,
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"]
    });
    return result.status === 0;
}
function listTags(repoPath, pattern) {
    const args = ["tag", "-l", "--sort=-creatordate"];
    if (pattern) {
        args.push(pattern);
    }
    const result = spawnSync("git", args, {
        cwd: repoPath,
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"]
    });
    if (result.status !== 0) {
        return [];
    }
    return result.stdout
        .split("\n")
        .map(t => t.trim())
        .filter(t => t.length > 0);
}
function getTagInfo(repoPath, tag) {
    const hashResult = spawnSync("git", ["rev-parse", tag], {
        cwd: repoPath,
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"]
    });
    const commitHash = hashResult.status === 0 ? hashResult.stdout.trim() : "";
    const dateResult = spawnSync("git", ["log", "-1", "--format=%ci", tag], {
        cwd: repoPath,
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"]
    });
    const date = dateResult.status === 0 ? dateResult.stdout.trim() : undefined;
    return { commitHash, date };
}
function extractTagToTempDir(repoPath, tag) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `ls-exit-tag-${tag.replace(/[^a-zA-Z0-9.-]/g, "_")}-`));
    try {
        execSync(`git archive "${tag}" | tar -x -C "${tempDir}"`, {
            cwd: repoPath,
            encoding: "utf8",
            stdio: ["pipe", "pipe", "pipe"]
        });
        return tempDir;
    }
    catch {
        try {
            fs.rmSync(tempDir, { recursive: true, force: true });
        }
        catch { }
        return null;
    }
}
function cleanupTempDir(tempDir) {
    try {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
    catch { }
}
export function scanTags(options) {
    const rootPath = path.resolve(options.rootPath);
    if (!fs.existsSync(rootPath)) {
        throw new Error(`Tag scan target path does not exist: ${rootPath}`);
    }
    if (!isGitRepository(rootPath)) {
        throw new Error(`Tag scan target is not a git repository: ${rootPath}`);
    }
    const targetProvider = options.targetProvider ?? "generic";
    const tagPattern = options.tagPattern ?? "*";
    const maxTags = options.maxTags ?? 100;
    const allTags = listTags(rootPath, tagPattern === "*" ? undefined : tagPattern);
    const tags = allTags.slice(0, maxTags);
    const tagResults = [];
    for (const tag of tags) {
        const { commitHash, date } = getTagInfo(rootPath, tag);
        const tempDir = extractTagToTempDir(rootPath, tag);
        if (!tempDir) {
            tagResults.push({
                tag,
                commitHash,
                date,
                findings: [],
                summary: {
                    totalFindings: 0,
                    bySeverity: { critical: 0, high: 0, medium: 0, low: 0 },
                    hasLemonSqueezy: false
                }
            });
            continue;
        }
        try {
            const report = scanRepository({
                rootPath: tempDir,
                targetProvider
            });
            const findings = report.findings;
            const bySeverity = {
                critical: 0,
                high: 0,
                medium: 0,
                low: 0
            };
            for (const f of findings) {
                bySeverity[f.severity]++;
            }
            tagResults.push({
                tag,
                commitHash,
                date,
                findings,
                summary: {
                    totalFindings: findings.length,
                    bySeverity,
                    hasLemonSqueezy: findings.length > 0
                }
            });
        }
        finally {
            cleanupTempDir(tempDir);
        }
    }
    const totalFindings = tagResults.reduce((sum, t) => sum + t.summary.totalFindings, 0);
    const tagsWithFindings = tagResults.filter(t => t.summary.hasLemonSqueezy).length;
    return {
        schemaVersion: "1.0.0",
        generatedAt: new Date().toISOString(),
        rootPath,
        targetProvider,
        deadline: "2027-03-31",
        tagPattern,
        tags: tagResults,
        summary: {
            tagsScanned: tags.length,
            tagsWithFindings,
            totalFindings
        }
    };
}
export function formatTagMarkdownReport(report) {
    const lines = [];
    lines.push("# ls-exit Git Tag Scan Report");
    lines.push("");
    lines.push(`- **Repository:** \`${report.rootPath}\``);
    lines.push(`- **Tag pattern:** \`${report.tagPattern}\``);
    lines.push(`- **Target provider:** \`${report.targetProvider}\``);
    lines.push(`- **Lemon Squeezy shutdown deadline:** \`${report.deadline}\` (no extension)`);
    lines.push(`- **Generated at:** ${report.generatedAt}`);
    lines.push("");
    lines.push("## Summary");
    lines.push("");
    lines.push("| Metric | Value |");
    lines.push("| --- | --- |");
    lines.push(`| Tags scanned | ${report.summary.tagsScanned} |`);
    lines.push(`| Tags with Lemon Squeezy touchpoints | ${report.summary.tagsWithFindings} |`);
    lines.push(`| Total findings across all tags | ${report.summary.totalFindings} |`);
    lines.push("");
    if (report.summary.totalFindings === 0) {
        lines.push("No Lemon Squeezy references found in any scanned tags.");
        return lines.join("\n");
    }
    lines.push("## Per-Tag Results");
    lines.push("");
    lines.push("| Tag | Date | Critical | High | Medium | Low | Total |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- |");
    for (const t of report.tags) {
        const { bySeverity, totalFindings } = t.summary;
        const dateStr = t.date ? t.date.split(" ")[0] : "N/A";
        const marker = totalFindings > 0 ? "⚠️" : "✅";
        lines.push(`| ${marker} \`${t.tag}\` | ${dateStr} | ${bySeverity.critical} | ${bySeverity.high} | ${bySeverity.medium} | ${bySeverity.low} | ${totalFindings} |`);
    }
    lines.push("");
    const tagsWithLS = report.tags.filter(t => t.summary.hasLemonSqueezy);
    if (tagsWithLS.length > 0) {
        lines.push("## Detailed Findings by Tag");
        lines.push("");
        for (const t of tagsWithLS) {
            lines.push(`### ${t.tag}`);
            lines.push("");
            if (t.date) {
                lines.push(`- **Date:** ${t.date}`);
            }
            lines.push(`- **Commit:** \`${t.commitHash.slice(0, 8)}\``);
            lines.push(`- **Findings:** ${t.summary.totalFindings}`);
            lines.push("");
            const categoryCount = new Map();
            for (const f of t.findings) {
                categoryCount.set(f.category, (categoryCount.get(f.category) ?? 0) + 1);
            }
            lines.push("| Category | Count |");
            lines.push("| --- | --- |");
            for (const [cat, count] of categoryCount) {
                lines.push(`| \`${cat}\` | ${count} |`);
            }
            lines.push("");
        }
    }
    lines.push("## Recommended Actions");
    lines.push("");
    lines.push("- **Shipped releases with Lemon Squeezy integrations will break after March 31, 2027.**");
    lines.push("- For desktop apps, CLI tools, and plugins: ship an update that points license validation to your own compatibility endpoint or new MoR before the deadline.");
    lines.push("- Users running older versions from these tagged releases will not be able to validate licenses after the shutdown.");
    lines.push("");
    return lines.join("\n");
}
export function formatTagJsonReport(report) {
    return JSON.stringify(report, null, 2);
}
//# sourceMappingURL=tag-scanner.js.map