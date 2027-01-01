// EDI856Check - Deterministic Browser-Local X12 856 ASN, 850 PO & GS1-128 / SSCC-18 Engine.
// Zero EDI files, POs, or label manifests ever leave browser memory.

export const FREE_SHIPMENT_LIMIT = 3;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const DEFAULT_BENCHMARK_PO_USD = 12500;

export const DISCLAIMER_TEXT =
  "Operational pre-ship compliance check only; EDI856Check is not affiliated with Walmart, KeHE, UNFI, GS1 US, or any retailer trading partner. Always verify final EDI maps and physical thermal barcode print grades (ANSI/ISO Grade C or better) against your current trading partner routing guide before releasing freight.";

export const RETAILER_PROFILES = Object.freeze({
  walmart_sqep: Object.freeze({
    id: "walmart_sqep",
    label: "Walmart SQEP",
    shortLabel: "Walmart SQEP",
    requirePackOrTareSscc: true,
    require20DigitManGm: true,
    requireLotExpFood: false,
    requirePalletPlacard: false,
    chargebackSummary: "$200 admin/defect/PO + $1/case or $4/pallet",
  }),
  kehe_2026: Object.freeze({
    id: "kehe_2026",
    label: "KeHE (July 2026 EDI Mandate)",
    shortLabel: "KeHE 2026",
    requirePackOrTareSscc: true,
    require20DigitManGm: true,
    requireLotExpFood: true,
    requirePalletPlacard: false,
    chargebackSummary: "2% of PO bad 856 + 3% barcode defect",
  }),
  unfi: Object.freeze({
    id: "unfi",
    label: "UNFI",
    shortLabel: "UNFI",
    requirePackOrTareSscc: true,
    require20DigitManGm: true,
    requireLotExpFood: true,
    requirePalletPlacard: true,
    chargebackSummary: "Up to $500/PO bad barcode + $30/pallet missing placard",
  }),
  general_x12: Object.freeze({
    id: "general_x12",
    label: "General Retail X12 4010/5010",
    shortLabel: "General X12",
    requirePackOrTareSscc: false,
    require20DigitManGm: true,
    requireLotExpFood: false,
    requirePalletPlacard: false,
    chargebackSummary: "$250/PO standard retailer ASN noncompliance",
  }),
});

export function getProfileConfig(profileId) {
  const key = String(profileId || "").trim().toLowerCase();
  return RETAILER_PROFILES[key] || RETAILER_PROFILES.walmart_sqep;
}

