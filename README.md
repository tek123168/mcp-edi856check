# mcp-edi856check

Deterministic local `stdio` Model Context Protocol (MCP) server for ANSI X12 856 Advance Ship Notice (ASN) compliance auditing and GS1-128 / SSCC-18 Mod-10 check-digit verification.

Powered by [EDI856Check](https://edi856check.com/).

## Privacy Guarantee (Zero Upload)

- **100% Local Execution:** Runs directly on your machine over `stdio` using zero-dependency pure Node.js (`>= 18`).
- **0 KB Uploaded:** Zero network calls. Raw X12 856 ASNs, 850 Purchase Orders, and GS1-128 label manifests never leave your local process.

## Quick Setup (Claude Desktop, Cursor, Windsurf)

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "edi856check": {
      "command": "npx",
      "args": ["-y", "mcp-edi856check"]
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "edi856check": {
      "command": "npx",
      "args": ["-y", "mcp-edi856check"]
    }
  }
}
```

### Windsurf (`~/.codeium/windsurf/mcp_config.json`)

```json
{
  "mcpServers": {
    "edi856check": {
      "command": "npx",
      "args": ["-y", "mcp-edi856check"]
    }
  }
}
```

## Available Tools

### 1. `validate_x12_856`

Validates raw ANSI X12 856 ASN text locally against retailer compliance profiles (`walmart_sqep`, `kehe_2026`, `unfi`, or `generic`), with optional X12 850 PO reconciliation and GS1-128 physical label parity checks.

Checks performed:
- Envelope integrity (`ISA`/`IEA`, `GS`/`GE`, `ST*856`/`SE01` segment counts, `CTT01` HL counts, segment terminator verification)
- Shipment routing & header rules (`BSN`, `DTM*011`/`DTM*017`, `REF*BM` BOL, `REF*CN` PRO, `TD1` weight/packaging, `TD5` SCAC, `N1*ST`/`N1*SF`)
- `HL` hierarchy tree validation (`S-O-T-P-I` / `S-O-P-I` sequence, parent links, empty container detection)
- `MAN*GM` 20-digit SSCC-18 Mod-10 check digits and duplicate detection
- Item `LIN` GTIN-14 / UPC-12 Mod-10 math, `SN1` shipped quantities & UOM, specialty food lot (`REF*LT`/`BX`) and expiration (`DTM*036`/`208`/`511`) rules
- Optional 850 PO vs. 856 ASN line, GTIN, UOM, and quantity reconciliation
- Optional GS1-128 label vs. 856 ASN 1-to-1 parity check (`(00)`, `(01)`, `(10)`, `(15)`, `(17)`, `(37)`)

**Input Schema:**

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `edi_856` | `string` | Yes | Raw ANSI X12 856 ASN text |
| `profile` | `"walmart_sqep" \| "kehe_2026" \| "unfi" \| "generic"` | No | Retailer profile (default: `"walmart_sqep"`) |
| `po_850` | `string` | No | Optional raw X12 850 Purchase Order text |
| `labels_text` | `string` | No | Optional GS1-128 label AI strings or CSV carton manifest |
| `po_value_usd` | `number` | No | Optional PO value for chargeback exposure estimation |
| `min_shelf_life_days` | `integer` | No | Optional minimum remaining shelf life in days |
| `non_palletized` | `boolean` | No | Exempt UNFI Tare (`T`) pallet placard requirement for small parcel |

### 2. `validate_sscc18`

Validates GS1-128 / SSCC-18 barcode strings (18 raw digits, 20-digit `MAN*GM` with leading `00`, or `(00)` parenthesized format) using exact GS1 Modulo-10 check-digit math. Returns exact expected check digit and corrected 18-digit / 20-digit strings on mismatch.

**Input Schema:**

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `sscc` | `string` | Yes | 18-digit SSCC-18, 20-digit `00`+SSCC, or `(00)...` GS1-128 string |
| `require_ai_prefix` | `boolean` | No | Enforce 20-digit X12 `MAN*GM` format with leading `00` (default: `false`) |

## Visual Redline Diffing & Batch Audits

For visual redline diffing, multi-shipment batch CSV audits, warehouse fix-ticket emails, and audit-ready PDF export, use [https://edi856check.com/](https://edi856check.com/).

## Development & Tests

```bash
node --test test/*.test.mjs
```

## License

MIT
