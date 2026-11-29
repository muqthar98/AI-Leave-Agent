export default function LeaveConfirmCard({ preview, requestedInput, onConfirm, onDecline, busy, outcome }) {
  if (preview?.error) {
    return (
      <div className="slip">
        <p className="slip-title">Couldn't prepare this request</p>
        <p>{preview.error}</p>
      </div>
    );
  }

  return (
    <div className="slip">
      <p className="slip-title">Confirm leave request</p>
      <dl className="slip-grid">
        <dt>Leave type</dt>
        <dd>{requestedInput.leaveType}</dd>
        <dt>Dates</dt>
        <dd>
          {requestedInput.startDate} to {requestedInput.endDate}
        </dd>
        <dt>Working days</dt>
        <dd className="slip-days">{preview.workingDaysCharged}</dd>
        <dt>Balance</dt>
        <dd className="slip-balance">
          {preview.currentBalance}
          <span className="arrow">→</span>
          {preview.remainingAfter}
        </dd>
      </dl>

      {outcome ? (
        <p className={`slip-outcome ${outcome.status}`}>{outcome.detail}</p>
      ) : (
        <div className="slip-actions">
          <button className="confirm" disabled={busy} onClick={onConfirm}>
            Confirm and apply
          </button>
          <button className="decline" disabled={busy} onClick={onDecline}>
            Not now
          </button>
        </div>
      )}
    </div>
  );
}
