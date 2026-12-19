export interface PlayerIdentity {
  id: string;
  name: string;
  color: string;
}

/** Seats in order from left to right. Colours stay clear of the effects' orange and the ball's yellow. */
export const PLAYERS: readonly PlayerIdentity[] = [
  { id: 'p1', name: 'Player 1', color: '#5cd0ff' },
  { id: 'p2', name: 'Player 2', color: '#ff86d0' },
];

export function playerIdentity(id: string): PlayerIdentity {
  return PLAYERS.find((p) => p.id === id) ?? { id, name: id, color: '#e6edff' };
}
