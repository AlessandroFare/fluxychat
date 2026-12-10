import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/worker-fetch", () => ({ fetchWorkerJson: vi.fn() }));
vi.mock("@/lib/worker-url-client", () => ({ getPublicWorkerUrl: () => "https://worker.test" }));

import { fetchWorkerJson } from "@/lib/worker-fetch";
import { WebhookDeliveriesPanel } from "./webhook-deliveries-panel";

const fetchMock = vi.mocked(
  fetchWorkerJson as unknown as (...args: unknown[]) => Promise<unknown>,
);

function delivery(overrides: Record<string, unknown> = {}) {
  return {
    id: "del_1",
    webhookId: "wh_1",
    webhookUrl: "https://hooks.example.com/a",
    eventType: "message.created",
    status: "failed",
    attemptCount: 5,
    lastHttpStatus: 500,
    lastError: "http_500",
    createdAt: "2026-05-01T03:00:00.000Z",
    ...overrides,
  };
}

describe("WebhookDeliveriesPanel", () => {
  beforeEach(() => {
    fetchMock.mockResolvedValue({ deliveries: [] });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("lists recent deliveries with status, attempts and last error", async () => {
    fetchMock.mockResolvedValue({ deliveries: [delivery()] });
    render(<WebhookDeliveriesPanel token="jwt" />);

    expect(await screen.findByText("message.created")).toBeTruthy();
    expect(screen.getByText("failed")).toBeTruthy();
    expect(screen.getByText("Attempts: 5")).toBeTruthy();
    expect(screen.getByText(/Last error: http_500/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://worker.test/admin/webhooks/deliveries?limit=25",
      expect.objectContaining({
        headers: { Authorization: "Bearer jwt" },
      }),
    );
  });

  it("resends after confirmation and reloads the list", async () => {
    fetchMock
      .mockResolvedValueOnce({ deliveries: [delivery()] })
      .mockResolvedValueOnce({ ok: true, status: "pending" })
      .mockResolvedValueOnce({
        deliveries: [delivery({ status: "pending", attemptCount: 0, lastError: null })],
      });
    render(<WebhookDeliveriesPanel token="jwt" />);

    fireEvent.click(await screen.findByRole("button", { name: /resend/i }));
    fireEvent.click(await screen.findByRole("button", { name: /send again/i }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "https://worker.test/admin/webhooks/deliveries/del_1/resend",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    expect(await screen.findByText("Attempts: 0")).toBeTruthy();
  });

  it("hides the resend button for in-flight deliveries", async () => {
    fetchMock.mockResolvedValue({
      deliveries: [delivery({ status: "processing" })],
    });
    render(<WebhookDeliveriesPanel token="jwt" />);

    expect(await screen.findByText("processing")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /resend/i })).toBeNull();
  });

  it("shows the empty state when there are no deliveries", async () => {
    render(<WebhookDeliveriesPanel token="jwt" />);
    expect(await screen.findByText("No deliveries yet")).toBeTruthy();
  });

  it("asks for an admin JWT when no token is set", () => {
    render(<WebhookDeliveriesPanel token="" />);
    expect(screen.getByText(/admin JWT above/i)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
