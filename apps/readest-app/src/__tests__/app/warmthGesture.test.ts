// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  WARMTH_GESTURE_ACTIVATION_PX,
  WARMTH_GESTURE_EDGE_RATIO,
  isInRightEdge,
  shouldActivate,
  computeWarmth,
  warmthToMultiplyColor,
} from '@/app/reader/utils/warmthGesture';

describe('warmthGesture pure helpers', () => {
  describe('isInRightEdge', () => {
    it('is true on and above the right 10% boundary, false below', () => {
      const w = 1000;
      expect(isInRightEdge(w, w)).toBe(true);
      expect(isInRightEdge(w * (1 - WARMTH_GESTURE_EDGE_RATIO), w)).toBe(true); // 900
      expect(isInRightEdge(899, w)).toBe(false);
    });

    it('shifts inward by edgeInset', () => {
      expect(isInRightEdge(870, 1000, 0.1, 30)).toBe(true);
      expect(isInRightEdge(869, 1000, 0.1, 30)).toBe(false);
    });

    it('is false for a non-positive view width', () => {
      expect(isInRightEdge(0, 0)).toBe(false);
      expect(isInRightEdge(5, -10)).toBe(false);
    });
  });

  describe('shouldActivate', () => {
    it('activates only when vertical-dominant past the threshold', () => {
      const t = WARMTH_GESTURE_ACTIVATION_PX;
      expect(shouldActivate(0, t)).toBe(true);
      expect(shouldActivate(0, t - 1)).toBe(false);
      expect(shouldActivate(0, -t)).toBe(true);
      expect(shouldActivate(10, 20)).toBe(true);
      expect(shouldActivate(30, 20)).toBe(false);
      expect(shouldActivate(20, 20)).toBe(false);
    });
  });

  describe('computeWarmth', () => {
    it('swiping up (negative deltaY) increases warmth and down decreases it', () => {
      expect(computeWarmth(50, -100, 1000)).toBeCloseTo(60, 10);
      expect(computeWarmth(50, 100, 1000)).toBeCloseTo(40, 10);
    });

    it('full view-height drag spans 0 to 100 and clamps out-of-range inputs', () => {
      expect(computeWarmth(0, -1000, 1000)).toBe(100);
      expect(computeWarmth(100, 1000, 1000)).toBe(0);
      expect(computeWarmth(-10, 0, 1000)).toBe(0);
      expect(computeWarmth(150, 0, 1000)).toBe(100);
      expect(computeWarmth(40, -50, 0)).toBe(40);
    });
  });

  describe('warmthToMultiplyColor', () => {
    it('returns null at 0 and warm amber RGB at positive values', () => {
      expect(warmthToMultiplyColor(0)).toBeNull();
      expect(warmthToMultiplyColor(-5)).toBeNull();
      expect(warmthToMultiplyColor(50)).toBe('rgb(255, 223, 185)');
      expect(warmthToMultiplyColor(100)).toBe('rgb(255, 190, 115)');
      expect(warmthToMultiplyColor(150)).toBe('rgb(255, 190, 115)');
    });
  });
});
