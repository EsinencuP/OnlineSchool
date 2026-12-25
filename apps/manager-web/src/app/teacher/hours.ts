const HALF_HOUR = 30 * 60_000;

export const minutesOf = (x: { startsAt: string; endsAt: string }) =>
  Math.round((Date.parse(x.endsAt) - Date.parse(x.startsAt)) / 60_000);

export interface Piece {
  startsAt: string;
  endsAt: string;
}
/** What is left of the new hours after the lessons and the hours that are already marked. */
export function subtract(from: Piece, taken: Piece[]): Piece[] {
  let left = [from];
  for (const x of taken)
    left = left.flatMap((p) =>
      x.endsAt <= p.startsAt || x.startsAt >= p.endsAt
        ? [p]
        : [
            { startsAt: p.startsAt, endsAt: x.startsAt },
            { startsAt: x.endsAt, endsAt: p.endsAt },
          ],
    );
  return left.filter((p) => Date.parse(p.endsAt) - Date.parse(p.startsAt) >= HALF_HOUR);
}
