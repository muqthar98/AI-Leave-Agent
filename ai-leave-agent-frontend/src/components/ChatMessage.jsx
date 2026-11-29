export default function ChatMessage({ role, text }) {
  if (!text) return null;
  return <div className={`msg ${role}`}>{text}</div>;
}
