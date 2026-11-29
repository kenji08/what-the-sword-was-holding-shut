/** The pit the fight happens in: cliffs all round, a rim of rock leaning in over the top, open in the middle.
 * Laid out once by a script, safe to tweak by hand (cliff.glb = Poly Haven "Mountainside", see README). x, z: where it stands;
 * yaw: which way its face looks; s: scale; rims also have y (height) and pitch (how far they lean in). */
export const CLIFFS: { x: number; z: number; yaw: number; s: number }[] = [
  { x: 16.7, z: 6.5, yaw: -0.95, s: 2.22 },
  { x: 16.7, z: 57.5, yaw: 188.48, s: 2.19 },
  { x: 6.5, z: 16.7, yaw: 90.16, s: 2.23 },
  { x: 57.5, z: 16.7, yaw: -96.31, s: 2.2 },
  { x: 32.0, z: 6.5, yaw: 2.6, s: 2.32 },
  { x: 32.0, z: 57.5, yaw: 171.88, s: 2.12 },
  { x: 6.5, z: 32.0, yaw: 81.81, s: 2.32 },
  { x: 57.5, z: 32.0, yaw: -86.13, s: 2.02 },
  { x: 47.3, z: 6.5, yaw: 9.64, s: 2.39 },
  { x: 47.3, z: 57.5, yaw: 183.08, s: 2.25 },
  { x: 6.5, z: 47.3, yaw: 83.15, s: 2.01 },
  { x: 57.5, z: 47.3, yaw: -89.43, s: 2.02 },
  { x: 9.5, z: 9.5, yaw: 40.04, s: 2.2 },
  { x: 54.5, z: 9.5, yaw: -52.52, s: 2.29 },
  { x: 9.5, z: 54.5, yaw: 134.05, s: 2.44 },
  { x: 54.5, z: 54.5, yaw: -134.69, s: 2.36 },
]

export const RIMS: { x: number; y: number; z: number; yaw: number; pitch: number; s: number }[] = [
  { x: 16.7, y: 20.1, z: 6.5, yaw: -0.01, pitch: 74.57, s: 1.56 },
  { x: 16.7, y: 20.1, z: 57.5, yaw: 174.68, pitch: 71.98, s: 0.8 },
  { x: 32.0, y: 20.1, z: 6.5, yaw: 11.9, pitch: 77.08, s: 1.6 },
  { x: 6.5, y: 20.1, z: 32.0, yaw: 85.57, pitch: 72.89, s: 1.48 },
  { x: 57.5, y: 20.1, z: 32.0, yaw: -100.31, pitch: 74.0, s: 1.58 },
  { x: 47.3, y: 20.1, z: 6.5, yaw: 8.32, pitch: 79.58, s: 1.51 },
  { x: 47.3, y: 20.1, z: 57.5, yaw: 188.34, pitch: 62.01, s: 0.8 },
  { x: 9.5, y: 20.1, z: 9.5, yaw: 40.04, pitch: 74, s: 1.62 },
  { x: 54.5, y: 20.1, z: 9.5, yaw: -52.52, pitch: 74, s: 1.62 },
  { x: 9.5, y: 20.1, z: 54.5, yaw: 134.05, pitch: 74, s: 1.62 },
  { x: 54.5, y: 20.1, z: 54.5, yaw: -134.69, pitch: 74, s: 1.62 },
]
