import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { SCAN_RULES } from "./rules.js";
import type {
  ArtifactFinding,
  ArtifactKind,
  ArtifactScanOptions,
  ArtifactScanReport,
  ArtifactSummary,
  FindingCategory,
  Severity,
  TargetProvider
} from "./types.js";

const ARTIFACT_EXTENSIONS: Record<string, ArtifactKind> = {
  ".asar": "asar",
  ".jar": "jar",
  ".zip": "zip",
  ".nupkg": "zip",
  ".war": "jar",
  ".ear": "jar",
  ".dll": "dll",
  ".exe": "exe"
};

const ZIP_LOCAL_FILE_HEADER = 0x04034b50;
const ZIP_CENTRAL_DIR_HEADER = 0x02014b50;

interface ZipEntry {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  compressionMethod: number;
  dataOffset: number;
}

interface AsarHeader {
  files: Record<string, AsarFileEntry>;
}

interface AsarFileEntry {
  size: number;
  offset: string;
  unpacked?: boolean;
  files?: Record<string, AsarFileEntry>;
}

function extractAsciiStrings(buffer: Buffer, minLength = 6): string[] {
  const results: string[] = [];
  let current = "";
  
  for (let i = 0; i < buffer.length; i++) {
    const byte = buffer[i];
    if (byte >= 0x20 && byte <= 0x7e) {
      current += String.fromCharCode(byte);
    } else {
      if (current.length >= minLength) {
        results.push(current);
      }
      current = "";
    }
  }
  if (current.length >= minLength) {
    results.push(current);
  }
  return results;
}

function extractUtf16LeStrings(buffer: Buffer, minLength = 6): string[] {
  const results: string[] = [];
  let current = "";
  
  for (let i = 0; i < buffer.length - 1; i += 2) {
    const low = buffer[i];
    const high = buffer[i + 1];
    if (high === 0 && low >= 0x20 && low <= 0x7e) {
      current += String.fromCharCode(low);
    } else {
      if (current.length >= minLength) {
        results.push(current);
      }
      current = "";
    }
  }
  if (current.length >= minLength) {
    results.push(current);
  }
  return results;
}

function parseZipEntries(buffer: Buffer): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let offset = 0;
  
  while (offset < buffer.length - 4) {
    const signature = buffer.readUInt32LE(offset);
    
    if (signature === ZIP_LOCAL_FILE_HEADER) {
      const compressionMethod = buffer.readUInt16LE(offset + 8);
      const compressedSize = buffer.readUInt32LE(offset + 18);
      const uncompressedSize = buffer.readUInt32LE(offset + 22);
      const fileNameLength = buffer.readUInt16LE(offset + 26);
      const extraFieldLength = buffer.readUInt16LE(offset + 28);
      
      const fileName = buffer.toString("utf8", offset + 30, offset + 30 + fileNameLength);
      const dataOffset = offset + 30 + fileNameLength + extraFieldLength;
      
      if (!fileName.endsWith("/") && compressedSize > 0) {
        entries.push({
          name: fileName,
          compressedSize,
          uncompressedSize,
          compressionMethod,
          dataOffset
        });
      }
      
      offset = dataOffset + compressedSize;
    } else if (signature === ZIP_CENTRAL_DIR_HEADER) {
      break;
    } else {
      offset++;
    }
  }
  
  return entries;
}

function decompressZipEntry(buffer: Buffer, entry: ZipEntry): Buffer | null {
  const compressedData = buffer.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
  
  if (entry.compressionMethod === 0) {
    return compressedData;
  } else if (entry.compressionMethod === 8) {
    try {
      return zlib.inflateRawSync(compressedData);
    } catch {
      return null;
    }
  }
  return null;
}

function parseAsarHeader(buffer: Buffer): { header: AsarHeader; contentOffset: number } | null {
  if (buffer.length < 16) return null;
  
  try {
    const pickleHeaderSize = buffer.readUInt32LE(0);
    const jsonSize = buffer.readUInt32LE(pickleHeaderSize === 4 ? 8 : 4);
    const headerStart = pickleHeaderSize === 4 ? 12 : 8;
    const jsonEnd = headerStart + jsonSize;
    
    if (jsonEnd > buffer.length) return null;
    
    const headerJson = buffer.toString("utf8", headerStart, jsonEnd);
    const trimmedJson = headerJson.replace(/\0+$/, "");
    
    const header = JSON.parse(trimmedJson) as AsarHeader;
    const alignedOffset = Math.ceil(jsonEnd / 4) * 4;
    
    return { header, contentOffset: alignedOffset };
  } catch {
    return null;
  }
}

