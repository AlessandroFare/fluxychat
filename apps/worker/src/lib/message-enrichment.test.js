import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OG_PREVIEW_MAX_BYTES,
  extractMentions,
  fetchOgPreview,
} from "./message-enrichment.js";
import { mentionHandlesForAgentInvoke } from "./message-mentions.js";

function createEnv(overrides = {}) {
  const audits = [];
  const env = {
    ALLOWED_SSRF_HOSTS: "example.com",
    DB: {
      prepare(sql) {
        return {
          bind(...args) {
            return {
              async run() {
                if (sql.includes("url_fetch_audit")) audits.push(args);
                return { meta: { changes: 1 } };
              },
            };
          },
        };
      },
    },
    ...overrides,
  };
  return { env, audits };
}

describe("extractMentions boundary", () => {
  it("mentions at string start and after non-word characters", () => {
    expect(extractMentions("@Assistant please look")).toEqual(["Assistant"]);
    expect(extractMentions("can @Assistant look?")).toEqual(["Assistant"]);
    expect(extractMentions("(@Assistant)")).toEqual(["Assistant"]);
    expect(extractMentions("thanks @assistant.")).toEqual(["assistant"]);
  });

  it("does not mention inside emails or URL userinfo", () => {
    expect(extractMentions("mail nome@handle.it please")).toEqual([]);
    expect(extractMentions("https://user@host.example/path")).toEqual([]);
    expect(extractMentions("@@Assistant")).toEqual([]);
  });

  it("keeps @here/@channel tokens for member expansion but excludes them from agent invoke", () => {
    const tokens = extractMentions("@here @channel @Assistant");
    expect(tokens).toEqual(["here", "channel", "Assistant"]);
    expect(mentionHandlesForAgentInvoke(tokens)).toEqual(["Assistant"]);
  });

  it("keeps role/group tokens intact", () => {
    expect(extractMentions("@role:admin @group:design @assistant-bot_2")).toEqual([
      "role:admin",
      "group:design",
      "assistant-bot_2",
    ]);
  });
});

describe("fetchOgPreview", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses OG tags with a timeout signal and audits the project", async () => {
    const html =
      '<html><head><meta property="og:title" content="Hello" />' +
      '<meta property="og:description" content="World" /></head></html>';
    const fetchMock = vi.fn(async () => new Response(html, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { env, audits } = createEnv();

    const preview = await fetchOgPreview("https://example.com/page", env, {
      projectId: "proj_1",
    });

    expect(preview).toMatchObject({
      title: "Hello",
      description: "World",
      url: "https://example.com/page",
      source: "html_fetch",
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://example.com/page");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(audits.some((args) => args[1] === "proj_1")).toBe(true);
  });

  it("stops reading at the body cap so late metadata is ignored", async () => {
    const html =
      "x".repeat(OG_PREVIEW_MAX_BYTES + 16) +
      '<meta property="og:title" content="Too late" />';
    vi.stubGlobal("fetch", vi.fn(async () => new Response(html, { status: 200 })));
    const { env } = createEnv();

    const preview = await fetchOgPreview("https://example.com/page", env);
    expect(preview?.title).toBeNull();
  });

  it("gives up when the preview fetch exceeds its deadline", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener("abort", () =>
              reject(new DOMException("The operation was aborted.", "AbortError")),
            );
          }),
      ),
    );
    const { env } = createEnv({ OG_PREVIEW_TIMEOUT_MS: "10" });

    const preview = await fetchOgPreview("https://example.com/slow", env);
    expect(preview).toBeNull();
  });
});
