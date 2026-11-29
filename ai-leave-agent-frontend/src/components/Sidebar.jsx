export default function Sidebar({ employees, employeeId, onChangeEmployee, balances }) {
  return (
    <aside className="sidebar">
      <div>
        <h1>Leave Desk</h1>
        <p className="tagline">Ask about your balance, holidays, or policy — or request time off.</p>
      </div>

      <div className="employee-picker">
        <label htmlFor="employee-select">Signed in as</label>
        <select id="employee-select" value={employeeId} onChange={(e) => onChangeEmployee(e.target.value)}>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name} ({e.id})
            </option>
          ))}
        </select>
      </div>

      <div className="ledger">
        <p className="ledger-title">Current balance (days)</p>
        {balances ? (
          <>
            <div className="ledger-row">
              <span className="label">Annual leave</span>
              <span className="value">{balances.annual}</span>
            </div>
            <div className="ledger-row">
              <span className="label">Sick leave</span>
              <span className="value">{balances.sick}</span>
            </div>
            <div className="ledger-row">
              <span className="label">Casual leave</span>
              <span className="value">{balances.casual}</span>
            </div>
          </>
        ) : (
          <p className="tagline">Loading…</p>
        )}
      </div>

      <p className="note">
        Nothing is deducted from your balance until you confirm a request in the chat — the assistant will
        always show the exact dates and day count first.
      </p>
    </aside>
  );
}
