import { useCallback, useEffect, useRef, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useReaderStore } from '@/store/readerStore';
import type { Renderer } from '@/types/view';
import { useSettingsStore } from '@/store/settingsStore';
import { useThemeStore } from '@/store/themeStore';
import { useDeviceControlStore } from '@/store/deviceStore';
import { saveSysSettings } from '@/helpers/settings';
import { setLayeredTurnTouchClaimed } from '@/app/reader/utils/iframeEventHandlers';
import {
  computeWarmth,
  isInRightEdge,
  shouldActivate,
  WARMTH_GESTURE_ACTIVATION_PX,
  WARMTH_GESTURE_EDGE_RATIO,
} from '@/app/reader/utils/warmthGesture';

const OVERLAY_HIDE_DELAY_MS = 600;

interface LatestState {
  enabled: boolean;
  scrolled: boolean;
  savedWarmth: number;
  renderer: Renderer | undefined;
  edgeInset: number;
}

/**
 * Right-edge swipe-to-adjust-warmth gesture (mobile touch).
 *
 * Mirrors `useBrightnessGesture` on the right edge and yields automatically
 * while Auto Scroll is active so `useAutoScrollSpeedGesture` owns that edge.
 */
export const useWarmthGesture = (
  bookKey: string,
  autoScrollActive: boolean,
  surfaceRef?: React.RefObject<HTMLElement | null>,
) => {
  const { appService, envConfig } = useEnv();
  const { settings } = useSettingsStore();
  const { getView, getViewSettings } = useReaderStore();
  const { setScreenWarmth } = useDeviceControlStore();
  const { safeAreaInsets, isIPhoneDuo } = useThemeStore();

  const viewSettings = getViewSettings(bookKey);
  const renderer = getView(bookKey)?.renderer;
  const warmthGestureEnabled =
    !!appService?.isMobileApp && (settings.swipeWarmthGesture ?? true) && !autoScrollActive;

  const [overlayVisible, setOverlayVisible] = useState(false);
  const [overlayLevel, setOverlayLevel] = useState(0);

  const latestRef = useRef<LatestState>({
    enabled: false,
    scrolled: false,
    savedWarmth: 0,
    renderer: undefined,
    edgeInset: 0,
  });
  latestRef.current = {
    enabled: warmthGestureEnabled,
    scrolled: !!viewSettings?.scrolled,
    savedWarmth: settings.screenWarmth ?? 0,
    renderer,
    edgeInset: isIPhoneDuo ? safeAreaInsets?.right || 0 : 0,
  };

  const armedRef = useRef(false);
  const activeRef = useRef(false);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const viewHeightRef = useRef(0);
  const startValueRef = useRef(0);
  const levelRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const pendingValueRef = useRef<number | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushWarmth = useCallback(() => {
    rafIdRef.current = null;
    if (pendingValueRef.current !== null) {
      setScreenWarmth(pendingValueRef.current);
      pendingValueRef.current = null;
    }
  }, [setScreenWarmth]);

  const scheduleWarmth = useCallback(
    (value: number) => {
      pendingValueRef.current = value;
      if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(flushWarmth);
      }
    },
    [flushWarmth],
  );

  const cancelRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    pendingValueRef.current = null;
  }, []);

  const resetGesture = useCallback(() => {
    armedRef.current = false;
    activeRef.current = false;
  }, []);

  const abortGesture = useCallback(() => {
    cancelRaf();
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    resetGesture();
    setOverlayVisible(false);
  }, [cancelRaf, resetGesture]);

  const registerWarmthListeners = useCallback(
    (doc: Document | HTMLElement) => {
      const opts = { capture: true, passive: false } as const;
      const getSelection = () => ('getSelection' in doc ? doc.getSelection() : null);

      const onTouchStart = (e: TouchEvent) => {
        abortGesture();
        if (!latestRef.current.enabled) return;
        if (e.touches.length !== 1) return;
        const selection = getSelection();
        if (selection && !selection.isCollapsed) return;
        const t = e.touches[0];
        if (!t) return;
        const viewWidth = window.innerWidth;
        viewHeightRef.current = window.innerHeight;
        startXRef.current = t.screenX;
        startYRef.current = t.screenY;
        armedRef.current = isInRightEdge(
          t.screenX,
          viewWidth,
          WARMTH_GESTURE_EDGE_RATIO,
          latestRef.current.edgeInset,
        );
        const live = useDeviceControlStore.getState().screenWarmth;
        startValueRef.current = live ?? latestRef.current.savedWarmth;
      };

      const onTouchMove = (e: TouchEvent) => {
        if (!armedRef.current) return;
        if (e.touches.length !== 1) {
          abortGesture();
          return;
        }
        const t = e.touches[0];
        if (!t) return;
        const dx = t.screenX - startXRef.current;
        const dy = t.screenY - startYRef.current;
        if (!activeRef.current) {
          const selection = getSelection();
          if ((selection && !selection.isCollapsed) || latestRef.current.renderer?.scrollLocked) {
            resetGesture();
            return;
          }
        }
        if (
          !activeRef.current &&
          Math.abs(dx) >= WARMTH_GESTURE_ACTIVATION_PX &&
          Math.abs(dx) > Math.abs(dy)
        ) {
          resetGesture();
          return;
        }
        if (latestRef.current.scrolled) {
          if (!e.cancelable) {
            abortGesture();
            return;
          }
          e.preventDefault();
        }
        if (!activeRef.current && shouldActivate(dx, dy)) {
          activeRef.current = true;
        }
        if (!activeRef.current) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const value = computeWarmth(startValueRef.current, dy, viewHeightRef.current);
        levelRef.current = value;
        scheduleWarmth(value);
        setOverlayVisible(true);
        setOverlayLevel(value);
      };

      const onTouchEnd = (e: TouchEvent) => {
        if (e.touches.length > 0) {
          abortGesture();
          return;
        }
        if (!activeRef.current) {
          resetGesture();
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        setLayeredTurnTouchClaimed(bookKey, false);
        cancelRaf();
        const rounded = Math.round(levelRef.current);
        setScreenWarmth(rounded);
        saveSysSettings(envConfig, 'screenWarmth', rounded);
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        hideTimerRef.current = setTimeout(() => {
          hideTimerRef.current = null;
          setOverlayVisible(false);
        }, OVERLAY_HIDE_DELAY_MS);
        resetGesture();
      };

      const listeners = [
        ['touchstart', onTouchStart],
        ['touchmove', onTouchMove],
        ['touchend', onTouchEnd],
        ['touchcancel', onTouchEnd],
      ] as const;
      for (const [type, listener] of listeners) {
        doc.addEventListener(type, listener as EventListener, opts);
      }
      return () => {
        for (const [type, listener] of listeners) {
          doc.removeEventListener(type, listener as EventListener, opts);
        }
      };
    },
    [abortGesture, resetGesture, scheduleWarmth, cancelRaf, setScreenWarmth, envConfig, bookKey],
  );

  useEffect(() => {
    const surface = surfaceRef?.current;
    return surface ? registerWarmthListeners(surface) : undefined;
  }, [surfaceRef, registerWarmthListeners]);

  useEffect(() => {
    return () => {
      cancelRaf();
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [cancelRaf]);

  return { registerWarmthListeners, overlayVisible, overlayLevel };
};
