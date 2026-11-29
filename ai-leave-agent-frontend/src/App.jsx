import { useEffect, useRef, useState } from "react";
import Sidebar from "./components/Sidebar.jsx";
import ChatMessage from "./components/ChatMessage.jsx";
import LeaveConfirmCard from "./components/LeaveConfirmCard.jsx";
import ChatInput from "./components/ChatInput.jsx";
import { api } from "./api.js";

let nextId = 1;
const newId = () => nextId++;

export default function App() {
  const [employees, setEmployees] = useState([]);
  const [employeeId, setEmployeeId] = useState("E100");
  const [sessionId, setSessionId] = useState(null);
  const [balances, setBalances] = useState(null);
  const [transcript, setTranscript] = useState([]);
  const [loading, setLoading] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const scrollRef = useRef(null);

  useEffect(() => {
    api.listEmployees().then(setEmployees).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    setTranscript([]);
    setBalances(null);
    setSessionId(null);

    api.startSession(employeeId).then((res) => {
      if (!cancelled) setSessionId(res.sessionId);
    });
    api.getBalance(employeeId).then((res) => {
      if (!cancelled) setBalances(res.balances);
    });

    return () => {
      cancelled = true;
    };
  }, [employeeId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [transcript, loading]);

  function appendMessage(role, text) {
    if (!text) return;
    setTranscript((t) => [...t, { id: newId(), kind: role, text }]);
  }

  function refreshBalance() {
    api.getBalance(employeeId).then((res) => setBalances(res.balances)).catch(() => {});
  }

  const hasPendingConfirm = transcript.some((m) => m.kind === "confirm" && !m.outcome);

  async function handleSend(text) {
    if (!sessionId) return;
    appendMessage("user", text);
    setLoading(true);
    try {
      const result = await api.sendMessage(sessionId, text);
      if (result.type === "reply") {
        appendMessage("assistant", result.text);
      } else if (result.type === "confirmation_required") {
        appendMessage("assistant", result.narration);
        setTranscript((t) => [
          ...t,
          {
            id: newId(),
            kind: "confirm",
            preview: result.preview,
            requestedInput: result.requestedInput,
            outcome: null,
          },
        ]);
      }
    } catch (err) {
      appendMessage("error", err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirm(itemId, confirmed) {
    setConfirmBusy(true);
    setTranscript((t) =>
      t.map((m) =>
        m.id === itemId
          ? {
              ...m,
              outcome: {
                status: confirmed ? "applied" : "declined",
                detail: confirmed ? "Confirmed — applying your leave…" : "Declined — this request was not applied.",
              },
            }
          : m
      )
    );
    try {
      const result = await api.confirm(sessionId, confirmed);
      if (result.type === "reply") {
        appendMessage("assistant", result.text);
      }
      refreshBalance();
    } catch (err) {
      setTranscript((t) =>
        t.map((m) => (m.id === itemId ? { ...m, outcome: { status: "failed", detail: err.message } } : m))
      );
    } finally {
      setConfirmBusy(false);
    }
  }

  return (
    <div className="app">
      <Sidebar employees={employees} employeeId={employeeId} onChangeEmployee={setEmployeeId} balances={balances} />

      <div className="chat-col">
        <div className="transcript" ref={scrollRef}>
          {transcript.length === 0 && (
            <p className="msg empty-state">
              Try "How many sick days do I have left?" or "I'd like annual leave from Dec 1 to Dec 3."
            </p>
          )}
          {transcript.map((item) =>
            item.kind === "confirm" ? (
              <LeaveConfirmCard
                key={item.id}
                preview={item.preview}
                requestedInput={item.requestedInput}
                outcome={item.outcome}
                busy={confirmBusy}
                onConfirm={() => handleConfirm(item.id, true)}
                onDecline={() => handleConfirm(item.id, false)}
              />
            ) : (
              <ChatMessage key={item.id} role={item.kind} text={item.text} />
            )
          )}
          {loading && <p className="typing">Leave Desk is checking…</p>}
        </div>

        <ChatInput
          onSend={handleSend}
          disabled={!sessionId || loading || hasPendingConfirm}
          placeholder={hasPendingConfirm ? "Resolve the request above to continue…" : "Ask about leave…"}
        />
      </div>
    </div>
  );
}