function flattenAsarFiles(
  files: Record<string, AsarFileEntry>,
  prefix = ""
): Array<{ path: string; size: number; offset: number }> {
  const result: Array<{ path: string; size: number; offset: number }> = [];
  
  for (const [name, entry] of Object.entries(files)) {
    const fullPath = prefix ? `${prefix}/${name}` : name;
    
    if (entry.files) {
      result.push(...flattenAsarFiles(entry.files, fullPath));
    } else if (entry.size !== undefined && entry.offset !== undefined && !entry.unpacked) {
      result.push({
        path: fullPath,
        size: entry.size,
        offset: parseInt(entry.offset, 10)
      });
    }
  }
  
  return result;
}

function getContextSnippet(text: string, matchIndex: number, matchLength: number): string {
  const contextRadius = 40;
  const start = Math.max(0, matchIndex - contextRadius);
  const end = Math.min(text.length, matchIndex + matchLength + contextRadius);
  
  let snippet = text.slice(start, end);
  if (start > 0) snippet = "..." + snippet;
  if (end < text.length) snippet = snippet + "...";
  
  return snippet.replace(/[\r\n\t]/g, " ").slice(0, 160);
}

function findMatchesInText(
  text: string,
  artifactPath: string,
  innerPath: string | undefined,
  artifactKind: ArtifactKind,
  targetProvider: TargetProvider
): ArtifactFinding[] {
  const findings: ArtifactFinding[] = [];
  
  for (const rule of SCAN_RULES) {
    let match: RegExpExecArray | null;
    const globalPattern = new RegExp(rule.pattern.source, "gi");
    
    while ((match = globalPattern.exec(text)) !== null) {
      const matchedText = match[0];
      const contextSnippet = getContextSnippet(text, match.index, matchedText.length);
      
      let migrationHint = rule.baseHint;
      if (targetProvider !== "generic" && rule.targetHints?.[targetProvider]) {
        migrationHint = `${rule.baseHint} [${targetProvider.toUpperCase()}]: ${rule.targetHints[targetProvider]}`;
      }
      
      findings.push({
        ruleId: rule.id,
        title: rule.title,
        category: rule.category,
        severity: rule.severity,
        artifactPath,
        innerPath,
        artifactKind,
        matchedText,
        contextSnippet,
        migrationHint
      });
    }
  }
  
  return findings;
}

function scanBinaryFile(
  buffer: Buffer,
  artifactPath: string,
  artifactKind: ArtifactKind,
  targetProvider: TargetProvider
): ArtifactFinding[] {
  const asciiStrings = extractAsciiStrings(buffer);
  const utf16Strings = extractUtf16LeStrings(buffer);
  const allStrings = [...new Set([...asciiStrings, ...utf16Strings])].join("\n");
  
  return findMatchesInText(allStrings, artifactPath, undefined, artifactKind, targetProvider);
}

function scanZipArchive(
  buffer: Buffer,
  artifactPath: string,
  artifactKind: ArtifactKind,
  targetProvider: TargetProvider,
  maxDepth: number,
  currentDepth: number
): ArtifactFinding[] {
  const findings: ArtifactFinding[] = [];
  const entries = parseZipEntries(buffer);
  
  for (const entry of entries) {
    const decompressed = decompressZipEntry(buffer, entry);
    if (!decompressed) continue;
    
    const ext = path.extname(entry.name).toLowerCase();
    const nestedKind = ARTIFACT_EXTENSIONS[ext];
    
    if (nestedKind && currentDepth < maxDepth) {
      findings.push(...scanArtifactBuffer(
        decompressed,
        artifactPath,
        entry.name,
        "nested",
        targetProvider,
        maxDepth,
        currentDepth + 1
      ));
    } else if (isTextFile(entry.name)) {
      const text = decompressed.toString("utf8");
      findings.push(...findMatchesInText(text, artifactPath, entry.name, artifactKind, targetProvider));
    } else if (ext === ".dll" || ext === ".exe") {
      findings.push(...scanBinaryFile(decompressed, artifactPath, artifactKind, targetProvider)
        .map(f => ({ ...f, innerPath: entry.name })));
    }
  }
  
  return findings;
}

function scanAsarArchive(
  buffer: Buffer,
  artifactPath: string,
  targetProvider: TargetProvider,
  maxDepth: number,
  currentDepth: number
): ArtifactFinding[] {
  const findings: ArtifactFinding[] = [];
  const parsed = parseAsarHeader(buffer);
  
  if (!parsed) {
    return scanBinaryFile(buffer, artifactPath, "asar", targetProvider);
  }
  
  const { header, contentOffset } = parsed;
  const files = flattenAsarFiles(header.files);
  
  for (const file of files) {
    const start = contentOffset + file.offset;
    const end = start + file.size;
    
    if (end > buffer.length) continue;
    
    const content = buffer.subarray(start, end);
    const ext = path.extname(file.path).toLowerCase();
    const nestedKind = ARTIFACT_EXTENSIONS[ext];
    
    if (nestedKind && currentDepth < maxDepth) {
      findings.push(...scanArtifactBuffer(
        content,
        artifactPath,
        file.path,
        "nested",
        targetProvider,
        maxDepth,
        currentDepth + 1
      ));
    } else if (isTextFile(file.path)) {
      const text = content.toString("utf8");
      findings.push(...findMatchesInText(text, artifactPath, file.path, "asar", targetProvider));
    }
  }
  
  return findings;
}

