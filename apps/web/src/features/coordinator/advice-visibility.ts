/**
 * Coordinator AI advice on Offering Forecast: shown again for Sprint 4 (S4-P004-021, owner 2026-12-05; hidden in S4-P004-016).
 * Set this to false to hide it. UI tests can also turn it on per page with `window.__SA_COORDINATOR_AI_ADVICE__ = true`.
 */
const COORDINATOR_AI_ADVICE_ENABLED: boolean = true;
export const coordinatorAdviceEnabled = () => COORDINATOR_AI_ADVICE_ENABLED || (globalThis as { __SA_COORDINATOR_AI_ADVICE__?: boolean }).__SA_COORDINATOR_AI_ADVICE__ === true;
