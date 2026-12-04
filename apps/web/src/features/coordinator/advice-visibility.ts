/**
 * Coordinator AI advice is hidden for now (owner 2026-12-04: it is presented in Sprint 4). The panel, the API route and the
 * AI writer stay in place; set this to true to show it again. UI tests turn it on per page with `window.__SA_COORDINATOR_AI_ADVICE__ = true`.
 */
const COORDINATOR_AI_ADVICE_ENABLED: boolean = false;
export const coordinatorAdviceEnabled = () => COORDINATOR_AI_ADVICE_ENABLED || (globalThis as { __SA_COORDINATOR_AI_ADVICE__?: boolean }).__SA_COORDINATOR_AI_ADVICE__ === true;
