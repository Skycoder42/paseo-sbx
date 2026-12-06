import { useSyncExternalStore } from "react";

/** A jump nobody took by then is dropped, so it cannot surprise the user much later. */
const EXPIRY_MS = 30_000;

/**
 * The terminal the sidebar row should jump to once, without a press. It lives in this client
 * only: the modal asks for the jump after Continue, and only the row of the same app takes it.
 * Other devices on the same daemon do not jump. A press on the row selects the tab, the modal's
 * `focus()` does not (FEASIBILITY, M12).
 */
let pending: string | null = null;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function setPending(terminalId: string | null) {
  if (expiryTimer !== undefined) {
    clearTimeout(expiryTimer);
    expiryTimer = undefined;
  }
  pending = terminalId;
  if (terminalId !== null) {
    expiryTimer = setTimeout(() => setPending(null), EXPIRY_MS);
  }
  for (const listener of listeners) {
    listener();
  }
}

/** Asks the sidebar row to jump to this terminal once. A newer request replaces an older one. */
export function requestTerminalJump(terminalId: string) {
  setPending(terminalId);
}

/** Takes the jump for this terminal if it is still pending; true means the caller jumps now. */
export function takeTerminalJump(terminalId: string): boolean {
  if (pending !== terminalId) {
    return false;
  }
  setPending(null);
  return true;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return pending;
}

/** The terminal the row should jump to, or null. */
export function usePendingTerminalJump(): string | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
