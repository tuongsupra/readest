'use client';

import React, { useEffect } from 'react';
import { useSettingsStore } from '@/store/settingsStore';
import { useDeviceControlStore } from '@/store/deviceStore';
import { warmthToMultiplyColor } from '@/app/reader/utils/warmthGesture';

/**
 * Full-viewport warm color-temperature overlay for the reader.
 *
 * Uses `mix-blend-mode: multiply` so pure black OLED pixels stay off in dark
 * mode and black ink stays crisp in light mode. Renders nothing at warmth 0.
 */
const WarmthFilterOverlay: React.FC = () => {
  const savedWarmth = useSettingsStore((s) => s.settings.screenWarmth ?? 0);
  const liveWarmth = useDeviceControlStore((s) => s.screenWarmth);
  const setScreenWarmth = useDeviceControlStore((s) => s.setScreenWarmth);

  useEffect(() => {
    return () => setScreenWarmth(null);
  }, [setScreenWarmth]);

  const color = warmthToMultiplyColor(liveWarmth ?? savedWarmth);

  if (!color) return null;

  return (
    <div
      aria-hidden
      data-testid='warmth-filter-overlay'
      className='pointer-events-none fixed inset-0 z-[98]'
      style={{
        backgroundColor: color,
        mixBlendMode: 'multiply',
      }}
    />
  );
};

export default WarmthFilterOverlay;
