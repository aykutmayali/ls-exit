import type { ArtifactScanOptions, ArtifactScanReport } from "./types.js";
export declare function scanArtifacts(options: ArtifactScanOptions): ArtifactScanReport;
export declare function formatArtifactMarkdownReport(report: ArtifactScanReport): string;
export declare function formatArtifactJsonReport(report: ArtifactScanReport): string;
