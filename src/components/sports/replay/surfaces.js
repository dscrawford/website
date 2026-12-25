// Art from scripts/pack-replay-sprites.py, uniform masks from pack-kit-masks.py;
// coordinates are measured off it as fractions of the surface image. Imported so
// the build names each file by its hash: nginx caches images for a year.
import baseballFieldWebp from './art/baseball-field.webp'
import baseballPlayerKitPng from './art/baseball-player-kit.png'
import baseballPlayerPng from './art/baseball-player.png'
import basketballCourtWebp from './art/basketball-court.webp'
import basketballPlayerKitPng from './art/basketball-player-kit.png'
import basketballPlayerPng from './art/basketball-player.png'
import footballFieldWebp from './art/football-field.webp'
import footballPlayerKitPng from './art/football-player-kit.png'
import footballPlayerPng from './art/football-player.png'
import hoopStanchionPng from './art/hoop-stanchion.png'

// Pose order matches each strip left to right
// `heads`: centre of the head in each pose, sprite px from the frame's top-left
export const SPORTS = Object.freeze({
  football: {
    surface: { src: footballFieldWebp, width: 960, height: 407 },
    sprite: { src: footballPlayerPng, kit: footballPlayerKitPng, frameWidth: 73, frameHeight: 96, poses: ['ready', 'run', 'kick', 'throw', 'celebrate'] },
    heads: { ready: [43, 24], run: [50, 22], kick: [27, 20], throw: [28, 21], celebrate: [33, 19] },
    actorHeight: 0.24,
    // middle of the chest in each pose's frame, px; the scorer's number goes here
    chest: { ready: [37, 37], run: [45, 37], kick: [23, 34], throw: [30, 37], celebrate: [33, 36] },
    // Goal lines; the end zones and posts sit outside them
    goalLines: [0.109, 0.89],
    posts: [0.02, 0.98],
    // Painted end zones inside the sideline paint, clear of the goalposts
    endZones: { left: [0.024, 0.108], right: [0.892, 0.976], top: 0.037, bottom: 0.963 },
  },
  basketball: {
    surface: { src: basketballCourtWebp, width: 800, height: 447 },
    sprite: { src: basketballPlayerPng, kit: basketballPlayerKitPng, frameWidth: 44, frameHeight: 96, poses: ['ready', 'dribble', 'run', 'shoot', 'dunk', 'rebound', 'pass', 'celebrate'] },
    heads: { ready: [25, 41], dribble: [30, 43], run: [28, 38], shoot: [21, 25], dunk: [25, 25], rebound: [22, 21], pass: [15, 37], celebrate: [21, 38] },
    actorHeight: 0.26,
    chest: { ready: [22, 55], dribble: [19, 54], run: [24, 52], shoot: [22, 39], dunk: [24, 40], rebound: [23, 38], pass: [15, 55], celebrate: [23, 54] },
    // where the code draws the ball in each pose, px (the art has none); some
    // sit past the frame edge, fine since the ball is drawn on the court
    hands: { ready: [26, 64], dribble: [39, 73], run: [28, 62], shoot: [23, 10], dunk: [36.5, 3], rebound: [23.5, 3], pass: [40, 44], celebrate: [30, 63] },
    // top of the raised hands in each pose's frame, px from the top
    reach: { shoot: 14, dunk: 7, rebound: 1, celebrate: 24 },
    // the hoops stand in the top half, so the score banner goes below them
    banner: 'bottom',
    // Floor spot under each rim; the court is seen from above, so a raised
    // rim is drawn `rimLift` surface heights up the screen from it
    hoops: { left: { x: 0.062, y: 0.5 }, right: { x: 0.938, y: 0.5 } },
    hoop: {
      // base, pole and backboard, drawn board-on-the-right (the left hoop)
      src: hoopStanchionPng,
      width: 119,
      height: 160,
      // where the rim bolts to the board face, in sprite pixels
      mount: { x: 117, y: 58 },
      rimLift: 0.3,
      rimRadius: 13, // surface px
      netDepth: 0.07,
      // the angled glass in sprite px; the decal band sits above the shooter's square
      board: {
        near: { x: 99, top: 2, bottom: 61 },
        far: { x: 117, top: 15, bottom: 55 },
        decal: { u: [0.08, 0.92], v: [0.05, 0.38] },
      },
    },
  },
  baseball: {
    surface: { src: baseballFieldWebp, width: 640, height: 478 },
    sprite: { src: baseballPlayerPng, kit: baseballPlayerKitPng, frameWidth: 75, frameHeight: 96, poses: ['stance', 'swing', 'run', 'pitch', 'celebrate'] },
    heads: { stance: [37, 23], swing: [20, 23], run: [48, 27], pitch: [49, 26], celebrate: [36, 22] },
    actorHeight: 0.17,
    chest: { stance: [36, 39], swing: [18, 38], run: [41, 41], pitch: [44, 41], celebrate: [36, 35] },
    // home, first, second, third
    bases: [
      { x: 0.5, y: 0.887 },
      { x: 0.682, y: 0.653 },
      { x: 0.5, y: 0.458 },
      { x: 0.318, y: 0.653 },
    ],
    mound: { x: 0.5, y: 0.65 },
  },
})

export function sportConfig(sport) {
  return SPORTS[sport] ?? null
}

export function poseIndex(sport, pose) {
  const i = SPORTS[sport]?.sprite.poses.indexOf(pose) ?? -1
  return i < 0 ? 0 : i
}

/// Football yard line (0 = left goal line, 100 = right) → surface x
export function yardToX(yard) {
  const [a, b] = SPORTS.football.goalLines
  const clamped = Math.max(-10, Math.min(110, yard))
  return a + (clamped / 100) * (b - a)
}

/// Home attacks right in football and basketball
export function attackDir(side) {
  return side === 'home' ? 1 : -1
}

/// The end each team scores at
export function scoringEnd(side) {
  return side === 'home' ? 'right' : 'left'
}

export function hoopFor(side) {
  return SPORTS.basketball.hoops[scoringEnd(side)]
}
