import type { TagScanReport, TargetProvider } from "./types.js";
export interface TagScanOptions {
    rootPath: string;
    tagPattern?: string;
    targetProvider?: TargetProvider;
    maxTags?: number;
}
export declare function scanTags(options: TagScanOptions): TagScanReport;
export declare function formatTagMarkdownReport(report: TagScanReport): string;
export declare function formatTagJsonReport(report: TagScanReport): string;