export function formatUsd(amountUsd) {
  const num = Number(amountUsd);
  const safe = Number.isFinite(num) ? num : 0;
  return `$${safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function todayUtcIso() {
  return new Date().toISOString().slice(0, 10);
}

// ---------- GS1 Modulo-10 Check-Digit Math (SSCC-18, GTIN-14, EAN-13, UPC-12, GTIN-8) ----------

export function computeGs1CheckDigit(dataDigits) {
  const clean = String(dataDigits || "").replace(/\s+/g, "");
  if (!/^\d+$/.test(clean) || clean.length < 7) return null;
  let sum = 0;
  for (let i = clean.length - 1, pos = 0; i >= 0; i -= 1, pos += 1) {
    const digit = clean.charCodeAt(i) - 48;
    const weight = pos % 2 === 0 ? 3 : 1;
    sum += digit * weight;
  }
  return (10 - (sum % 10)) % 10;
}

export function validateSscc18(raw, { requireAiPrefix = false } = {}) {
  const stripped = String(raw || "")
    .trim()
    .replace(/^\]C1\s*/, "")
    .replace(/^(\(00\))/, "")
    .replace(/[\s-]+/g, "");
  if (!stripped) {
    return { valid: false, issue: "Empty SSCC-18 value", raw: String(raw || "") };
  }
  if (!/^\d+$/.test(stripped)) {
    return {
      valid: false,
      issue: `Non-numeric characters in SSCC "${stripped}"`,
      raw: stripped,
    };
  }

  let hasAiPrefix = false;
  let sscc18 = "";
  if (stripped.length === 20) {
    if (!stripped.startsWith("00")) {
      return {
        valid: false,
        issue: `20-digit MAN*GM value "${stripped}" must start with GS1 Application Identifier "00"`,
        raw: stripped,
      };
    }
    hasAiPrefix = true;
    sscc18 = stripped.slice(2);
  } else if (stripped.length === 18) {
    hasAiPrefix = false;
    sscc18 = stripped;
    if (/^0{18}$/.test(sscc18)) {
      return {
        valid: false,
        hasAiPrefix: false,
        sscc18,
        full20: `00${sscc18}`,
        issue: `All-zero placeholder SSCC "${sscc18}" is not a valid GS1 SSCC-18`,
        raw: stripped,
      };
    }
    if (requireAiPrefix) {
      const expected = computeGs1CheckDigit(sscc18.slice(0, 17));
      const actual = Number(sscc18[17]);
      const corrected18 = `${sscc18.slice(0, 17)}${expected}`;
      return {
        valid: false,
        hasAiPrefix: false,
        sscc18,
        full20: `00${sscc18}`,
        actualCheck: actual,
        expectedCheck: expected,
        checkDigitValid: actual === expected,
        corrected18,
        corrected20: `00${corrected18}`,
        issue:
          actual === expected
            ? `SSCC "${sscc18}" is 18 digits; X12 MAN*GM requires the 20-digit format with leading "00" ("00${sscc18}")`
            : `SSCC "${sscc18}" is missing leading "00" AND has bad Mod-10 check digit ${actual} (expected ${expected} -> "00${corrected18}")`,
      };
    }
  } else {
    return {
      valid: false,
      issue: `SSCC "${stripped}" has invalid length ${stripped.length} (expected 20 digits with "00" prefix or 18 raw SSCC digits)`,
      raw: stripped,
    };
  }

  if (/^0{18}$/.test(sscc18)) {
    return {
      valid: false,
      hasAiPrefix,
      sscc18,
      full20: `00${sscc18}`,
      issue: `All-zero placeholder SSCC "${stripped}" is not a valid GS1 SSCC-18`,
      raw: stripped,
    };
  }

  const data17 = sscc18.slice(0, 17);
  const actualCheck = Number(sscc18[17]);
  const expectedCheck = computeGs1CheckDigit(data17);
  const corrected18 = `${data17}${expectedCheck}`;
  const corrected20 = `00${corrected18}`;

  if (actualCheck !== expectedCheck) {
    return {
      valid: false,
      hasAiPrefix,
      sscc18,
      full20: `00${sscc18}`,
      actualCheck,
      expectedCheck,
      checkDigitValid: false,
      corrected18,
      corrected20,
      issue: `Invalid GS1 Mod-10 check digit on ${hasAiPrefix ? `00${sscc18}` : sscc18}: got ${actualCheck}, expected ${expectedCheck} (corrected: ${hasAiPrefix ? corrected20 : corrected18})`,
    };
  }

  return {
    valid: true,
    hasAiPrefix,
    sscc18,
    full20: `00${sscc18}`,
    actualCheck,
    expectedCheck,
    checkDigitValid: true,
    corrected18,
    corrected20,
    issue: "",
  };
}

export function validateGtin(raw) {
  const clean = String(raw || "")
    .trim()
    .replace(/^\]C1\s*/, "")
    .replace(/^(\(01\)|\(02\))/, "")
    .replace(/[\s-]+/g, "");
  if (!clean) {
    return { valid: false, issue: "Empty GTIN/UPC value", raw: "" };
  }
  if (!/^\d+$/.test(clean)) {
    return { valid: false, issue: `Non-numeric GTIN/UPC "${clean}"`, raw: clean };
  }
  if (![8, 12, 13, 14].includes(clean.length)) {
    return {
      valid: false,
      issue: `GTIN/UPC "${clean}" has invalid length ${clean.length} (expected 8, 12, 13, or 14 digits)`,
      raw: clean,
    };
  }
  if (/^0+$/.test(clean)) {
    return {
      valid: false,
      length: clean.length,
      raw: clean,
      gtin14: clean.padStart(14, "0"),
      issue: `All-zero placeholder GTIN "${clean}" is not a valid GS1 trade item number`,
    };
  }
  const data = clean.slice(0, -1);
  const actualCheck = Number(clean.slice(-1));
  const expectedCheck = computeGs1CheckDigit(data);
  const corrected = `${data}${expectedCheck}`;
  const gtin14 = clean.padStart(14, "0");
  const corrected14 = corrected.padStart(14, "0");

  if (actualCheck !== expectedCheck) {
    return {
      valid: false,
      length: clean.length,
      raw: clean,
      gtin14,
      actualCheck,
      expectedCheck,
      corrected,
      corrected14,
      issue: `Invalid GTIN-${clean.length} Mod-10 check digit on ${clean}: got ${actualCheck}, expected ${expectedCheck} (corrected: ${corrected})`,
    };
  }
  return {
    valid: true,
    length: clean.length,
    raw: clean,
    gtin14,
    actualCheck,
    expectedCheck,
    corrected,
    corrected14,
    issue: "",
  };
}

// ---------- Date Helpers (YYYYMMDD and GS1 YYMMDD) ----------

export function parseX12Date(raw) {
  const s = String(raw || "").trim();
  if (!/^\d{8}$/.test(s)) return null;
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(4, 6));
  const d = Number(s.slice(6, 8));
  if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

export function parseGs1YyMmDd(raw) {
  const s = String(raw || "").trim();
  if (!/^\d{6}$/.test(s)) return null;
  const yy = Number(s.slice(0, 2));
  const y = 2000 + yy;
  const m = Number(s.slice(2, 4));
  let d = Number(s.slice(4, 6));
  if (m < 1 || m > 12 || d > 31) return null;
  // GS1 General Specifications allow day "00" to denote the last day of the month.
  if (d === 0) {
    const lastDay = new Date(Date.UTC(y, m, 0));
    return lastDay.toISOString().slice(0, 10);
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function normalizeFlexibleDate(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return parseX12Date(s.replace(/-/g, ""));
  }
  if (/^\d{8}$/.test(s)) return parseX12Date(s);
  if (/^\d{6}$/.test(s)) return parseGs1YyMmDd(s);
  return null;
}

// ---------- Real X12 Tokenizer & Envelope Parser ----------

function parseStrictInt(raw) {
  const s = String(raw ?? "").trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number.parseInt(s, 10);
  return Number.isSafeInteger(n) ? n : null;
}

function parsePositiveNumber(raw) {
  const s = String(raw ?? "").trim();
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function tokenizeX12(rawText) {
  const raw = String(rawText || "").replace(/^\uFEFF/, "").trim();
  if (!raw) {
    return {
      ok: false,
      elementSep: "*",
      segmentTerm: "~",
      missingSegmentTerminator: false,
      segments: [],
      error: "Empty X12 input",
    };
  }

  let elementSep = "*";
  let segmentTerm = "~";
  let missingSegmentTerminator = false;

  if (raw.startsWith("ISA") && raw.length >= 4) {
    elementSep = raw[3];
    const nlIdx = raw.search(/[\r\n]/);
    if (raw.length >= 106 && (nlIdx === -1 || nlIdx >= 105)) {
      const candidateTerm = raw[105];
      if (candidateTerm === "\r" || candidateTerm === "\n") {
        segmentTerm = "\n";
        missingSegmentTerminator = true;
      } else if (candidateTerm && candidateTerm !== elementSep && candidateTerm !== " ") {
        segmentTerm = candidateTerm;
      }
    } else if (nlIdx > 0) {
      const firstLine = raw.slice(0, nlIdx).replace(/\r$/, "");
      const lastChar = firstLine[firstLine.length - 1];
      if (lastChar === "~") {
        segmentTerm = "~";
      } else if (!raw.includes("~")) {
        segmentTerm = "\n";
        missingSegmentTerminator = true;
      }
    }
  } else if (!raw.includes("~") && raw.includes("\n")) {
    segmentTerm = "\n";
    missingSegmentTerminator = true;
  }

  if (segmentTerm !== "\n" && !raw.includes(segmentTerm) && raw.includes("\n")) {
    segmentTerm = "\n";
    missingSegmentTerminator = true;
  }

  const rawParts =
    segmentTerm === "\n"
      ? raw.replace(/\r\n/g, "\n").split("\n")
      : raw.split(segmentTerm);

  const segments = [];
  let lineNo = 0;
  for (const part of rawParts) {
    const cleaned = part.replace(/[\r\n]+/g, "").trim();
    if (!cleaned) continue;
    lineNo += 1;
    const elements = cleaned.split(elementSep);
    const tag = (elements[0] || "").trim().toUpperCase();
    segments.push({
      lineNo,
      tag,
      elements,
      raw: cleaned,
    });
  }

  return {
    ok: segments.length > 0,
    elementSep,
    segmentTerm,
    missingSegmentTerminator,
    segments,
    error: segments.length > 0 ? "" : "No X12 segments found",
  };
}

function extractProductIdentifiers(elements, startIdx) {
  const ids = {
    gtin: "",
    gtinQualifier: "",
    sku: "",
    all: [],
  };
  const gtinQuals = new Set(["UK", "UP", "UA", "EN", "UI", "UN"]);
  const skuQuals = new Set(["VN", "SK", "BP", "IN", "VP"]);

  for (let i = startIdx; i + 1 < elements.length; i += 2) {
    const qual = String(elements[i] || "").trim().toUpperCase();
    const val = String(elements[i + 1] || "").trim();
    if (!qual || !val) continue;
    ids.all.push({ qual, val });
    if (gtinQuals.has(qual) && !ids.gtin) {
      ids.gtin = val;
      ids.gtinQualifier = qual;
    }
    if (skuQuals.has(qual) && !ids.sku) {
      ids.sku = val;
    }
  }
  return ids;
}

function parseTransactionSlice(segs, startIdx, endIdx) {
  const header = {
    bsn: null,
    dtmShipped: null,
    dtmDelivery: null,
    td1: [],
    td5: [],
    refBm: null,
    refCn: null,
    n1St: null,
    n1Sf: null,
  };
  const hlNodes = [];
  let st = null;
  let se = null;
  let ctt = null;
  let stIndex = -1;
  let seIndex = -1;
  let declaredSeCount = null;
  let declaredSeCountRaw = "";
  let currentHl = null;
  let currentN1 = null;

  for (let i = startIdx; i <= endIdx && i < segs.length; i += 1) {
    const s = segs[i];
    const e = s.elements;

    if (s.tag === "ST") {
      if (!st) {
        st = s;
        stIndex = i;
      }
    } else if (s.tag === "SE") {
      if (!se) {
        se = s;
        seIndex = i;
        declaredSeCountRaw = (e[1] || "").trim();
        declaredSeCount = parseStrictInt(declaredSeCountRaw);
      }
    } else if (s.tag === "CTT") {
      const cttRaw = (e[1] || "").trim();
      ctt = {
        lineNo: s.lineNo,
        hlCount: parseStrictInt(cttRaw),
        hlCountRaw: cttRaw,
        hashTotal: e[2] || "",
      };
    } else if (s.tag === "BSN") {
      header.bsn = {
        lineNo: s.lineNo,
        purpose: (e[1] || "").trim(),
        shipmentId: (e[2] || "").trim(),
        date: (e[3] || "").trim(),
        time: (e[4] || "").trim(),
        structureCode: (e[5] || "").trim(),
      };
    } else if (s.tag === "HL") {
      currentN1 = null;
      currentHl = {
        lineNo: s.lineNo,
        id: (e[1] || "").trim(),
        parentId: (e[2] || "").trim(),
        levelCode: (e[3] || "").trim().toUpperCase(),
        hasChildren: (e[4] || "").trim(),
        prf: null,
        manGm: [],
        lin: null,
        sn1: null,
        pid: "",
        refLt: [],
        dtm036: [],
        refOther: [],
        td1: [],
        td5: [],
        n1: [],
      };
      hlNodes.push(currentHl);
    } else if (s.tag === "PRF" && currentHl) {
      currentHl.prf = {
        lineNo: s.lineNo,
        poNumber: (e[1] || "").trim(),
        poDate: (e[4] || "").trim(),
      };
    } else if (s.tag === "MAN" && currentHl) {
      const qual = (e[1] || "").trim().toUpperCase();
      const val = (e[2] || "").trim();
      if (qual === "GM" || qual === "SM" || qual === "UC") {
        currentHl.manGm.push({ lineNo: s.lineNo, qualifier: qual, value: val });
      }
    } else if (s.tag === "LIN" && currentHl) {
      const ids = extractProductIdentifiers(e, 2);
      currentHl.lin = {
        lineNo: s.lineNo,
        assignedId: (e[1] || "").trim(),
        ...ids,
      };
    } else if (s.tag === "SN1" && currentHl) {
      const qtyRaw = (e[2] || "").trim();
      const qtyVal = parsePositiveNumber(qtyRaw);
      const uom = (e[3] || "").trim().toUpperCase();
      currentHl.sn1 = {
        lineNo: s.lineNo,
        qty: qtyVal === null ? Number.NaN : qtyVal,
        qtyRaw,
        qtyValid: qtyVal !== null,
        uom,
        uomValid: /^[A-Z0-9]{2}$/.test(uom),
      };
    } else if (s.tag === "PID" && currentHl) {
      const desc = (e[5] || "").trim();
      if (desc) currentHl.pid = currentHl.pid ? `${currentHl.pid} ${desc}` : desc;
    } else if (s.tag === "TD1") {
      const td1Obj = {
        lineNo: s.lineNo,
        packagingCode: (e[1] || "").trim(),
        ladingQty: Number.parseFloat(e[2] || ""),
        weightQual: (e[6] || "").trim(),
        weight: Number.parseFloat(e[7] || ""),
        weightUom: (e[8] || "").trim(),
      };
      if (!currentHl || currentHl.levelCode === "S") header.td1.push(td1Obj);
      if (currentHl) currentHl.td1.push(td1Obj);
    } else if (s.tag === "TD5") {
      const td5Obj = {
        lineNo: s.lineNo,
        idQualifier: (e[2] || "").trim(),
        scac: (e[3] || "").trim().toUpperCase(),
        transportMethod: (e[4] || "").trim(),
        routing: (e[5] || "").trim(),
      };
      if (!currentHl || currentHl.levelCode === "S") header.td5.push(td5Obj);
      if (currentHl) currentHl.td5.push(td5Obj);
    } else if (s.tag === "REF") {
      const qual = (e[1] || "").trim().toUpperCase();
      const val = (e[2] || "").trim();
      const refObj = { lineNo: s.lineNo, qualifier: qual, value: val };
      const atShipmentScope = !currentHl || currentHl.levelCode === "S";
      if (atShipmentScope && qual === "BM" && !header.refBm) header.refBm = refObj;
      if (atShipmentScope && qual === "CN" && !header.refCn) header.refCn = refObj;
      if (currentHl) {
        if (qual === "LT" || qual === "BT" || qual === "BX") {
          if (val) currentHl.refLt.push(refObj);
        } else {
          currentHl.refOther.push(refObj);
        }
      }
    } else if (s.tag === "DTM") {
      const qual = (e[1] || "").trim();
      const dateRaw = (e[2] || "").trim();
      const dtmObj = { lineNo: s.lineNo, qualifier: qual, raw: dateRaw, iso: parseX12Date(dateRaw) };
      const atShipmentScope = !currentHl || currentHl.levelCode === "S";
      if (atShipmentScope && qual === "011" && !header.dtmShipped) header.dtmShipped = dtmObj;
      if (atShipmentScope && (qual === "017" || qual === "002") && !header.dtmDelivery) header.dtmDelivery = dtmObj;
      if ((qual === "036" || qual === "208" || qual === "511") && currentHl) currentHl.dtm036.push(dtmObj);
    } else if (s.tag === "N1") {
      const role = (e[1] || "").trim().toUpperCase();
      const n1Obj = {
        lineNo: s.lineNo,
        role,
        name: (e[2] || "").trim(),
        idQualifier: (e[3] || "").trim(),
        idCode: (e[4] || "").trim(),
      };
      currentN1 = n1Obj;
      const atShipmentScope = !currentHl || currentHl.levelCode === "S";
      if (atShipmentScope && role === "ST" && !header.n1St) header.n1St = n1Obj;
      if (atShipmentScope && role === "SF" && !header.n1Sf) header.n1Sf = n1Obj;
      if (currentHl) currentHl.n1.push(n1Obj);
    } else if (s.tag === "N4" && currentN1) {
      currentN1.city = (e[1] || "").trim();
      currentN1.state = (e[2] || "").trim();
      currentN1.zip = (e[3] || "").trim();
    }
  }

  const actualStSeCount = stIndex >= 0 && seIndex >= stIndex ? seIndex - stIndex + 1 : 0;
  return {
    st,
    se,
    ctt,
    stIndex,
    seIndex,
    actualStSeCount,
    declaredSeCount,
    declaredSeCountRaw,
    header,
    hlNodes,
  };
}

export function parseX12_856(rawText) {
  const tok = tokenizeX12(rawText);
  if (!tok.ok) {
    return {
      ok: false,
      error: tok.error,
      missingSegmentTerminator: tok.missingSegmentTerminator,
      segments: [],
      hlNodes: [],
      envelope: {},
      transactionSets: [],
    };
  }

  const segs = tok.segments;
  let isa = null;
  let iea = null;
  const gsGroups = [];
  let currentGroup = null;
  const stRanges = [];
  let openStIdx = -1;
  let openStGroup = null;

  for (let i = 0; i < segs.length; i += 1) {
    const s = segs[i];
    if (s.tag === "ISA" && !isa) {
      isa = s;
    } else if (s.tag === "IEA" && !iea) {
      iea = s;
    } else if (s.tag === "GS") {
      currentGroup = {
        gs: s,
        ge: null,
        actualStCount: 0,
        declaredGeCount: null,
        declaredGeCountRaw: "",
        transactions: [],
      };
      gsGroups.push(currentGroup);
    } else if (s.tag === "GE") {
      const geRaw = (s.elements[1] || "").trim();
      if (currentGroup && !currentGroup.ge) {
        currentGroup.ge = s;
        currentGroup.declaredGeCountRaw = geRaw;
        currentGroup.declaredGeCount = parseStrictInt(geRaw);
      } else {
        gsGroups.push({
          gs: null,
          ge: s,
          actualStCount: 0,
          declaredGeCountRaw: geRaw,
          declaredGeCount: parseStrictInt(geRaw),
          transactions: [],
        });
      }
      currentGroup = null;
    } else if (s.tag === "ST") {
      if (openStIdx >= 0) {
        stRanges.push({ startIdx: openStIdx, endIdx: i - 1, group: openStGroup });
      }
      openStIdx = i;
      openStGroup = currentGroup;
      if (currentGroup) currentGroup.actualStCount += 1;
    } else if (s.tag === "SE") {
      if (openStIdx >= 0) {
        stRanges.push({ startIdx: openStIdx, endIdx: i, group: openStGroup });
        openStIdx = -1;
        openStGroup = null;
      } else {
        stRanges.push({ startIdx: i, endIdx: i, group: currentGroup });
      }
    }
  }
  if (openStIdx >= 0) {
    stRanges.push({ startIdx: openStIdx, endIdx: segs.length - 1, group: openStGroup });
  }

  const transactionSets = stRanges.map((r) => {
    const tx = parseTransactionSlice(segs, r.startIdx, r.endIdx);
    if (r.group) r.group.transactions.push(tx);
    return { ...tx, group: r.group, startIdx: r.startIdx, endIdx: r.endIdx };
  });

  // Pick the first ST*856 transaction set, or fall back to first ST or whole file
  const primaryTx =
    transactionSets.find((tx) => (tx.st?.elements[1] || "").trim() === "856") ||
    transactionSets[0] ||
    parseTransactionSlice(segs, 0, segs.length - 1);

  const primaryGroup = primaryTx.group || gsGroups[0] || null;
  const ieaRaw = (iea?.elements[1] || "").trim();

  const envelope = {
    isa,
    iea,
    gs: primaryGroup?.gs || null,
    ge: primaryGroup?.ge || null,
    gsGroups,
    actualGsCount: gsGroups.filter((g) => Boolean(g.gs)).length,
    declaredIeaCount: parseStrictInt(ieaRaw),
    declaredIeaCountRaw: ieaRaw,
    st: primaryTx.st,
    se: primaryTx.se,
    ctt: primaryTx.ctt,
    stIndex: primaryTx.stIndex,
    seIndex: primaryTx.seIndex,
    actualStSeCount: primaryTx.actualStSeCount,
    declaredSeCount: primaryTx.declaredSeCount,
    declaredSeCountRaw: primaryTx.declaredSeCountRaw,
    transactionSets,
  };

  return {
    ok: true,
    elementSep: tok.elementSep,
    segmentTerm: tok.segmentTerm,
    missingSegmentTerminator: tok.missingSegmentTerminator,
    segments: segs,
    envelope,
    header: primaryTx.header,
    hlNodes: primaryTx.hlNodes,
    transactionSets,
  };
}

export function splitX12_856Interchange(rawText, baseName = "") {
  const parsed = parseX12_856(rawText);
  if (!parsed.ok) {
    return { ok: false, transactions: [], warnings: [parsed.error] };
  }

  const tx856 = parsed.transactionSets.filter((tx) => (tx.st?.elements[1] || "").trim() === "856");
  if (tx856.length <= 1) {
    const single = tx856[0] || null;
    return {
      ok: true,
      splitCount: 1,
      transactions: [
        {
          name: baseName || single?.header?.bsn?.shipmentId || "Uploaded X12 856",
          edi856: rawText,
          stControl: single?.st?.elements[2]?.trim() || "",
          shipmentId: single?.header?.bsn?.shipmentId || "",
        },
      ],
      warnings: [],
    };
  }

  const sep = parsed.elementSep;
  const term = parsed.segmentTerm === "\n" ? "" : parsed.segmentTerm;
  const env = parsed.envelope;
  const ieaCountValid = env.iea && env.declaredIeaCount === env.actualGsCount;

  const transactions = tx856.map((tx, idx) => {
    const out = [];
    if (env.isa) out.push(`${env.isa.raw}${term}`);
    const grp = tx.group;
    if (grp?.gs) out.push(`${grp.gs.raw}${term}`);
    for (let i = tx.startIdx; i <= tx.endIdx; i += 1) {
      out.push(`${parsed.segments[i].raw}${term}`);
    }
    if (grp?.ge) {
      const geValid = grp.declaredGeCount === grp.actualStCount;
      if (geValid) {
        const geEls = [...grp.ge.elements];
        geEls[1] = "1";
        out.push(`${geEls.join(sep)}${term}`);
      } else {
        out.push(`${grp.ge.raw}${term}`);
      }
    }
    if (env.iea) {
      if (ieaCountValid) {
        const ieaEls = [...env.iea.elements];
        ieaEls[1] = "1";
        out.push(`${ieaEls.join(sep)}${term}`);
      } else {
        out.push(`${env.iea.raw}${term}`);
      }
    }

    const stCtrl = tx.st?.elements[2]?.trim() || String(idx + 1).padStart(4, "0");
    const bsnId = tx.header?.bsn?.shipmentId || "";
    const labelBase = baseName ? `${baseName} ` : "";
    const name = bsnId
      ? `${labelBase}(${bsnId} / ST ${stCtrl})`.trim()
      : `${labelBase}(ST ${stCtrl})`.trim();

    return {
      name,
      edi856: out.join("\n"),
      stControl: stCtrl,
      shipmentId: bsnId,
    };
  });

  const warnings = [];
  if (env.iea && !ieaCountValid) {
    warnings.push(
      `Interchange IEA01 (${env.declaredIeaCountRaw || "blank"}) did not match actual GS count (${env.actualGsCount}); preserved in split rows.`,
    );
  }
  const skippedOther = parsed.transactionSets.length - tx856.length;
  if (skippedOther > 0) {
    warnings.push(`Skipped ${skippedOther} non-856 transaction set(s) inside the interchange.`);
  }

  return {
    ok: true,
    splitCount: transactions.length,
    transactions,
    warnings,
  };
}

export function parseX12_850(rawText) {
  const clean = String(rawText || "").trim();
  if (!clean) return { present: false, ok: false, poNumber: "", poDate: "", items: [], totalValueUsd: 0 };

  const tok = tokenizeX12(clean);
  if (!tok.ok) {
    return { present: true, ok: false, error: tok.error, poNumber: "", poDate: "", items: [], totalValueUsd: 0 };
  }

  let stType = "";
  let poNumber = "";
  let poDate = "";
  const items = [];
  let totalValueUsd = 0;

  for (const s of tok.segments) {
    const e = s.elements;
    if (s.tag === "ST" && !stType) {
      stType = (e[1] || "").trim();
    } else if (s.tag === "BEG") {
      poNumber = (e[3] || "").trim();
      poDate = (e[5] || "").trim();
    } else if (s.tag === "PO1") {
      const qty = Number.parseFloat(e[2] || "");
      const uom = (e[3] || "").trim().toUpperCase();
      const unitPrice = Number.parseFloat(e[4] || "");
      const ids = extractProductIdentifiers(e, 6);
      const gtinInfo = ids.gtin ? validateGtin(ids.gtin) : null;
      const lineTotal =
        Number.isFinite(qty) && Number.isFinite(unitPrice) && qty > 0 && unitPrice >= 0
          ? qty * unitPrice
          : 0;
      totalValueUsd += lineTotal;
      items.push({
        lineNo: s.lineNo,
        poLineId: (e[1] || "").trim(),
        qty: Number.isFinite(qty) ? qty : 0,
        uom,
        unitPrice: Number.isFinite(unitPrice) ? unitPrice : 0,
        gtin: ids.gtin,
        gtin14: gtinInfo?.gtin14 || (ids.gtin ? ids.gtin.padStart(14, "0") : ""),
        sku: ids.sku,
      });
    }
  }

  return {
    present: true,
    ok: Boolean(poNumber || items.length > 0),
    stType,
    poNumber,
    poDate,
    items,
    totalValueUsd: Math.round(totalValueUsd * 100) / 100,
    error: poNumber || items.length > 0 ? "" : "Could not find BEG or PO1 segments in 850 input.",
  };
}

// ---------- GS1-128 Application Identifier String & CSV Label Manifest Parser ----------

const GS1_FIXED_AI_LENGTHS = Object.freeze({
  "00": 18,
  "01": 14,
  "02": 14,
  "11": 6,
  "13": 6,
  "15": 6,
  "17": 6,
});

const GS1_VAR_AI_LIMITS = Object.freeze({
  "10": 20,
  "21": 20,
  "37": 8,
});

function parseRawUnparenthesizedGs1(rawStr, lineIndex) {
  const normalized = String(rawStr || "")
    .replace(/<GS>|\{GS\}|\\x1d/gi, "\x1d")
    .trim();
  if (!normalized || normalized.length < 16) return null;

  const record = {
    sourceLine: lineIndex,
    raw: rawStr,
    sscc: "",
    gtin: "",
    lot: "",
    serial: "",
    bestByRaw: "",
    expRaw: "",
    count: null,
    ais: {},
  };

  let pos = 0;
  let parsedCount = 0;
  while (pos < normalized.length) {
    while (pos < normalized.length && normalized[pos] === "\x1d") pos += 1;
    if (pos >= normalized.length) break;
    if (pos + 2 > normalized.length) return null;

    const ai = normalized.slice(pos, pos + 2);
    if (Object.prototype.hasOwnProperty.call(GS1_FIXED_AI_LENGTHS, ai)) {
      const len = GS1_FIXED_AI_LENGTHS[ai];
      if (pos + 2 + len > normalized.length) return null;
      const val = normalized.slice(pos + 2, pos + 2 + len);
      if (!/^\d+$/.test(val)) return null;
      record.ais[ai] = val;
      if (ai === "00") record.sscc = val;
      else if (ai === "01" || ai === "02") record.gtin = val;
      else if (ai === "15") record.bestByRaw = val;
      else if (ai === "17") record.expRaw = val;
      pos += 2 + len;
      parsedCount += 1;
    } else if (Object.prototype.hasOwnProperty.call(GS1_VAR_AI_LIMITS, ai)) {
      const maxLen = GS1_VAR_AI_LIMITS[ai];
      const gsIdx = normalized.indexOf("\x1d", pos + 2);
      const end = gsIdx >= 0 ? gsIdx : normalized.length;
      const val = normalized.slice(pos + 2, end).trim();
      if (!val || val.length > maxLen) return null;
      if (ai === "37" && !/^\d+$/.test(val)) return null;
      record.ais[ai] = val;
      if (ai === "10") record.lot = val;
      else if (ai === "21") record.serial = val;
      else if (ai === "37") record.count = parseStrictInt(val);
      pos = gsIdx >= 0 ? gsIdx + 1 : normalized.length;
      parsedCount += 1;
    } else {
      return null;
    }
  }

  return parsedCount > 0 && (record.sscc || record.gtin) ? record : null;
}

export function parseGs1AiString(line, lineIndex = 1) {
  const original = String(line || "").trim();
  if (!original) return null;
  const s = original.replace(/^\]C1\s*/, "");

  const matches = [...s.matchAll(/\((\d{2,4})\)([^()]+)/g)];
  if (matches.length > 0) {
    const record = {
      sourceLine: lineIndex,
      raw: original,
      sscc: "",
      gtin: "",
      lot: "",
      serial: "",
      bestByRaw: "",
      expRaw: "",
      count: null,
      ais: {},
    };

    for (const m of matches) {
      const ai = m[1];
      const val = m[2].replace(/\x1d|<GS>|\{GS\}/gi, "").trim();
      record.ais[ai] = val;
      if (ai === "00") record.sscc = val.replace(/\s+/g, "");
      else if (ai === "01" || ai === "02") record.gtin = val.replace(/\s+/g, "");
      else if (ai === "10") record.lot = val;
      else if (ai === "21") record.serial = val;
      else if (ai === "15") record.bestByRaw = val.replace(/\s+/g, "");
      else if (ai === "17") record.expRaw = val.replace(/\s+/g, "");
      else if (ai === "37") {
        const n = parseStrictInt(val);
        if (n !== null) record.count = n;
        else if (val) record.invalidCountRaw = val;
      }
    }
    return record;
  }

  // Try raw unparenthesized GS1-128 scanner string (with optional FNC1/\x1d/<GS> terminators)
  const rawParsed = parseRawUnparenthesizedGs1(s, lineIndex);
  if (rawParsed) {
    rawParsed.raw = original;
    return rawParsed;
  }

  // Allow bare 18-digit SSCC or 20-digit 00+SSCC on a single line
  const digits = s.replace(/\s+/g, "");
  if (/^\d{18}$/.test(digits) || /^00\d{18}$/.test(digits)) {
    return {
      sourceLine: lineIndex,
      raw: original,
      sscc: digits.length === 20 ? digits.slice(2) : digits,
      gtin: "",
      lot: "",
      serial: "",
      bestByRaw: "",
      expRaw: "",
      count: null,
      ais: { "00": digits.length === 20 ? digits.slice(2) : digits },
    };
  }
  return null;
}

export function parseCsvRows(csvText) {
  const text = String(csvText || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (!text) return [];
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v.length > 0)) rows.push(row);
  return rows;
}

function looksLikeGs1Line(line) {
  const s = String(line || "").trim();
  if (!s) return false;
  if (/\(\d{2,4}\)/.test(s)) return true;
  if (/^\]C1/i.test(s) || /<GS>|\{GS\}|\x1d/i.test(s)) return true;
  const compact = s.replace(/[\s-]+/g, "");
  if (/^\d{14,26}$/.test(compact)) return true;
  if (/^(?:00|01|02)[A-Z0-9]{12,24}$/i.test(compact) && (compact.match(/\d/g) || []).length >= 12) {
    return true;
  }
  return false;
}

export function parseGs1Labels(rawInput) {
  const text = String(rawInput || "").trim();
  if (!text) return { present: false, labels: [], warnings: [], ignoredLines: [] };

  const warnings = [];
  const labels = [];
  const ignoredLines = [];

  // Detect CSV manifest header (e.g., sscc,gtin,lot,exp_date,qty)
  const firstLine = text.split(/\r?\n/)[0].toLowerCase();
  if (firstLine.includes(",") && /(sscc|gtin|upc|ean|lot|batch|exp|best_by)/.test(firstLine) && !firstLine.includes("(00)")) {
    const rows = parseCsvRows(text);
    if (rows.length >= 2) {
      const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
      const idx = (names) => headers.findIndex((h) => names.includes(h));
      const iSscc = idx(["sscc", "sscc_18", "sscc18", "man_gm", "label_sscc"]);
      const iGtin = idx(["gtin", "gtin_14", "gtin14", "gtin_12", "upc", "upc_12", "ean", "ean_13"]);
      const iLot = idx(["lot", "lot_no", "lot_number", "batch", "batch_number", "ref_lt"]);
      const iExp = idx(["exp", "exp_date", "expiration", "expiration_date", "ai_17"]);
      const iBestBy = idx(["best_by", "best_before", "ai_15"]);
      const iQty = idx(["qty", "count", "cases", "case_count", "ai_37"]);

      for (let r = 1; r < rows.length; r += 1) {
        const cols = rows[r];
        const ssccRaw = iSscc >= 0 ? cols[iSscc] || "" : "";
        const gtinRaw = iGtin >= 0 ? cols[iGtin] || "" : "";
        const lot = iLot >= 0 ? cols[iLot] || "" : "";
        const expVal = iExp >= 0 ? cols[iExp] || "" : "";
        const bestByVal = iBestBy >= 0 ? cols[iBestBy] || "" : "";
        const qtyRaw = iQty >= 0 ? cols[iQty] || "" : "";
        if (!ssccRaw && !gtinRaw) continue;
        const parsedCount = qtyRaw ? parseStrictInt(qtyRaw) : null;
        labels.push({
          sourceLine: r + 1,
          raw: cols.join(","),
          sscc: ssccRaw.replace(/^\]C1\s*/, "").replace(/^(\(00\))/, "").replace(/[\s-]+/g, ""),
          gtin: gtinRaw.replace(/^\]C1\s*/, "").replace(/^(\(01\)|\(02\))/, "").replace(/[\s-]+/g, ""),
          lot,
          bestByRaw: bestByVal.replace(/[-/]/g, ""),
          bestByIsoDirect: normalizeFlexibleDate(bestByVal),
          expRaw: expVal.replace(/[-/]/g, ""),
          expIsoDirect: normalizeFlexibleDate(expVal),
          count: parsedCount,
          invalidCountRaw: qtyRaw && parsedCount === null ? qtyRaw : "",
        });
      }
      return { present: true, labels, warnings, ignoredLines };
    }
  }

  // Otherwise parse AI strings line-by-line (also split if multiple (00) appear on one line)
  const rawLines = text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .flatMap((line) => {
      const trimmed = line.trim();
      if (!trimmed) return [];
      const count00 = (trimmed.match(/\(00\)/g) || []).length;
      if (count00 > 1) {
        return trimmed.split(/(?=\(00\))/).map((p) => p.trim()).filter(Boolean);
      }
      return [trimmed];
    });

  rawLines.forEach((line, idx) => {
    const parsed = parseGs1AiString(line, idx + 1);
    if (parsed) {
      if (!parsed.sscc && !parsed.gtin) {
        const prev = labels.length > 0 ? labels[labels.length - 1] : null;
        if (prev) {
          const hasOverlap =
            Boolean(parsed.expRaw && prev.expRaw) ||
            Boolean(parsed.bestByRaw && prev.bestByRaw) ||
            Boolean(parsed.lot && prev.lot) ||
            Boolean(parsed.serial && prev.serial) ||
            (parsed.count !== null && prev.count !== null) ||
            Boolean(parsed.invalidCountRaw);
          if (!hasOverlap && (prev.sscc || prev.gtin)) {
            if (parsed.expRaw) prev.expRaw = parsed.expRaw;
            if (parsed.bestByRaw) prev.bestByRaw = parsed.bestByRaw;
            if (parsed.lot) prev.lot = parsed.lot;
            if (parsed.serial) prev.serial = parsed.serial;
            if (parsed.count !== null) prev.count = parsed.count;
            prev.ais = { ...(prev.ais || {}), ...(parsed.ais || {}) };
            prev.mergedLines = [...(prev.mergedLines || [prev.sourceLine]), parsed.sourceLine];
          } else {
            parsed.associatedSscc = prev.sscc || prev.associatedSscc || "";
            parsed.associatedGtin = prev.gtin || prev.associatedGtin || "";
            labels.push(parsed);
          }
        } else {
          parsed.orphaned = true;
          labels.push(parsed);
        }
      } else {
        labels.push(parsed);
      }
    } else if (line.length > 0) {
      if (looksLikeGs1Line(line)) {
        warnings.push(`Label line ${idx + 1} appears to be a malformed GS1-128 / SSCC / GTIN string: "${line.slice(0, 60)}"`);
      } else {
        ignoredLines.push({ lineNo: idx + 1, text: line });
      }
    }
  });

  return { present: true, labels, warnings, ignoredLines };
}

// ---------- Batch CSV Shipment Importer ----------

function parseCsvQuantity(raw, fieldName, rowNum, warnings) {
  const s = String(raw ?? "").trim();
  if (!s) return { present: false, valid: true, value: 0, raw: "" };
  const isPlain = /^\d+(?:\.\d+)?$/.test(s);
  const isThousands = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s);
  if (!isPlain && !isThousands) {
    warnings.push(
      `CSV row ${rowNum} (${fieldName}): unparseable quantity "${s}"; flagged as invalid rather than truncated.`,
    );
    return { present: true, valid: false, value: null, raw: s };
  }
  const num = Number(s.replace(/,/g, ""));
  if (!Number.isFinite(num) || num < 0) {
    warnings.push(`CSV row ${rowNum} (${fieldName}): out-of-range quantity "${s}".`);
    return { present: true, valid: false, value: null, raw: s };
  }
  return { present: true, valid: true, value: num, raw: s };
}

function parseCsvDateField(raw, fieldName, rowNum, warnings) {
  const s = String(raw ?? "").trim();
  if (!s) return { present: false, valid: true, iso: "", raw: "" };
  const iso = normalizeFlexibleDate(s);
  if (!iso) {
    warnings.push(
      `CSV row ${rowNum} (${fieldName}): unrecognized date "${s}" (use YYYY-MM-DD, YYYYMMDD, or YYMMDD).`,
    );
    return { present: true, valid: false, iso: "", raw: s };
  }
  return { present: true, valid: true, iso, raw: s };
}

export function parseBatchShipmentsCsv(csvText) {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return { shipments: [], warnings: ["CSV file must contain a header row and at least one shipment row."] };
  }

  const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  const colWithHeader = (r, names) => {
    for (const name of names) {
      const idx = headers.indexOf(name);
      if (idx >= 0 && r[idx] !== undefined) return { value: r[idx].trim(), header: name };
    }
    return { value: "", header: "" };
  };
  const col = (r, names) => colWithHeader(r, names).value;

  const warnings = [];
  const sanitizeX12Field = (val, fieldName, rowNum) => {
    const rawVal = String(val || "").replace(/[\r\n]+/g, " ").trim();
    if (/[*~]/.test(rawVal)) {
      warnings.push(`CSV row ${rowNum}: stripped X12 delimiter characters (* or ~) from ${fieldName}.`);
      return rawVal.replace(/[*~]+/g, "").trim();
    }
    return rawVal;
  };

  // Group rows by shipment_id + po_number so multi-carton CSV manifests synthesize proper 856 + 850 + GS1-128.
  const grouped = new Map();

  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i];
    const rowNum = i + 1;
    const shipmentId = sanitizeX12Field(
      col(r, ["shipment_id", "asn_id", "bsn_id"]),
      "shipment_id",
      rowNum,
    );
    const poNumber = sanitizeX12Field(
      col(r, ["po_number", "po", "po_num"]),
      "po_number",
      rowNum,
    );
    const profileRaw = col(r, ["retailer_profile", "profile", "retailer"]).toLowerCase();
    let profile = "walmart_sqep";
    if (profileRaw.includes("kehe")) profile = "kehe_2026";
    else if (profileRaw.includes("unfi")) profile = "unfi";
    else if (profileRaw.includes("general") || profileRaw.includes("x12")) profile = "general_x12";

    const key = shipmentId || poNumber ? `${shipmentId}::${poNumber}` : `ROW::${rowNum}`;
    if (!grouped.has(key)) {
      const shipDateParsed = parseCsvDateField(col(r, ["ship_date", "dtm_011"]), "ship_date", rowNum, warnings);
      const deliveryDateParsed = parseCsvDateField(
        col(r, ["delivery_date", "est_delivery", "dtm_017"]),
        "delivery_date",
        rowNum,
        warnings,
      );
      const weightCol = colWithHeader(r, ["gross_weight_lb", "weight_lb", "gross_weight", "weight", "td1_weight"]);
      const weightParsed = parseCsvQuantity(weightCol.value, weightCol.header || "gross_weight", rowNum, warnings);
      const explicitWeightUom = sanitizeX12Field(col(r, ["weight_uom"]), "weight_uom", rowNum).toUpperCase();
      const weightUom =
        explicitWeightUom || (weightCol.header.endsWith("_lb") && weightParsed.present ? "LB" : "");
      const poValRaw = col(r, ["po_value_usd", "po_value", "po_amount"]).replace(/^\$/, "").trim();
      const poValParsed = parseCsvQuantity(poValRaw, "po_value_usd", rowNum, warnings);
      const displayName =
        shipmentId && poNumber
          ? `${shipmentId} (PO ${poNumber})`
          : shipmentId || (poNumber ? `PO ${poNumber}` : `CSV Row ${rowNum}`);

      grouped.set(key, {
        id: `csv_${Date.now().toString(36)}_${i}`,
        name: displayName,
        profile,
        clientWorkspace: col(r, ["client_workspace", "client", "brand", "customer"]),
        poValueUsd: poValParsed.valid && poValParsed.value ? poValParsed.value : 0,
        shipmentId,
        poNumber,
        bol: sanitizeX12Field(col(r, ["bol_number", "bol", "ref_bm"]), "bol_number", rowNum),
        pro: sanitizeX12Field(col(r, ["pro_number", "tracking", "ref_cn"]), "pro_number", rowNum),
        scac: sanitizeX12Field(col(r, ["scac", "carrier_scac", "td5_scac"]), "scac", rowNum).toUpperCase(),
        shipDate: shipDateParsed.iso
          ? shipDateParsed.iso.replace(/-/g, "")
          : shipDateParsed.present
            ? sanitizeX12Field(shipDateParsed.raw, "ship_date", rowNum)
            : "",
        deliveryDate: deliveryDateParsed.iso
          ? deliveryDateParsed.iso.replace(/-/g, "")
          : deliveryDateParsed.present
            ? sanitizeX12Field(deliveryDateParsed.raw, "delivery_date", rowNum)
            : "",
        shipToName: sanitizeX12Field(col(r, ["ship_to", "dc_name", "retailer_dc"]), "ship_to", rowNum),
        shipToId: sanitizeX12Field(col(r, ["ship_to_id", "dc_id", "gln"]), "ship_to_id", rowNum),
        shipFromName: sanitizeX12Field(col(r, ["ship_from", "warehouse", "3pl"]), "ship_from", rowNum),
        shipFromId: sanitizeX12Field(col(r, ["ship_from_id", "warehouse_id", "3pl_id"]), "ship_from_id", rowNum),
        packagingCode: sanitizeX12Field(col(r, ["packaging_code", "td1_pkg", "td1_packaging"]), "packaging_code", rowNum),
        weight: weightParsed.valid && weightParsed.present && weightParsed.value > 0 ? weightParsed.value : null,
        weightUom,
        csvImportErrors: [],
        lines: [],
      });
      if (!weightParsed.valid) {
        grouped.get(key).csvImportErrors.push(`Row ${rowNum}: invalid gross weight "${weightCol.value}"`);
      }
      if (!shipDateParsed.valid) {
        grouped.get(key).csvImportErrors.push(`Row ${rowNum}: unrecognized ship_date "${shipDateParsed.raw}"`);
      }
      if (!deliveryDateParsed.valid) {
        grouped.get(key).csvImportErrors.push(`Row ${rowNum}: unrecognized delivery_date "${deliveryDateParsed.raw}"`);
      }
    }
    const entry = grouped.get(key);
    const sscc = sanitizeX12Field(col(r, ["sscc_18", "sscc", "man_gm", "label_sscc"]), "sscc_18", rowNum);
    const gtin = sanitizeX12Field(
      col(r, ["gtin_14", "gtin", "gtin_12", "upc", "upc_12", "ean", "ean_13"]),
      "gtin",
      rowNum,
    );
    const sku = sanitizeX12Field(col(r, ["sku", "item_sku", "vn"]), "sku", rowNum);
    const lot = sanitizeX12Field(col(r, ["lot_number", "lot_no", "lot", "batch", "batch_number"]), "lot_number", rowNum);
    const expParsed = parseCsvDateField(col(r, ["exp_date", "expiration_date", "best_by"]), "exp_date", rowNum, warnings);
    const orderedParsed = parseCsvQuantity(col(r, ["ordered_qty", "po_qty"]), "ordered_qty", rowNum, warnings);
    const shippedParsed = parseCsvQuantity(col(r, ["shipped_qty", "asn_qty", "qty", "cases"]), "shipped_qty", rowNum, warnings);
    const uom = sanitizeX12Field(col(r, ["uom", "unit"]), "uom", rowNum).toUpperCase();

    // Explicit printed label columns ONLY (never copy ASN columns onto labels!)
    const labelSscc = sanitizeX12Field(col(r, ["printed_label_sscc", "label_ai_00"]), "printed_label_sscc", rowNum);
    const labelGtin = sanitizeX12Field(
      col(r, ["printed_label_gtin", "label_gtin", "label_gtin_14", "label_ai_01"]),
      "printed_label_gtin",
      rowNum,
    );
    const labelLot = sanitizeX12Field(
      col(r, ["printed_label_lot", "label_lot", "label_lot_number", "label_ai_10"]),
      "printed_label_lot",
      rowNum,
    );
    const labelExpParsed = parseCsvDateField(
      col(r, ["printed_label_exp_date", "label_exp_date", "label_exp", "label_ai_17"]),
      "printed_label_exp_date",
      rowNum,
      warnings,
    );
    const labelQtyParsed = parseCsvQuantity(
      col(r, ["printed_label_qty", "label_qty", "label_count", "label_ai_37"]),
      "printed_label_qty",
      rowNum,
      warnings,
    );

    const unitPriceRaw = col(r, ["unit_price", "price", "po1_price", "unit_cost"]).replace(/^\$/, "").trim();
    const unitPriceParsed = parseCsvQuantity(unitPriceRaw, "unit_price", rowNum, warnings);
    const unitPrice =
      unitPriceParsed.valid && unitPriceParsed.present && unitPriceParsed.value > 0
        ? unitPriceParsed.value
        : null;

    if (!orderedParsed.valid) {
      entry.csvImportErrors.push(`Row ${rowNum}: unparseable ordered_qty "${orderedParsed.raw}"`);
    }
    if (!shippedParsed.valid) {
      entry.csvImportErrors.push(`Row ${rowNum}: unparseable shipped_qty "${shippedParsed.raw}"`);
    }
    if (!expParsed.valid) {
      entry.csvImportErrors.push(`Row ${rowNum}: unrecognized exp_date "${expParsed.raw}"`);
    }
    if (!labelExpParsed.valid) {
      entry.csvImportErrors.push(`Row ${rowNum}: unrecognized printed_label_exp_date "${labelExpParsed.raw}"`);
    }
    if (!labelQtyParsed.valid) {
      entry.csvImportErrors.push(`Row ${rowNum}: unparseable printed_label_qty "${labelQtyParsed.raw}"`);
    }

    for (const [colLabel, val] of [
      ["sscc_18", sscc],
      ["printed_label_sscc", labelSscc],
      ["gtin", gtin],
      ["printed_label_gtin", labelGtin],
    ]) {
      if (val && /e\+\d+/i.test(val)) {
        warnings.push(
          `CSV row ${rowNum} (${colLabel}): "${val}" looks corrupted by Excel scientific notation (E+). Format barcode columns as Text before exporting CSV.`,
        );
      }
    }

    if (!sscc && !gtin) {
      warnings.push(`CSV row ${rowNum}: missing both SSCC-18 and GTIN-14; imported with incomplete pack data.`);
    }
    entry.lines.push({
      sscc,
      labelSscc,
      labelGtin,
      labelLot,
      labelExpIso: labelExpParsed.iso,
      labelExpRaw: labelExpParsed.present && !labelExpParsed.valid ? sanitizeX12Field(labelExpParsed.raw, "printed_label_exp_date", rowNum) : "",
      labelQty: labelQtyParsed.valid && labelQtyParsed.present ? labelQtyParsed.value : null,
      gtin,
      sku,
      lot,
      expIso: expParsed.iso,
      expRawInvalid: expParsed.present && !expParsed.valid ? sanitizeX12Field(expParsed.raw, "exp_date", rowNum) : "",
      orderedQty: orderedParsed.valid ? orderedParsed.value : 0,
      orderedQtyValid: orderedParsed.valid,
      shippedQty: shippedParsed.valid ? shippedParsed.value : null,
      shippedQtyRaw: shippedParsed.valid ? String(shippedParsed.value) : sanitizeX12Field(shippedParsed.raw, "shipped_qty", rowNum),
      uom,
      unitPrice,
    });
  }

  const shipments = [];
  for (const g of grouped.values()) {
    // Synthesize X12 856 + optional 850 + GS1-128 text from CSV rows without fabricating omitted fields.
    const segs856 = [
      "ISA*00*          *00*          *ZZ*CSVIMPORT      *ZZ*CSVIMPORT      *261230*0800*U*00401*000000101*0*P*>~",
      "GS*SH*CSVIMPORT*CSVIMPORT*20261230*0800*101*X*004010~",
    ];
    const body856 = [
      "ST*856*0001~",
      `BSN*00*${g.shipmentId}*${g.shipDate}*0800*0001~`,
      "HL*1**S~",
    ];
    const totalShippedLading = g.lines.reduce(
      (acc, l) => acc + (Number.isFinite(l.shippedQty) && l.shippedQty > 0 ? l.shippedQty : 0),
      0,
    );
    if (g.weight !== null || g.packagingCode) {
      body856.push(
        `TD1*${g.packagingCode}*${totalShippedLading || ""}****G*${g.weight !== null ? g.weight : ""}*${g.weightUom}~`,
      );
    }
    if (g.scac) {
      body856.push(`TD5*B*2*${g.scac}*M~`);
    }
    if (g.bol) body856.push(`REF*BM*${g.bol}~`);
    if (g.pro) body856.push(`REF*CN*${g.pro}~`);
    if (g.shipDate) body856.push(`DTM*011*${g.shipDate}~`);
    if (g.deliveryDate) body856.push(`DTM*017*${g.deliveryDate}~`);
    if (g.shipToName || g.shipToId) {
      body856.push(`N1*ST*${g.shipToName}*92*${g.shipToId}~`);
    }
    if (g.shipFromName || g.shipFromId) {
      body856.push(
        g.shipFromId ? `N1*SF*${g.shipFromName}*92*${g.shipFromId}~` : `N1*SF*${g.shipFromName}~`,
      );
    }

    let hlId = 2;
    const orderHl = hlId;
    body856.push(`HL*${orderHl}*1*O~`);
    if (g.poNumber || g.shipDate) {
      body856.push(`PRF*${g.poNumber}***${g.shipDate}~`);
    }
    hlId += 1;

    const labelLines = [];
    const poMap = new Map();

    for (const line of g.lines) {
      const packHl = hlId;
      body856.push(`HL*${packHl}*${orderHl}*P~`);
      if (line.sscc) {
        const cleanSscc = line.sscc.replace(/\s+/g, "");
        body856.push(`MAN*GM*${cleanSscc}~`);
      }
      hlId += 1;

      const itemHl = hlId;
      body856.push(`HL*${itemHl}*${packHl}*I~`);
      const linParts = ["LIN", String(itemHl)];
      if (line.gtin) linParts.push("UK", line.gtin);
      if (line.sku) linParts.push("VN", line.sku);
      body856.push(`${linParts.join("*")}~`);
      body856.push(`SN1**${line.shippedQtyRaw}*${line.uom}~`);
      if (line.lot) body856.push(`REF*LT*${line.lot}~`);
      if (line.expIso) body856.push(`DTM*036*${line.expIso.replace(/-/g, "")}~`);
      else if (line.expRawInvalid) body856.push(`DTM*036*${line.expRawInvalid}~`);
      hlId += 1;

      // GS1-128 label string: emit ONLY explicit printed label columns (never copy ASN fields onto labels!)
      if (line.labelSscc || line.labelGtin) {
        const aiParts = [];
        if (line.labelSscc) {
          const cleanLbl = line.labelSscc.replace(/\s+/g, "");
          const s18 = cleanLbl.length === 20 && cleanLbl.startsWith("00") ? cleanLbl.slice(2) : cleanLbl;
          aiParts.push(`(00)${s18}`);
        }
        if (line.labelGtin) aiParts.push(`(01)${line.labelGtin.padStart(14, "0")}`);
        if (line.labelExpIso) aiParts.push(`(17)${line.labelExpIso.replace(/-/g, "").slice(2)}`);
        else if (line.labelExpRaw) aiParts.push(`(17)${line.labelExpRaw}`);
        if (line.labelLot) aiParts.push(`(10)${line.labelLot}`);
        if (line.labelQty !== null && line.labelQty > 0) aiParts.push(`(37)${line.labelQty}`);
        labelLines.push(aiParts.join(""));
      }

      if (line.orderedQtyValid && line.orderedQty > 0) {
        const pKey = `${line.gtin || line.sku}::${line.uom}`;
        const prev = poMap.get(pKey) || {
          gtin: line.gtin,
          sku: line.sku,
          uom: line.uom,
          qty: 0,
          explicitUnitPrice: null,
        };
        prev.qty += line.orderedQty;
        if (line.unitPrice !== null && prev.explicitUnitPrice === null) {
          prev.explicitUnitPrice = line.unitPrice;
        }
        poMap.set(pKey, prev);
      }
    }

    const totalHls = hlId - 1;
    body856.push(`CTT*${totalHls}~`);
    body856.push(`SE*${body856.length + 1}*0001~`);
    segs856.push(...body856, "GE*1*101~", "IEA*1*000000101~");

    let edi850 = "";
    if (poMap.size > 0) {
      const poItems = [...poMap.values()];
      let explicitValueSum = 0;
      let unpricedTotalQty = 0;
      for (const item of poItems) {
        if (item.explicitUnitPrice !== null) {
          explicitValueSum += item.explicitUnitPrice * item.qty;
        } else {
          unpricedTotalQty += item.qty;
        }
      }
      const remainingPoValue = Math.max(0, g.poValueUsd - explicitValueSum);
      const allocatedUnitPrice =
        remainingPoValue > 0 && unpricedTotalQty > 0
          ? remainingPoValue / unpricedTotalQty
          : 0;

      const poBody = [
        "ST*850*0001~",
        `BEG*00*SA*${g.poNumber}**${g.shipDate}~`,
      ];
      let lineIdx = 1;
      for (const item of poItems) {
        const priceNum =
          item.explicitUnitPrice !== null ? item.explicitUnitPrice : allocatedUnitPrice;
        const unitPriceStr = priceNum > 0 ? priceNum.toFixed(4) : "0";
        const parts = ["PO1", String(lineIdx), String(item.qty), item.uom, unitPriceStr, ""];
        if (item.gtin) parts.push("UK", item.gtin);
        if (item.sku) parts.push("VN", item.sku);
        poBody.push(`${parts.join("*")}~`);
        lineIdx += 1;
      }
      poBody.push(`CTT*${lineIdx - 1}~`);
      poBody.push(`SE*${poBody.length + 1}*0001~`);
      edi850 = [
        "ISA*00*          *00*          *ZZ*CSVIMPORT      *ZZ*CSVIMPORT      *261229*0900*U*00401*000000201*0*P*>~",
        "GS*PO*CSVIMPORT*CSVIMPORT*20261229*0900*201*X*004010~",
        ...poBody,
        "GE*1*201~",
        "IEA*1*000000201~",
      ].join("\n");
    }

    shipments.push(
      normalizeShipment({
        id: g.id,
        name: g.name,
        profile: g.profile,
        clientWorkspace: g.clientWorkspace,
        poValueUsd: g.poValueUsd,
        edi856: segs856.join("\n"),
        edi850,
        labelsText: labelLines.join("\n"),
        sourceType: "csv",
        csvImportErrors: g.csvImportErrors,
      }),
    );
  }

  return { shipments, warnings };
}

// ---------- Shipment Normalization ----------

export function normalizeShipment(raw = {}) {
  const minShelf = Number.parseInt(raw.minShelfLifeDays, 10);
  return {
    id: String(raw.id || `shp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
    name: String(raw.name || "").trim(),
    profile: RETAILER_PROFILES[String(raw.profile || "").toLowerCase()]
      ? String(raw.profile).toLowerCase()
      : "walmart_sqep",
    clientWorkspace: String(raw.clientWorkspace || "").trim(),
    poValueUsd: Number.isFinite(Number(raw.poValueUsd)) ? Number(raw.poValueUsd) : 0,
    minShelfLifeDays: Number.isFinite(minShelf) && minShelf > 0 ? minShelf : 0,
    nonPalletized: Boolean(raw.nonPalletized),
    hideExposureOnPrint: Boolean(raw.hideExposureOnPrint),
    edi856: String(raw.edi856 || ""),
    edi850: String(raw.edi850 || ""),
    labelsText: String(raw.labelsText || ""),
    labelPdfRasterWarning: Boolean(raw.labelPdfRasterWarning),
    warehouseEmail: String(raw.warehouseEmail || "").trim(),
    senderName: String(raw.senderName || "").trim(),
    senderTitle: String(raw.senderTitle || "").trim(),
    senderEmail: String(raw.senderEmail || "").trim(),
    senderPhone: String(raw.senderPhone || "").trim(),
    physicalScanVerified: Boolean(raw.physicalScanVerified),
    sourceType: String(raw.sourceType || "edi"),
    csvImportErrors: Array.isArray(raw.csvImportErrors) ? raw.csvImportErrors.map(String) : [],
  };
}

