import { getLLMText } from "@/lib/llm";
import { FLUXYCHAT_LLMS_TXT } from "@/lib/llms-txt";
import { source } from "@/lib/source";

export const revalidate = false;

/**
 * Full-text companion to /llms.txt: the curated index first, then every docs
 * page in LLM-processed markdown. Static at build time.
 */
export async function GET() {
  const pages = source.getPages();
  const parts = [FLUXYCHAT_LLMS_TXT];
  for (const page of pages) {
    parts.push("\n\n---\n");
    parts.push(await getLLMText(page));
  }
  return new Response(parts.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
