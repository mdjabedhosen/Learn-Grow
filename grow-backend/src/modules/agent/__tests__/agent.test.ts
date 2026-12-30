import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  generateRawAgentKey,
  hashAgentApiKey,
  hashIdempotencyKey,
} from "../middleware/agentAuth.middleware.js";
import { signWebhookPayload } from "../service/agentWebhook.service.js";
import {
  NEWYEAR200_CODE,
  NEWYEAR200_EXPIRY_ISO,
  STAGING_TEST_COUPON,
  isConfirmedScheduleText,
  isWhatsAppNumberUsedAsPayment,
} from "../service/agentPricing.service.js";
import { VERIFIED_AGENT_FAQS } from "../service/agentFaq.data.js";

describe("agent auth keys & idempotency", () => {
  it("generates prefixed live and staging Bearer keys with matching SHA-256 hash", () => {
    const live = generateRawAgentKey("live");
    assert.ok(live.rawKey.startsWith("lg_agt_live_"));
    assert.equal(live.keyPrefix, live.rawKey.slice(0, 18));
    assert.equal(live.keyHash, hashAgentApiKey(live.rawKey));

    const staging = generateRawAgentKey("staging");
    assert.ok(staging.rawKey.startsWith("lg_agt_test_"));
    assert.equal(staging.keyHash, hashAgentApiKey(staging.rawKey));
    assert.notEqual(live.keyHash, staging.keyHash);
  });

  it("produces deterministic idempotency hashes regardless of surrounding whitespace", () => {
    assert.equal(hashIdempotencyKey("abc-123"), hashIdempotencyKey("  abc-123  "));
  });
});

describe("agent webhook HMAC signing", () => {
  it("signs timestamp + rawBody deterministically with sha256= prefix", () => {
    const secret = "whsec_test_secret_123";
    const ts = "1798638000";
    const body = JSON.stringify({ event: "order.verified", order_id: "ord_1" });
    const { signature, signatureRaw } = signWebhookPayload(secret, ts, body);

    const expected =
      "sha256=" +
      crypto.createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
    assert.equal(signature, expected);
    assert.ok(signatureRaw.startsWith("sha256="));
    assert.notEqual(signature, signatureRaw);
  });
});

describe("agent pricing, payment guard & schedule rules", () => {
  it("rejects WhatsApp contact number when passed as bKash payment number", () => {
    assert.equal(isWhatsAppNumberUsedAsPayment("+8801706276447"), true);
    assert.equal(isWhatsAppNumberUsedAsPayment("01706-276447"), true);
    assert.equal(isWhatsAppNumberUsedAsPayment("01917046911"), false);
  });

  it("detects only confirmed class schedules", () => {
    assert.equal(isConfirmedScheduleText(""), false);
    assert.equal(isConfirmedScheduleText("TBD by instructor"), false);
    assert.equal(isConfirmedScheduleText("Pending batch confirmation"), false);
    assert.equal(isConfirmedScheduleText("Fri & Sat • 8:00 PM – 9:00 PM"), true);
  });

  it("defines NEWYEAR200 through 1 Jan 2027 BDT end-of-day and staging coupon constant", () => {
    assert.equal(NEWYEAR200_CODE, "NEWYEAR200");
    assert.equal(STAGING_TEST_COUPON, "AGENTTEST100");
    const deadline = new Date(NEWYEAR200_EXPIRY_ISO);
    assert.ok(deadline.getTime() > new Date("2027-01-01T17:00:00Z").getTime());
    assert.ok(deadline.getTime() < new Date("2027-01-01T18:01:00Z").getTime());
  });

  it("exposes verified FAQs matching 48h/64h duration and 2x2hr schedule", () => {
    assert.ok(VERIFIED_AGENT_FAQS.length >= 8);
    const durFaq = VERIFIED_AGENT_FAQS.find((f) => f.id === "course-duration-schedule");
    assert.ok(durFaq);
    assert.match(durFaq.answerEn, /48 hours/i);
    assert.match(durFaq.answerEn, /64 hours/i);
    assert.match(durFaq.answerEn, /2 classes per week, 2 hours per class/i);
  });
});
