import { describe, expect, it } from "vitest";
import { hashApiKey } from "./api-key-hash.js";

describe("hashApiKey salt policy (audit P1)", () => {
  it("uses API_KEY_HASH_SALT when configured", async () => {
    const a = await hashApiKey("fc_key", { API_KEY_HASH_SALT: "salt-a" });
    const b = await hashApiKey("fc_key", { API_KEY_HASH_SALT: "salt-a" });
    const c = await hashApiKey("fc_key", { API_KEY_HASH_SALT: "salt-b" });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("throws when the salt is missing and NODE_ENV is unset (deployed context)", async () => {
    await expect(hashApiKey("fc_key", {})).rejects.toThrow(/API_KEY_HASH_SALT is required/);
  });

  it("throws when the salt is missing in production", async () => {
    await expect(hashApiKey("fc_key", { NODE_ENV: "production" })).rejects.toThrow(
      /API_KEY_HASH_SALT is required/,
    );
  });

  it("keeps the weak fallback only in explicit development/test", async () => {
    const dev = await hashApiKey("fc_key", { NODE_ENV: "development" });
    const test = await hashApiKey("fc_key", { NODE_ENV: "test" });
    expect(dev).toBe(test);
  });
});
