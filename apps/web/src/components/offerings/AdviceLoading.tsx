import { useEffect, useState } from 'react';
import './offering-visuals.css';

/** Decorative companion. The adjacent live status carries the progress message. */
function AdviceRobot() {
  return <svg className="offerings-robot" viewBox="0 0 88 84" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="advice-shell" x2="0" y2="1">
        <stop stopColor="#fff"/><stop offset=".66" stopColor="#dbeafe"/><stop offset="1" stopColor="#86b7ed"/>
      </linearGradient>
    </defs>
    <ellipse cx="44" cy="78" rx="23" ry="3" fill="#07172f" opacity=".38"/>
    <path d="M29 74Q29 59 44 59T59 74Q44 80 29 74" fill="url(#advice-shell)"/>
    <rect x="38" y="68" width="12" height="4" rx="2" fill="#137a89"/>
    <g className="offerings-robot-head">
      <path d="M44 22V12" stroke="#b6d9ff" strokeWidth="4"/>
      <circle cx="44" cy="10" r="7" fill="#5eead4" opacity=".18"/>
      <circle cx="44" cy="10" r="4" fill="#5eead4"/>
      <rect x="8" y="33" width="72" height="20" rx="8" fill="#71c7ff"/>
      <rect x="14" y="18" width="60" height="46" rx="18" fill="url(#advice-shell)"/>
      <rect x="19" y="25" width="50" height="33" rx="13" fill="#10284c" stroke="#93c5fd" strokeWidth="2"/>
      <g className="offerings-robot-eyes" fill="#68ffe0">
        <rect x="29" y="34" width="7" height="11" rx="3.5"/>
        <rect x="52" y="34" width="7" height="11" rx="3.5"/>
      </g>
      <path d="M39 48Q44 53 49 48" stroke="#a5f3fc" strokeWidth="2.4" strokeLinecap="round" fill="none"/>
      <path d="M26 47h5m26 0h5" stroke="#fda4af" strokeWidth="2.5" strokeLinecap="round"/>
    </g>
  </svg>;
}

/** Mount only for the lifetime of a pending request. */
export function AdviceLoading({ message }: { message: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(timer);
  }, []);
  return <div className="offerings-advice-wait">
    <AdviceRobot />
    <strong>{slow ? 'Still working…' : message}</strong>
    <div className="offerings-advice-track" aria-hidden="true" />
  </div>;
}
