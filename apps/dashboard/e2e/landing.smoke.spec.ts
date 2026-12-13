import { test, expect } from "@playwright/test";

test.describe("landing smoke", () => {
  test("renders hero and server pricing section", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Humans and agents in the same room.",
      {
        timeout: 15_000,
      },
    );
    await expect(page.getByText(/MIT on your account/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Every room is one Durable Object." })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Three rooms teams build first." })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Incident room" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Free until the rooms get busy." })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Free", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Starter", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pro", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Straight answers." })).toBeVisible();
    await expect(page.getByTestId("cloudflare-cost-table")).toBeVisible();
    await expect(page.getByText("Undercuts Pusher")).toHaveCount(0);
    await expect(page.getByText("First-class live cursors")).toHaveCount(0);
  });

  test("labs uses one header", async ({ page }) => {
    await page.goto("/labs", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Still labs on purpose", {
      timeout: 15_000,
    });
    // One header in the DOM (MarketingShell's). The root layout nests pages in <main>,
    // so the implicit ARIA "banner" role is not exposed: count the element instead.
    await expect(page.locator("header")).toHaveCount(1);
    await expect(page.getByRole("heading", { name: "A lab is a prototype with a door." })).toBeVisible();
    await expect(page.locator("main")).toHaveCount(1);
  });

  test("trust-adjacent legal pages render", async ({ page }) => {
    await page.goto("/ai-data-use", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("AI data use", {
      timeout: 15_000,
    });
    await page.goto("/accessibility", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Accessibility statement", {
      timeout: 15_000,
    });
    await page.goto("/subprocessors", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Demo only, not production")).toBeVisible({ timeout: 15_000 });
  });

  test("demo videos render on features and room pages", async ({ page }) => {
    await page.goto("/features", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Watch the core flows run." })).toBeVisible({
      timeout: 15_000,
    });
    // Poster-first loading: images render immediately, <video> mounts on scroll into view.
    expect(await page.locator('img[src*="/demos/"]').count()).toBeGreaterThanOrEqual(8);
    await page.locator('img[src*="/demos/agent-hitl.jpg"]').first().scrollIntoViewIfNeeded();
    await expect(page.locator('video[src*="/demos/agent-hitl.mp4"]')).toHaveCount(1, { timeout: 15_000 });

    await page.goto("/solutions/chat-core", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Watch it run" })).toBeVisible({ timeout: 15_000 });
    await page.locator('img[src*="/demos/chat-core.jpg"]').first().scrollIntoViewIfNeeded();
    await expect(page.locator('video[src*="/demos/chat-core.mp4"]')).toHaveCount(1, { timeout: 15_000 });
  });

  test("labs deep-links the worker verticals", async ({ page }) => {
    await page.goto("/labs", { waitUntil: "domcontentloaded" });
    const section = page.locator("section", {
      has: page.getByRole("heading", { name: "These already run on your Worker" }),
    });
    await expect(section).toBeVisible({ timeout: 15_000 });
    for (const [label, href] of [
      [/FluxyStream/i, "/stream"],
      [/FluxyGame/i, "/game"],
      [/FluxyIoT/i, "/iot"],
      [/Fleet/i, "/fleet"],
    ] as const) {
      await expect(section.getByRole("link", { name: label })).toHaveAttribute("href", href);
    }
  });
});
