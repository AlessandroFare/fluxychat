import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CopilotKit } from "@copilotkit/react-core/v2";
import "@copilotkit/react-core/v2/styles.css";

export const metadata: Metadata = {
  title: "FluxyChat AG-UI example",
  description: "CopilotKit chat backed by the FluxyChat Worker AG-UI endpoint.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif" }}>
        <CopilotKit runtimeUrl="/api/copilotkit" agentId="fluxy" useSingleEndpoint>
          {children}
        </CopilotKit>
      </body>
    </html>
  );
}
