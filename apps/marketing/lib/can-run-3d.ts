/**
 * Whether this device gets the live 3D scene, or keeps its still (ADR-021 point 2).
 *
 * Most of the site's readers are landlords on phones and mobile data, so the answer is "no"
 * unless every sign says the device can carry it. The still is always there; this only decides
 * whether something heavier replaces it.
 */
export interface DeviceSigns {
  /** `canvas.getContext('webgl2')` succeeded. */
  readonly webgl2: boolean;
  /** `prefers-reduced-motion: reduce`. */
  readonly reducedMotion: boolean;
  /** `navigator.connection.saveData`, where the browser reports it. */
  readonly saveData?: boolean;
  /** `navigator.connection.effectiveType`: 'slow-2g', '2g', '3g' or '4g', where reported. */
  readonly effectiveType?: string;
  /** `navigator.deviceMemory` in gigabytes, where reported (Chromium only, capped at 8). */
  readonly deviceMemory?: number;
  /** `navigator.hardwareConcurrency`. */
  readonly cores?: number;
}

export type Verdict =
  | { readonly run: true }
  | {
      readonly run: false;
      readonly reason:
        'no-webgl2' | 'reduced-motion' | 'save-data' | 'slow-network' | 'low-memory' | 'few-cores';
    };

const SLOW_NETWORKS = new Set(['slow-2g', '2g', '3g']);

export function canRun3d(signs: DeviceSigns): Verdict {
  if (signs.reducedMotion) return { run: false, reason: 'reduced-motion' };
  if (!signs.webgl2) return { run: false, reason: 'no-webgl2' };
  if (signs.saveData === true) return { run: false, reason: 'save-data' };
  if (signs.effectiveType !== undefined && SLOW_NETWORKS.has(signs.effectiveType))
    return { run: false, reason: 'slow-network' };
  if (signs.deviceMemory !== undefined && signs.deviceMemory < 4)
    return { run: false, reason: 'low-memory' };
  if (signs.cores !== undefined && signs.cores < 4) return { run: false, reason: 'few-cores' };
  return { run: true };
}

interface NetworkInformationLike {
  readonly saveData?: boolean;
  readonly effectiveType?: string;
}

/** Reads the signs from the browser. Call only in the browser. */
export function readDeviceSigns(): DeviceSigns {
  const nav = navigator as Navigator & {
    connection?: NetworkInformationLike;
    deviceMemory?: number;
  };
  let webgl2: boolean;
  try {
    webgl2 = document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    webgl2 = false;
  }
  return {
    webgl2,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    saveData: nav.connection?.saveData,
    effectiveType: nav.connection?.effectiveType,
    deviceMemory: nav.deviceMemory,
    cores: nav.hardwareConcurrency,
  };
}
