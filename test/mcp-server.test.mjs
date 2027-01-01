import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_BIN = path.resolve(__dirname, "../bin/server.js");

function createMcpClient() {
  const proc = spawn(process.execPath, [SERVER_BIN], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  let stdoutBuffer = "";
  let stderrOutput = "";
  const pending = new Map();
  const unsolicited = [];
  let nextId = 1;

  proc.stderr.setEncoding("utf8");
  proc.stderr.on("data", (chunk) => {
    stderrOutput += chunk;
  });

  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    stdoutBuffer += chunk;
    let idx;
    while ((idx = stdoutBuffer.indexOf("\n")) !== -1) {
      const line = stdoutBuffer.slice(0, idx).trim();
      stdoutBuffer = stdoutBuffer.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && msg.id !== null && pending.has(msg.id)) {
        const { resolve } = pending.get(msg.id);
        pending.delete(msg.id);
        resolve(msg);
      } else {
        unsolicited.push(msg);
      }
    }
  });

  function sendRaw(line) {
    proc.stdin.write(`${line}\n`);
  }

  function notify(method, params) {
    const payload = { jsonrpc: "2.0", method };
    if (params !== undefined) payload.params = params;
    sendRaw(JSON.stringify(payload));
  }

  function request(method, params) {
    const id = nextId++;
    const payload = { jsonrpc: "2.0", id, method };
    if (params !== undefined) payload.params = params;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timed out waiting for response to ${method} (id=${id}). stderr=${stderrOutput}`));
      }, 5000);
      pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
      });
      sendRaw(JSON.stringify(payload));
    });
  }

  async function close() {
    proc.stdin.end();
    await new Promise((resolve) => proc.once("exit", resolve));
  }

  return { request, notify, sendRaw, close, getUnsolicited: () => unsolicited, getStderr: () => stderrOutput };
}

const VALID_UNFI_856 = [
  "ISA*00*          *00*          *ZZ*CITRUSCRAFT    *ZZ*UNFIWEST       *261230*1100*U*00401*000000622*0*P*>~",
  "GS*SH*CITRUSCRAFT*UNFIWEST*20261230*1100*622*X*004010~",
  "ST*856*0001~",
  "BSN*00*ASN-UNFI-20261230-14*20261230*1100*0001~",
  "HL*1**S~",
  "TD1*PLT71*1****G*1120*LB~",
  "TD5*B*2*ODFL*M~",
  "REF*BM*BOL-UNFI-903412~",
  "REF*CN*PRO-88201944~",
  "DTM*011*20261230~",
  "DTM*017*20270104~",
  "N1*ST*UNFI MORENO VALLEY DC*92*UNFI-MV-04~",
  "N1*SF*CITRUS CRAFT BEVERAGE 3PL*92*WH-LA-09~",
  "HL*2*1*O~",
  "PRF*UNFI-7731904***20261228~",
  "HL*3*2*T~",
  "MAN*GM*00008901230000005019~",
  "HL*4*3*P~",
  "MAN*GM*00008901230000005026~",
  "HL*5*4*I~",
  "LIN*1*UK*00890123450017*VN*CC-YUZU-12~",
  "SN1**40*CA~",
  "REF*LT*LOT2612Y1~",
  "DTM*036*20271231~",
  "HL*6*3*P~",
  "MAN*GM*00008901230000005033~",
  "HL*7*6*I~",
  "LIN*2*UK*00890123450017*VN*CC-YUZU-12~",
  "SN1**40*CA~",
  "REF*LT*LOT2612Y1~",
  "DTM*036*20271231~",
  "CTT*7~",
  "SE*31*0001~",
  "GE*1*622~",
  "IEA*1*000000622~",
].join("\n");

const VALID_UNFI_850 = [
  "ISA*00*          *00*          *ZZ*UNFIWEST       *ZZ*CITRUSCRAFT    *261228*0830*U*00401*000000774*0*P*>~",
  "GS*PO*UNFIWEST*CITRUSCRAFT*20261228*0830*774*X*004010~",
  "ST*850*0001~",
  "BEG*00*SA*UNFI-7731904**20261228~",
  "PO1*1*80*CA*28.50**UK*00890123450017*VN*CC-YUZU-12~",
  "CTT*1~",
  "SE*5*0001~",
  "GE*1*774~",
  "IEA*1*000000774~",
].join("\n");

const VALID_UNFI_LABELS = [
  "(00)008901230000005019",
  "(00)008901230000005026(01)00890123450017(17)271231(10)LOT2612Y1(37)40",
  "(00)008901230000005033(01)00890123450017(17)271231(10)LOT2612Y1(37)40",
].join("\n");

const FAILING_WALMART_856 = [
  "ISA*00*          *00*          *ZZ*SUNRISECPG     *ZZ*WALMARTUS      *261230*0915*U*00401*000000412*0*P*>~",
  "GS*SH*SUNRISECPG*WALMARTUS*20261230*0915*412*X*004010~",
  "ST*856*0001~",
  "BSN*00*ASN-WM-20261230-01*20261230*0915*0001~",
  "HL*1**S~",
  "TD1*CTN25*44****G*968*LB~",
  "TD5*B*2*FXFE*M~",
  "REF*CN*PRO88492011~",
  "DTM*011*20261230~",
  "DTM*017*20270104~",
  "N1*ST*WALMART DC 6094 BENTONVILLE*92*0078742060941~",
  "N1*SF*SUNRISE OAT CO COPACKER*92*WH-CA-04~",
  "HL*2*1*O~",
  "PRF*WM-88412095***20261227~",
  "HL*3*2*P~",
  "MAN*GM*00008123450000000019~",
  "HL*4*3*I~",
  "LIN*1*UK*00812345678901*VN*SOC-OAT-12~",
  "SN1**20*CA~",
  "REF*LT*LOT2612A~",
  "DTM*036*20270930~",
  "HL*5*2*P~",
  "MAN*GM*00008123450000000023~",
  "HL*6*5*I~",
  "LIN*2*UK*00812345678918*VN*SOC-ALM-16~",
  "SN1**24*CA~",
  "REF*LT*LOT2612B~",
  "DTM*036*20271115~",
  "CTT*6~",
  "SE*28*0001~",
  "GE*1*412~",
  "IEA*1*000000412~",
].join("\n");

const FAILING_WALMART_850 = [
  "ISA*00*          *00*          *ZZ*WALMARTUS      *ZZ*SUNRISECPG     *261227*1400*U*00401*000000901*0*P*>~",
  "GS*PO*WALMARTUS*SUNRISECPG*20261227*1400*901*X*004010~",
  "ST*850*0001~",
  "BEG*00*SA*WM-88412095**20261227~",
  "PO1*1*24*CA*42.50**UK*00812345678901*VN*SOC-OAT-12~",
  "PO1*2*24*CA*58.00**UK*00812345678918*VN*SOC-ALM-16~",
  "CTT*2~",
  "SE*6*0001~",
  "GE*1*901~",
  "IEA*1*000000901~",
].join("\n");

const FAILING_WALMART_LABELS = [
  "(00)008123450000000016(01)00812345678901(17)270930(10)LOT2612A(37)20",
  "(00)008123450000000023(01)00812345678918(17)271115(10)LOT2612B(37)24",
].join("\n");

test("MCP stdio lifecycle: initialize, notifications/initialized, ping, and tools/list", async () => {
  const client = createMcpClient();
  try {
    const initResp = await client.request("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "test-harness", version: "1.0.0" },
    });
    assert.equal(initResp.jsonrpc, "2.0");
    assert.equal(initResp.result.protocolVersion, "2025-03-26");
    assert.equal(initResp.result.serverInfo.name, "mcp-edi856check");
    assert.equal(initResp.result.serverInfo.version, "1.0.0");

    client.notify("notifications/initialized");

    const pingResp = await client.request("ping");
    assert.deepEqual(pingResp.result, {});

    const listResp = await client.request("tools/list");
    const toolNames = listResp.result.tools.map((t) => t.name);
    assert.deepEqual(toolNames, ["validate_x12_856", "validate_sscc18"]);
    assert.deepEqual(listResp.result.tools[0].inputSchema.required, ["edi_856"]);
    assert.deepEqual(listResp.result.tools[1].inputSchema.required, ["sscc"]);
    assert.equal(client.getUnsolicited().length, 0);
  } finally {
    await client.close();
  }
});

test("validate_x12_856: valid UNFI 856 + 850 + GS1-128 labels passes cleanly with link", async () => {
  const client = createMcpClient();
  try {
    await client.request("initialize", { protocolVersion: "2024-11-05", capabilities: {} });
    const callResp = await client.request("tools/call", {
      name: "validate_x12_856",
      arguments: {
        edi_856: VALID_UNFI_856,
        profile: "unfi",
        po_850: VALID_UNFI_850,
        labels_text: VALID_UNFI_LABELS,
      },
    });
    assert.equal(callResp.result.isError, undefined);
    assert.equal(callResp.result.content.length, 2);
    assert.match(callResp.result.content[1].text, /https:\/\/edi856check\.com\//);

    const data = JSON.parse(callResp.result.content[0].text);
    assert.equal(data.ok, true);
    assert.equal(data.verdict, "cleared");
    assert.equal(data.counts.fail, 0);
    assert.equal(data.counts.pending, 0);
    assert.equal(data.exposure.amountUsd, 0);
    assert.equal(data.summary.poNumber, "UNFI-7731904");
    assert.equal(data.summary.ssccCount, 3);
    assert.equal(data.summary.invalidSsccCount, 0);
  } finally {
    await client.close();
  }
});

test("validate_x12_856: generic profile maps to general_x12 cleanly", async () => {
  const client = createMcpClient();
  try {
    await client.request("initialize", { protocolVersion: "2025-03-26", capabilities: {} });
    const callResp = await client.request("tools/call", {
      name: "validate_x12_856",
      arguments: {
        edi_856: VALID_UNFI_856,
        profile: "generic",
        po_850: VALID_UNFI_850,
        labels_text: VALID_UNFI_LABELS,
      },
    });
    const data = JSON.parse(callResp.result.content[0].text);
    assert.equal(data.ok, true);
    assert.equal(data.profile.requested, "generic");
    assert.equal(data.profile.engineProfile, "general_x12");
  } finally {
    await client.close();
  }
});

test("validate_x12_856: adversarial failing Walmart SQEP 856 catches bad check digit, missing REF*BM, short-ship, and label mismatch", async () => {
  const client = createMcpClient();
  try {
    await client.request("initialize", { protocolVersion: "2025-03-26", capabilities: {} });
    const callResp = await client.request("tools/call", {
      name: "validate_x12_856",
      arguments: {
        edi_856: FAILING_WALMART_856,
        profile: "walmart_sqep",
        po_850: FAILING_WALMART_850,
        labels_text: FAILING_WALMART_LABELS,
      },
    });
    const data = JSON.parse(callResp.result.content[0].text);
    assert.equal(data.ok, false);
    assert.equal(data.verdict, "hold");
    const failIds = data.failingChecks.map((c) => c.id);
    assert.ok(failIds.includes("sscc_mod10"));
    assert.ok(failIds.includes("hdr_ref_bm"));
    assert.ok(failIds.includes("po_reconcile"));
    assert.ok(failIds.includes("gs1_label_parity"));
    assert.equal(data.exposure.amountUsd, 644);
  } finally {
    await client.close();
  }
});

test("validate_sscc18: verifies valid codes and catches adversarial bad check digits, all-zero, and missing 00 prefix", async () => {
  const client = createMcpClient();
  try {
    await client.request("initialize", { protocolVersion: "2025-03-26", capabilities: {} });

    const validResp = await client.request("tools/call", {
      name: "validate_sscc18",
      arguments: { sscc: "(00)008123450000000016" },
    });
    const validData = JSON.parse(validResp.result.content[0].text);
    assert.equal(validData.valid, true);
    assert.equal(validData.sscc18, "008123450000000016");
    assert.equal(validData.full20, "00008123450000000016");
    assert.equal(validData.expectedCheckDigit, 6);

    const badDigitResp = await client.request("tools/call", {
      name: "validate_sscc18",
      arguments: { sscc: "00008123450000000019", require_ai_prefix: true },
    });
    const badDigitData = JSON.parse(badDigitResp.result.content[0].text);
    assert.equal(badDigitData.valid, false);
    assert.equal(badDigitData.actualCheckDigit, 9);
    assert.equal(badDigitData.expectedCheckDigit, 6);
    assert.equal(badDigitData.corrected20, "00008123450000000016");

    const missingAiResp = await client.request("tools/call", {
      name: "validate_sscc18",
      arguments: { sscc: "008123450000000016", require_ai_prefix: true },
    });
    const missingAiData = JSON.parse(missingAiResp.result.content[0].text);
    assert.equal(missingAiData.valid, false);
    assert.match(missingAiData.issue, /leading "00"/);

    const zeroResp = await client.request("tools/call", {
      name: "validate_sscc18",
      arguments: { sscc: "000000000000000000" },
    });
    const zeroData = JSON.parse(zeroResp.result.content[0].text);
    assert.equal(zeroData.valid, false);
    assert.match(zeroData.issue, /All-zero/);
  } finally {
    await client.close();
  }
});

test("JSON-RPC error handling: unknown tool, unknown method, and invalid JSON", async () => {
  const client = createMcpClient();
  try {
    const unknownTool = await client.request("tools/call", { name: "does_not_exist", arguments: {} });
    assert.equal(unknownTool.error.code, -32602);

    const unknownMethod = await client.request("resources/list");
    assert.equal(unknownMethod.error.code, -32601);

    client.sendRaw("{not valid json");
    // Send a ping after malformed JSON to ensure server stays alive and emits parse error first
    const pingResp = await client.request("ping");
    assert.deepEqual(pingResp.result, {});
    const parseErr = client.getUnsolicited().find((m) => m.error?.code === -32700);
    assert.ok(parseErr, "Expected JSON-RPC -32700 Parse error for malformed JSON");
  } finally {
    await client.close();
  }
});
