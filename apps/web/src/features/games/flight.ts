export const BIRD_X = 76;
export const BIRD_RADIUS = 13;
export const PIPE_WIDTH = 52;

export function touchesPipe(x: number, centerY: number, halfGap: number, y: number): boolean {
  // Closest point on either pipe rectangle, including the two inner corners.
  const dx = Math.max(0, x - BIRD_X, BIRD_X - (x + PIPE_WIDTH));
  const dy = Math.max(0, halfGap - Math.abs(y - centerY));
  return dx * dx + dy * dy < BIRD_RADIUS * BIRD_RADIUS;
}

export function clearedPipe(x: number): boolean {
  return x + PIPE_WIDTH <= BIRD_X - BIRD_RADIUS;
}
