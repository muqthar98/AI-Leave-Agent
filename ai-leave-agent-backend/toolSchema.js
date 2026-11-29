// JSON-Schema tool definitions passed to the Anthropic API.
// Claude decides which of these to call, and in what order, based on the
// employee's question — nothing here is hard-coded into a fixed workflow.

export const tools = [
  {
    name: "get_leave_balance",
    description:
      "Look up an employee's current leave balances (annual, sick, casual) in days. Call this before answering any question about remaining leave, or before previewing/applying a new leave request.",
    input_schema: {
      type: "object",
      properties: {
        employeeId: { type: "string", description: "Employee ID, e.g. E100" },
      },
      required: ["employeeId"],
    },
  },
  {
    name: "get_holidays",
    description:
      "List public holidays for an employee's work location, optionally filtered by year and/or month. Use this to figure out which days in a date range are already non-working holidays so they aren't double counted against leave balance.",
    input_schema: {
      type: "object",
      properties: {
        location: { type: "string", description: "Location code, e.g. IN or US" },
        year: { type: "integer", description: "Optional 4-digit year filter" },
        month: { type: "integer", description: "Optional 1-12 month filter" },
      },
      required: ["location"],
    },
  },
  {
    name: "get_leave_policy",
    description:
      "Search the company leave policy document. Pass a topic keyword (e.g. 'sick', 'carryover', 'probation', 'advance notice') to get the relevant section, or omit it to get the full policy text. Use this to answer policy questions and to check eligibility rules before applying leave.",
    input_schema: {
      type: "object",
      properties: {
        topic: { type: "string", description: "Optional keyword to search for" },
      },
      required: [],
    },
  },
  {
    name: "preview_leave_request",
    description:
      "Calculate how many working days a proposed leave request would consume (excluding weekends and holidays) and whether the balance is sufficient. This does NOT apply or record anything — it's a dry run to show the employee before asking for confirmation. Always call this before apply_leave.",
    input_schema: {
      type: "object",
      properties: {
        employeeId: { type: "string" },
        leaveType: { type: "string", enum: ["annual", "sick", "casual"] },
        startDate: { type: "string", description: "ISO date, YYYY-MM-DD" },
        endDate: { type: "string", description: "ISO date, YYYY-MM-DD" },
      },
      required: ["employeeId", "leaveType", "startDate", "endDate"],
    },
  },
  {
    name: "apply_leave",
    description:
      "Deduct the leave from the employee's balance and record it. IMPORTANT: Only call this after you have shown the employee the exact dates, leave type, and working-day count (via preview_leave_request) AND the employee has explicitly and unambiguously confirmed they want to proceed (e.g. 'yes, go ahead', 'confirmed'). Never call this on an ambiguous or implied confirmation, and never call it before preview_leave_request in the same request flow.",
    input_schema: {
      type: "object",
      properties: {
        employeeId: { type: "string" },
        leaveType: { type: "string", enum: ["annual", "sick", "casual"] },
        startDate: { type: "string", description: "ISO date, YYYY-MM-DD" },
        endDate: { type: "string", description: "ISO date, YYYY-MM-DD" },
        reason: { type: "string", description: "Optional short reason" },
        employeeConfirmed: {
          type: "boolean",
          description:
            "Must be set to true, and only true when the employee has just given explicit, affirmative confirmation in their most recent message.",
        },
      },
      required: ["employeeId", "leaveType", "startDate", "endDate", "employeeConfirmed"],
    },
  },
];
