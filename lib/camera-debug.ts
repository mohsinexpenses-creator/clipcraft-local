import type { CameraDebugData, CameraDebugTrack, CameraDebugTrackPoint } from "./types";
import { cameraPositionAt } from "../worker/camera-lock";

type CameraPath = CameraDebugData["camera"];

export function cameraDebugPositionAt(
  camera: CameraPath,
  t: number,
): { x: number; y: number } {
  return cameraPositionAt(camera, t);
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
  if (activeTrackId !== null && speakerTrackIds.has(trackId)) return "Listener";
  if (speakerTrackIds.has(trackId)) return "Unknown";
  return "Other";
}