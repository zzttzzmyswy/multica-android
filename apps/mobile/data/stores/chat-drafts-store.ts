/**
 * Per-session chat drafts. In-memory only — drafts survive tab switches and
 * navigation, but are lost on app cold start. v1 doesn't persist (an
 * SecureStore-backed write on every keystroke would be wasteful; if user
 * feedback shows people lose work to backgrounding kills, persist via the
 * usual debounced flush pattern in v2).
 *
 * Key conventions:
 *   - Real session id (UUID) for any existing session
 *   - DRAFT_NEW_SESSION sentinel for the not-yet-created new-chat input
 */
import { create } from "zustand";
import type { ChatQuotedMessage } from "@multica/core/types";

export const DRAFT_NEW_SESSION = "__new__";

interface ChatDraftsState {
  drafts: Record<string, string>;
  quotedMessages: Record<string, ChatQuotedMessage>;
  setDraft: (sessionId: string, text: string) => void;
  clearDraft: (sessionId: string) => void;
  setQuotedMessage: (
    sessionId: string,
    quoted: ChatQuotedMessage | null,
  ) => void;
  clearQuotedMessage: (sessionId: string) => void;
  /** Move the `__new__` draft (and any quote) onto a freshly-created session
   *  id without the user seeing an empty input on the first frame after send. */
  promoteNewDraft: (newSessionId: string) => void;
}

export const useChatDraftsStore = create<ChatDraftsState>((set, get) => ({
  drafts: {},
  quotedMessages: {},
  setDraft: (sessionId, text) => {
    const current = get().drafts;
    // Skip the set when the value is identical — Zustand would still emit
    // a notification and trigger a re-render of every selector subscriber.
    if (current[sessionId] === text) return;
    if (text === "") {
      // Empty input == no draft; prune so we don't accumulate dead keys.
      if (!(sessionId in current)) return;
      const next = { ...current };
      delete next[sessionId];
      set({ drafts: next });
      return;
    }
    set({ drafts: { ...current, [sessionId]: text } });
  },
  clearDraft: (sessionId) => {
    const current = get().drafts;
    if (!(sessionId in current)) return;
    const next = { ...current };
    delete next[sessionId];
    set({ drafts: next });
  },
  setQuotedMessage: (sessionId, quoted) => {
    const current = get().quotedMessages;
    if (!quoted) {
      if (!(sessionId in current)) return;
      const next = { ...current };
      delete next[sessionId];
      set({ quotedMessages: next });
      return;
    }
    if (current[sessionId]?.id === quoted.id) return;
    set({ quotedMessages: { ...current, [sessionId]: quoted } });
  },
  clearQuotedMessage: (sessionId) => {
    const current = get().quotedMessages;
    if (!(sessionId in current)) return;
    const next = { ...current };
    delete next[sessionId];
    set({ quotedMessages: next });
  },
  promoteNewDraft: (newSessionId) => {
    const { drafts, quotedMessages } = get();
    const pendingDraft = drafts[DRAFT_NEW_SESSION];
    const pendingQuote = quotedMessages[DRAFT_NEW_SESSION];
    if (!pendingDraft && !pendingQuote) return;
    const nextDrafts = pendingDraft ? { ...drafts, [newSessionId]: pendingDraft } : drafts;
    if (pendingDraft) delete nextDrafts[DRAFT_NEW_SESSION];
    const nextQuotes = pendingQuote
      ? { ...quotedMessages, [newSessionId]: pendingQuote }
      : quotedMessages;
    if (pendingQuote) delete nextQuotes[DRAFT_NEW_SESSION];
    set({ drafts: nextDrafts, quotedMessages: nextQuotes });
  },
}));
