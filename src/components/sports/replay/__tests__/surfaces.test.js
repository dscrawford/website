import { describe, it, expect } from 'vitest'
import { SPORTS, sportConfig, poseIndex, yardToX, attackDir, hoopFor } from '../surfaces.js'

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
  })

  it('describes the standing hoop art and its rim mount', () => {
    const { hoop } = SPORTS.basketball
    expect(hoop.src).toMatch(/hoop-stanchion\.png$/)
    expect(hoop.mount.x).toBeLessThanOrEqual(hoop.width)
    expect(hoop.mount.y).toBeLessThan(hoop.height)
    expect(hoop.rimLift).toBeGreaterThan(SPORTS.basketball.actorHeight)
  })
})
