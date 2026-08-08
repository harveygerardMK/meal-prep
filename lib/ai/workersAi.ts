import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { parseJsonFromModel } from "./parseJson";
import { responseText } from "./responseText";

// Non-fast llama-3.1-8b-instruct was deprecated 2026-05-30; -fast remains active
// and keeps the classic Workers AI `{ response }` shape for reliable JSON invent.
export const WORKERS_AI_TEXT_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast" as const;

export class AiUnavailableError extends Error {
  constructor(message = "Workers AI is not available") {
    super(message);
    this.name = "AiUnavailableError";
  }
}

type AiBinding = {
  run: (
    model: string,
    inputs: {
      messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
      max_tokens?: number;
    }
  ) => Promise<unknown>;
};

async function getAiBinding(): Promise<AiBinding | null> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    const ai = (env as { AI?: AiBinding } | undefined)?.AI;
    return ai ?? null;
  } catch {
    return null;
  }
}

/**
 * Run a chat prompt on Workers AI and parse the reply as JSON.
 * Throws AiUnavailableError when the binding is missing (local/tests without AI).
 */
export async function runJsonPrompt<T>(
  prompt: string,
  options?: { system?: string; maxTokens?: number }
): Promise<T> {
  const ai = await getAiBinding();
  if (!ai) {
    throw new AiUnavailableError();
  }

  const messages: Array<{ role: "system" | "user"; content: string }> = [];
  if (options?.system) {
    messages.push({ role: "system", content: options.system });
  }
  messages.push({ role: "user", content: prompt });

  const result = await ai.run(WORKERS_AI_TEXT_MODEL, {
    messages,
    max_tokens: options?.maxTokens ?? 1200,
  });

  return parseJsonFromModel<T>(responseText(result));
}

export { responseText };
