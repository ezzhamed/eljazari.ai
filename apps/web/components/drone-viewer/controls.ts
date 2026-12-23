/** Helpers for the flight-path scene. No React or Three.js, so hooks and tests can import them. */

/** Scale factor so mission distance fits inside the 3D viewport. */
export function computeScaleFactor(
  maxRealDistanceM: number,
  targetVisualRadius = 5,
): number {
  if (maxRealDistanceM <= 0) return 1
  return maxRealDistanceM > targetVisualRadius
    ? targetVisualRadius / maxRealDistanceM
    : 1
}
