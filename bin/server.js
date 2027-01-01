#!/usr/bin/env node
// Deterministic Local stdio MCP Server for ANSI X12 856 ASN & GS1 SSCC-18 Validation.
// Zero network calls, 0 KB uploaded. Powered by EDI856Check (https://edi856check.com/).

import { auditShipment, validateSscc18 } from "../lib/edi856-engine.js";
import { startStdioMcpServer } from "../lib/mcp-stdio.js";

const SERVER_NAME = "mcp-edi856check";
const SERVER_VERSION = "1.0.0";
const VISUAL_TOOL_NOTE =
  "For visual redline diffing, batch audits, and audit-ready PDF export, visit https://edi856check.com/";

const PROFILE_MAP = Object.freeze({
  walmart_sqep: "walmart_sqep",
  kehe_2026: "kehe_2026",
  unfi: "unfi",
  generic: "general_x12",
  general_x12: "general_x12",
});

function handleValidateX12856(args) {
  const edi856 = typeof args.edi_856 === "string" ? args.edi_856 : "";
  if (!edi856.trim()) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              ok: false,
              error: "Missing required argument: edi_856 (raw ANSI X12 856 ASN text).",
              nextStep: VISUAL_TOOL_NOTE,
            },
            null,
            2,
          ),
        },
        { type: "text", text: VISUAL_TOOL_NOTE },
      ],
    };
  }

  const requestedProfile = String(args.profile || "walmart_sqep").trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(PROFILE_MAP, requestedProfile)) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              ok: false,
              error: `Unsupported profile "${requestedProfile}". Use one of: walmart_sqep, kehe_2026, unfi, generic.`,
              nextStep: VISUAL_TOOL_NOTE,
            },
            null,
            2,
          ),
        },
        { type: "text", text: VISUAL_TOOL_NOTE },
      ],
    };
  }

  const engineProfile = PROFILE_MAP[requestedProfile];
  const audit = auditShipment({
    profile: engineProfile,
    edi856,
    edi850: typeof args.po_850 === "string" ? args.po_850 : "",
    labelsText: typeof args.labels_text === "string" ? args.labels_text : "",
    poValueUsd: Number.isFinite(Number(args.po_value_usd)) ? Number(args.po_value_usd) : 0,
    minShelfLifeDays: Number.isFinite(Number(args.min_shelf_life_days))
      ? Number(args.min_shelf_life_days)
      : 0,
    nonPalletized: Boolean(args.non_palletized),
  });

  const payload = {
    ok: audit.verdict !== "hold",
    verdict: audit.verdict,
    verdictLabel: audit.verdictLabel,
    verdictHeadline: audit.verdictHeadline,
    profile: {
      requested: requestedProfile,
      engineProfile: audit.profile.id,
      label: audit.profile.label,
    },
    counts: audit.counts,
    exposure: audit.exposure,
    summary: {
      shipmentId: audit.stats.shipmentId || "",
      poNumber: audit.stats.poNumber || "",
      bolNumber: audit.stats.bolNumber || "",
      scac: audit.stats.scac || "",
      shipDate: audit.stats.shipDate || "",
      deliveryDate: audit.stats.deliveryDate || "",
      shipToName: audit.stats.shipToName || "",
      shipFromName: audit.stats.shipFromName || "",
      ssccCount: audit.stats.ssccCount || 0,
      invalidSsccCount: audit.stats.invalidSsccCount || 0,
      totalCases: audit.stats.totalCases || 0,
      palletCount: audit.stats.palletCount || 0,
    },
    failingChecks: audit.checks.filter((c) => c.status === "fail"),
    pendingChecks: audit.checks.filter((c) => c.status === "pending"),
    findings: audit.checks,
    nextStep: VISUAL_TOOL_NOTE,
  };

  return {
    content: [
      { type: "text", text: JSON.stringify(payload, null, 2) },
      { type: "text", text: VISUAL_TOOL_NOTE },
    ],
  };
}

