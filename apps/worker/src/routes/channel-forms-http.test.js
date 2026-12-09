/**
 * Audit P1: channel-form webhooks must be authenticated.
 * - WhatsApp: HMAC-SHA-256 of the raw body (X-Hub-Signature-256).
 * - RCS: HMAC when configured; a deployed worker without the secret refuses.
 */
import { describe, expect, it } from "vitest";
import { dispatchChannelFormsRoutes } from "./channel-forms-http.js";
import { signWebhookPayload } from "../lib/webhook-signing.js";

function createHarness(envOverrides = {}) {
  const env = {
    DB: { prepare: () => ({ bind: () => ({ first: async () => null, run: async () => ({}) }) }) },
    ...envOverrides,
  };
  const h = {
    env,
    corsHeaders: {},
    json: (body, init = {}) =>
      new Response(JSON.stringify(body), {
        status: init.status || 200,
        headers: { "content-type": "application/json", ...(init.headers || {}) },
      }),
    verifyJwtAndGetContext: async () => null,
    hasAnyRole: () => false,
    logError: () => {},
    requestLogCtx: {},
    projectId: "p_default",
  };
  return { h };
}

const raw = JSON.stringify({ object: "whatsapp_business_account" });

async function post(path, { body = raw, headers = {}, env = {} } = {}) {
  const { h } = createHarness(env);
  const url = new URL(`https://x${path}`);
  const res = await dispatchChannelFormsRoutes(
    new Request(url, { method: "POST", headers, body }),
    url,
    h,
  );
  return { res, body: await res.json() };
}

describe("channel-forms webhook signatures (audit P1)", () => {
  it("WhatsApp: accepts a valid X-Hub-Signature-256", async () => {
    const signature = await signWebhookPayload("wa-secret", raw);
    const { res } = await post("/webhooks/channel-forms/whatsapp", {
      headers: { "X-Hub-Signature-256": signature },
      env: { WHATSAPP_APP_SECRET: "wa-secret" },
    });
    expect(res.status).toBe(200);
  });

  it("WhatsApp: rejects a missing or wrong signature", async () => {
    const env = { WHATSAPP_APP_SECRET: "wa-secret" };
    expect((await post("/webhooks/channel-forms/whatsapp", { env })).res.status).toBe(401);
    const wrong = await post("/webhooks/channel-forms/whatsapp", {
      headers: { "X-Hub-Signature-256": "sha256=deadbeef" },
      env,
    });
    expect(wrong.res.status).toBe(401);
  });

  it("WhatsApp: fails closed without the secret when deployed", async () => {
    const { res, body } = await post("/webhooks/channel-forms/whatsapp");
    expect(res.status).toBe(503);
    expect(body.error).toBe("whatsapp_app_secret_not_configured");
  });

  it("WhatsApp: keeps dev/test usable without the secret", async () => {
    const { res } = await post("/webhooks/channel-forms/whatsapp", {
      env: { NODE_ENV: "test" },
    });
    expect(res.status).toBe(200);
  });

  it("RCS: accepts a valid signature and rejects a wrong one", async () => {
    const signature = await signWebhookPayload("rcs-secret", raw);
    const env = { RCS_WEBHOOK_SECRET: "rcs-secret" };
    const ok = await post("/webhooks/channel-forms/rcs", {
      headers: { "X-RCS-Signature": signature },
      env,
    });
    expect(ok.res.status).toBe(200);
    expect((await post("/webhooks/channel-forms/rcs", { env })).res.status).toBe(401);
  });

  it("RCS: fails closed without the secret when deployed", async () => {
    const { res, body } = await post("/webhooks/channel-forms/rcs");
    expect(res.status).toBe(503);
    expect(body.error).toBe("rcs_webhook_secret_not_configured");
  });

  it("RCS: keeps dev/test usable without the secret", async () => {
    const { res } = await post("/webhooks/channel-forms/rcs", {
      env: { NODE_ENV: "development" },
    });
    expect(res.status).toBe(200);
  });
});
