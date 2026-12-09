import { describe, it, expect } from "vitest";
import {
  encryptRoomContent,
  decryptRoomContent,
  isRoomContentEnvelope,
} from "./room-e2e";

describe("room-e2e core", () => {
  it("round-trips AES-GCM envelope", async () => {
    const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
    const encrypted = await encryptRoomContent("hello secret", key);
    expect(isRoomContentEnvelope(encrypted)).toBe(true);
    const plain = await decryptRoomContent(encrypted, key);
    expect(plain).toBe("hello secret");
  });

  it("passes plain content through decrypt", async () => {
    expect(await decryptRoomContent("plain text", "unused")).toBe("plain text");
  });
});
