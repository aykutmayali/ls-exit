export { scanRepository, shouldFailForSeverity } from "./scanner/scanner.js";
export { formatJsonReport, formatMarkdownReport } from "./scanner/reporters.js";
export { SCAN_RULES } from "./scanner/rules.js";
export {
  formatArtifactJsonReport,
  formatArtifactMarkdownReport,
  scanArtifacts
} from "./scanner/artifact-scanner.js";
export {
  formatTagJsonReport,
  formatTagMarkdownReport,
  scanTags
} from "./scanner/tag-scanner.js";
export type {
  ArtifactFinding,
  ArtifactKind,
  ArtifactScanOptions,
  ArtifactScanReport,
  ArtifactSummary,
  FindingCategory,
  LanguageKind,
  ScanFinding,
  ScanOptions,
  ScanReport,
  ScanRule,
  ScanSummary,
  Severity,
  TagScanReport,
  TagScanResult,
  TargetProvider
} from "./scanner/types.js";

export {
  PolarBillingProvider,
  verifyPolarWebhookSignature
} from "./adapter/polar.js";
export type { PolarProviderConfig } from "./adapter/polar.js";

export {
  DualProviderRouter,
  verifyAndNormalizeLemonSqueezyWebhook
} from "./adapter/dual-router.js";
export type { LegacyLemonSqueezyConfig } from "./adapter/dual-router.js";

export {
  InMemoryLegacyLicenseStore,
  LegacyLicenseCompatService,
  parseLemonSqueezyLicensesCsv,
  parseLemonSqueezyLicensesJson
} from "./adapter/legacy-license-compat.js";
export type {
  LegacyLicenseStore,
  PolarLicenseFallbackConfig
} from "./adapter/legacy-license-compat.js";

export type {
  BillingEventType,
  BillingProvider,
  BillingProviderId,
  CheckoutRequest,
  CheckoutResult,
  LegacyLicenseRecord,
  LsCompatibleLicenseResponse,
  NormalizedWebhookEvent
} from "./adapter/types.js";