function isTextFile(fileName: string): boolean {
  const textExtensions = new Set([
    ".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".jsx", ".tsx",
    ".json", ".html", ".htm", ".xml", ".yaml", ".yml", ".toml",
    ".py", ".rb", ".php", ".cs", ".java", ".kt", ".go", ".rs",
    ".txt", ".md", ".css", ".scss", ".less", ".vue", ".svelte"
  ]);
  const ext = path.extname(fileName).toLowerCase();
  return textExtensions.has(ext);
}

function scanArtifactBuffer(
  buffer: Buffer,
  artifactPath: string,
  innerPath: string | undefined,
  artifactKind: ArtifactKind,
  targetProvider: TargetProvider,
  maxDepth: number,
  currentDepth: number
): ArtifactFinding[] {
  if (artifactKind === "asar") {
    return scanAsarArchive(buffer, artifactPath, targetProvider, maxDepth, currentDepth);
  }
  
  if (artifactKind === "zip" || artifactKind === "jar") {
    return scanZipArchive(buffer, artifactPath, artifactKind, targetProvider, maxDepth, currentDepth);
  }
  
  if (artifactKind === "dll" || artifactKind === "exe" || artifactKind === "binary") {
    return scanBinaryFile(buffer, artifactPath, artifactKind, targetProvider);
  }
  
  if (artifactKind === "nested") {
    const signature = buffer.length >= 4 ? buffer.readUInt32LE(0) : 0;
    if (signature === ZIP_LOCAL_FILE_HEADER) {
      return scanZipArchive(buffer, artifactPath, "zip", targetProvider, maxDepth, currentDepth);
    }
    if (buffer.length >= 4) {
      const pickleSize = buffer.readUInt32LE(0);
      if (pickleSize === 4 || (pickleSize > 0 && pickleSize < 1024 * 1024)) {
        const asarResult = scanAsarArchive(buffer, artifactPath, targetProvider, maxDepth, currentDepth);
        if (asarResult.length > 0) return asarResult;
      }
    }
    return scanBinaryFile(buffer, artifactPath, "binary", targetProvider);
  }
  
  return [];
}

function discoverArtifacts(
  rootPath: string,
  maxFileSizeBytes: number
): Array<{ absPath: string; relPath: string; kind: ArtifactKind }> {
  const results: Array<{ absPath: string; relPath: string; kind: ArtifactKind }> = [];
  const absRoot = path.resolve(rootPath);
  
  function visit(currentDir: string): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      
      if (entry.isDirectory()) {
        visit(fullPath);
        continue;
      }
      
      if (!entry.isFile()) continue;
      
      const ext = path.extname(entry.name).toLowerCase();
      const kind = ARTIFACT_EXTENSIONS[ext];
      
      if (!kind) {
        const isBinary = !isTextFile(entry.name) && !entry.name.includes(".");
        if (isBinary) {
          let stat: fs.Stats;
          try {
            stat = fs.statSync(fullPath);
          } catch {
            continue;
          }
          if (stat.size <= maxFileSizeBytes) {
            results.push({
              absPath: fullPath,
              relPath: path.relative(absRoot, fullPath).split(path.sep).join("/"),
              kind: "binary"
            });
          }
        }
        continue;
      }
      
      let stat: fs.Stats;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }
      if (stat.size > maxFileSizeBytes) continue;
      
      results.push({
        absPath: fullPath,
        relPath: path.relative(absRoot, fullPath).split(path.sep).join("/"),
        kind
      });
    }
  }
  
  visit(absRoot);
  return results;
}

