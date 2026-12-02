import type { CameraDebugData, CameraDebugTrack, CameraDebugTrackPoint } from "./types";
import { cameraPositionAt } from "../worker/camera-lock";

type CameraPath = CameraDebugData["camera"];

export function cameraDebugPositionAt(
  camera: CameraPath,
  t: number,
): { x: number; y: number } {
  return cameraPositionAt(camera, t);
}

export function cameraDebugZoomAt(
  path: CameraDebugData["zoom"],
  t: number,
): number {
  if (!path) return 1;
  let previous = path.start;
  for (const move of path.moves) {
    if (t <= move.t) return previous;
    const progress = Math.max(0, Math.min(1, (t - move.t) / move.duration));
    const eased = progress * progress * (3 - 2 * progress);
    const zoom = previous + (move.zoom - previous) * eased;
    if (progress < 1) return zoom;
    previous = move.zoom;
  }
  return previous;
}

export function nearestCameraDebugFace(
  track: Pick<CameraDebugTrack, "points">,
  t: number,
  shotCuts: number[],
): CameraDebugTrackPoint | null {
  let nearest: CameraDebugTrackPoint | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const point of track.points) {
    const next = Math.abs(point.t - t);
    const lower = Math.min(point.t, t);
    const upper = Math.max(point.t, t);
    const crossesCut = shotCuts.some(
      (cut) => cut > lower + 1e-6 && cut <= upper + 1e-6,
    );
    if (crossesCut || next >= distance) continue;
    distance = next;
    nearest = point;
  }
  return nearest && distance <= 0.5 ? nearest : null;
}

export type CameraDebugRole = "Speaker" | "Listener" | "Unknown" | "Other";

export function cameraDebugRole(
  trackId: number,
  activeTrackId: number | null,
  speakerTrackIds: ReadonlySet<number>,
): CameraDebugRole {
  if (trackId === activeTrackId) return "Speaker";
  if (activeTrackId !== null) return "Listener";
  if (speakerTrackIds.has(trackId)) return "Unknown";
  return "Other";
}