import clsx from 'clsx';
import React from 'react';
import { PiFlame } from 'react-icons/pi';

interface WarmthOverlayProps {
  visible: boolean;
  /** Warmth value, 0-100. */
  level: number;
}

const isEink = () =>
  typeof document !== 'undefined' && document.documentElement.getAttribute('data-eink') === 'true';

/**
 * Transient warmth indicator shown at the right edge while the swipe gesture
 * adjusts screen color temperature. Mirrors `BrightnessOverlay` on the right edge.
 */
const WarmthOverlay: React.FC<WarmthOverlayProps> = ({ visible, level }) => {
  const eink = isEink();
  const clamped = Math.max(0, Math.min(100, level));
  let fillPercent = clamped;
  let valuePercent = Math.round(clamped);
  if (eink) {
    fillPercent = Math.round(fillPercent / 10) * 10;
    valuePercent = Math.round(valuePercent / 10) * 10;
  }

  return (
    <div
      aria-hidden
      dir='ltr'
      className={clsx(
        'pointer-events-none absolute right-0 top-1/2 z-[15] -translate-y-1/2',
        'not-eink:transition-opacity not-eink:duration-200 motion-reduce:transition-none',
        visible ? 'opacity-100' : 'opacity-0',
      )}
      style={{ marginInlineEnd: 'calc(env(safe-area-inset-right) + 12px)' }}
    >
      <div
        className={clsx(
          'eink-bordered flex flex-col items-center gap-2 rounded-full px-2 py-3',
          'bg-base-100/90 not-eink:shadow-md',
        )}
      >
        <span className='text-base-content text-xs tabular-nums'>{valuePercent}</span>
        <div className='bg-base-content/20 relative h-40 w-1.5 overflow-hidden rounded-full'>
          <div
            className='bg-amber-500 eink:bg-base-content absolute bottom-0 left-0 w-full rounded-full'
            style={{ height: `${fillPercent}%` }}
          />
        </div>
        <PiFlame className='text-amber-500 eink:text-base-content h-4 w-4' />
      </div>
    </div>
  );
};

export default WarmthOverlay;