// ---------- Core Deterministic 856 + 850 + GS1-128 Compliance Audit ----------

const VALID_HL_CHILDREN = Object.freeze({
  S: new Set(["O"]),
  O: new Set(["T", "P", "I"]),
  T: new Set(["P", "I"]),
  P: new Set(["I"]),
  I: new Set([]),
});

function checkSortWeight(status) {
  if (status === "fail") return 0;
  if (status === "pending") return 1;
  if (status === "pass") return 2;
  return 3;
}

export function auditShipment(rawShipment) {
  const shipment = normalizeShipment(rawShipment);
  const profile = getProfileConfig(shipment.profile);
  const checks = [];
  const addCheck = (c) => {
    checks.push({
      id: c.id,
      group: c.group,
      segmentRef: c.segmentRef,
      lineNo: c.lineNo || null,
      rule: c.rule,
      status: c.status, // "fail" | "pending" | "pass"
      detail: c.detail,
      remediation: c.remediation || "",
      defectCategory: c.defectCategory || "asn", // "asn" | "barcode" | "pallet" | "po"
    });
  };

  const parsed856 = parseX12_856(shipment.edi856);
  if (!parsed856.ok) {
    addCheck({
      id: "x12_parse",
      group: "Envelope",
      segmentRef: "ISA / ST*856",
      rule: "Valid X12 856 Advance Ship Notice input",
      status: shipment.edi856.trim() ? "fail" : "pending",
      detail: shipment.edi856.trim()
        ? `Could not parse X12 856 text: ${parsed856.error}`
        : "Paste or upload an X12 856 ASN file to run pre-ship validation.",
      remediation: "Upload a valid .edi / .x12 / .txt 856 transaction file.",
    });
    return finalizeAudit(shipment, profile, parsed856, null, null, checks, {
      ssccCount: 0,
      invalidSsccCount: 0,
      totalCases: 0,
      palletCount: 0,
      poNumber: "",
      shipmentId: "",
      effectivePoValueUsd: shipment.poValueUsd || DEFAULT_BENCHMARK_PO_USD,
      poValueSource: shipment.poValueUsd > 0 ? "manual" : "benchmark",
    });
  }

  const { envelope, header, hlNodes } = parsed856;
  const isCsvSource = shipment.sourceType === "csv";

  if (shipment.csvImportErrors.length > 0) {
    addCheck({
      id: "csv_import_errors",
      group: "CSV Import",
      segmentRef: "CSV",
      rule: "CSV Quantity & Date Parsing Integrity",
      status: "fail",
      detail: shipment.csvImportErrors.join(" | "),
      remediation: "Correct malformed CSV quantities (use plain numbers or standard thousands separators like 1,200) and ISO YYYY-MM-DD dates, then re-import.",
    });
  }

  // 1. Envelope & Segment Count Checks
  if (isCsvSource) {
    const naDetail = "N/A (CSV source; synthetic X12 envelope generated locally for rule evaluation, not audited against a raw EDI file).";
    addCheck({
      id: "env_isa_iea",
      group: "Envelope",
      segmentRef: "ISA / IEA",
      rule: "Interchange Envelope ISA/IEA integrity",
      status: "na",
      detail: naDetail,
    });
    addCheck({
      id: "env_gs_ge",
      group: "Envelope",
      segmentRef: "GS / GE",
      rule: "Functional Group GS/GE integrity",
      status: "na",
      detail: naDetail,
    });
    addCheck({
      id: "env_st_se",
      group: "Envelope",
      segmentRef: "ST*856 / SE",
      rule: "Transaction Set ST*856 / SE segment count",
      status: "na",
      detail: naDetail,
    });
    addCheck({
      id: "env_ctt",
      group: "Envelope",
      segmentRef: "CTT01",
      rule: "CTT01 HL segment count match",
      status: "na",
      detail: naDetail,
    });
  } else {
    const st856Sets = (parsed856.transactionSets || []).filter(
      (tx) => (tx.st?.elements[1] || "").trim() === "856",
    );
    if (st856Sets.length > 1) {
      const ctrls = st856Sets.map((tx, idx) => tx.st?.elements[2]?.trim() || `#${idx + 1}`);
      addCheck({
        id: "env_multi_st",
        group: "Envelope",
        segmentRef: "ST*856",
        lineNo: st856Sets[1]?.st?.lineNo,
        rule: "Single ST*856 Transaction Set Per Shipment Row",
        status: "fail",
        detail: `Input contains ${st856Sets.length} ST*856 transaction sets (control numbers: ${ctrls.join(", ")}); single-shipment audit inspects only the first ST*856 and cannot clear unverified trailing ASNs.`,
        remediation: "Split multi-ST*856 interchanges into separate shipment rows so every ASN is audited individually.",
      });
    }

    const hasIsaIea = Boolean(envelope.isa && envelope.iea);
    const isaCtrl = envelope.isa?.elements[13]?.trim() || "";
    const ieaCtrl = envelope.iea?.elements[2]?.trim() || "";
    const isaIssues = [];
    if (parsed856.missingSegmentTerminator) {
      isaIssues.push("Missing X12 segment terminator (e.g. \"~\"); segments appear separated only by newlines");
    }
    if (!hasIsaIea) {
      isaIssues.push("Missing ISA or IEA interchange envelope segment");
    } else {
      if (!isaCtrl || !ieaCtrl) {
        isaIssues.push(`Missing control number in ISA13 ("${isaCtrl}") or IEA02 ("${ieaCtrl}")`);
      } else if (isaCtrl !== ieaCtrl) {
        isaIssues.push(`ISA13 control number "${isaCtrl}" does not match IEA02 "${ieaCtrl}"`);
      }
      if (envelope.declaredIeaCount === null) {
        isaIssues.push(`IEA01 group count "${envelope.declaredIeaCountRaw || "(blank)"}" must be a valid integer`);
      } else if (envelope.declaredIeaCount !== envelope.actualGsCount) {
        isaIssues.push(`IEA01 declares ${envelope.declaredIeaCount} functional group(s), but interchange contains ${envelope.actualGsCount} GS group(s)`);
      }
    }
    if (isaIssues.length > 0) {
      addCheck({
        id: "env_isa_iea",
        group: "Envelope",
        segmentRef: "ISA / IEA",
        lineNo: envelope.iea?.lineNo || envelope.isa?.lineNo || 1,
        rule: "Interchange Envelope ISA/IEA integrity",
        status: "fail",
        detail: isaIssues.join(" | "),
        remediation: "Ensure full X12 interchange wrapper with explicit segment terminators (~), matching non-empty ISA13/IEA02 control numbers, and exact IEA01 GS group count.",
      });
    } else {
      addCheck({
        id: "env_isa_iea",
        group: "Envelope",
        segmentRef: "ISA / IEA",
        lineNo: envelope.isa.lineNo,
        rule: "Interchange Envelope ISA/IEA integrity",
        status: "pass",
        detail: `ISA/IEA control #${isaCtrl} matched (${envelope.actualGsCount} GS group(s), delimiter "${parsed856.elementSep}", terminator "${parsed856.segmentTerm}").`,
      });
    }

    const gsGroups = envelope.gsGroups || [];
    const gsIssues = [];
    if (gsGroups.length === 0 || !envelope.gs || !envelope.ge) {
      gsIssues.push("Missing GS or GE functional group wrapper");
    } else {
      for (let gIdx = 0; gIdx < gsGroups.length; gIdx += 1) {
        const grp = gsGroups[gIdx];
        const tag = gsGroups.length > 1 ? `Group #${gIdx + 1}: ` : "";
        if (!grp.gs || !grp.ge) {
          gsIssues.push(`${tag}Unmatched GS/GE boundary`);
          continue;
        }
        const gCtrl = grp.gs.elements[6]?.trim() || "";
        const eCtrl = grp.ge.elements[2]?.trim() || "";
        if (!gCtrl || !eCtrl) {
          gsIssues.push(`${tag}Missing control number in GS06 ("${gCtrl}") or GE02 ("${eCtrl}")`);
        } else if (gCtrl !== eCtrl) {
          gsIssues.push(`${tag}GS06 control number "${gCtrl}" does not match GE02 "${eCtrl}"`);
        }
        if (grp.declaredGeCount === null) {
          gsIssues.push(`${tag}GE01 transaction count "${grp.declaredGeCountRaw || "(blank)"}" must be a valid integer`);
        } else if (grp.declaredGeCount !== grp.actualStCount) {
          gsIssues.push(`${tag}GE01 declares ${grp.declaredGeCount} transaction set(s), but group contains ${grp.actualStCount} ST set(s)`);
        }
      }
    }
    if (gsIssues.length > 0) {
      addCheck({
        id: "env_gs_ge",
        group: "Envelope",
        segmentRef: "GS / GE",
        lineNo: envelope.ge?.lineNo || envelope.gs?.lineNo || 2,
        rule: "Functional Group GS/GE integrity",
        status: "fail",
        detail: gsIssues.join(" | "),
        remediation: "Ensure every GS*SH / GE pair has non-empty matching GS06/GE02 control numbers and exact GE01 transaction set count.",
      });
    } else {
      const gsCtrl = envelope.gs.elements[6]?.trim() || "";
      addCheck({
        id: "env_gs_ge",
        group: "Envelope",
        segmentRef: "GS / GE",
        lineNo: envelope.gs.lineNo,
        rule: "Functional Group GS/GE integrity",
        status: "pass",
        detail: `GS*${envelope.gs.elements[1] || "SH"} / GE control #${gsCtrl} verified (${gsGroups[0]?.actualStCount || 1} ST set(s)).`,
      });
    }

    const stCode = envelope.st?.elements[1]?.trim() || "";
    const stCtrl = envelope.st?.elements[2]?.trim() || "";
    const seCtrl = envelope.se?.elements[2]?.trim() || "";
    if (!envelope.st || !envelope.se || stCode !== "856") {
      addCheck({
        id: "env_st_se",
        group: "Envelope",
        segmentRef: "ST*856 / SE",
        lineNo: envelope.st?.lineNo || 1,
        rule: "Transaction Set ST*856 / SE segment count",
        status: "fail",
        detail: !envelope.st || !envelope.se
          ? "Missing ST or SE transaction set boundary."
          : `Expected ST*856 transaction set, found ST*${stCode || "(blank)"}.`,
        remediation: "Verify you uploaded an X12 856 Advance Ship Notice with valid ST*856 and SE trailer.",
      });
    } else if (envelope.declaredSeCount === null) {
      addCheck({
        id: "env_st_se",
        group: "Envelope",
        segmentRef: "SE01",
        lineNo: envelope.se.lineNo,
        rule: "Transaction Set ST*856 / SE segment count",
        status: "fail",
        detail: `SE01 segment count "${envelope.declaredSeCountRaw || "(blank)"}" is not a strict numeric integer (expected ${envelope.actualStSeCount}).`,
        remediation: `Set SE01 on line ${envelope.se.lineNo} to exact integer ${envelope.actualStSeCount}.`,
      });
    } else if (envelope.declaredSeCount !== envelope.actualStSeCount) {
      addCheck({
        id: "env_st_se",
        group: "Envelope",
        segmentRef: "SE01",
        lineNo: envelope.se.lineNo,
        rule: "Transaction Set ST*856 / SE segment count",
        status: "fail",
        detail: `SE01 declares ${envelope.declaredSeCount} segments, but actual ST-to-SE count is ${envelope.actualStSeCount}.`,
        remediation: `Update SE01 on line ${envelope.se.lineNo} from ${envelope.declaredSeCount} to ${envelope.actualStSeCount} to prevent 997 rejection.`,
      });
    } else if (!stCtrl || !seCtrl || stCtrl !== seCtrl) {
      addCheck({
        id: "env_st_se",
        group: "Envelope",
        segmentRef: "ST02 / SE02",
        lineNo: envelope.se.lineNo,
        rule: "Transaction Set ST*856 / SE segment count",
        status: "fail",
        detail: !stCtrl || !seCtrl
          ? `Missing control number in ST02 ("${stCtrl}") or SE02 ("${seCtrl}").`
          : `ST02 control "${stCtrl}" does not match SE02 "${seCtrl}".`,
        remediation: `Set non-empty matching ST02 and SE02 control numbers (e.g. "${stCtrl || "0001"}") on line ${envelope.se.lineNo}.`,
      });
    } else {
      addCheck({
        id: "env_st_se",
        group: "Envelope",
        segmentRef: "ST*856 / SE",
        lineNo: envelope.se.lineNo,
        rule: "Transaction Set ST*856 / SE segment count",
        status: "pass",
        detail: `ST*856 / SE01 count exact (${envelope.actualStSeCount} segments, control #${stCtrl}).`,
      });
    }

    if (!envelope.ctt) {
      addCheck({
        id: "env_ctt",
        group: "Envelope",
        segmentRef: "CTT01",
        lineNo: envelope.se?.lineNo,
        rule: "CTT01 HL segment count match",
        status: "fail",
        detail: `Missing CTT transaction total segment (expected CTT*${hlNodes.length}).`,
        remediation: `Insert CTT*${hlNodes.length}~ immediately before SE.`,
      });
    } else if (envelope.ctt.hlCount === null) {
      addCheck({
        id: "env_ctt",
        group: "Envelope",
        segmentRef: "CTT01",
        lineNo: envelope.ctt.lineNo,
        rule: "CTT01 HL segment count match",
        status: "fail",
        detail: `CTT01 value "${envelope.ctt.hlCountRaw || "(blank)"}" is not a strict numeric integer (expected ${hlNodes.length}).`,
        remediation: `Update CTT01 on line ${envelope.ctt.lineNo} to exact integer ${hlNodes.length}.`,
      });
    } else if (envelope.ctt.hlCount !== hlNodes.length) {
      addCheck({
        id: "env_ctt",
        group: "Envelope",
        segmentRef: "CTT01",
        lineNo: envelope.ctt.lineNo,
        rule: "CTT01 HL segment count match",
        status: "fail",
        detail: `CTT01 declares ${envelope.ctt.hlCount} HL segments, but ASN contains ${hlNodes.length} HL segments.`,
        remediation: `Update CTT01 on line ${envelope.ctt.lineNo} to ${hlNodes.length}.`,
      });
    } else {
      addCheck({
        id: "env_ctt",
        group: "Envelope",
        segmentRef: "CTT01",
        lineNo: envelope.ctt.lineNo,
        rule: "CTT01 HL segment count match",
        status: "pass",
        detail: `CTT01 matches ${hlNodes.length} HL hierarchy segments.`,
      });
    }
  }

  // 2. Mandatory Shipment & Routing Segments
  if (!header.bsn || !header.bsn.shipmentId || !parseX12Date(header.bsn.date)) {
    addCheck({
      id: "hdr_bsn",
      group: "Shipment Header",
      segmentRef: "BSN",
      lineNo: header.bsn?.lineNo,
      rule: "BSN Beginning Segment (Purpose, Shipment ID, Date, Time)",
      status: "fail",
      detail: !header.bsn
        ? "Missing BSN segment."
        : `Incomplete BSN segment (Shipment ID="${header.bsn.shipmentId}", Date="${header.bsn.date}").`,
      remediation: "Include BSN*00*<ShipmentID>*<YYYYMMDD>*<HHMM>*0001~ right after ST*856.",
    });
  } else {
    addCheck({
      id: "hdr_bsn",
      group: "Shipment Header",
      segmentRef: "BSN",
      lineNo: header.bsn.lineNo,
      rule: "BSN Beginning Segment (Purpose, Shipment ID, Date, Time)",
      status: "pass",
      detail: `Shipment ID ${header.bsn.shipmentId} (Purpose ${header.bsn.purpose || "00"}, Date ${parseX12Date(header.bsn.date)}).`,
    });
  }

  if (!header.dtmShipped?.iso || !header.dtmDelivery?.iso) {
    addCheck({
      id: "hdr_dtm",
      group: "Shipment Header",
      segmentRef: "DTM*011 / DTM*017",
      lineNo: header.dtmShipped?.lineNo || header.dtmDelivery?.lineNo,
      rule: "Shipped (DTM*011) & Est. Delivery (DTM*017) Dates",
      status: "fail",
      detail: !header.dtmShipped?.iso
        ? "Missing or invalid DTM*011 (Shipped Date)."
        : "Missing or invalid DTM*017 (Estimated Delivery Date).",
      remediation: "Include both valid YYYYMMDD dates: DTM*011 (Shipped) and DTM*017 (Estimated Delivery).",
    });
  } else if (header.dtmDelivery.iso < header.dtmShipped.iso) {
    addCheck({
      id: "hdr_dtm",
      group: "Shipment Header",
      segmentRef: "DTM*017",
      lineNo: header.dtmDelivery.lineNo,
      rule: "Shipped (DTM*011) & Est. Delivery (DTM*017) Dates",
      status: "fail",
      detail: `Estimated delivery ${header.dtmDelivery.iso} precedes ship date ${header.dtmShipped.iso}.`,
      remediation: `Correct DTM*017 on line ${header.dtmDelivery.lineNo} so delivery date is on or after ${header.dtmShipped.iso}.`,
    });
  } else {
    addCheck({
      id: "hdr_dtm",
      group: "Shipment Header",
      segmentRef: "DTM*011 / DTM*017",
      lineNo: header.dtmShipped.lineNo,
      rule: "Shipped (DTM*011) & Est. Delivery (DTM*017) Dates",
      status: "pass",
      detail: `Shipped ${header.dtmShipped.iso}, Est. Delivery ${header.dtmDelivery.iso}.`,
    });
  }

  if (!header.refBm?.value) {
    addCheck({
      id: "hdr_ref_bm",
      group: "Routing & Carrier",
      segmentRef: "REF*BM",
      lineNo: header.bsn?.lineNo,
      rule: "Bill of Lading Number (REF*BM)",
      status: "fail",
      detail: "Missing mandatory REF*BM (Bill of Lading / VICS BOL) segment at Shipment HL level.",
      remediation: "Add REF*BM*<BOL_NUMBER>~ under HL*1**S so the receiving DC can match the truck appointment.",
    });
  } else {
    addCheck({
      id: "hdr_ref_bm",
      group: "Routing & Carrier",
      segmentRef: "REF*BM",
      lineNo: header.refBm.lineNo,
      rule: "Bill of Lading Number (REF*BM)",
      status: "pass",
      detail: `BOL #${header.refBm.value}.`,
    });
  }

  if (!header.refCn?.value) {
    addCheck({
      id: "hdr_ref_cn",
      group: "Routing & Carrier",
      segmentRef: "REF*CN",
      lineNo: header.refBm?.lineNo || header.bsn?.lineNo,
      rule: "Carrier PRO / Tracking Number (REF*CN)",
      status: profile.id === "walmart_sqep" ? "fail" : "pending",
      detail: "Missing REF*CN (Carrier PRO / Tracking Number).",
      remediation: "Add REF*CN*<PRO_OR_TRACKING>~ under HL*1**S before dispatch.",
    });
  } else {
    addCheck({
      id: "hdr_ref_cn",
      group: "Routing & Carrier",
      segmentRef: "REF*CN",
      lineNo: header.refCn.lineNo,
      rule: "Carrier PRO / Tracking Number (REF*CN)",
      status: "pass",
      detail: `PRO / Tracking #${header.refCn.value}.`,
    });
  }

  const firstTd1 = header.td1[0];
  const firstTd5 = header.td5[0];
  if (!firstTd1 || !firstTd1.packagingCode || !Number.isFinite(firstTd1.weight) || firstTd1.weight <= 0) {
    addCheck({
      id: "hdr_td1",
      group: "Routing & Carrier",
      segmentRef: "TD1",
      lineNo: firstTd1?.lineNo,
      rule: "Carrier Packaging & Gross Weight (TD1)",
      status: "fail",
      detail: !firstTd1
        ? "Missing TD1 packaging and gross weight segment."
        : `Incomplete TD1 (packaging="${firstTd1.packagingCode}", weight="${firstTd1.weight || "missing"}").`,
      remediation: "Include TD1 with valid packaging code (e.g., CTN25 or PLT71), lading qty, and gross weight > 0.",
    });
  } else {
    addCheck({
      id: "hdr_td1",
      group: "Routing & Carrier",
      segmentRef: "TD1",
      lineNo: firstTd1.lineNo,
      rule: "Carrier Packaging & Gross Weight (TD1)",
      status: "pass",
      detail: `${firstTd1.packagingCode} x ${firstTd1.ladingQty || 1}, Gross Weight ${firstTd1.weight} ${firstTd1.weightUom || "LB"}.`,
    });
  }

  if (!firstTd5 || !/^[A-Z]{2,4}$/.test(firstTd5.scac)) {
    addCheck({
      id: "hdr_td5",
      group: "Routing & Carrier",
      segmentRef: "TD503",
      lineNo: firstTd5?.lineNo,
      rule: "Carrier SCAC Routing Code (TD5)",
      status: "fail",
      detail: !firstTd5
        ? "Missing TD5 carrier routing segment."
        : `Invalid or missing SCAC code "${firstTd5.scac || "(blank)"}" in TD503 (expected 2-4 uppercase letters).`,
      remediation: "Populate TD5*B*2*<SCAC>*M~ with the assigned carrier SCAC (e.g., FXFE, UPSN, ABFS).",
    });
  } else {
    addCheck({
      id: "hdr_td5",
      group: "Routing & Carrier",
      segmentRef: "TD503",
      lineNo: firstTd5.lineNo,
      rule: "Carrier SCAC Routing Code (TD5)",
      status: "pass",
      detail: `Carrier SCAC ${firstTd5.scac}.`,
    });
  }

  if (!header.n1St?.name || !header.n1St?.idCode || !header.n1Sf?.name) {
    addCheck({
      id: "hdr_n1",
      group: "Routing & Carrier",
      segmentRef: "N1*ST / N1*SF",
      lineNo: header.n1St?.lineNo || header.n1Sf?.lineNo,
      rule: "Ship-To DC ID (N1*ST) & Ship-From (N1*SF)",
      status: "fail",
      detail: !header.n1St?.name
        ? "Missing N1*ST (Ship-To DC) segment."
        : !header.n1St?.idCode
          ? `N1*ST ("${header.n1St.name}") is missing N104 DC/GLN identifier.`
          : "Missing N1*SF (Ship-From Warehouse) segment.",
      remediation: "Include N1*ST with N103/N104 DC/GLN code and N1*SF with Ship-From facility name.",
    });
  } else {
    addCheck({
      id: "hdr_n1",
      group: "Routing & Carrier",
      segmentRef: "N1*ST / N1*SF",
      lineNo: header.n1St.lineNo,
      rule: "Ship-To DC ID (N1*ST) & Ship-From (N1*SF)",
      status: "pass",
      detail: `Ship-To: ${header.n1St.name} (ID ${header.n1St.idCode}); Ship-From: ${header.n1Sf.name}.`,
    });
  }

  // 3. HL Hierarchy Tree Validation
  const hlById = new Map();
  const hlErrors = [];
  const levelsSeen = new Set();

  for (let i = 0; i < hlNodes.length; i += 1) {
    const node = hlNodes[i];
    const expectedSeq = String(i + 1);
    levelsSeen.add(node.levelCode);

    if (node.id !== expectedSeq) {
      hlErrors.push(`Line ${node.lineNo}: HL01="${node.id}" out of sequence (expected "${expectedSeq}")`);
    }
    if (hlById.has(node.id)) {
      hlErrors.push(`Line ${node.lineNo}: duplicate HL01 ID "${node.id}"`);
    }

    if (i === 0) {
      if (node.levelCode !== "S" || node.parentId !== "") {
        hlErrors.push(`Line ${node.lineNo}: root HL must be level "S" with blank parent HL02 (found level "${node.levelCode}", parent "${node.parentId}")`);
      }
    } else {
      const parent = hlById.get(node.parentId);
      if (!parent) {
        hlErrors.push(`Line ${node.lineNo}: orphan HL*${node.id}*${node.parentId}*${node.levelCode} references missing parent HL02="${node.parentId}"`);
      } else {
        const allowed = VALID_HL_CHILDREN[parent.levelCode];
        if (!allowed || !allowed.has(node.levelCode)) {
          hlErrors.push(`Line ${node.lineNo}: invalid HL transition ${parent.levelCode} -> ${node.levelCode} (HL*${node.id})`);
        }
      }
    }
    hlById.set(node.id, node);
  }

  const orderHls = hlNodes.filter((n) => n.levelCode === "O");
  const tareHls = hlNodes.filter((n) => n.levelCode === "T");
  const packHls = hlNodes.filter((n) => n.levelCode === "P");
  const itemHls = hlNodes.filter((n) => n.levelCode === "I");

  // Flag empty Pack (P) or Tare (T) containers that have no child HL nodes beneath them
  const hlChildrenCount = new Map();
  for (const node of hlNodes) {
    if (node.parentId) {
      hlChildrenCount.set(node.parentId, (hlChildrenCount.get(node.parentId) || 0) + 1);
    }
  }
  for (const p of packHls) {
    if (!hlChildrenCount.get(p.id)) {
      hlErrors.push(`Line ${p.lineNo}: empty Pack HL*${p.id} has no child Item (I) segment`);
    }
  }
  for (const t of tareHls) {
    if (!hlChildrenCount.get(t.id)) {
      hlErrors.push(`Line ${t.lineNo}: empty Tare HL*${t.id} has no child Pack (P) or Item (I) segment`);
    }
  }

  if (hlNodes.length === 0 || hlErrors.length > 0) {
    addCheck({
      id: "hl_tree",
      group: "HL Hierarchy",
      segmentRef: "HL",
      lineNo: hlNodes[0]?.lineNo,
      rule: "HL Sequence, Parent Links & Level Structure (S-O-T-P-I / S-O-P-I)",
      status: "fail",
      detail: hlErrors.length > 0 ? hlErrors.join("; ") : "No HL hierarchy segments found.",
      remediation: "Fix HL01 sequence numbers, HL02 parent IDs, and ensure valid S -> O -> (T) -> P -> I hierarchy.",
    });
  } else {
    const structureTag = ["S", "O", "T", "P", "I"].filter((lvl) => levelsSeen.has(lvl)).join("-");
    addCheck({
      id: "hl_tree",
      group: "HL Hierarchy",
      segmentRef: "HL",
      lineNo: hlNodes[0].lineNo,
      rule: "HL Sequence, Parent Links & Level Structure (S-O-T-P-I / S-O-P-I)",
      status: "pass",
      detail: `Valid ${structureTag} tree (${orderHls.length} Order, ${tareHls.length} Tare, ${packHls.length} Pack, ${itemHls.length} Item).`,
    });
  }

  // Profile-specific Pack/Tare MAN*GM requirement
  const containerHls = [...tareHls, ...packHls];
  if (profile.requirePackOrTareSscc && containerHls.length === 0) {
    addCheck({
      id: "hl_pack_required",
      group: "HL Hierarchy",
      segmentRef: "HL*..*P / MAN*GM",
      lineNo: orderHls[0]?.lineNo,
      rule: `${profile.shortLabel} Pack/Tare SSCC-18 Level Required`,
      status: "fail",
      detail: `${profile.label} requires Pack (P) or Tare (T) HL levels with MAN*GM SSCC-18 serial numbers, but none were found.`,
      remediation: "Switch ASN map from Pick-and-Pack SOI to SOPI or SOTPI and emit MAN*GM*00<SSCC18>~ on every carton/pallet.",
      defectCategory: "barcode",
    });
  }

  // UNFI Pallet Placard Check
  if (profile.requirePalletPlacard) {
    const tareWithMan = tareHls.filter((n) => n.manGm.length > 0);
    if (shipment.nonPalletized && tareHls.length === 0) {
      addCheck({
        id: "unfi_pallet_placard",
        group: "Retailer Rules",
        segmentRef: "HL*..*T / MAN*GM",
        lineNo: orderHls[0]?.lineNo,
        rule: "UNFI Pallet Tare (T) Level & Placard SSCC-18",
        status: "pass",
        detail: "Marked as Non-palletized / Small Parcel; Tare (T) pallet placard not required.",
      });
    } else if (tareHls.length === 0 || tareWithMan.length < tareHls.length) {
      addCheck({
        id: "unfi_pallet_placard",
        group: "Retailer Rules",
        segmentRef: "HL*..*T / MAN*GM",
        lineNo: tareHls[0]?.lineNo || orderHls[0]?.lineNo,
        rule: "UNFI Pallet Tare (T) Level & Placard SSCC-18",
        status: tareHls.length === 0 ? "pending" : "fail",
        detail: tareHls.length === 0
          ? "No Tare (T) pallet HL found. If shipping palletized LTL/FTL to UNFI, include T-level pallet SSCC placards ($30/pallet fine if omitted), or check Non-palletized / Small Parcel."
          : `${tareHls.length - tareWithMan.length} Tare (T) pallet node(s) missing MAN*GM pallet SSCC-18.`,
        remediation: "Add HL*<id>*<orderId>*T~ with MAN*GM*00<PalletSSCC18>~ for every palletized load to UNFI.",
        defectCategory: "pallet",
      });
    } else {
      addCheck({
        id: "unfi_pallet_placard",
        group: "Retailer Rules",
        segmentRef: "HL*..*T / MAN*GM",
        lineNo: tareHls[0].lineNo,
        rule: "UNFI Pallet Tare (T) Level & Placard SSCC-18",
        status: "pass",
        detail: `${tareWithMan.length} pallet Tare (T) placard SSCC-18 node(s) present.`,
      });
    }
  }

  // 4. SSCC-18 Mod-10 Check-Digit & Duplicate Validation across MAN*GM
  const asnSsccs = [];
  const ssccSeen = new Map();
  const ssccIssues = [];
  const duplicateSsccs = [];

  for (const node of hlNodes) {
    if ((node.levelCode === "P" || node.levelCode === "T") && node.manGm.length === 0) {
      ssccIssues.push(`Line ${node.lineNo} (HL*${node.id} ${node.levelCode}): missing MAN*GM SSCC-18 segment`);
    }
    for (const man of node.manGm) {
      const check = validateSscc18(man.value, { requireAiPrefix: profile.require20DigitManGm });
      const ssccEntry = {
        lineNo: man.lineNo,
        hlId: node.id,
        levelCode: node.levelCode,
        raw: man.value,
        ...check,
      };
      asnSsccs.push(ssccEntry);
      if (!check.valid) {
        ssccIssues.push(`Line ${man.lineNo} (HL*${node.id}): ${check.issue}`);
      }
      const dedupeKey = check.sscc18 || man.value;
      if (ssccSeen.has(dedupeKey)) {
        const firstLine = ssccSeen.get(dedupeKey);
        duplicateSsccs.push(`${check.full20 || man.value} (lines ${firstLine} and ${man.lineNo})`);
      } else {
        ssccSeen.set(dedupeKey, man.lineNo);
      }
    }
  }

  if (asnSsccs.length === 0) {
    addCheck({
      id: "sscc_mod10",
      group: "SSCC-18 & Barcodes",
      segmentRef: "MAN*GM",
      rule: "SSCC-18 Format & GS1 Mod-10 Check Digits",
      status: profile.requirePackOrTareSscc ? "fail" : "pending",
      detail: "No MAN*GM SSCC-18 serial numbers present in 856.",
      remediation: "Include 20-digit MAN*GM*00<18-digit-SSCC>~ on every Pack (P) and Tare (T) HL.",
      defectCategory: "barcode",
    });
  } else if (ssccIssues.length > 0) {
    addCheck({
      id: "sscc_mod10",
      group: "SSCC-18 & Barcodes",
      segmentRef: "MAN*GM",
      lineNo: asnSsccs.find((x) => !x.valid)?.lineNo,
      rule: "SSCC-18 Format & GS1 Mod-10 Check Digits",
      status: "fail",
      detail: ssccIssues.join(" | "),
      remediation: "Correct invalid SSCC-18 check digits in WMS/ERP and reprint affected GS1-128 labels before truck release.",
      defectCategory: "barcode",
    });
  } else {
    addCheck({
      id: "sscc_mod10",
      group: "SSCC-18 & Barcodes",
      segmentRef: "MAN*GM",
      lineNo: asnSsccs[0].lineNo,
      rule: "SSCC-18 Format & GS1 Mod-10 Check Digits",
      status: "pass",
      detail: `All ${asnSsccs.length} MAN*GM SSCC-18 code(s) passed 20-digit "00" prefix & exact GS1 Mod-10 math.`,
    });
  }

  if (duplicateSsccs.length > 0) {
    addCheck({
      id: "sscc_unique",
      group: "SSCC-18 & Barcodes",
      segmentRef: "MAN*GM",
      rule: "Unique SSCC-18 Per Carton / Pallet (Zero Duplicates)",
      status: "fail",
      detail: `Duplicate SSCC-18 detected across containers: ${duplicateSsccs.join("; ")}.`,
      remediation: "Assign a distinct SSCC-18 serial number to each physical carton/pallet and reprint the duplicate label.",
      defectCategory: "barcode",
    });
  } else if (asnSsccs.length > 0) {
    addCheck({
      id: "sscc_unique",
      group: "SSCC-18 & Barcodes",
      segmentRef: "MAN*GM",
      rule: "Unique SSCC-18 Per Carton / Pallet (Zero Duplicates)",
      status: "pass",
      detail: `${asnSsccs.length} unique SSCC-18 serial number(s), 0 duplicates.`,
    });
  }

  // Helper: collect effective non-empty REF*LT/BT/BX and DTM*036/208/511 for an Item HL (inheriting from parent Pack P if omitted on Item)
  const getEffectiveLots = (item) => {
    const ownLots = item.refLt.filter((r) => Boolean(r.value));
    if (ownLots.length > 0) return ownLots;
    const parent = hlById.get(item.parentId);
    if (parent && parent.levelCode === "P") {
      const parentLots = parent.refLt.filter((r) => Boolean(r.value));
      if (parentLots.length > 0) return parentLots;
    }
    return [];
  };
  const getEffectiveExps = (item) => {
    if (item.dtm036.length > 0) return item.dtm036;
    const parent = hlById.get(item.parentId);
    if (parent && parent.levelCode === "P" && parent.dtm036.length > 0) return parent.dtm036;
    return [];
  };
  const daysBetweenIso = (startIso, endIso) => {
    const a = Date.parse(`${startIso}T00:00:00Z`);
    const b = Date.parse(`${endIso}T00:00:00Z`);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return Math.round((b - a) / 86400000);
  };

  // 5. Item GTIN-14 / UPC-12 Mod-10, SN1 Qty/UOM & Specialty Food Lot/Exp Checks
  const CASE_UOMS = new Set(["CA", "CS", "CT"]);
  const gtinIssues = [];
  const qtyIssues = [];
  const itemSummaryByKey = new Map();
  let totalCases = 0;
  let caseUomCases = 0;
  let validGtinCount = 0;
  const missingLotItems = [];
  const missingExpItems = [];
  const expiredAsnItems = [];
  const shortShelfLifeItems = [];
  const refDate = header.dtmDelivery?.iso || header.dtmShipped?.iso || todayUtcIso();

  for (const item of itemHls) {
    if (!item.sn1) {
      qtyIssues.push(`Line ${item.lineNo} (HL*${item.id}): missing SN1 shipped quantity segment`);
    } else {
      if (!item.sn1.qtyValid) {
        qtyIssues.push(`Line ${item.sn1.lineNo} (HL*${item.id}): invalid SN102 quantity "${item.sn1.qtyRaw || "(blank)"}" (must be positive numeric)`);
      }
      if (!item.sn1.uomValid) {
        qtyIssues.push(`Line ${item.sn1.lineNo} (HL*${item.id}): missing or invalid SN103 UOM "${item.sn1.uom || "(blank)"}"`);
      }
    }
    const qty = item.sn1?.qtyValid ? item.sn1.qty : 0;
    const uom = item.sn1?.uom || "";
    totalCases += qty;
    if (CASE_UOMS.has(uom)) caseUomCases += qty;

    let normGtin14 = "";
    if (item.lin?.gtin) {
      const gCheck = validateGtin(item.lin.gtin);
      if (!gCheck.valid) {
        gtinIssues.push(`Line ${item.lin.lineNo} (HL*${item.id}): ${gCheck.issue}`);
      } else {
        validGtinCount += 1;
        normGtin14 = gCheck.gtin14;
      }
    } else {
      gtinIssues.push(`Line ${item.lin?.lineNo || item.lineNo} (HL*${item.id}): missing GTIN/UPC (LIN*UK/UP/UA/EN)`);
    }

    const matchKey = normGtin14 || item.lin?.gtin?.padStart(14, "0") || item.lin?.sku || `HL-${item.id}`;
    const prev = itemSummaryByKey.get(matchKey) || {
      key: matchKey,
      gtin14: normGtin14 || item.lin?.gtin || "",
      sku: item.lin?.sku || "",
      uom,
      qty: 0,
      uoms: new Set(),
      qtyByUom: new Map(),
      lineNos: [],
    };
    prev.qty += qty;
    if (uom) {
      prev.uoms.add(uom);
      prev.qtyByUom.set(uom, (prev.qtyByUom.get(uom) || 0) + qty);
    }
    prev.lineNos.push(item.sn1?.lineNo || item.lineNo);
    itemSummaryByKey.set(matchKey, prev);

    // Specialty food Lot (REF*LT/BT/BX) & Expiration (DTM*036/208/511), with Pack (P) inheritance
    const effLots = getEffectiveLots(item);
    const effExps = getEffectiveExps(item);
    if (effLots.length === 0) {
      missingLotItems.push(`HL*${item.id} (line ${item.lineNo})`);
    }
    if (effExps.length === 0) {
      missingExpItems.push(`HL*${item.id} (line ${item.lineNo})`);
    } else {
      for (const d of effExps) {
        if (!d.iso) {
          expiredAsnItems.push(`Line ${d.lineNo} (HL*${item.id}): invalid DTM*${d.qualifier} date "${d.raw}"`);
        } else if (d.iso <= refDate) {
          expiredAsnItems.push(`Line ${d.lineNo} (HL*${item.id}): DTM*${d.qualifier} expiration ${d.iso} is on or before delivery/ship date ${refDate}`);
        } else if (shipment.minShelfLifeDays > 0 && (profile.requireLotExpFood || shipment.minShelfLifeDays > 0)) {
          const remDays = daysBetweenIso(refDate, d.iso);
          if (remDays !== null && remDays < shipment.minShelfLifeDays) {
            shortShelfLifeItems.push(`Line ${d.lineNo} (HL*${item.id}): ${remDays} days remaining from ${refDate} to ${d.iso} (below ${shipment.minShelfLifeDays}-day min shelf life)`);
          }
        }
      }
    }
  }

  if (itemHls.length === 0) {
    addCheck({
      id: "item_gtin",
      group: "Item & Traceability",
      segmentRef: "LIN / SN1",
      rule: "Item GTIN-14 / UPC-12 Mod-10 Validation",
      status: "fail",
      detail: "No Item (I) HL segments found in 856.",
      remediation: "Include HL*..*I with LIN (GTIN/UPC) and SN1 (shipped qty & UOM).",
    });
  } else if (gtinIssues.length > 0) {
    addCheck({
      id: "item_gtin",
      group: "Item & Traceability",
      segmentRef: "LIN",
      lineNo: itemHls[0].lin?.lineNo,
      rule: "Item GTIN-14 / UPC-12 Mod-10 Validation",
      status: "fail",
      detail: gtinIssues.join(" | "),
      remediation: "Fix invalid GTIN-14 / UPC-12 check digits in your ERP item master and regenerate the 856.",
      defectCategory: "barcode",
    });
  } else {
    addCheck({
      id: "item_gtin",
      group: "Item & Traceability",
      segmentRef: "LIN",
      lineNo: itemHls[0].lin?.lineNo,
      rule: "Item GTIN-14 / UPC-12 Mod-10 Validation",
      status: "pass",
      detail: `All ${validGtinCount} item LIN GTIN/UPC code(s) passed GS1 Mod-10 validation (${totalCases} total units/cases).`,
    });
  }

  if (itemHls.length > 0 && qtyIssues.length > 0) {
    addCheck({
      id: "item_sn1_qty",
      group: "Item & Traceability",
      segmentRef: "SN1",
      lineNo: itemHls.find((i) => !i.sn1 || !i.sn1.qtyValid || !i.sn1.uomValid)?.sn1?.lineNo || itemHls[0].lineNo,
      rule: "Item Shipped Quantity & UOM (SN102 / SN103)",
      status: "fail",
      detail: qtyIssues.join(" | "),
      remediation: "Ensure every Item HL includes SN1**<positive_qty>*<2-char_UOM>~ (e.g. SN1**24*CA~).",
    });
  }

  if (profile.requireLotExpFood || expiredAsnItems.length > 0 || shortShelfLifeItems.length > 0) {
    if (expiredAsnItems.length > 0) {
      addCheck({
        id: "food_exp",
        group: "Item & Traceability",
        segmentRef: "DTM*036",
        rule: "Expiration / Code Date Validity (DTM*036 / 208 / 511)",
        status: "fail",
        detail: expiredAsnItems.join(" | "),
        remediation: "Pull expired or short-coded stock from shipment and update DTM*036 + GS1-128 (17) labels.",
      });
    } else if (profile.requireLotExpFood && missingExpItems.length > 0) {
      addCheck({
        id: "food_exp",
        group: "Item & Traceability",
        segmentRef: "DTM*036",
        rule: `${profile.shortLabel} Expiration / Best-By Date (DTM*036 / 208 / 511)`,
        status: "fail",
        detail: `Missing expiration/best-by DTM (036/208/511) on ${missingExpItems.join(", ")}.`,
        remediation: "Emit DTM*036*<YYYYMMDD>~ under each Item or Pack HL for KeHE / UNFI specialty food traceability.",
      });
    } else if (shortShelfLifeItems.length > 0) {
      addCheck({
        id: "food_exp",
        group: "Item & Traceability",
        segmentRef: "DTM*036",
        rule: `${profile.shortLabel} Minimum Shelf Life Threshold (${shipment.minShelfLifeDays} days)`,
        status: "pending",
        detail: shortShelfLifeItems.join(" | "),
        remediation: `Confirm buyer acceptance for short-coded inventory or swap lots meeting the ${shipment.minShelfLifeDays}-day minimum shelf life.`,
      });
    } else if (itemHls.length > 0) {
      addCheck({
        id: "food_exp",
        group: "Item & Traceability",
        segmentRef: "DTM*036",
        rule: `${profile.shortLabel} Expiration / Best-By Date (DTM*036 / 208 / 511)`,
        status: "pass",
        detail: shipment.minShelfLifeDays > 0
          ? `All item expiration dates are valid, post-delivery, and meet the ${shipment.minShelfLifeDays}-day minimum shelf life.`
          : "All item expiration dates are valid and post-delivery.",
      });
    }

    if (profile.requireLotExpFood) {
      if (missingLotItems.length > 0) {
        addCheck({
          id: "food_lot",
          group: "Item & Traceability",
          segmentRef: "REF*LT / REF*BX",
          rule: `${profile.shortLabel} Lot / Batch Number (REF*LT / REF*BX)`,
          status: "fail",
          detail: `Missing lot/batch REF*LT/BT/BX on ${missingLotItems.join(", ")}.`,
          remediation: "Emit REF*LT*<LOT_CODE>~ (or REF*BX) on every Item or Pack HL and match against GS1-128 AI (10).",
        });
      } else if (itemHls.length > 0) {
        addCheck({
          id: "food_lot",
          group: "Item & Traceability",
          segmentRef: "REF*LT / REF*BX",
          rule: `${profile.shortLabel} Lot / Batch Number (REF*LT / REF*BX)`,
          status: "pass",
          detail: `All ${itemHls.length} item(s) carry lot/batch traceability.`,
        });
      }
    }
  }

  // 6. X12 850 PO vs. 856 ASN Cross-Check (Never fake-passes when 850 is omitted!)
  const parsed850 = parseX12_850(shipment.edi850);
  const asnPoNumbers = orderHls.map((o) => o.prf?.poNumber).filter(Boolean);
  const primaryPo = asnPoNumbers[0] || parsed850.poNumber || "";

  if (!parsed850.present) {
    addCheck({
      id: "po_reconcile",
      group: "850 PO Cross-Check",
      segmentRef: "BEG03 / PO1 vs PRF01 / SN1",
      rule: "850 PO vs. 856 ASN Line, Qty & UOM Reconciliation",
      status: "pending",
      detail: "No X12 850 PO provided. Upload or paste the retailer 850 PO to verify PO #, ordered GTINs, UOM, and case quantities.",
      remediation: "Upload the original retailer X12 850 PO file to clear this pending verification gate.",
      defectCategory: "po",
    });
  } else if (!parsed850.ok) {
    addCheck({
      id: "po_reconcile",
      group: "850 PO Cross-Check",
      segmentRef: "BEG / PO1",
      rule: "850 PO vs. 856 ASN Line, Qty & UOM Reconciliation",
      status: "fail",
      detail: `850 PO text could not be parsed: ${parsed850.error}`,
      remediation: "Paste or upload a valid X12 850 Purchase Order containing BEG and PO1 segments.",
      defectCategory: "po",
    });
  } else {
    const poMismatches = [];
    if (asnPoNumbers.length === 0) {
      poMismatches.push(`856 missing PRF01 PO number (850 BEG03 is "${parsed850.poNumber}")`);
    } else {
      for (const o of orderHls) {
        if (o.prf?.poNumber !== parsed850.poNumber) {
          poMismatches.push(`Line ${o.prf?.lineNo || o.lineNo}: 856 PRF01="${o.prf?.poNumber || "(blank)"}" does not match 850 BEG03="${parsed850.poNumber}"`);
        }
      }
    }

    // Aggregate 850 lines by GTIN-14 or SKU with strict per-UOM quantity breakdown
    const poByKey = new Map();
    for (const p of parsed850.items) {
      const k = p.gtin14 || p.sku || `PO-${p.poLineId}`;
      const prev = poByKey.get(k) || {
        ...p,
        key: k,
        qty: 0,
        uoms: new Set(),
        qtyByUom: new Map(),
      };
      prev.qty += p.qty;
      if (p.uom) {
        prev.uoms.add(p.uom);
        prev.qtyByUom.set(p.uom, (prev.qtyByUom.get(p.uom) || 0) + p.qty);
      }
      poByKey.set(k, prev);
    }

    for (const [key, poItem] of poByKey.entries()) {
      const directMatch = itemSummaryByKey.get(key);
      const skuFallback = !directMatch && poItem.sku
        ? [...itemSummaryByKey.values()].find((x) => x.sku === poItem.sku)
        : null;
      const asnItem = directMatch || skuFallback;
      if (!asnItem) {
        poMismatches.push(`Ordered item ${poItem.gtin14 || poItem.sku} (qty ${poItem.qty} ${poItem.uom}) is missing from 856 ASN`);
      } else {
        if (poItem.gtin14 && asnItem.gtin14 && poItem.gtin14 !== asnItem.gtin14) {
          poMismatches.push(
            `Item ${poItem.sku || key}: GTIN mismatch (850 ordered GTIN ${poItem.gtin14}, 856 ships GTIN ${asnItem.gtin14})`,
          );
        }

        const extraAsnUoms = [...asnItem.uoms].filter((u) => poItem.uoms.size > 0 && !poItem.uoms.has(u));
        if (extraAsnUoms.length > 0) {
          poMismatches.push(
            `Item ${key}: UOM mismatch (850 uses "${[...poItem.uoms].join("/")}", 856 uses "${[...asnItem.uoms].join("/")}")`,
          );
        }

        if (poItem.qtyByUom.size > 0) {
          for (const [poUom, orderedUomQty] of poItem.qtyByUom.entries()) {
            const shippedUomQty = asnItem.qtyByUom.get(poUom) || 0;
            if (shippedUomQty !== orderedUomQty) {
              if (extraAsnUoms.length > 0 && shippedUomQty === 0) {
                continue;
              }
              const dir = shippedUomQty < orderedUomQty ? "short-ship" : "over-ship";
              poMismatches.push(
                `Item ${key}: 850 ordered ${orderedUomQty} ${poUom}, 856 ships ${shippedUomQty} ${poUom} (${dir})`,
              );
            }
          }
        } else if (asnItem.qty !== poItem.qty) {
          const dir = asnItem.qty < poItem.qty ? "short-ship" : "over-ship";
          poMismatches.push(`Item ${key}: 850 ordered ${poItem.qty} ${poItem.uom}, 856 ships ${asnItem.qty} ${asnItem.uom} (${dir})`);
        }
      }
    }

    for (const [key, asnItem] of itemSummaryByKey.entries()) {
      const matched = poByKey.has(key) || (asnItem.sku && [...poByKey.values()].some((p) => p.sku === asnItem.sku));
      if (!matched) {
        poMismatches.push(`Unrequested SKU/GTIN ${key} (qty ${asnItem.qty} ${asnItem.uom}) in 856 is not on 850 PO #${parsed850.poNumber}`);
      }
    }

    if (poMismatches.length > 0) {
      addCheck({
        id: "po_reconcile",
        group: "850 PO Cross-Check",
        segmentRef: "BEG03 / PO1 vs PRF01 / SN1",
        lineNo: orderHls[0]?.prf?.lineNo,
        rule: "850 PO vs. 856 ASN Line, Qty & UOM Reconciliation",
        status: "fail",
        detail: poMismatches.join(" | "),
        remediation: "Reconcile shipped case counts, UOM codes, and GTINs against the 850 PO (or confirm retailer-approved short-ship) before transmitting the 856.",
        defectCategory: "po",
      });
    } else {
      addCheck({
        id: "po_reconcile",
        group: "850 PO Cross-Check",
        segmentRef: "BEG03 / PO1 vs PRF01 / SN1",
        lineNo: orderHls[0]?.prf?.lineNo,
        rule: "850 PO vs. 856 ASN Line, Qty & UOM Reconciliation",
        status: "pass",
        detail: `PO #${parsed850.poNumber} matched across all ${poByKey.size} SKU line(s) (${totalCases} cases, exact UOM & qty parity).`,
      });
    }
  }

  // 7. GS1-128 / SSCC-18 Label Parity Check
  const parsedLabels = parseGs1Labels(shipment.labelsText);
  let labelParityOnlyFromInvalidAsnSscc = false;

  if (shipment.labelPdfRasterWarning) {
    addCheck({
      id: "gs1_label_parity",
      group: "GS1-128 Label Parity",
      segmentRef: "(00) / (01) / (10) / (17) / (37)",
      rule: "GS1-128 Physical Label vs. 856 ASN Parity",
      status: "pending",
      detail: "Uploaded label PDF is raster/image-only with no extractable GS1-128 text layer. Paste GS1-128 AI strings or a CSV carton manifest to verify label-to-ASN parity.",
      remediation: "Paste human-readable GS1-128 AI strings like (00)...(01)...(17)...(10)... from your WMS label output.",
      defectCategory: "barcode",
    });
  } else if (!parsedLabels.present || (parsedLabels.labels.length === 0 && parsedLabels.warnings.length === 0)) {
    addCheck({
      id: "gs1_label_parity",
      group: "GS1-128 Label Parity",
      segmentRef: "(00) / (01) / (10) / (17) / (37)",
      rule: "GS1-128 Physical Label vs. 856 ASN Parity",
      status: "pending",
      detail: "No GS1-128 / SSCC-18 label strings or manifest provided. Paste GS1-128 AI strings, drop a text-layer label PDF, or upload a carton CSV to verify 1-to-1 label parity.",
      remediation: "Provide printed GS1-128 barcode strings to confirm physical labels match 856 MAN*GM, LIN, REF*LT, DTM*036, and SN1 case counts.",
      defectCategory: "barcode",
    });
  } else {
    const labelIssues = [...parsedLabels.warnings];
    let nonInvalidSsccIssueCount = parsedLabels.warnings.length;

    // Store Map<sscc18, node[]> so duplicate SSCCs report ambiguity clearly instead of overwriting HL*3 with HL*5
    const asnBySscc18 = new Map();
    const invalidAsnCorrectedSsccs = new Set();
    for (const s of asnSsccs) {
      if (s.sscc18) {
        const list = asnBySscc18.get(s.sscc18) || [];
        list.push(s);
        asnBySscc18.set(s.sscc18, list);
      }
      if (!s.valid && s.corrected18) invalidAsnCorrectedSsccs.add(s.corrected18);
    }

    // Recursive HL descendant traversal so Tare (T) placards in S -> O -> T -> P -> I reconcile child P -> I items
    const childrenByParentId = new Map();
    for (const node of hlNodes) {
      if (!node.parentId) continue;
      const list = childrenByParentId.get(node.parentId) || [];
      list.push(node);
      childrenByParentId.set(node.parentId, list);
    }
    const getDescendantItems = (containerHlId) => {
      const result = [];
      const visited = new Set([containerHlId]);
      const stack = [...(childrenByParentId.get(containerHlId) || [])];
      while (stack.length > 0) {
        const cur = stack.pop();
        if (!cur || visited.has(cur.id)) continue;
        visited.add(cur.id);
        if (cur.levelCode === "I") {
          result.push(cur);
        } else {
          for (const ch of childrenByParentId.get(cur.id) || []) {
            stack.push(ch);
          }
        }
      }
      return result;
    };

    const validateLabelDates = (lbl, childItems, scopeDesc, deliveryRefDate) => {
      const dateEntries = [];
      if (lbl.expRaw) {
        dateEntries.push({ tag: "(17)", raw: lbl.expRaw, iso: normalizeFlexibleDate(lbl.expRaw) });
      } else if (lbl.expIsoDirect) {
        dateEntries.push({ tag: "(17)", raw: lbl.expIsoDirect, iso: lbl.expIsoDirect });
      }
      if (lbl.bestByRaw) {
        dateEntries.push({ tag: "(15)", raw: lbl.bestByRaw, iso: normalizeFlexibleDate(lbl.bestByRaw) });
      } else if (lbl.bestByIsoDirect) {
        dateEntries.push({ tag: "(15)", raw: lbl.bestByIsoDirect, iso: lbl.bestByIsoDirect });
      }
      const asnExps = childItems.flatMap((ci) => getEffectiveExps(ci).map((d) => d.iso).filter(Boolean));
      for (const entry of dateEntries) {
        if (!entry.iso) {
          labelIssues.push(`Label #${lbl.sourceLine} ${entry.tag}${entry.raw} is not a valid GS1 calendar date (YYMMDD)`);
          nonInvalidSsccIssueCount += 1;
        } else {
          if (entry.iso <= deliveryRefDate) {
            labelIssues.push(`Label #${lbl.sourceLine} ${entry.tag} date ${entry.iso} is expired or on/before delivery date ${deliveryRefDate}`);
            nonInvalidSsccIssueCount += 1;
          }
          if (asnExps.length > 0 && !asnExps.includes(entry.iso)) {
            labelIssues.push(`Label #${lbl.sourceLine} ${entry.tag} date ${entry.iso} does not match 856 DTM*036/208/511 (${asnExps.join(", ")}) ${scopeDesc}`);
            nonInvalidSsccIssueCount += 1;
          }
        }
      }
    };

    const labelSsccSet = new Set();
    const deliveryRefDate = header.dtmDelivery?.iso || header.dtmShipped?.iso || todayUtcIso();
    const gtinOnlyCountByGtin14 = new Map();
    let checkedMetadataAiCount = 0;

    for (const lbl of parsedLabels.labels) {
      if (lbl.gtin || lbl.lot || lbl.expRaw || lbl.expIsoDirect || lbl.bestByRaw || lbl.bestByIsoDirect || lbl.count !== null) {
        checkedMetadataAiCount += 1;
      }
      if (lbl.invalidCountRaw) {
        labelIssues.push(`Label #${lbl.sourceLine} (37): invalid case count "${lbl.invalidCountRaw}" (must be an integer)`);
        nonInvalidSsccIssueCount += 1;
      }
      if (lbl.sscc) {
        const sCheck = validateSscc18(lbl.sscc, { requireAiPrefix: false });
        if (!sCheck.valid) {
          labelIssues.push(`Label #${lbl.sourceLine} (00): ${sCheck.issue}`);
          nonInvalidSsccIssueCount += 1;
        } else {
          if (labelSsccSet.has(sCheck.sscc18)) {
            labelIssues.push(`Label #${lbl.sourceLine} (00): duplicate SSCC-18 ${sCheck.sscc18} printed on multiple labels`);
            nonInvalidSsccIssueCount += 1;
          }
          labelSsccSet.add(sCheck.sscc18);
          const matchedList = asnBySscc18.get(sCheck.sscc18) || [];
          if (matchedList.length === 0) {
            labelIssues.push(`Label #${lbl.sourceLine} (00)${sCheck.sscc18} is NOT present in 856 MAN*GM`);
            if (!invalidAsnCorrectedSsccs.has(sCheck.sscc18)) {
              nonInvalidSsccIssueCount += 1;
            }
          } else if (matchedList.length > 1) {
            const hlRefs = matchedList.map((m) => `HL*${m.hlId}`).join(", ");
            labelIssues.push(
              `Label #${lbl.sourceLine} (00)${sCheck.sscc18} is ambiguous: matches ${matchedList.length} duplicate 856 containers (${hlRefs})`,
            );
            nonInvalidSsccIssueCount += 1;
            // Still check descendant metadata against combined items so date/lot/count defects are surfaced
            const combinedItems = matchedList.flatMap((m) => getDescendantItems(m.hlId));
            validateLabelDates(lbl, combinedItems, `under ${hlRefs}`, deliveryRefDate);
          } else {
            const matchedAsn = matchedList[0];
            const childItems = getDescendantItems(matchedAsn.hlId);
            if (lbl.gtin) {
              const gCheck = validateGtin(lbl.gtin);
              if (!gCheck.valid) {
                labelIssues.push(`Label #${lbl.sourceLine} (01): ${gCheck.issue}`);
                nonInvalidSsccIssueCount += 1;
              } else if (childItems.length > 0) {
                const asnGtins = childItems.map((ci) => (ci.lin?.gtin || "").padStart(14, "0")).filter(Boolean);
                if (asnGtins.length > 0 && !asnGtins.includes(gCheck.gtin14)) {
                  labelIssues.push(`Label #${lbl.sourceLine} (01)${gCheck.gtin14} does not match 856 LIN GTIN (${asnGtins.join(", ")}) under HL*${matchedAsn.hlId}`);
                  nonInvalidSsccIssueCount += 1;
                }
              }
            }
            if (lbl.lot && childItems.length > 0) {
              const asnLots = childItems.flatMap((ci) => getEffectiveLots(ci).map((r) => r.value));
              if (asnLots.length > 0 && !asnLots.includes(lbl.lot)) {
                labelIssues.push(`Label #${lbl.sourceLine} (10)${lbl.lot} does not match 856 REF*LT/BX (${asnLots.join(", ")}) under HL*${matchedAsn.hlId}`);
                nonInvalidSsccIssueCount += 1;
              }
            }
            validateLabelDates(lbl, childItems, `under HL*${matchedAsn.hlId}`, deliveryRefDate);
            if (lbl.count !== null && lbl.count !== undefined && childItems.length > 0) {
              const expectedQty = childItems.reduce(
                (acc, ci) => acc + (ci.sn1?.qtyValid ? ci.sn1.qty : 0),
                0,
              );
              if (lbl.count !== expectedQty) {
                labelIssues.push(
                  `Label #${lbl.sourceLine} (37)${lbl.count} case count does not match summed 856 SN1 qty (${expectedQty}) under HL*${matchedAsn.hlId}`,
                );
                nonInvalidSsccIssueCount += 1;
              }
            }
          }
        }
      } else if (lbl.gtin) {
        const gCheck = validateGtin(lbl.gtin);
        if (!gCheck.valid) {
          labelIssues.push(`Label #${lbl.sourceLine} (01): ${gCheck.issue}`);
          nonInvalidSsccIssueCount += 1;
        } else {
          const matchedItems = itemHls.filter(
            (ci) => (ci.lin?.gtin || "").padStart(14, "0") === gCheck.gtin14,
          );
          if (matchedItems.length === 0) {
            labelIssues.push(`Label #${lbl.sourceLine} (01)${gCheck.gtin14} is NOT present in any 856 LIN item`);
            nonInvalidSsccIssueCount += 1;
          } else {
            if (lbl.lot) {
              const asnLots = matchedItems.flatMap((ci) => getEffectiveLots(ci).map((r) => r.value));
              if (asnLots.length > 0 && !asnLots.includes(lbl.lot)) {
                labelIssues.push(`Label #${lbl.sourceLine} (10)${lbl.lot} does not match 856 REF*LT/BX (${asnLots.join(", ")}) for GTIN ${gCheck.gtin14}`);
                nonInvalidSsccIssueCount += 1;
              }
            }
            validateLabelDates(lbl, matchedItems, `for GTIN ${gCheck.gtin14}`, deliveryRefDate);
            if (lbl.count !== null && lbl.count !== undefined) {
              const entry = gtinOnlyCountByGtin14.get(gCheck.gtin14) || { sum: 0, lines: [], matchedItems };
              entry.sum += lbl.count;
              entry.lines.push(lbl.sourceLine);
              gtinOnlyCountByGtin14.set(gCheck.gtin14, entry);
            }
          }
        }
      } else if (lbl.associatedSscc) {
        const sCheck = validateSscc18(lbl.associatedSscc, { requireAiPrefix: false });
        const matchedList = sCheck.sscc18 ? asnBySscc18.get(sCheck.sscc18) || [] : [];
        if (matchedList.length === 0) {
          labelIssues.push(
            `Label #${lbl.sourceLine} continuation AI data could not be reconciled because preceding SSCC ${lbl.associatedSscc} is not in 856 MAN*GM`,
          );
          nonInvalidSsccIssueCount += 1;
        } else {
          const combinedItems = matchedList.flatMap((m) => getDescendantItems(m.hlId));
          const scopeDesc = `under ${matchedList.map((m) => `HL*${m.hlId}`).join(", ")}`;
          if (lbl.lot && combinedItems.length > 0) {
            const asnLots = combinedItems.flatMap((ci) => getEffectiveLots(ci).map((r) => r.value));
            if (asnLots.length > 0 && !asnLots.includes(lbl.lot)) {
              labelIssues.push(`Label #${lbl.sourceLine} (10)${lbl.lot} does not match 856 REF*LT/BX (${asnLots.join(", ")}) ${scopeDesc}`);
              nonInvalidSsccIssueCount += 1;
            }
          }
          validateLabelDates(lbl, combinedItems, scopeDesc, deliveryRefDate);
          if (lbl.count !== null && lbl.count !== undefined && combinedItems.length > 0) {
            const expectedQty = combinedItems.reduce(
              (acc, ci) => acc + (ci.sn1?.qtyValid ? ci.sn1.qty : 0),
              0,
            );
            if (lbl.count !== expectedQty) {
              labelIssues.push(
                `Label #${lbl.sourceLine} (37)${lbl.count} case count does not match summed 856 SN1 qty (${expectedQty}) ${scopeDesc}`,
              );
              nonInvalidSsccIssueCount += 1;
            }
          }
        }
      } else if (lbl.associatedGtin) {
        const gCheck = validateGtin(lbl.associatedGtin);
        const matchedItems = gCheck.gtin14
          ? itemHls.filter((ci) => (ci.lin?.gtin || "").padStart(14, "0") === gCheck.gtin14)
          : [];
        if (matchedItems.length === 0) {
          labelIssues.push(
            `Label #${lbl.sourceLine} continuation AI data could not be reconciled because preceding GTIN ${lbl.associatedGtin} is not in 856 LIN`,
          );
          nonInvalidSsccIssueCount += 1;
        } else {
          if (lbl.lot) {
            const asnLots = matchedItems.flatMap((ci) => getEffectiveLots(ci).map((r) => r.value));
            if (asnLots.length > 0 && !asnLots.includes(lbl.lot)) {
              labelIssues.push(`Label #${lbl.sourceLine} (10)${lbl.lot} does not match 856 REF*LT/BX (${asnLots.join(", ")}) for GTIN ${gCheck.gtin14}`);
              nonInvalidSsccIssueCount += 1;
            }
          }
          validateLabelDates(lbl, matchedItems, `for GTIN ${gCheck.gtin14}`, deliveryRefDate);
          if (lbl.count !== null && lbl.count !== undefined) {
            const expectedQty = matchedItems.reduce(
              (acc, ci) => acc + (ci.sn1?.qtyValid ? ci.sn1.qty : 0),
              0,
            );
            if (lbl.count !== expectedQty) {
              labelIssues.push(
                `Label #${lbl.sourceLine} (37)${lbl.count} case count does not match 856 SN1 qty (${expectedQty}) for GTIN ${gCheck.gtin14}`,
              );
              nonInvalidSsccIssueCount += 1;
            }
          }
        }
      } else {
        labelIssues.push(
          `Label #${lbl.sourceLine} contains GS1 AI data ("${lbl.raw.slice(0, 60)}") without a preceding (00) SSCC-18 or (01) GTIN identifier and cannot be reconciled to an 856 container`,
        );
        nonInvalidSsccIssueCount += 1;
      }
    }

    // Reconcile AI (37) totals on GTIN-only labels against summed SN1 qty for each GTIN
    for (const [gtin14, info] of gtinOnlyCountByGtin14.entries()) {
      const expectedQty = info.matchedItems.reduce(
        (acc, ci) => acc + (ci.sn1?.qtyValid ? ci.sn1.qty : 0),
        0,
      );
      if (info.sum !== expectedQty) {
        labelIssues.push(
          `GTIN-only label(s) #${info.lines.join(", #")} (01)${gtin14} AI (37) count ${info.sum} does not match 856 SN1 qty (${expectedQty})`,
        );
        nonInvalidSsccIssueCount += 1;
      }
    }

    // Check if any ASN MAN*GM SSCC is missing from the printed labels
    for (const s of asnSsccs) {
      if (s.sscc18 && !labelSsccSet.has(s.sscc18)) {
        labelIssues.push(`856 MAN*GM ${s.full20} (line ${s.lineNo}) has no matching printed GS1-128 (00) label`);
        if (s.valid) nonInvalidSsccIssueCount += 1;
      }
    }

    labelParityOnlyFromInvalidAsnSscc =
      labelIssues.length > 0 &&
      nonInvalidSsccIssueCount === 0 &&
      asnSsccs.some((s) => !s.valid);

    if (labelIssues.length > 0) {
      addCheck({
        id: "gs1_label_parity",
        group: "GS1-128 Label Parity",
        segmentRef: "(00) / (01) / (10) / (17) / (37)",
        rule: "GS1-128 Physical Label vs. 856 ASN Parity",
        status: "fail",
        detail: labelIssues.join(" | "),
        remediation: "Reprint mismatched/expired GS1-128 labels or regenerate the 856 ASN so every physical container SSCC-18, GTIN-14, Lot, Exp date, and AI (37) count matches 1-to-1.",
        defectCategory: "barcode",
      });
    } else {
      const detail =
        checkedMetadataAiCount > 0
          ? `All ${parsedLabels.labels.length} GS1-128 label(s) matched 856 MAN*GM SSCC-18, GTIN-14, Lot, Expiration dates, and AI (37) counts 1-to-1.`
          : `All ${parsedLabels.labels.length} GS1-128 (00) SSCC-18 label(s) matched 856 MAN*GM 1-to-1 (no label GTIN, lot, expiration, or case-count AIs supplied).`;
      addCheck({
        id: "gs1_label_parity",
        group: "GS1-128 Label Parity",
        segmentRef: "(00) / (01) / (10) / (17) / (37)",
        rule: "GS1-128 Physical Label vs. 856 ASN Parity",
        status: "pass",
        detail,
      });
    }
  }

  const effectivePoValueUsd =
    parsed850.present && parsed850.totalValueUsd > 0
      ? parsed850.totalValueUsd
      : shipment.poValueUsd > 0
        ? shipment.poValueUsd
        : DEFAULT_BENCHMARK_PO_USD;
  const poValueSource =
    parsed850.present && parsed850.totalValueUsd > 0
      ? "850_po"
      : shipment.poValueUsd > 0
        ? "manual"
        : "benchmark";

  return finalizeAudit(shipment, profile, parsed856, parsed850, parsedLabels, checks, {
    ssccCount: asnSsccs.length,
    invalidSsccCount: asnSsccs.filter((s) => !s.valid).length,
    asnSsccs,
    totalCases,
    caseUomCases,
    palletCount: Math.max(tareHls.length, 1),
    labelParityOnlyFromInvalidAsnSscc,
    poNumber: primaryPo,
    shipmentId: header.bsn?.shipmentId || "",
    bolNumber: header.refBm?.value || "",
    scac: firstTd5?.scac || "",
    shipDate: header.dtmShipped?.iso || "",
    deliveryDate: header.dtmDelivery?.iso || "",
    shipToName: header.n1St?.name || "",
    shipFromName: header.n1Sf?.name || "",
    effectivePoValueUsd,
    poValueSource,
  });
}

