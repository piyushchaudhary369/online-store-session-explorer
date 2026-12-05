/**
 * Human-friendly labels, duration formatting, and diagnostic error archetypes.
 *
 * Why this helper module exists:
 * - Raw machine learning datasets use terse column names (`ProductRelated_Duration`)
 *   and raw seconds (`7569.18`). Converting them into plain English (`Time on Product
 *   Pages`, `126m 9s`) makes the UI immediately readable to analysts while keeping
 *   the exact API field name available as a subtle technical chip.
 */

import type { MisclassifiedExample, SessionFeaturesInput } from "../types/api";

export interface HumanFeatureMeta {
  label: string;
  shortLabel: string;
  description: string;
}

export const HUMAN_FEATURE_META: Record<
  keyof SessionFeaturesInput,
  HumanFeatureMeta
> = {
  ProductRelated: {
    label: "Product Pages Viewed",
    shortLabel: "Product Pages",
    description: "Catalog or product detail pages visited so far",
  },
  ProductRelated_Duration: {
    label: "Time on Product Pages",
    shortLabel: "Product Dwell",
    description: "Cumulative browsing time spent on product pages",
  },
  Administrative: {
    label: "Account / Cart Pages",
    shortLabel: "Account Pages",
    description: "Account, login, or cart-management pages viewed",
  },
  Administrative_Duration: {
    label: "Time on Account Pages",
    shortLabel: "Account Dwell",
    description: "Cumulative seconds spent on account or admin pages",
  },
  Informational: {
    label: "Info & FAQ Pages",
    shortLabel: "Info Pages",
    description: "Shipping, return policy, or about pages viewed",
  },
  Informational_Duration: {
    label: "Time on Info Pages",
    shortLabel: "Info Dwell",
    description: "Cumulative seconds spent on informational pages",
  },
  Month: {
    label: "Visit Month",
    shortLabel: "Visit Month",
    description: "Calendar month when the browsing session started",
  },
  VisitorType: {
    label: "Visitor Status",
    shortLabel: "Visitor Type",
    description: "First-party cookie recognition at session entry",
  },
  SpecialDay: {
    label: "Holiday Proximity",
    shortLabel: "Holiday Window",
    description: "Closeness to a major retail holiday (0.0 to 1.0)",
  },
  Weekend: {
    label: "Weekend Visit",
    shortLabel: "Weekend",
    description: "Whether the visit happened on Saturday or Sunday",
  },
  OperatingSystems: {
    label: "Operating System",
    shortLabel: "OS Code",
    description: "OS category parsed from the HTTP User-Agent header",
  },
  Browser: {
    label: "Web Browser",
    shortLabel: "Browser Code",
    description: "Browser category parsed from the HTTP User-Agent header",
  },
  Region: {
    label: "Geographic Region",
    shortLabel: "Region Code",
    description: "Geo-IP region code detected at session start",
  },
  TrafficType: {
    label: "Traffic Source",
    shortLabel: "Traffic Code",
    description: "Acquisition or UTM referral channel code",
  },
};

/**
 * Convert raw seconds (e.g. `7569.18`) into a compact human-readable duration
 * string (e.g. `126m 9s` or `45s`).
 */
export function formatDurationHuman(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "0s";
  }
  const rounded = Math.round(seconds);
  if (rounded < 60) {
    return `${rounded}s`;
  }
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return secs === 0 ? `${mins}m` : `${mins}m ${secs}s`;
}

/**
 * Format any 14-feature value cleanly for charts and tables.
 */
export function formatFeatureValueHuman(
  feature: string,
  val: number | string | boolean
): string {
  if (feature.endsWith("_Duration") && typeof val === "number") {
    return formatDurationHuman(val);
  }
  if (feature === "Weekend" && typeof val === "boolean") {
    return val ? "Weekend" : "Weekday";
  }
  if (feature === "VisitorType" && typeof val === "string") {
    if (val === "Returning_Visitor") return "Returning";
    if (val === "New_Visitor") return "New Visitor";
    return val;
  }
  if (typeof val === "number") {
    return Number.isInteger(val) ? String(val) : val.toFixed(2);
  }
  return String(val);
}

export function getHumanFeatureLabel(feature: string, compact = false): string {
  const meta = HUMAN_FEATURE_META[feature as keyof SessionFeaturesInput];
  if (!meta) return feature;
  return compact ? meta.shortLabel : meta.label;
}

export interface ErrorArchetype {
  label: string;
  explanation: string;
  tone: "terracotta" | "cobalt" | "neutral";
}

/**
 * Assign a plain-English behavioral archetype to a False Positive or False Negative
 * session so analysts immediately grasp why the zero-leakage model missed it.
 */
export function classifyErrorArchetype(ex: MisclassifiedExample): ErrorArchetype {
  const f = ex.features;
  if (ex.error_type === "FP") {
    if (f.ProductRelated >= 40 || f.ProductRelated_Duration >= 1800) {
      return {
        label: "Window Shopper (High Browse, No Buy)",
        explanation:
          "Spent substantial time exploring products without checking out—the strongest mid-session false-alarm pattern.",
        tone: "terracotta",
      };
    }
    if (f.Administrative >= 3) {
      return {
        label: "Hesitant Account Checker",
        explanation:
          "Opened multiple account/cart pages alongside browsing, resembling buyers before abandoning.",
        tone: "terracotta",
      };
    }
    if (f.Month === "Nov" || f.Weekend) {
      return {
        label: "Peak-Season Casual Browser",
        explanation:
          "High-conversion calendar timing pushed the score above 22% despite modest intent.",
        tone: "terracotta",
      };
    }
    return {
      label: "High-Intent Lookalike",
      explanation:
        "Mid-session signals resembled historical buyers, but the shopper exited without purchasing.",
      tone: "terracotta",
    };
  }

  // False Negatives (actual buyers predicted below threshold)
  if (f.VisitorType === "Returning_Visitor" && f.ProductRelated <= 20) {
    return {
      label: "Fast Returning Buyer (Quick Checkout)",
      explanation:
        "Returning shopper who already knew what to buy and converted with minimal catalog browsing.",
      tone: "cobalt",
    };
  }
  if (f.ProductRelated <= 12 && f.ProductRelated_Duration <= 350) {
    return {
      label: "Express Direct Buyer",
      explanation:
        "Completed a purchase after only a brief visit, leaving few mid-session behavioral clues.",
      tone: "cobalt",
    };
  }
  return {
    label: "Quiet Off-Peak Converter",
    explanation:
      "Purchased during a low-baseline window where mid-session features alone stayed conservative.",
    tone: "neutral",
  };
}
