import type { MatchPrivateStateEvent, MatchView } from '@thanhgaming/contracts';

interface MatchState {
  readonly matches: readonly MatchView[];
  readonly pending: ReadonlyMap<string, MatchPrivateStateEvent>;
}

type MatchEvent =
  | { type: 'reset' }
  | { type: 'snapshot'; matches: readonly MatchView[] }
  | { type: 'update'; match: MatchView }
  | { type: 'private'; event: MatchPrivateStateEvent };

export const emptyMatchState: MatchState = { matches: [], pending: new Map() };

// Public updates, private hands and HTTP acknowledgements travel independently.
// Never attach a hand or word choice to a different version of the board.
export function reduceMatches(state: MatchState, action: MatchEvent): MatchState {
  if (action.type === 'reset') return emptyMatchState;
  if (action.type === 'private') {
    const { event } = action;
    const current = state.matches.find((m) => m.matchId === event.matchId);
    if (current && event.stateVersion < current.stateVersion) return state;
    if (current && event.stateVersion === current.stateVersion) {
      const matches = state.matches.map((m) =>
        m === current ? { ...m, myPrivateState: event.myPrivateState } : m,
      );
      return { ...state, matches };
    }
    const buffered = state.pending.get(event.matchId);
    if (buffered && buffered.stateVersion >= event.stateVersion) return state;
    return { ...state, pending: new Map(state.pending).set(event.matchId, event) };
  }

  const pending = new Map(state.pending);
  const previous = new Map(state.matches.map((m) => [m.matchId, m]));
  function merge(incoming: MatchView): MatchView {
    const current = previous.get(incoming.matchId);
    if (current && current.stateVersion > incoming.stateVersion) return current;
    const buffered = pending.get(incoming.matchId);
    if (buffered && buffered.stateVersion <= incoming.stateVersion)
      pending.delete(incoming.matchId);
    if (buffered?.stateVersion === incoming.stateVersion) {
      return { ...incoming, myPrivateState: buffered.myPrivateState };
    }
    if (
      action.type === 'update' &&
      !incoming.myPrivateState &&
      current?.stateVersion === incoming.stateVersion
    ) {
      return { ...incoming, myPrivateState: current.myPrivateState };
    }
    return incoming;
  }

  if (action.type === 'snapshot') return { matches: action.matches.map(merge), pending };
  const next = merge(action.match);
  previous.set(next.matchId, next);
  return { matches: [...previous.values()], pending };
}
