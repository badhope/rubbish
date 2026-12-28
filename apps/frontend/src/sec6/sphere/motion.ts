/**
 * Three slow arcs with different periods. Keep the inner assembly on the same side
 * of the sighting tube's facing plane, even when a section is picked mid-turn.
 */
export function driftAt(seconds: number, focused: boolean) {
  const span = focused ? 0.38 : 1
  return {
    day: span * 0.074 * Math.sin(seconds * 0.22),
    pitch: span * 0.085 * Math.sin(seconds * 0.33),
    yaw: span * 0.18 * Math.sin(seconds * 0.25),
  }
}
