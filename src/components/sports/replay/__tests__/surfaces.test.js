import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { SPORTS, sportConfig, poseIndex, yardToX, attackDir, hoopFor, scoringEnd } from '../surfaces.js'

describe('replay surfaces', () => {
  it('knows the three sports the site tracks', () => {
    expect(Object.keys(SPORTS).sort()).toEqual(['baseball', 'basketball', 'football'])
    expect(sportConfig('hockey')).toBeNull()
    expect(sportConfig(undefined)).toBeNull()
  })

  it('maps poses to strip frames, defaulting to the first', () => {
    expect(poseIndex('football', 'kick')).toBe(2)
    expect(poseIndex('baseball', 'celebrate')).toBe(4)
    expect(poseIndex('football', 'moonwalk')).toBe(0)
    expect(poseIndex('hockey', 'ready')).toBe(0)
  })

  it("marks every pose's head inside its sprite frame", () => {
    for (const { sprite, heads } of Object.values(SPORTS)) {
      expect(Object.keys(heads).sort()).toEqual([...sprite.poses].sort())
      for (const [x, y] of Object.values(heads)) {
        expect(x).toBeGreaterThan(0)
        expect(x).toBeLessThan(sprite.frameWidth)
        // heads sit in the top half of the 96px frame
        expect(y).toBeGreaterThan(0)
        expect(y).toBeLessThan(sprite.frameHeight / 2)
      }
    }
  })

  it('gives basketball a ball spot for every pose, with the raised ones overhead', () => {
    const { sprite, hands, chest, reach } = SPORTS.basketball
    expect(sprite.poses).toEqual(['ready', 'dribble', 'run', 'shoot', 'dunk', 'rebound', 'pass', 'celebrate'])
    expect(poseIndex('basketball', 'pass')).toBe(6)
    for (const meta of [hands, chest]) expect(Object.keys(meta).sort()).toEqual([...sprite.poses].sort())
    expect(Object.keys(reach).sort()).toEqual(['celebrate', 'dunk', 'rebound', 'shoot'])
    for (const pose of ['shoot', 'dunk', 'rebound']) expect(hands[pose][1]).toBeLessThan(sprite.frameHeight * 0.2)
    // the dribble palm is low, so the bounce has room to read
    expect(hands.dribble[1]).toBeGreaterThan(hands.ready[1])
    // a chest pass leaves from in front of the body
    expect(hands.pass[0]).toBeGreaterThan(chest.pass[0] + 10)
  })

  it('maps yard lines between the goal lines and clamps past the end zones', () => {
    const [a, b] = SPORTS.football.goalLines
    expect(yardToX(0)).toBeCloseTo(a)
    expect(yardToX(100)).toBeCloseTo(b)
    expect(yardToX(50)).toBeCloseTo((a + b) / 2)
    expect(yardToX(500)).toBeCloseTo(yardToX(110))
  })

  it('sends home right and away left', () => {
    expect(attackDir('home')).toBe(1)
    expect(attackDir('away')).toBe(-1)
    expect(hoopFor('home').x).toBeGreaterThan(0.5)
    expect(hoopFor('away').x).toBeLessThan(0.5)
    expect(scoringEnd('home')).toBe('right')
    expect(scoringEnd('away')).toBe('left')
  })

  it('keeps the painted end zones between the posts and the goal lines', () => {
    const { endZones, goalLines, posts } = SPORTS.football
    expect(endZones.left[0]).toBeGreaterThan(posts[0])
    expect(endZones.left[1]).toBeLessThanOrEqual(goalLines[0])
    expect(endZones.right[0]).toBeGreaterThanOrEqual(goalLines[1])
    expect(endZones.right[1]).toBeLessThan(posts[1])
  })

  it('keeps the backboard decal above the shooter square', () => {
    const { near, far, decal } = SPORTS.basketball.hoop.board
    const lerp = (a, b, f) => a + (b - a) * f
    // the square's top edge on the art, sprite px: x → y
    for (const [x, squareTop] of [[105, 27], [108, 29], [111, 30]]) {
      const across = (x - near.x) / (far.x - near.x)
      const top = lerp(near.top, far.top, across)
      const bottom = lerp(near.bottom, far.bottom, across)
      expect(lerp(top, bottom, decal.v[1])).toBeLessThanOrEqual(squareTop)
    }
  })

  it('describes the standing hoop art and its rim mount', () => {
    const { hoop } = SPORTS.basketball
    expect(hoop.src).toMatch(/hoop-stanchion\.png$/)
    expect(hoop.mount.x).toBeLessThanOrEqual(hoop.width)
    expect(hoop.mount.y).toBeLessThan(hoop.height)
    expect(hoop.rimLift).toBeGreaterThan(SPORTS.basketball.actorHeight)
  })
})

// Every URL the replay loads art from, per sport
const artUrls = (cfg) => [cfg.surface.src, cfg.sprite.src, cfg.sprite.kit, cfg.hoop?.src].filter(Boolean)

describe('replay art', () => {
  it('is bundled, so a redrawn strip gets a new URL past the year-long cache', () => {
    for (const cfg of Object.values(SPORTS)) {
      for (const src of artUrls(cfg)) expect(src).not.toMatch(/^\/sports-replay\//)
    }
  })

  it('has one frame per pose in each strip and its uniform mask', () => {
    for (const { sprite } of Object.values(SPORTS)) {
      for (const src of [sprite.src, sprite.kit]) {
        const png = readFileSync(new URL(`../art/${src.split('/').pop()}`, import.meta.url))
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([sprite.frameWidth * sprite.poses.length, sprite.frameHeight])
      }
    }
  })
})
