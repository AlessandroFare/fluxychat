import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AgentRunStatus } from "./agent-run-status";

describe("AgentRunStatus", () => {
  it("renders tool calls from run", () => {
    render(
      <AgentRunStatus
        run={{
          id: "run-1",
          status: "completed",
          latency_ms: 200,
          tool_calls: [
            { id: "tc1", name: "search_docs", arguments: '{"q":"fluxy"}' },
          ],
        }}
      />,
    );
    expect(screen.getByTestId("agent-tool-calls")).toBeInTheDocument();
    expect(screen.getByText("search_docs")).toBeInTheDocument();
  });

  it("shows a human summary by default and keeps raw provider detail in closed details", () => {
    const raw = "OpenAI API error 404: model 'deepseek-v4-flash-free' does not exist";
    const { container } = render(
      <AgentRunStatus run={{ id: "run-2", status: "failed", error: raw }} />,
    );
    expect(screen.getByText(/Agent unavailable right now/)).toBeInTheDocument();
    expect(screen.getByText(/model isn't available/)).toBeInTheDocument();
    const details = container.querySelector("details");
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(details?.textContent).toContain(raw);
    // The raw JSON/provider text is not the visible headline copy.
    const headline = screen.getByRole("alert");
    expect(headline.textContent).not.toContain("deepseek");
    expect(headline.textContent).not.toContain("OpenAI API error");
  });
});
