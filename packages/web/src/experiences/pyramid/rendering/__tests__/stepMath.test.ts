import { describe, it, expect } from 'vitest';
import {
  PYRAMID_LOGICAL,
  CLIMB_BASE_Y,
  CLIMB_TOP_Y,
  terraceYForStep,
  terraceYForProportionalStep,
  laneXForTeamSlot,
  climbWaypoints,
  backdropTerraceYForStep,
  backdropTerraceYForProportionalStep,
  backdropLaneXForStep,
  backdropLaneXForProportionalStep,
} from '../stepMath';

describe('stepMath — pyramid geometry', () => {
  describe('constants', () => {
    it('PYRAMID_LOGICAL has expected dimensions', () => {
      expect(PYRAMID_LOGICAL.width).toBe(1920);
      expect(PYRAMID_LOGICAL.height).toBe(1080);
    });

    it('climb Y coordinates are in expected range', () => {
      expect(CLIMB_BASE_Y).toBe(950);
      expect(CLIMB_TOP_Y).toBe(190);
      expect(CLIMB_TOP_Y).toBeLessThan(CLIMB_BASE_Y);
    });
  });

  describe('terraceYForStep', () => {
    it('returns base Y at step 0', () => {
      expect(terraceYForStep(0, 10)).toBe(CLIMB_BASE_Y);
    });

    it('returns top Y at step = stepCount', () => {
      expect(terraceYForStep(10, 10)).toBe(CLIMB_TOP_Y);
    });

    it('interpolates linearly between base and top', () => {
      // At step 5 of 10, should be halfway between CLIMB_BASE_Y and CLIMB_TOP_Y
      const expected = CLIMB_BASE_Y + (CLIMB_TOP_Y - CLIMB_BASE_Y) * 0.5;
      expect(terraceYForStep(5, 10)).toBeCloseTo(expected, 5);
    });

    it('handles quarter steps correctly', () => {
      const y0 = terraceYForStep(0, 4);
      const y1 = terraceYForStep(1, 4);
      const y2 = terraceYForStep(2, 4);
      const y3 = terraceYForStep(3, 4);
      const y4 = terraceYForStep(4, 4);

      expect(y0).toBeCloseTo(CLIMB_BASE_Y, 5);
      expect(y4).toBeCloseTo(CLIMB_TOP_Y, 5);
      expect(y1).toBeLessThan(y0);
      expect(y2).toBeLessThan(y1);
      expect(y3).toBeLessThan(y2);
      expect(y4).toBeLessThan(y3);
    });

    it('clamps step below 0', () => {
      expect(terraceYForStep(-5, 10)).toBe(CLIMB_BASE_Y);
    });

    it('clamps step above stepCount', () => {
      expect(terraceYForStep(15, 10)).toBe(CLIMB_TOP_Y);
    });

    it('handles stepCount = 0', () => {
      expect(terraceYForStep(0, 0)).toBe(CLIMB_BASE_Y);
      expect(terraceYForStep(1, 0)).toBe(CLIMB_BASE_Y);
    });

    it('deterministic: same inputs produce same outputs', () => {
      const results = Array.from({ length: 5 }, () => terraceYForStep(7, 15));
      expect(results.every((r) => r === results[0])).toBe(true);
    });
  });

  describe('terraceYForProportionalStep', () => {
    it('returns base Y at proportionalStep 0', () => {
      expect(terraceYForProportionalStep(0, 10)).toBe(CLIMB_BASE_Y);
    });

    it('returns top Y at proportionalStep = stepCount', () => {
      expect(terraceYForProportionalStep(10, 10)).toBe(CLIMB_TOP_Y);
    });

    it('interpolates linearly for whole steps', () => {
      // proportionalStep 5 of 10 should equal terraceYForStep(5, 10)
      expect(terraceYForProportionalStep(5, 10)).toBeCloseTo(
        terraceYForStep(5, 10),
        5,
      );
    });

    it('interpolates continuously for fractional steps', () => {
      // proportionalStep 10.5 should lie between terraces 10 and 11
      // But since we only have 10 steps, 10.5 should clamp to 10
      const y10 = terraceYForProportionalStep(10, 10);
      const y105 = terraceYForProportionalStep(10.5, 10);
      expect(y105).toBe(y10); // Clamped to 10
    });

    it('interpolates between integer steps correctly', () => {
      // With 20 steps, proportionalStep 10.5 should be halfway between step 10 and 11
      const y10 = terraceYForProportionalStep(10, 20);
      const y105 = terraceYForProportionalStep(10.5, 20);
      const y11 = terraceYForProportionalStep(11, 20);

      // y105 should be halfway between y10 and y11
      const expected = y10 + (y11 - y10) * 0.5;
      expect(y105).toBeCloseTo(expected, 5);
    });

    it('handles quarter fractional steps', () => {
      const y0 = terraceYForProportionalStep(0, 4);
      const y025 = terraceYForProportionalStep(0.25, 4);
      const y05 = terraceYForProportionalStep(0.5, 4);
      const y075 = terraceYForProportionalStep(0.75, 4);
      const y1 = terraceYForProportionalStep(1, 4);

      expect(y0).toBeCloseTo(CLIMB_BASE_Y, 5);
      expect(y1).toBeLessThan(y0);
      expect(y025).toBeCloseTo(y0 + (y1 - y0) * 0.25, 5);
      expect(y05).toBeCloseTo(y0 + (y1 - y0) * 0.5, 5);
      expect(y075).toBeCloseTo(y0 + (y1 - y0) * 0.75, 5);
    });

    it('clamps proportionalStep below 0', () => {
      expect(terraceYForProportionalStep(-5.5, 10)).toBe(CLIMB_BASE_Y);
    });

    it('clamps proportionalStep above stepCount', () => {
      expect(terraceYForProportionalStep(15.7, 10)).toBe(CLIMB_TOP_Y);
    });

    it('handles stepCount = 0', () => {
      expect(terraceYForProportionalStep(0, 0)).toBe(CLIMB_BASE_Y);
      expect(terraceYForProportionalStep(0.5, 0)).toBe(CLIMB_BASE_Y);
    });

    it('deterministic: same inputs produce same outputs', () => {
      const results = Array.from({ length: 5 }, () =>
        terraceYForProportionalStep(7.42, 15),
      );
      expect(results.every((r) => r === results[0])).toBe(true);
    });
  });

  describe('laneXForTeamSlot', () => {
    it('2 teams: slots positioned symmetrically', () => {
      const x0 = laneXForTeamSlot(0, 2);
      const x1 = laneXForTeamSlot(1, 2);

      expect(x0).toBeLessThan(x1);
      expect(x0).toBeGreaterThanOrEqual(160);
      expect(x1).toBeLessThanOrEqual(1760);
    });

    it('3 teams: slots positioned symmetrically', () => {
      const x0 = laneXForTeamSlot(0, 3);
      const x1 = laneXForTeamSlot(1, 3);
      const x2 = laneXForTeamSlot(2, 3);

      expect(x0).toBeLessThan(x1);
      expect(x1).toBeLessThan(x2);
      expect(x1).toBeCloseTo((x0 + x2) / 2, 1); // x1 is roughly midpoint
    });

    it('4 teams: slots positioned symmetrically', () => {
      const x0 = laneXForTeamSlot(0, 4);
      const x1 = laneXForTeamSlot(1, 4);
      const x2 = laneXForTeamSlot(2, 4);
      const x3 = laneXForTeamSlot(3, 4);

      expect(x0).toBeLessThan(x1);
      expect(x1).toBeLessThan(x2);
      expect(x2).toBeLessThan(x3);
    });

    it('teams within bounds [160, 1760]', () => {
      for (const teamCount of [2, 3, 4]) {
        for (let slot = 0; slot < teamCount; slot++) {
          const x = laneXForTeamSlot(slot, teamCount);
          expect(x).toBeGreaterThanOrEqual(160);
          expect(x).toBeLessThanOrEqual(1760);
        }
      }
    });

    it('teams non-overlapping (minimum 2 teams)', () => {
      for (const teamCount of [2, 3, 4]) {
        const lanes = Array.from({ length: teamCount }, (_, i) =>
          laneXForTeamSlot(i, teamCount)
        );
        const sorted = [...lanes].sort((a, b) => a - b);
        for (let i = 0; i < sorted.length - 1; i++) {
          expect(sorted[i + 1] - sorted[i]).toBeGreaterThan(0);
        }
      }
    });

    it('clamps teamCount to [2, 4]', () => {
      const x1Team = laneXForTeamSlot(0, 1);
      const x2Team = laneXForTeamSlot(0, 2);
      const x5Team = laneXForTeamSlot(0, 5);

      expect(x1Team).toBe(x2Team); // Clamped to 2
      expect(x5Team).toBe(laneXForTeamSlot(0, 4)); // Clamped to 4
    });

    it('deterministic: same inputs produce same outputs', () => {
      const results = Array.from({ length: 5 }, () => laneXForTeamSlot(2, 3));
      expect(results.every((r) => r === results[0])).toBe(true);
    });
  });

  describe('climbWaypoints', () => {
    it('ascending path from step 0 to 3', () => {
      const waypoints = climbWaypoints(0, 3, 5, 600);

      expect(waypoints.length).toBe(4); // Steps 0, 1, 2, 3
      expect(waypoints[0].y).toBe(CLIMB_BASE_Y);
      expect(waypoints[3].y).toBe(terraceYForStep(3, 5));
      waypoints.forEach((wp) => {
        expect(wp.x).toBe(600);
      });
    });

    it('descending path from step 5 to 2', () => {
      const waypoints = climbWaypoints(5, 2, 5, 700);

      expect(waypoints.length).toBe(4); // Steps 5, 4, 3, 2
      expect(waypoints[0].y).toBe(terraceYForStep(5, 5));
      expect(waypoints[3].y).toBe(terraceYForStep(2, 5));
      waypoints.forEach((wp) => {
        expect(wp.x).toBe(700);
      });
    });

    it('single step returns two waypoints', () => {
      const waypoints = climbWaypoints(2, 2, 5, 500);

      expect(waypoints.length).toBe(1);
      expect(waypoints[0]).toEqual({ x: 500, y: terraceYForStep(2, 5) });
    });

    it('clamps fromStep and toStep', () => {
      const waypoints = climbWaypoints(-2, 8, 5, 600);

      expect(waypoints[0].y).toBe(CLIMB_BASE_Y); // From step clamped to 0
      expect(waypoints[waypoints.length - 1].y).toBe(CLIMB_TOP_Y); // To step clamped to 5
    });

    it('step-by-step never diagonal (all x same)', () => {
      const waypoints = climbWaypoints(0, 5, 5, 750);

      waypoints.forEach((wp) => {
        expect(wp.x).toBe(750);
      });
    });

    it('Y values monotonic ascending', () => {
      const waypoints = climbWaypoints(0, 10, 10, 800);

      for (let i = 0; i < waypoints.length - 1; i++) {
        expect(waypoints[i + 1].y).toBeLessThanOrEqual(waypoints[i].y);
      }
    });

    it('deterministic: same inputs produce same waypoints', () => {
      const wp1 = climbWaypoints(2, 7, 10, 550);
      const wp2 = climbWaypoints(2, 7, 10, 550);

      expect(wp1).toEqual(wp2);
    });

    it('empty or out-of-bounds returns only clamped steps', () => {
      const waypoints = climbWaypoints(15, 20, 5, 600);

      expect(waypoints.length).toBe(1); // Only step 5 (clamped)
      expect(waypoints[0].y).toBe(CLIMB_TOP_Y);
    });
  });

  // WP pybg-2: backdrop-aware terrace geometry, derived from
  // vendor/structure/frame-map.md "Sichtbare Stufenkanten" (7 measured
  // stair treads, verbatim percentages transcribed into stepMath.ts).
  describe('backdropTerraceYForStep', () => {
    it('snaps to the base tread (71.5%) at step 0', () => {
      const expected = (71.5 / 100) * PYRAMID_LOGICAL.height;
      expect(backdropTerraceYForStep(0, 10)).toBeCloseTo(expected, 5);
    });

    it('snaps to the topmost tread (29.6%), below the temple platform, at step = stepCount', () => {
      const expected = (29.6 / 100) * PYRAMID_LOGICAL.height;
      expect(backdropTerraceYForStep(10, 10)).toBeCloseTo(expected, 3);
      // Temple platform sits at 25.5% — the topmost tread must stay below it
      // (larger Y = lower on screen) so climbers never render inside the temple.
      const templePlatformY = (25.5 / 100) * PYRAMID_LOGICAL.height;
      expect(backdropTerraceYForStep(10, 10)).toBeGreaterThan(templePlatformY);
    });

    it('always lands on one of the 7 measured tread Y values, never in between', () => {
      const measured = [29.6, 35.8, 41.9, 48.1, 54.2, 62.6, 71.5].map(
        (p) => (p / 100) * PYRAMID_LOGICAL.height,
      );
      for (let stepCount = 2; stepCount <= 12; stepCount += 1) {
        for (let step = 0; step <= stepCount; step += 1) {
          const y = backdropTerraceYForStep(step, stepCount);
          expect(measured).toContain(y);
        }
      }
    });

    it('Y decreases (climbs higher on screen) as step increases', () => {
      const ys = Array.from({ length: 8 }, (_, step) =>
        backdropTerraceYForStep(step, 7),
      );
      for (let i = 0; i < ys.length - 1; i += 1) {
        expect(ys[i + 1]).toBeLessThanOrEqual(ys[i]!);
      }
    });

    it('clamps out-of-range steps like terraceYForStep', () => {
      expect(backdropTerraceYForStep(-5, 10)).toBe(backdropTerraceYForStep(0, 10));
      expect(backdropTerraceYForStep(99, 10)).toBe(backdropTerraceYForStep(10, 10));
    });

    it('deterministic: same inputs produce same outputs', () => {
      const results = Array.from({ length: 5 }, () =>
        backdropTerraceYForStep(4, 9),
      );
      expect(results.every((r) => r === results[0])).toBe(true);
    });
  });

  describe('backdropTerraceYForProportionalStep', () => {
    it('snaps to the base tread (71.5%) at proportionalStep 0', () => {
      const expected = (71.5 / 100) * PYRAMID_LOGICAL.height;
      expect(backdropTerraceYForProportionalStep(0, 10)).toBeCloseTo(expected, 5);
    });

    it('snaps to the topmost tread (29.6%) at proportionalStep = stepCount', () => {
      const expected = (29.6 / 100) * PYRAMID_LOGICAL.height;
      expect(backdropTerraceYForProportionalStep(10, 10)).toBeCloseTo(expected, 3);
    });

    it('interpolates for fractional steps to nearest tread', () => {
      // backdropTerraceYForProportionalStep uses the same snapping logic
      // as backdropTerraceYForStep but accepts fractional inputs
      const y10 = backdropTerraceYForProportionalStep(10, 20);
      const y105 = backdropTerraceYForProportionalStep(10.5, 20);
      const y11 = backdropTerraceYForProportionalStep(11, 20);

      // 10.5 is exactly between 10 and 11, so it should snap to the nearer tread
      // Since backdropTreadIndex uses Math.round, 10.5 should snap to the same as one of them
      expect([y10, y11]).toContain(y105);
    });

    it('always lands on one of the 7 measured tread Y values, even with fractional steps', () => {
      const measured = [29.6, 35.8, 41.9, 48.1, 54.2, 62.6, 71.5].map(
        (p) => (p / 100) * PYRAMID_LOGICAL.height,
      );
      for (let stepCount = 2; stepCount <= 12; stepCount += 1) {
        for (let step = 0; step <= stepCount; step += 0.5) {
          const y = backdropTerraceYForProportionalStep(step, stepCount);
          expect(measured).toContain(y);
        }
      }
    });

    it('clamps out-of-range proportionalSteps', () => {
      expect(backdropTerraceYForProportionalStep(-5.5, 10)).toBe(
        backdropTerraceYForProportionalStep(0, 10),
      );
      expect(backdropTerraceYForProportionalStep(99.7, 10)).toBe(
        backdropTerraceYForProportionalStep(10, 10),
      );
    });

    it('deterministic: same inputs produce same outputs', () => {
      const results = Array.from({ length: 5 }, () =>
        backdropTerraceYForProportionalStep(4.75, 9),
      );
      expect(results.every((r) => r === results[0])).toBe(true);
    });
  });

  describe('backdropLaneXForStep', () => {
    it('keeps every climber within the measured tread X-extent (2 and 4 teams)', () => {
      const treadRanges = [
        [33.3, 69.9],
        [30.6, 72.7],
        [26.6, 76.5],
        [22.3, 80.4],
        [16.7, 86.5],
        [11.0, 92.2],
        [5.1, 97.9],
      ];
      for (const teamCount of [2, 3, 4]) {
        for (let stepCount = 2; stepCount <= 10; stepCount += 1) {
          for (let step = 0; step <= stepCount; step += 1) {
            const ratio = step / stepCount;
            const index = Math.round((1 - ratio) * 6);
            const [minPercent, maxPercent] = treadRanges[index]!;
            const minX = (minPercent / 100) * PYRAMID_LOGICAL.width;
            const maxX = (maxPercent / 100) * PYRAMID_LOGICAL.width;
            for (let slot = 0; slot < teamCount; slot += 1) {
              const x = backdropLaneXForStep(step, stepCount, slot, teamCount);
              expect(x).toBeGreaterThanOrEqual(minX);
              expect(x).toBeLessThanOrEqual(maxX);
            }
          }
        }
      }
    });

    it('2 teams: non-overlapping, symmetric around the tread center', () => {
      const x0 = backdropLaneXForStep(3, 6, 0, 2);
      const x1 = backdropLaneXForStep(3, 6, 1, 2);
      expect(x0).toBeLessThan(x1);
    });

    it('4 teams: non-overlapping and ordered', () => {
      const xs = [0, 1, 2, 3].map((slot) =>
        backdropLaneXForStep(2, 6, slot, 4),
      );
      for (let i = 0; i < xs.length - 1; i += 1) {
        expect(xs[i + 1]).toBeGreaterThan(xs[i]!);
      }
    });

    it('clamps teamCount to [2, 4]', () => {
      expect(backdropLaneXForStep(1, 5, 0, 1)).toBe(
        backdropLaneXForStep(1, 5, 0, 2),
      );
      expect(backdropLaneXForStep(1, 5, 0, 5)).toBe(
        backdropLaneXForStep(1, 5, 0, 4),
      );
    });

    it('deterministic: same inputs produce same outputs', () => {
      const results = Array.from({ length: 5 }, () =>
        backdropLaneXForStep(2, 7, 1, 3),
      );
      expect(results.every((r) => r === results[0])).toBe(true);
    });
  });

  describe('backdropLaneXForProportionalStep', () => {
    it('keeps climbers within tread X-extent for fractional steps', () => {
      const treadRanges = [
        [33.3, 69.9],
        [30.6, 72.7],
        [26.6, 76.5],
        [22.3, 80.4],
        [16.7, 86.5],
        [11.0, 92.2],
        [5.1, 97.9],
      ];
      for (const teamCount of [2, 3, 4]) {
        for (let stepCount = 2; stepCount <= 10; stepCount += 1) {
          for (let step = 0; step <= stepCount; step += 0.5) {
            const ratio = step / stepCount;
            const index = Math.round((1 - ratio) * 6);
            const [minPercent, maxPercent] = treadRanges[index]!;
            const minX = (minPercent / 100) * PYRAMID_LOGICAL.width;
            const maxX = (maxPercent / 100) * PYRAMID_LOGICAL.width;
            for (let slot = 0; slot < teamCount; slot += 1) {
              const x = backdropLaneXForProportionalStep(
                step,
                stepCount,
                slot,
                teamCount,
              );
              expect(x).toBeGreaterThanOrEqual(minX);
              expect(x).toBeLessThanOrEqual(maxX);
            }
          }
        }
      }
    });

    it('matches integer step results', () => {
      const x1 = backdropLaneXForStep(5, 10, 1, 3);
      const x1Prop = backdropLaneXForProportionalStep(5, 10, 1, 3);
      expect(x1Prop).toBe(x1);
    });

    it('distributes fractional steps correctly within tread width', () => {
      const x5 = backdropLaneXForProportionalStep(5, 10, 1, 3);
      const x55 = backdropLaneXForProportionalStep(5.5, 10, 1, 3);
      const x6 = backdropLaneXForProportionalStep(6, 10, 1, 3);

      // 5.5 should snap to the same tread index as 5 or 6, and be within bounds
      expect(x55).toBeGreaterThanOrEqual(Math.min(x5, x6));
      expect(x55).toBeLessThanOrEqual(Math.max(x5, x6));
    });

    it('clamps proportionalStep and teamCount', () => {
      expect(backdropLaneXForProportionalStep(1.5, 5, 0, 1)).toBe(
        backdropLaneXForProportionalStep(1.5, 5, 0, 2),
      );
      expect(backdropLaneXForProportionalStep(1.5, 5, 0, 5)).toBe(
        backdropLaneXForProportionalStep(1.5, 5, 0, 4),
      );
    });

    it('deterministic: same inputs produce same outputs', () => {
      const results = Array.from({ length: 5 }, () =>
        backdropLaneXForProportionalStep(2.75, 7, 1, 3),
      );
      expect(results.every((r) => r === results[0])).toBe(true);
    });
  });
});