export function scanArtifacts(options: ArtifactScanOptions): ArtifactScanReport {
  const rootPath = path.resolve(options.rootPath);
  if (!fs.existsSync(rootPath)) {
    throw new Error(`Artifact scan target path does not exist: ${rootPath}`);
  }
  
  const targetProvider: TargetProvider = options.targetProvider ?? "generic";
  const maxDepth = options.maxDepth ?? 3;
  const maxFileSizeBytes = options.maxFileSizeBytes ?? 100 * 1024 * 1024;
  
  const artifacts = discoverArtifacts(rootPath, maxFileSizeBytes);
  const findings: ArtifactFinding[] = [];
  const artifactsWithFindingsSet = new Set<string>();
  
  for (const artifact of artifacts) {
    let buffer: Buffer;
    try {
      buffer = fs.readFileSync(artifact.absPath);
    } catch {
      continue;
    }
    
    const artifactFindings = scanArtifactBuffer(
      buffer,
      artifact.relPath,
      undefined,
      artifact.kind,
      targetProvider,
      maxDepth,
      0
    );
    
    if (artifactFindings.length > 0) {
      artifactsWithFindingsSet.add(artifact.relPath);
    }
    
    findings.push(...artifactFindings);
  }
  
  const bySeverity: Record<Severity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0
  };
  const byCategory: Record<FindingCategory, number> = {
    license_keys: 0,
    webhooks: 0,
    api_calls: 0,
    sdk_dependency: 0,
    checkout_ui: 0,
    customer_portal: 0,
    env_config: 0
  };
  const byArtifactKind: Partial<Record<ArtifactKind, number>> = {};
  
  for (const f of findings) {
    bySeverity[f.severity]++;
    byCategory[f.category]++;
    byArtifactKind[f.artifactKind] = (byArtifactKind[f.artifactKind] ?? 0) + 1;
  }
  
  const summary: ArtifactSummary = {
    totalFindings: findings.length,
    artifactsScanned: artifacts.length,
    artifactsWithFindings: artifactsWithFindingsSet.size,
    bySeverity,
    byCategory,
    byArtifactKind
  };
  
  return {
    schemaVersion: "1.0.0",
    generatedAt: new Date().toISOString(),
    rootPath,
    targetProvider,
    deadline: "2027-03-31",
    summary,
    findings
  };
}

export function formatArtifactMarkdownReport(report: ArtifactScanReport): string {
  const { summary } = report;
  const lines: string[] = [];
  
  lines.push("# ls-exit Artifact Scan Report");
  lines.push("");
  lines.push(`- **Scanned path:** \`${report.rootPath}\``);
  lines.push(`- **Target provider:** \`${report.targetProvider}\``);
  lines.push(`- **Lemon Squeezy shutdown deadline:** \`${report.deadline}\` (no extension)`);
  lines.push(`- **Generated at:** ${report.generatedAt}`);
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| Artifacts scanned | ${summary.artifactsScanned} |`);
  lines.push(`| Artifacts with Lemon Squeezy touchpoints | ${summary.artifactsWithFindings} |`);
  lines.push(`| Total findings | ${summary.totalFindings} |`);
  lines.push(`| Critical / High / Medium / Low | ${summary.bySeverity.critical} / ${summary.bySeverity.high} / ${summary.bySeverity.medium} / ${summary.bySeverity.low} |`);
  lines.push("");
  
  if (summary.totalFindings === 0) {
    lines.push("No Lemon Squeezy references found in scanned artifacts.");
    lines.push("");
    lines.push("## Limitations");
    lines.push("");
    lines.push("- Obfuscated, encrypted, or packed binaries may hide Lemon Squeezy indicators.");
    lines.push("- Native code compiled without debug symbols may not contain readable strings.");
    return lines.join("\n");
  }
  
  lines.push("## Artifact Type Breakdown");
  lines.push("");
  lines.push("| Artifact Type | Findings |");
  lines.push("| --- | --- |");
  for (const [kind, count] of Object.entries(summary.byArtifactKind)) {
    if (count && count > 0) {
      lines.push(`| \`${kind}\` | ${count} |`);
    }
  }
  lines.push("");
  
  lines.push("## Findings");
  lines.push("");
  
  const severityBadge: Record<Severity, string> = {
    critical: "CRITICAL",
    high: "HIGH",
    medium: "MEDIUM",
    low: "LOW"
  };
  
  for (const f of report.findings) {
    const location = f.innerPath
      ? `\`${f.artifactPath}\` → \`${f.innerPath}\``
      : `\`${f.artifactPath}\``;
    
    lines.push(`### [${severityBadge[f.severity]}] ${f.ruleId} — ${f.title}`);
    lines.push(`- **Location:** ${location} (\`${f.artifactKind}\`)`);
    lines.push(`- **Matched:** \`${f.matchedText}\``);
    lines.push(`- **Context:** \`${f.contextSnippet}\``);
    lines.push(`- **Migration hint:** ${f.migrationHint}`);
    lines.push("");
  }
  
  lines.push("## Limitations");
  lines.push("");
  lines.push("- Obfuscated, encrypted, or packed binaries may hide Lemon Squeezy indicators.");
  lines.push("- Native code compiled without debug symbols may not contain readable strings.");
  lines.push("- **Hard-coded endpoints in shipped binaries cannot be redirected after March 31, 2027.**");
  lines.push("  Ship an update pointing at your own domain or compatibility server before the deadline.");
  lines.push("");
  
  return lines.join("\n");
}

export function formatArtifactJsonReport(report: ArtifactScanReport): string {
  return JSON.stringify(report, null, 2);
}
