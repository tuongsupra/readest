// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import React, { useEffect } from 'react';

const h = vi.hoisted(() => ({
  isMobileApp: true,
  swipeWarmthGesture: true,
  screenWarmth: 20,
  liveWarmth: null as number | null,
  setScreenWarmth: vi.fn((val: number | null) => {
    h.liveWarmth = val;
  }),
  saveSysSettings: vi.fn(),
  scrolled: false,
  renderer: { scrollLocked: false },
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({
    envConfig: {},
    appService: { isMobileApp: h.isMobileApp },
  }),
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({
    settings: {
      swipeWarmthGesture: h.swipeWarmthGesture,
      screenWarmth: h.screenWarmth,
    },
  }),
}));

vi.mock('@/store/readerStore', () => ({
  useReaderStore: () => ({
    getView: () => ({ renderer: h.renderer }),
    getViewSettings: () => ({ scrolled: h.scrolled }),
  }),
}));

vi.mock('@/store/themeStore', () => ({
  useThemeStore: () => ({ safeAreaInsets: { right: 0 }, isIPhoneDuo: false }),
}));

vi.mock('@/store/deviceStore', () => {
  const useDeviceControlStore = Object.assign(
    () => ({ setScreenWarmth: h.setScreenWarmth }),
    { getState: () => ({ screenWarmth: h.liveWarmth }) },
  );
  return { useDeviceControlStore };
});

vi.mock('@/helpers/settings', () => ({
  saveSysSettings: (...args: unknown[]) => h.saveSysSettings(...args),
}));

vi.mock('@/app/reader/utils/iframeEventHandlers', () => ({
  setLayeredTurnTouchClaimed: vi.fn(),
}));

import { useWarmthGesture } from '@/app/reader/hooks/useWarmthGesture';

const makeTouchEvent = (type: string, x: number, y: number, count = 1): TouchEvent => {
  const touches = Array.from({ length: count }, (_, i) => ({
    identifier: i,
    screenX: x,
    screenY: y,
    clientX: x,
    clientY: y,
  }));
  const ev = new Event(type, { bubbles: true, cancelable: true }) as unknown as TouchEvent;
  Object.defineProperty(ev, 'touches', { value: type === 'touchend' ? [] : touches });
  return ev;
};

const Harness: React.FC<{ autoScrollActive?: boolean; target: HTMLElement }> = ({
  autoScrollActive = false,
  target,
}) => {
  const { registerWarmthListeners, overlayVisible, overlayLevel } = useWarmthGesture(
    'book-1',
    autoScrollActive,
  );
  useEffect(() => registerWarmthListeners(target), [registerWarmthListeners, target]);
  return (
    <div data-testid='state' data-visible={String(overlayVisible)} data-level={overlayLevel} />
  );
};

describe('useWarmthGesture', () => {
  let target: HTMLDivElement;

  beforeEach(() => {
    h.isMobileApp = true;
    h.swipeWarmthGesture = true;
    h.screenWarmth = 20;
    h.liveWarmth = null;
    h.scrolled = false;
    h.renderer.scrollLocked = false;
    h.setScreenWarmth.mockClear();
    h.saveSysSettings.mockClear();
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 1000, configurable: true });
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    target = document.createElement('div');
    document.body.appendChild(target);
  });

  afterEach(() => {
    cleanup();
    target.remove();
    vi.restoreAllMocks();
  });

  it('adjusts warmth on right-edge vertical swipe and persists on touchend', () => {
    render(<Harness target={target} />);
    act(() => {
      target.dispatchEvent(makeTouchEvent('touchstart', 950, 500));
      target.dispatchEvent(makeTouchEvent('touchmove', 950, 300)); // -200px => +20 warmth
      target.dispatchEvent(makeTouchEvent('touchend', 950, 300));
    });
    expect(h.setScreenWarmth).toHaveBeenCalledWith(40);
    expect(h.saveSysSettings).toHaveBeenCalledWith({}, 'screenWarmth', 40);
  });

  it('ignores swipes on the left edge', () => {
    render(<Harness target={target} />);
    act(() => {
      target.dispatchEvent(makeTouchEvent('touchstart', 50, 500));
      target.dispatchEvent(makeTouchEvent('touchmove', 50, 300));
      target.dispatchEvent(makeTouchEvent('touchend', 50, 300));
    });
    expect(h.setScreenWarmth).not.toHaveBeenCalled();
    expect(h.saveSysSettings).not.toHaveBeenCalled();
  });

  it('yields the right edge when autoScroll is active', () => {
    render(<Harness autoScrollActive={true} target={target} />);
    act(() => {
      target.dispatchEvent(makeTouchEvent('touchstart', 950, 500));
      target.dispatchEvent(makeTouchEvent('touchmove', 950, 300));
      target.dispatchEvent(makeTouchEvent('touchend', 950, 300));
    });
    expect(h.setScreenWarmth).not.toHaveBeenCalled();
    expect(h.saveSysSettings).not.toHaveBeenCalled();
  });
});