function estimateChargebackExposure(profile, checks, stats) {
  const failing = checks.filter((c) => c.status === "fail");
  if (failing.length === 0) {
    return { amountUsd: 0, breakdown: "0 defects detected ($0.00 estimated max chargeback exposure)." };
  }

  const hasAsnOrPoDefect = failing.some((c) => c.defectCategory === "asn" || c.defectCategory === "po");
  const hasBarcodeDefect = failing.some((c) => c.defectCategory === "barcode");
  const hasPalletDefect = failing.some((c) => c.defectCategory === "pallet");
  const poVal = stats.effectivePoValueUsd || DEFAULT_BENCHMARK_PO_USD;
  const caseCount = stats.caseUomCases || 0;
  const pallets = Math.max(stats.palletCount || 1, 1);

  if (profile.id === "walmart_sqep") {
    // Avoid double-counting $200 admin fee when gs1_label_parity only failed as a consequence of an invalid ASN SSCC
    const hasSsccMod10Fail = failing.some((c) => c.id === "sscc_mod10");
    const hasLabelParityFail = failing.some((c) => c.id === "gs1_label_parity");
    const deduplicatedDefectCount =
      hasSsccMod10Fail && hasLabelParityFail && stats.labelParityOnlyFromInvalidAsnSscc
        ? failing.length - 1
        : failing.length;

    const adminFee = 200 * Math.max(1, deduplicatedDefectCount);
    const useCaseRate = (hasBarcodeDefect || hasAsnOrPoDefect) && caseCount > 0;
    const perUnitFee = useCaseRate ? caseCount * 1 : pallets * 4;
    const unitDesc = useCaseRate ? `${caseCount} case(s) x $1/case` : `${pallets} pallet(s) x $4/pallet`;
    const total = adminFee + perUnitFee;
    return {
      amountUsd: total,
      breakdown: `Estimated max Walmart SQEP exposure: ${deduplicatedDefectCount} root defect(s) x $200 admin + ${unitDesc} = ${formatUsd(total)} (before 3% OTIF).`,
    };
  }

  if (profile.id === "kehe_2026") {
    const asnFee = hasAsnOrPoDefect ? Math.round(poVal * 0.02 * 100) / 100 : 0;
    const barcodeFee = hasBarcodeDefect ? Math.round(poVal * 0.03 * 100) / 100 : 0;
    const total = Math.round((asnFee + barcodeFee) * 100) / 100;
    const srcLabel = stats.poValueSource === "benchmark" ? `est. ${formatUsd(poVal)} benchmark PO` : `${formatUsd(poVal)} PO`;
    const parts = [];
    if (asnFee > 0) parts.push(`2% bad 856 (${formatUsd(asnFee)})`);
    if (barcodeFee > 0) parts.push(`3% barcode (${formatUsd(barcodeFee)})`);
    return {
      amountUsd: total,
      breakdown: `Estimated max KeHE July 2026 exposure on ${srcLabel}: ${parts.join(" + ")} = ${formatUsd(total)}.`,
    };
  }

  if (profile.id === "unfi") {
    const barcodeFee = hasBarcodeDefect || hasAsnOrPoDefect ? 500 : 0;
    const palletFee = hasPalletDefect ? pallets * 30 : 0;
    const total = barcodeFee + palletFee;
    const parts = [];
    if (barcodeFee > 0) parts.push(`$500/PO barcode/ASN defect`);
    if (palletFee > 0) parts.push(`${pallets} pallet(s) x $30 placard`);
    return {
      amountUsd: total,
      breakdown: `Estimated max UNFI exposure: ${parts.join(" + ")} = ${formatUsd(total)}.`,
    };
  }

  const total = 250 * Math.max(1, Math.min(failing.length, 3));
  return {
    amountUsd: total,
    breakdown: `Estimated max General Retail X12 exposure: ${formatUsd(total)} projected ASN noncompliance chargeback.`,
  };
}

