import { describe, expect, it } from "vitest";
import { responseText } from "./responseText";

describe("responseText", () => {
  it("reads classic Workers AI response field", () => {
    expect(responseText({ response: '{"name":"Soup"}' })).toBe('{"name":"Soup"}');
  });

  it("reads OpenAI chat-completions choices message content", () => {
    expect(
      responseText({
        choices: [{ message: { role: "assistant", content: '{"name":"Tacos"}' } }],
      })
    ).toBe('{"name":"Tacos"}');
  });

  it("joins multipart content arrays", () => {
    expect(
      responseText({
        choices: [
          {
            message: {
              content: [{ type: "text", text: '{"a":' }, { type: "text", text: "1}" }],
            },
          },
        ],
      })
    ).toBe('{"a":1}');
  });
});
