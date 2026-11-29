async function request(path, options) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request to ${path} failed with ${res.status}`);
  }
  return data;
}

export const api = {
  listEmployees: () => request("/api/employees"),
  getBalance: (employeeId) => request(`/api/balance/${employeeId}`),
  startSession: (employeeId) =>
    request("/api/session", { method: "POST", body: JSON.stringify({ employeeId }) }),
  sendMessage: (sessionId, message) =>
    request("/api/chat", { method: "POST", body: JSON.stringify({ sessionId, message }) }),
  confirm: (sessionId, confirmed) =>
    request("/api/confirm", { method: "POST", body: JSON.stringify({ sessionId, confirmed }) }),
};
