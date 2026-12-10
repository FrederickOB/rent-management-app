/**
 * The geometry of the set-up building (components/setup-building.tsx; M16 plan 4.3). The tenant
 * app's block (apps/tenant/src/art.tsx): a diamond footprint 80 wide and 40 deep, seen from above
 * and to one side, so each floor shows a left face, a right face and, on the floor at the top, a
 * roof. Pure: numbers in, SVG path data out.
 */
export const BUILDING = {
  /** The footprint's corners across the page: left, front (and back), right. */
  left: 22,
  front: 62,
  right: 102,
  /** How far the front and back corners sit below and above the side corners. */
  depth: 20,
  /** A floor's height. */
  floor: 12,
  /** Clear space round the drawing. */
  margin: 4,
  /** The most floors drawn; more steps than this would not read at the panel's size. */
  most: 8,
  dash: '3 3',
} as const;

export interface BuildingFloor {
  /** 0 is the ground floor. */
  readonly index: number;
  readonly solid: boolean;
  readonly left: string;
  readonly right: string;
  readonly top: string;
  readonly windows: readonly string[];
  /** A floor to come: its upright edges and the line where its top will be, undrawn faces. */
  readonly outline: string;
}

export interface Building {
  readonly floors: readonly BuildingFloor[];
  readonly viewBox: string;
  /** With no floor in place: the footprint's front edges, so the outlines stand on something. */
  readonly ground: string | null;
}

/**
 * A building of `total` floors with the lowest `done` in place. Counts outside 0 to `most` are
 * brought inside it; a count that is not a whole number draws nothing.
 */
export function buildingFloors(total: number, done: number): Building {
  const { left, front, right, depth, floor: h, margin, most } = BUILDING;
  if (!Number.isInteger(total) || !Number.isInteger(done) || total <= 0)
    return { floors: [], viewBox: '0 0 0 0', ground: null };
  const count = Math.min(total, most);
  const inPlace = Math.min(Math.max(done, 0), count);
  const half = front - left;
  // The y of the left corner at the foot of the ground floor.
  const base = margin + depth + count * h;
  const floors = Array.from({ length: count }, (_, index): BuildingFloor => {
    const t = base - (index + 1) * h;
    const windowTop = (x: number, onLeft: boolean) =>
      onLeft ? t + (x - left) / 2 + 3 : t + depth - (x - front) / 2 + 3;
    const leftWindow = (x: number) => `M${x} ${windowTop(x, true)}l8 4v6l-8-4z`;
    const rightWindow = (x: number) => `M${x} ${windowTop(x, false)}l8-4v6l-8 4z`;
    const uprights = `M${left} ${t}v${h}M${front} ${t + depth}v${h}M${right} ${t}v${h}`;
    const topFront = `M${left} ${t}l${half} ${depth}l${half}-${depth}`;
    const topBack = index === count - 1 ? `M${left} ${t}l${half}-${depth}l${half} ${depth}` : '';
    return {
      index,
      solid: index < inPlace,
      left: `M${left} ${t}l${half} ${depth}v${h}l-${half}-${depth}z`,
      right: `M${front} ${t + depth}l${half}-${depth}v${h}l-${half} ${depth}z`,
      top: `M${left} ${t}l${half}-${depth}l${half} ${depth}l-${half} ${depth}z`,
      windows: [leftWindow(29), leftWindow(45), rightWindow(69), rightWindow(85)],
      outline: `${uprights}${topFront}${topBack}`,
    };
  });
  const width = right - left + margin * 2;
  const height = base + depth + margin;
  return {
    floors,
    viewBox: `${left - margin} 0 ${width} ${height}`,
    ground: inPlace === 0 ? `M${left} ${base}l${half} ${depth}l${half}-${depth}` : null,
  };
}
