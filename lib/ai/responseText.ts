function messageContentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object") {
        const record = part as Record<string, unknown>;
        if (typeof record.text === "string") return record.text;
        if (typeof record.content === "string") return record.content;
      }
      return "";
    })
    .filter(Boolean)
    .join("");
}

/** Normalize Workers AI / OpenAI-style chat results into plain text. */
export function responseText(result: unknown): string {
  if (typeof result === "string") return result;
  if (result && typeof result === "object") {
    const record = result as Record<string, unknown>;
    if (typeof record.response === "string" && record.response.trim()) {
      return record.response;
    }
    if (typeof record.text === "string" && record.text.trim()) {
      return record.text;
    }
    // OpenAI chat-completions shape (GLM and some newer models).
    if (Array.isArray(record.choices) && record.choices[0]) {
      const choice = record.choices[0] as Record<string, unknown>;
      const message = choice.message as Record<string, unknown> | undefined;
      const fromMessage = messageContentToText(message?.content);
      if (fromMessage.trim()) return fromMessage;
      const fromText = messageContentToText(choice.text);
      if (fromText.trim()) return fromText;
    }
    if (Array.isArray(record.result)) {
      const parts = record.result
        .map((part) =>
          part && typeof part === "object" && "response" in part
            ? String((part as { response: unknown }).response)
            : ""
        )
        .filter(Boolean);
      if (parts.length) return parts.join("");
    }
    const keys = Object.keys(record).slice(0, 8).join(",");
    throw new Error(`AI returned an empty response (keys: ${keys || "none"})`);
  }
  throw new Error("AI returned an empty response");
}
