import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import { createSession, sendMessage, resumeConfirmation } from "./sessionAgent.js";
import * as impl from "../tools.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const employeesPath = path.join(__dirname, "..", "employees.json");

const PORT = process.env.PORT || 8787;
const app = express();
app.use(cors());
app.use(express.json());

const sessions = new Map(); // sessionId -> session state (in-memory, demo only)

app.get("/api/employees", (req, res) => {
  const employees = JSON.parse(fs.readFileSync(employeesPath, "utf8"));
  const list = Object.entries(employees).map(([id, e]) => ({ id, ...e }));
  res.json(list);
});

app.get("/api/balance/:employeeId", (req, res) => {
  try {
    res.json(impl.getLeaveBalance({ employeeId: req.params.employeeId }));
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

app.post("/api/session", (req, res) => {
  const employeeId = req.body?.employeeId || "E100";
  const sessionId = randomUUID();
  sessions.set(sessionId, createSession(employeeId));
  res.json({ sessionId, employeeId });
});

app.post("/api/chat", async (req, res) => {
  const { sessionId, message } = req.body || {};
  const session = sessions.get(sessionId);
  if (!session) return res.status(404).json({ error: "Unknown or expired session. Start a new one." });
  if (typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ error: "message is required" });
  }
  try {
    const result = await sendMessage(session, message);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/confirm", async (req, res) => {
  const { sessionId, confirmed } = req.body || {};
  const session = sessions.get(sessionId);
  if (!session) return res.status(404).json({ error: "Unknown or expired session. Start a new one." });
  try {
    const result = await resumeConfirmation(session, !!confirmed);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Leave agent API listening on http://localhost:${PORT}`);
});
