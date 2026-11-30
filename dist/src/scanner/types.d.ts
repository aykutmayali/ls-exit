export type Severity = "critical" | "high" | "medium" | "low";
export type TargetProvider = "polar" | "paddle" | "creem" | "dodo" | "generic";
export type FindingCategory = "license_keys" | "webhooks" | "api_calls" | "sdk_dependency" | "checkout_ui" | "customer_portal" | "env_config";
export type LanguageKind = "js_ts" | "python" | "php" | "csharp" | "ruby" | "html_template" | "config_env";
export interface ScanRule {
    id: string;
    title: string;
    category: FindingCategory;
    severity: Severity;
    languages: LanguageKind[] | "all";
    pattern: RegExp;
    effortHours: number;
    baseHint: string;
    targetHints?: Partial<Record<TargetProvider, string>>;
}
export interface ScanFinding {
    ruleId: string;
    title: string;
    category: FindingCategory;
    severity: Severity;
    language: LanguageKind;
    file: string;
    line: number;
    column: number;
    snippet: string;
    migrationHint: string;
    effortHours: number;
}
export interface ScanSummary {
    totalFindings: number;
    filesScanned: number;
    filesWithFindings: number;
    bySeverity: Record<Severity, number>;
    byCategory: Record<FindingCategory, number>;
    byLanguage: Partial<Record<LanguageKind, number>>;
    estimatedEffortHours: number;
    estimatedTier: "Simple" | "Standard" | "Complex" | "Clean";
}
export interface ScanReport {
    schemaVersion: "1.0.0";
    generatedAt: string;
    rootPath: string;
    targetProvider: TargetProvider;
    deadline: "2027-03-31";
    summary: ScanSummary;
    findings: ScanFinding[];
}
export interface ScanOptions {
    rootPath: string;
    targetProvider?: TargetProvider;
    ignoreDirs?: string[];
    maxFileSizeBytes?: number;
}
export type ArtifactKind = "asar" | "jar" | "zip" | "dll" | "exe" | "binary" | "nested";
export interface ArtifactFinding {
    ruleId: string;
    title: string;
    category: FindingCategory;
    severity: Severity;
    artifactPath: string;
    innerPath?: string;
    artifactKind: ArtifactKind;
    matchedText: string;
    contextSnippet: string;
    migrationHint: string;
}
export interface ArtifactSummary {
    totalFindings: number;
    artifactsScanned: number;
    artifactsWithFindings: number;
    bySeverity: Record<Severity, number>;
    byCategory: Record<FindingCategory, number>;
    byArtifactKind: Partial<Record<ArtifactKind, number>>;
}
export interface ArtifactScanReport {
    schemaVersion: "1.0.0";
    generatedAt: string;
    rootPath: string;
    targetProvider: TargetProvider;
    deadline: "2027-03-31";
    summary: ArtifactSummary;
    findings: ArtifactFinding[];
}
export interface ArtifactScanOptions {
    rootPath: string;
    targetProvider?: TargetProvider;
    maxDepth?: number;
    maxFileSizeBytes?: number;
}
export interface TagScanResult {
    tag: string;
    commitHash: string;
    date?: string;
    findings: ScanFinding[];
    summary: {
        totalFindings: number;
        bySeverity: Record<Severity, number>;
        hasLemonSqueezy: boolean;
    };
}
export interface TagScanReport {
    schemaVersion: "1.0.0";
    generatedAt: string;
    rootPath: string;
    targetProvider: TargetProvider;
    deadline: "2027-03-31";
    tagPattern: string;
    tags: TagScanResult[];
    summary: {
        tagsScanned: number;
        tagsWithFindings: number;
        totalFindings: number;
    };
}