function finalizeAudit(shipment, profile, parsed856, parsed850, parsedLabels, checks, stats) {
  const sortedChecks = [...checks].sort((a, b) => checkSortWeight(a.status) - checkSortWeight(b.status));
  const failCount = sortedChecks.filter((c) => c.status === "fail").length;
  const pendingCount = sortedChecks.filter((c) => c.status === "pending").length;
  const passCount = sortedChecks.filter((c) => c.status === "pass").length;
  const naCount = sortedChecks.filter((c) => c.status === "na").length;

  let verdict = "cleared";
  let verdictLabel = shipment.physicalScanVerified
    ? "CLEARED FOR DOCK RELEASE"
    : "DATA CLEARED - PHYSICAL SCAN UNCONFIRMED";
  let verdictHeadline = shipment.physicalScanVerified
    ? `All ${passCount} pre-ship X12 856, PO & GS1-128 checks passed and physical dock scan verified.`
    : `All ${passCount} electronic checks passed; confirm physical thermal barcode scan before releasing freight.`;

  if (failCount > 0) {
    verdict = "hold";
    verdictLabel = "HOLD SHIPMENT - FIX REQUIRED";
    verdictHeadline = `${failCount} compliance defect${failCount === 1 ? "" : "s"} detected before truck release.`;
  } else if (pendingCount > 0) {
    verdict = "pending";
    verdictLabel = "PENDING VERIFICATION";
    verdictHeadline = `0 defects found, but ${pendingCount} verification gate${pendingCount === 1 ? "" : "s"} remain open.`;
  }

  const exposure = estimateChargebackExposure(profile, sortedChecks, stats);

  return {
    shipment,
    profile,
    parsed856,
    parsed850,
    parsedLabels,
    checks: sortedChecks,
    counts: {
      total: sortedChecks.length - naCount,
      fail: failCount,
      pending: pendingCount,
      pass: passCount,
      na: naCount,
    },
    verdict,
    verdictLabel,
    verdictHeadline,
    physicalSignoffStatus: shipment.physicalScanVerified ? "VERIFIED" : "UNCONFIRMED",
    exposure,
    stats,
  };
}

