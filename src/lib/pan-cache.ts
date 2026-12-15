import type { Point } from './tree-routing';

export type Camera = Point & { scale: number };
export type PanFrame = { camera: Camera; width: number; height: number; margin: number };

// Bound both the extra canvas pixels on small screens and the number of
// off-screen cards retained on large screens.
export function panMargin(width: number, height: number, overview: boolean) {
  return Math.min(overview ? 96 : 32, Math.floor(Math.min(width, height) / 8));
}

export function canPan(frame: PanFrame | undefined, camera: Camera, width: number, height: number) {
  return frame !== undefined && frame.width === width && frame.height === height &&
    frame.camera.scale === camera.scale && Math.abs(camera.x - frame.camera.x) <= frame.margin &&
    Math.abs(camera.y - frame.camera.y) <= frame.margin;
}
