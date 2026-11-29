import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

// Pick the model provider with an environment variable. Defaults to Claude.
//   MODEL_PROVIDER=anthropic   (default) -> uses ANTHROPIC_API_KEY, LEAVE_AGENT_MODEL
//   MODEL_PROVIDER=nvidia                -> uses NVIDIA_API_KEY, NVIDIA_MODEL
export const PROVIDER = (process.env.MODEL_PROVIDER || "anthropic").toLowerCase();

if (!["anthropic", "nvidia"].includes(PROVIDER)) {
  throw new Error(`Unknown MODEL_PROVIDER "${PROVIDER}". Use "anthropic" or "nvidia".`);
}
if (PROVIDER === "nvidia" && !process.env.NVIDIA_API_KEY) {
  throw new Error("MODEL_PROVIDER=nvidia requires NVIDIA_API_KEY to be set.");
}
if (PROVIDER === "anthropic" && !process.env.ANTHROPIC_API_KEY) {
  throw new Error('MODEL_PROVIDER=anthropic (the default) requires ANTHROPIC_API_KEY to be set. Set MODEL_PROVIDER=nvidia to use NVIDIA_API_KEY instead.');
}

const ANTHROPIC_MODEL = process.env.LEAVE_AGENT_MODEL || "claude-sonnet-5-5";
// meta/llama-3.1-70b-instruct is one of NVIDIA's hosted models that supports
// function calling; override with NVIDIA_MODEL if you want a different one.
const NVIDIA_MODEL = process.env.NVIDIA_MODEL || "nvidia/nemotron-3.5-super-vl-120b-a12b";

const anthropicClient = PROVIDER === "anthropic" ? new Anthropic() : null;
const nvidiaClient =
  PROVIDER === "nvidia"
    ? new OpenAI({ baseURL: "https://integrate.api.nvidia.com/v1", apiKey: process.env.NVIDIA_API_KEY })
    : null;

function toOpenAITools(tools) {
  return tools.map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description, parameters: t.input_schema },
  }));
}

function safeParseArgs(jsonText) {
  try {
    return JSON.parse(jsonText || "{}");
  } catch {
    return {};
  }
}

/**
 * Runs one model turn and returns a provider-agnostic shape:
 *   textBlocks        - array of plain-text strings the model said
 *   toolCalls         - array of { id, name, input }
 *   rawAssistantMessage - push this as-is onto your `messages` history array;
 *                         its shape depends on the provider, but the caller
 *                         never needs to know that.
 *
 * `messages` should already be in this provider's native history format
 * (whatever was previously returned as rawAssistantMessage / tool result
 * messages) — don't mix providers within one conversation.
 */
export async function runTurn({ systemPrompt, messages, tools }) {
  if (PROVIDER === "nvidia") {
    const response = await nvidiaClient.chat.completions.create({
      model: NVIDIA_MODEL,
      messages: [{ role: "system", content: systemPrompt }, ...messages],
      tools: toOpenAITools(tools),
      tool_choice: "auto",
    });
    const msg = response.choices[0].message;
    const toolCalls = (msg.tool_calls || []).map((tc) => ({
      id: tc.id,
      name: tc.function.name,
      input: safeParseArgs(tc.function.arguments),
    }));
    return {
      textBlocks: msg.content ? [msg.content] : [],
      toolCalls,
      rawAssistantMessage: msg,
    };
  }

  // Anthropic (default)
  const response = await anthropicClient.messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: 1024,
    system: systemPrompt,
    tools,
    messages,
  });
  const toolUseBlocks = response.content.filter((b) => b.type === "tool_use");
  const toolCalls = toolUseBlocks.map((b) => ({ id: b.id, name: b.name, input: b.input }));
  const textBlocks = response.content.filter((b) => b.type === "text").map((b) => b.text);
  return {
    textBlocks,
    toolCalls,
    rawAssistantMessage: { role: "assistant", content: response.content },
  };
}

/**
 * Builds the message(s) to push after running tools, from a list of
 * { id, name, content } results (content is a JSON string). Anthropic wants
 * one user message holding a tool_result block per call; OpenAI-compatible
 * APIs (NVIDIA) want one role:"tool" message per call.
 */
export function toolResultMessages(results) {
  if (PROVIDER === "nvidia") {
    return results.map((r) => ({ role: "tool", tool_call_id: r.id, name: r.name, content: r.content }));
  }
  return [
    {
      role: "user",
      content: results.map((r) => ({ type: "tool_result", tool_use_id: r.id, content: r.content })),
    },
  ];
}