export function auditBatch(shipments) {
  const list = Array.isArray(shipments) ? shipments : [];
  const results = list.map((s) => auditShipment(s));
  let totalExposureUsd = 0;
  let holdCount = 0;
  let pendingCount = 0;
  let clearedCount = 0;
  let totalSsccs = 0;
  let invalidSsccs = 0;

  for (const r of results) {
    totalExposureUsd += r.exposure.amountUsd;
    totalSsccs += r.stats.ssccCount || 0;
    invalidSsccs += r.stats.invalidSsccCount || 0;
    if (r.verdict === "hold") holdCount += 1;
    else if (r.verdict === "pending") pendingCount += 1;
    else clearedCount += 1;
  }

  return {
    results,
    summary: {
      totalCount: results.length,
      holdCount,
      pendingCount,
      clearedCount,
      totalExposureUsd: Math.round(totalExposureUsd * 100) / 100,
      totalSsccs,
      invalidSsccs,
    },
  };
}

export function filterAudits(results, { filter = "all", clientFilter = "", query = "" } = {}) {
  const q = String(query || "").trim().toLowerCase();
  const cFilter = String(clientFilter || "").trim().toLowerCase();

  return (results || []).filter((r) => {
    if (filter !== "all" && r.verdict !== filter) return false;
    if (cFilter && (r.shipment.clientWorkspace || "").toLowerCase() !== cFilter) return false;
    if (q) {
      const hay = [
        r.shipment.name,
        r.stats.shipmentId,
        r.stats.poNumber,
        r.stats.bolNumber,
        r.stats.scac,
        r.profile.label,
        r.shipment.clientWorkspace,
        ...(r.stats.asnSsccs || []).map((s) => s.full20 || s.sscc18 || s.raw || ""),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

// ---------- Clean Send-Ready Warehouse / 3PL / EDI Fix Ticket Email (ZERO boilerplate!) ----------

export function buildFixTicketEmail(audit) {
  const s = audit.shipment;
  const st = audit.stats;
  const failing = audit.checks.filter((c) => c.status === "fail");
  const pending = audit.checks.filter((c) => c.status === "pending");

  const refLabel = st.poNumber
    ? `PO ${st.poNumber}`
    : st.shipmentId
      ? `Shipment ${st.shipmentId}`
      : s.name || "Pending Shipment";

  const subject =
    failing.length > 0
      ? `HOLD SHIPMENT - EDI 856 / GS1-128 Fixes Required (${audit.profile.shortLabel} | ${refLabel})`
      : pending.length > 0
        ? `PRE-SHIP CHECK PENDING - Missing 850/Label Verification (${audit.profile.shortLabel} | ${refLabel})`
        : s.physicalScanVerified
          ? `CLEARED FOR DOCK RELEASE - ${audit.profile.shortLabel} ${refLabel}`
          : `DATA CLEARED (PHYSICAL SCAN UNCONFIRMED) - ${audit.profile.shortLabel} ${refLabel}`;

  const lines = [];
  lines.push("Hi Warehouse / EDI Ops Team,");
  lines.push("");

  if (failing.length > 0) {
    lines.push(
      `Please hold dock release for ${refLabel} (${audit.profile.label}) until the following ${failing.length} EDI 856 / GS1-128 compliance error${failing.length === 1 ? "" : "s"} are corrected:`,
    );
  } else if (pending.length > 0) {
    lines.push(
      `No hard EDI errors were detected on ${refLabel} (${audit.profile.label}), but ${pending.length} verification item${pending.length === 1 ? "" : "s"} must be confirmed before dock release:`,
    );
  } else if (s.physicalScanVerified) {
    lines.push(
      `Pre-ship compliance checks passed and physical dock barcode scan verification is confirmed for ${refLabel} (${audit.profile.label}). This shipment is cleared for dock release.`,
    );
  } else {
    lines.push(
      `Electronic pre-ship compliance checks passed for ${refLabel} (${audit.profile.label}). Confirm physical thermal GS1-128 label scan verification on the dock before releasing freight.`,
    );
  }

  lines.push("");
  lines.push("SHIPMENT SUMMARY");
  lines.push(`- Retailer Profile: ${audit.profile.label}`);
  lines.push(`- Shipment / ASN ID: ${st.shipmentId || "(missing BSN02)"}`);
  lines.push(`- Purchase Order: ${st.poNumber || "(missing PRF01)"}`);
  lines.push(`- BOL / SCAC: ${st.bolNumber || "(missing REF*BM)"} / ${st.scac || "(missing TD503)"}`);
  lines.push(`- Ship / Est. Delivery: ${st.shipDate || "N/A"} / ${st.deliveryDate || "N/A"}`);
  lines.push(`- Containers / Cases: ${st.ssccCount || 0} SSCC-18 label(s), ${st.totalCases || 0} total cases`);
  lines.push(`- Physical Dock Scan: ${s.physicalScanVerified ? "Confirmed (ANSI/ISO Grade C+)" : "Unconfirmed (verify before truck release)"}`);
  lines.push(`- Estimated Max Chargeback Exposure: ${formatUsd(audit.exposure.amountUsd)} (${audit.exposure.breakdown})`);

  if (failing.length > 0) {
    lines.push("");
    lines.push("REQUIRED FIXES BEFORE DISPATCH");
    failing.forEach((c, idx) => {
      const loc = c.lineNo ? `Segment ${c.segmentRef} (Line ${c.lineNo})` : `Segment ${c.segmentRef}`;
      lines.push(`${idx + 1}. [${loc}] ${c.rule}`);
      lines.push(`   Defect: ${c.detail}`);
      if (c.remediation) lines.push(`   Action: ${c.remediation}`);
    });
  }

  if (pending.length > 0) {
    lines.push("");
    lines.push("OPEN VERIFICATION ITEMS");
    pending.forEach((c, idx) => {
      lines.push(`${idx + 1}. [${c.segmentRef}] ${c.rule}: ${c.detail}`);
    });
  }

  lines.push("");
  lines.push("Please confirm once the corrected 856 ASN and reprinted GS1-128 labels are ready for re-check.");
  lines.push("");
  lines.push("Best regards,");
  lines.push(s.senderName || "[Your Name]");
  if (s.senderTitle) lines.push(s.senderTitle);
  if (s.senderEmail) lines.push(s.senderEmail);
  if (s.senderPhone) lines.push(s.senderPhone);

  const body = lines.join("\n");
  const to = s.warehouseEmail || "";
  const mailtoHref = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const mailtoTooLong = mailtoHref.length > 1800;

  return { subject, body, to, mailtoHref, mailtoTooLong };
}

// ---------- Batch Audit CSV Exporter ----------

function csvEscape(val) {
  let s = String(val ?? "");
  if (/^[\t\r\n\u00A0]*[=+\-@]|^[\t\r\n\u00A0]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildAuditLedgerCsv(results) {
  const headers = [
    "shipment_name",
    "retailer_profile",
    "client_workspace",
    "shipment_id",
    "po_number",
    "bol_number",
    "scac",
    "ship_date",
    "delivery_date",
    "sscc_count",
    "invalid_sscc_count",
    "total_cases",
    "verdict",
    "fail_count",
    "pending_count",
    "pass_count",
    "est_chargeback_usd",
    "top_defect",
  ];

  const rows = [headers.join(",")];
  for (const r of results || []) {
    const topFail = r.checks.find((c) => c.status === "fail") || r.checks.find((c) => c.status === "pending");
    rows.push(
      [
        r.shipment.name,
        r.profile.label,
        r.shipment.clientWorkspace,
        r.stats.shipmentId,
        r.stats.poNumber,
        r.stats.bolNumber,
        r.stats.scac,
        r.stats.shipDate,
        r.stats.deliveryDate,
        r.stats.ssccCount,
        r.stats.invalidSsccCount,
        r.stats.totalCases,
        r.verdictLabel,
        r.counts.fail,
        r.counts.pending,
        r.counts.pass,
        r.exposure.amountUsd.toFixed(2),
        topFail ? `[${topFail.segmentRef}] ${topFail.detail}` : "None",
      ]
        .map(csvEscape)
        .join(","),
    );
  }
  return rows.join("\n");
}

// ---------- Plan Entitlements ----------

export function applyPlanEntitlements(shipmentsOrCount, license, isSample = false) {
  const isList = Array.isArray(shipmentsOrCount);
  const shipments = isList ? shipmentsOrCount : [];
  const shipmentCount = isList ? shipments.length : Number(shipmentsOrCount) || 0;
  const distinctWorkspaces = isList
    ? [...new Set(shipments.map((s) => String(s?.clientWorkspace || "").trim().toLowerCase()).filter(Boolean))]
    : [];

  if (isSample) {
    return {
      isPaid: Boolean(license?.plan),
      plan: license?.plan || "free",
      label: license?.label || "Sample Mode",
      maxShipments: null,
      maxWorkspaces: null,
      allowedCount: shipmentCount,
      lockedCount: 0,
      lockedWorkspaceCount: 0,
      allowedWorkspaces: null,
      canPrintPdf: true,
      canExportCsv: Boolean(license?.plan),
      canWhiteLabel: Boolean(license?.whiteLabel),
    };
  }

  const isPaid = Boolean(license?.plan);
  const maxShipments = isPaid
    ? license.maxAuditsPerMonth == null
      ? null
      : Number(license.maxAuditsPerMonth)
    : FREE_SHIPMENT_LIMIT;

  const maxWorkspaces = isPaid
    ? license.maxWorkspaces === null
      ? null
      : Number(license.maxWorkspaces ?? 1)
    : 1;

  const allowedWorkspaces =
    maxWorkspaces == null ? null : distinctWorkspaces.slice(0, maxWorkspaces);
  const lockedWorkspaceCount =
    maxWorkspaces == null ? 0 : Math.max(0, distinctWorkspaces.length - maxWorkspaces);

  let workspaceEligibleCount = shipmentCount;
  if (isList && maxWorkspaces != null && lockedWorkspaceCount > 0) {
    const allowedSet = new Set(allowedWorkspaces);
    workspaceEligibleCount = shipments.filter((s) => {
      const ws = String(s?.clientWorkspace || "").trim().toLowerCase();
      return !ws || allowedSet.has(ws);
    }).length;
  }

  const allowedCount =
    maxShipments == null
      ? workspaceEligibleCount
      : Math.min(workspaceEligibleCount, maxShipments);

  return {
    isPaid,
    plan: isPaid ? license.plan : "free",
    label: isPaid ? license.label || license.plan : "Free Local Preflight",
    maxShipments,
    maxWorkspaces,
    allowedCount,
    lockedCount: Math.max(0, shipmentCount - allowedCount),
    lockedWorkspaceCount,
    allowedWorkspaces,
    canPrintPdf: isPaid,
    canExportCsv: isPaid,
    canWhiteLabel: isPaid ? Boolean(license.whiteLabel) : false,
  };
}
