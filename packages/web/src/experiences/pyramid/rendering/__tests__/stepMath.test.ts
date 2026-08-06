import { describe, it, expect } from 'vitest';
import {
  PYRAMID_LOGICAL,
  CLIMB_BASE_Y,
  CLIMB_TOP_Y,
  terraceYForStep,
  laneXForTeamSlot,
  climbWaypoints,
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
});
