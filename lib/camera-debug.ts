import type { CameraDebugData } from "./types";

type CameraPath = CameraDebugData["camera"];
type CameraEvent =
  | { kind: "cut"; t: number; x: number; y: number }
  | { kind: "move"; t: number; duration: number; x: number; y: number };

function smoothstep(value: number): number {
  const u = Math.max(0, Math.min(1, value));
  return u * u * (3 - 2 * u);
}

export function cameraDebugPositionAt(
  camera: CameraPath,
  t: number,
): { x: number; y: number } {
  let base = { x: camera.x0, y: camera.y0 };
  let activeMove: {
    t: number;
    duration: number;
    from: { x: number; y: number };
    to: { x: number; y: number };
  } | null = null;
  const events: CameraEvent[] = [
    ...camera.cuts.map((cut) => ({ kind: "cut" as const, ...cut })),
    ...camera.moves.map((move) => ({ kind: "move" as const, ...move })),
  ].sort((a, b) => a.t - b.t || (a.kind === "cut" ? 1 : -1));

  const positionDuringMove = (move: NonNullable<typeof activeMove>, at: number) => {
    const progress = smoothstep((at - move.t) / move.duration);
    return {
      x: move.from.x + (move.to.x - move.from.x) * progress,
      y: move.from.y + (move.to.y - move.from.y) * progress,
    };
  };

  for (const event of events) {
    if (event.t > t + 1e-6) {
      return activeMove && t < activeMove.t + activeMove.duration
        ? positionDuringMove(activeMove, t)
        : activeMove?.to ?? base;
    }

    if (activeMove) {
      base = positionDuringMove(activeMove, event.t);
      activeMove = null;
    }

    if (event.kind === "cut") {
      base = { x: event.x, y: event.y };
    } else {
      activeMove = {
        t: event.t,
        duration: event.duration,
        from: base,
        to: { x: event.x, y: event.y },
      };
    }
  }

  return activeMove && t < activeMove.t + activeMove.duration
    ? positionDuringMove(activeMove, t)
    : activeMove?.to ?? base;
}

export type CameraDebugRole = "Speaker" | "Listener" | "Unknown" | "Other";

export function cameraDebugRole(
  trackId: number,
  activeTrackId: number | null,
  speakerTrackIds: ReadonlySet<number>,
): CameraDebugRole {
  if (trackId === activeTrackId) return "Speaker";
  if (activeTrackId !== null && speakerTrackIds.has(trackId)) return "Listener";
  if (speakerTrackIds.has(trackId)) return "Unknown";
  return "Other";
}