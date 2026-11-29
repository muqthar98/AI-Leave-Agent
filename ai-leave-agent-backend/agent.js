import readline from "readline";
import { tools } from "./toolSchema.js";
import * as impl from "./tools.js";
import { runTurn, toolResultMessages, PROVIDER } from "./providers.js";

const EMPLOYEE_ID = process.env.LEAVE_AGENT_EMPLOYEE_ID || "E100";

const SYSTEM_PROMPT = `
You are an HR leave assistant talking directly to employee ${EMPLOYEE_ID}.

You help with two kinds of requests:
1. Questions about leave balance, company holidays, or leave policy.
2. Applying for leave.

Rules you must follow:
- Decide for yourself which tools to call and in what order. Don't guess numbers
  you can look up — call get_leave_balance, get_holidays, or get_leave_policy
  whenever a question depends on current data.
- Before applying any leave, you must: (a) call preview_leave_request to show
  the employee the exact working-day count and resulting balance, (b) state
  that clearly to the employee, and (c) explicitly ask them to confirm.
- Only call apply_leave after the employee has clearly said yes in their own
  message (e.g. "yes", "go ahead", "confirmed"). If their reply is vague,
  ask again instead of calling apply_leave. Never call apply_leave in the
  same turn you first proposed the dates.
- If a request would exceed the available balance, breaks a policy rule
  (e.g. probation employees can only use sick leave, requests over 10
  working days need manager pre-approval outside this system), tell the
  employee plainly and do not proceed.
- Keep answers concise and friendly. Always state dates as YYYY-MM-DD.
`.trim();

const toolImplementations = {
  get_leave_balance: (input) => impl.getLeaveBalance(input),
  get_holidays: (input) => impl.getHolidays(input),
  get_leave_policy: (input) => impl.getLeavePolicy(input),
  preview_leave_request: (input) => impl.previewLeave(input),
  // apply_leave is intentionally NOT wired in here directly — see confirmGate below.
};

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
function ask(question) {
  return new Promise((resolve) => rl.question(question, resolve));
}

/**
 * Hard confirmation gate.
 *
 * The model is instructed to only call apply_leave after the employee has
 * confirmed in the conversation, and to pass employeeConfirmed: true.
 * We do not trust that alone: a model can misjudge an ambiguous reply.
 * So whenever apply_leave is invoked as a tool call, the running code stops
 * and asks the actual human at the keyboard for a plain yes/no before any
 * balance is touched. This is the real confirmation step; the model's own
 * judgment is a first filter, not the authority.
 */
async function confirmGate(input) {
  const preview = impl.previewLeave(input);
  console.log(
    `\n[Agent is about to apply leave]\n` +
      `  Employee:     ${preview.name} (${input.employeeId})\n` +
      `  Leave type:   ${input.leaveType}\n` +
      `  Dates:        ${input.startDate} to ${input.endDate}\n` +
      `  Working days: ${preview.workingDaysCharged}\n` +
      `  Balance now:  ${preview.currentBalance} -> after: ${preview.remainingAfter}\n`
  );
  const answer = await ask("Type 'yes' to confirm and apply this leave, anything else to cancel: ");
  if (answer.trim().toLowerCase() !== "yes") {
    return { applied: false, reason: "Employee did not confirm at the final checkpoint." };
  }
  const record = impl.applyLeave(input);
  return { applied: true, record };
}

async function runToolCall(toolUse) {
  const { name, input } = toolUse;
  try {
    if (name === "apply_leave") {
      const result = await confirmGate(input);
      return JSON.stringify(result);
    }
    if (!(name in toolImplementations)) {
      return JSON.stringify({ error: `Unknown tool: ${name}` });
    }
    const result = toolImplementations[name](input);
    return JSON.stringify(result);
  } catch (err) {
    return JSON.stringify({ error: err.message });
  }
}

async function chatTurn(messages) {
  // Agent loop: keep calling the model and feeding back tool results until
  // it produces a plain text reply with no further tool calls. runTurn()
  // hides whether we're talking to Claude or an NVIDIA-hosted model.
  for (;;) {
    const { textBlocks, toolCalls, rawAssistantMessage } = await runTurn({
      systemPrompt: SYSTEM_PROMPT,
      messages,
      tools,
    });
    messages.push(rawAssistantMessage);

    if (toolCalls.length === 0) {
      return textBlocks.join("\n");
    }

    const results = [];
    for (const call of toolCalls) {
      const content = await runToolCall(call);
      results.push({ id: call.id, name: call.name, content });
    }
    messages.push(...toolResultMessages(results));

    if (textBlocks.length) {
      // Surface interim narration (e.g. "Let me check your balance...")
      console.log(textBlocks.join("\n"));
    }
  }
}

async function main() {
  console.log("Leave Assistant — ask about balances, holidays, policy, or apply for leave.");
  console.log(`Model provider: ${PROVIDER}`);
  console.log(`(Talking as employee ${EMPLOYEE_ID}; set LEAVE_AGENT_EMPLOYEE_ID to change.) Type 'exit' to quit.\n`);

  const messages = [];
  for (;;) {
    const userInput = await ask("You: ");
    if (userInput.trim().toLowerCase() === "exit") break;

    messages.push({ role: "user", content: userInput });
    // chatTurn() already appends the model's own reply to `messages` in its
    // native format (Anthropic content blocks, or an OpenAI-style message) —
    // don't push it again here.
    const reply = await chatTurn(messages);
    console.log(`\nAssistant: ${reply}\n`);
  }
  rl.close();
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
