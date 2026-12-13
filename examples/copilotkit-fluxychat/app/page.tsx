import { CopilotChat } from "@copilotkit/react-core/v2";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ roomId?: string }>;
}) {
  const params = await searchParams;
  // Stable threadId equal to the room: without it the browser mints a fresh
  // thread per mount and the server runner can never map connect() to the
  // Worker's durable replay for this room.
  const roomId =
    params.roomId?.trim() || process.env.FLUXY_ROOM_ID?.trim() || "dev-local-general";
  return (
    <main
      style={{
        maxWidth: 760,
        margin: "0 auto",
        padding: "24px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 16,
        minHeight: "100vh",
        boxSizing: "border-box",
      }}
    >
      <header>
        <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>FluxyChat via CopilotKit</h1>
        <p style={{ margin: 0, color: "#444" }}>
          This chat is served by a local CopilotKit runtime. The runtime calls the
          FluxyChat Worker AG-UI endpoint server side, so the Worker JWT never
          reaches the browser.
        </p>
      </header>
      <div style={{ flex: 1, minHeight: 480 }}>
        <CopilotChat agentId="fluxy" threadId={roomId} />
      </div>
    </main>
  );
}
