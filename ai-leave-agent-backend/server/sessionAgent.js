import { tools } from "../toolSchema.js";
import * as impl from "../tools.js";
import { runTurn, toolResultMessages } from "../providers.js";

function systemPromptFor(employeeId) {
  return `
You are an HR leave assistant talking directly to employee ${employeeId}.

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
  message. If their reply is vague, ask again instead of calling apply_leave.
  Never call apply_leave in the same turn you first proposed the dates.
- If a request would exceed the available balance, breaks a policy rule
  (e.g. probation employees can only use sick leave, requests over 10
  working days need manager pre-approval outside this system), tell the
  employee plainly and do not proceed.
- Keep answers concise and friendly. Always state dates as YYYY-MM-DD.
`.trim();
}

/**
 * This mirrors the CLI's confirmGate, but for a stateless HTTP server the
 * "block and wait for the human" step can't be a blocking readline call.
 * Instead, hitting apply_leave pauses the loop and returns a
 * confirmation_required payload to the browser. Nothing is applied until a
 * separate POST /api/confirm request arrives for this exact session and
 * pending request — the UI's Confirm/Cancel buttons are the real gate,
 * just like the keyboard prompt was in the CLI version.
 */

function runSyncTool(name, input) {
  switch (name) {
    case "get_leave_balance":
      return impl.getLeaveBalance(input);
    case "get_holidays":
      return impl.getHolidays(input);
    case "get_leave_policy":
      return impl.getLeavePolicy(input);
    case "preview_leave_request":
      return impl.previewLeave(input);
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

// result shape used internally, independent of provider: { id, name, content }
function toolResultFor(call) {
  try {
    return { id: call.id, name: call.name, content: JSON.stringify(runSyncTool(call.name, call.input)) };
  } catch (err) {
    return { id: call.id, name: call.name, content: JSON.stringify({ error: err.message }) };
  }
}

export function createSession(employeeId) {
  return { employeeId, messages: [], pending: null };
}

async function continueLoop(session) {
  for (;;) {
    const { textBlocks, toolCalls, rawAssistantMessage } = await runTurn({
      systemPrompt: systemPromptFor(session.employeeId),
      messages: session.messages,
      tools,
    });
    session.messages.push(rawAssistantMessage);

    if (toolCalls.length === 0) {
      return { type: "reply", text: textBlocks.join("\n") };
    }

    const applyCall = toolCalls.find((t) => t.name === "apply_leave");
    if (applyCall) {
      // Execute any other tool calls in this same turn eagerly, but hold the
      // apply_leave call open until the human confirms via /api/confirm.
      const otherResults = toolCalls.filter((t) => t.id !== applyCall.id).map(toolResultFor);

      let preview;
      try {
        preview = impl.previewLeave(applyCall.input);
      } catch (err) {
        preview = { error: err.message };
      }

      session.pending = { applyCall, otherResults };
      return {
        type: "confirmation_required",
        narration: textBlocks.join("\n"),
        preview,
        requestedInput: applyCall.input,
      };
    }

    const results = toolCalls.map(toolResultFor);
    session.messages.push(...toolResultMessages(results));
    // loop continues so the model sees the tool results
  }
}

export async function sendMessage(session, text) {
  if (session.pending) {
    throw new Error("There is a pending leave confirmation; resolve it before sending a new message.");
  }
  session.messages.push({ role: "user", content: text });
  return continueLoop(session);
}

export async function resumeConfirmation(session, confirmed) {
  if (!session.pending) {
    throw new Error("No pending leave confirmation for this session.");
  }
  const { applyCall, otherResults } = session.pending;
  session.pending = null;

  let applyResult;
  if (confirmed) {
    try {
      applyResult = { applied: true, record: impl.applyLeave(applyCall.input) };
    } catch (err) {
      applyResult = { applied: false, error: err.message };
    }
  } else {
    applyResult = { applied: false, reason: "Employee declined confirmation in the UI." };
  }

  const results = [...otherResults, { id: applyCall.id, name: applyCall.name, content: JSON.stringify(applyResult) }];
  session.messages.push(...toolResultMessages(results));
  return continueLoop(session);
}
