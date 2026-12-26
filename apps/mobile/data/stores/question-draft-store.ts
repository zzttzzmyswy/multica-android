/**
 * Session-scoped unsent answers on Agent Question Cards (MUL-7067).
 *
 * Mirrors `packages/core/issues/stores/question-draft-store.ts` in v0.17.4-myswy.1:
 *   - Isolated per `workspaceScope:issueId:commentId` key
 *   - LRU-bounded to 100 cards (most recently edited last; oldest evicted first)
 *   - In-memory only on purpose: survives FlashList recycling, step switches,
 *     and navigating away/back within a session, not a cold restart
 *   - Registered with `@multica/core/drafts` cleanup registry so logout / account
 *     switch wipes every draft from memory.
 */
import { create } from "zustand";
import { registerDraftCleanup } from "@multica/core/drafts";
import {
  QUESTION_OTHER_OPTION,
  sanitizeQuestionDraft,
  type QuestionCardDraft,
  type QuestionItemDraft,
} from "@/lib/agent-question";

export {
  QUESTION_OTHER_OPTION,
  sanitizeQuestionDraft,
  type QuestionCardDraft,
  type QuestionItemDraft,
};

export const MAX_QUESTION_DRAFTS = 100;

interface QuestionDraftStore {
  /** Least recently edited first, so the oldest entry is the one evicted. */
  cards: Record<string, QuestionCardDraft>;
  setCard: (key: string, card: QuestionCardDraft) => void;
  clearCard: (key: string) => void;
  reset: () => void;
}

function hasMeaningfulDraft(card: QuestionCardDraft): boolean {
  if (card.step > 0) return true;
  if ((card.note ?? "").trim().length > 0) return true;
  return Object.values(card.drafts).some(
    (d) => d.selected.length > 0 || d.other.trim().length > 0,
  );
}

export const useQuestionDraftStore = create<QuestionDraftStore>((set) => ({
  cards: {},
  setCard: (key, card) =>
    set((state) => {
      const { [key]: _previous, ...cards } = state.cards;
      if (hasMeaningfulDraft(card)) {
        cards[key] = card;
      }
      const keys = Object.keys(cards);
      const excess = keys.length - MAX_QUESTION_DRAFTS;
      for (let i = 0; i < excess; i++) {
        delete cards[keys[i]!];
      }
      return { cards };
    }),
  clearCard: (key) =>
    set((state) => {
      if (!(key in state.cards)) return state;
      const { [key]: _cleared, ...cards } = state.cards;
      return { cards };
    }),
  reset: () => set({ cards: {} }),
}));

registerDraftCleanup({
  storageKey: "multica_question_card_drafts",
  workspaceScoped: false,
  resetInMemory: () => useQuestionDraftStore.getState().reset(),
});

/**
 * Workspace-isolated draft key for a single question comment.
 * Keeps `workspaceId:issueId:commentId` isolation without coupling the store
 * module to native storage imports.
 */
export function questionDraftKey(
  issueId: string,
  commentId: string,
  workspaceScope?: string | null,
): string {
  return `${workspaceScope ?? ""}:${issueId}:${commentId}`;
}