function handleValidateSscc18(args) {
  const sscc = typeof args.sscc === "string" ? args.sscc : "";
  if (!sscc.trim()) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              ok: false,
              error: "Missing required argument: sscc (18-digit SSCC-18 or 20-digit MAN*GM string).",
              nextStep: VISUAL_TOOL_NOTE,
            },
            null,
            2,
          ),
        },
        { type: "text", text: VISUAL_TOOL_NOTE },
      ],
    };
  }

  const requireAiPrefix = Boolean(args.require_ai_prefix);
  const check = validateSscc18(sscc, { requireAiPrefix });

  const payload = {
    valid: check.valid,
    input: sscc,
    sscc18: check.sscc18 || null,
    full20: check.full20 || null,
    gs1AiFormat: check.sscc18 ? `(00)${check.sscc18}` : null,
    hasAiPrefix: Boolean(check.hasAiPrefix),
    requireAiPrefix,
    actualCheckDigit: check.actualCheck ?? null,
    expectedCheckDigit: check.expectedCheck ?? null,
    checkDigitValid: check.checkDigitValid ?? false,
    corrected18: check.corrected18 || null,
    corrected20: check.corrected20 || null,
    issue: check.issue || null,
    nextStep: VISUAL_TOOL_NOTE,
  };

  return {
    content: [
      { type: "text", text: JSON.stringify(payload, null, 2) },
      { type: "text", text: VISUAL_TOOL_NOTE },
    ],
  };
}

startStdioMcpServer({
  serverInfo: {
    name: SERVER_NAME,
    version: SERVER_VERSION,
  },
  tools: [
    {
      name: "validate_x12_856",
      description:
        "Validate raw ANSI X12 856 Advance Ship Notice (ASN) text locally against Walmart SQEP, KeHE 2026, UNFI, or generic X12 rules, with optional 850 PO reconciliation and GS1-128 label parity checks.",
      inputSchema: {
        type: "object",
        properties: {
          edi_856: {
            type: "string",
            description: "Raw ANSI X12 856 ASN text (including ISA/GS/ST*856/HL/SE/GE/IEA segments).",
          },
          profile: {
            type: "string",
            enum: ["walmart_sqep", "kehe_2026", "unfi", "generic"],
            default: "walmart_sqep",
            description: "Retailer compliance profile: walmart_sqep, kehe_2026, unfi, or generic.",
          },
          po_850: {
            type: "string",
            description: "Optional raw X12 850 Purchase Order text for PO-to-ASN quantity, UOM, and GTIN reconciliation.",
          },
          labels_text: {
            type: "string",
            description: "Optional printed GS1-128 / SSCC-18 AI label strings or CSV carton manifest for 1-to-1 label parity checks.",
          },
          po_value_usd: {
            type: "number",
            description: "Optional PO dollar value used for percentage-based chargeback exposure estimation.",
          },
          min_shelf_life_days: {
            type: "integer",
            description: "Optional minimum remaining shelf life in days for expiration checks.",
          },
          non_palletized: {
            type: "boolean",
            description: "Set true for non-palletized / small-parcel UNFI shipments to exempt Tare (T) pallet placard checks.",
          },
        },
        required: ["edi_856"],
        additionalProperties: false,
      },
      handler: handleValidateX12856,
    },
    {
      name: "validate_sscc18",
      description:
        "Validate a GS1-128 / SSCC-18 18-digit barcode string (or 20-digit X12 MAN*GM code with leading 00 AI prefix) using exact GS1 Mod-10 check-digit math.",
      inputSchema: {
        type: "object",
        properties: {
          sscc: {
            type: "string",
            description: "SSCC-18 string (18 digits, 20 digits with leading 00, or GS1-128 format like (00)008123450000000016).",
          },
          require_ai_prefix: {
            type: "boolean",
            default: false,
            description: "If true, enforce the 20-digit X12 MAN*GM format with leading GS1 Application Identifier 00.",
          },
        },
        required: ["sscc"],
        additionalProperties: false,
      },
      handler: handleValidateSscc18,
    },
  ],
});
