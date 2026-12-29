import { useCallback, useEffect, useRef, useState } from 'react';

interface UseBlowingInteractionOptions {
  onStart: () => void;
  onStop: () => void;
}

/**
 * Reliable hold-to-blow controller supporting mouse, touch (with pointer capture),
 * and Spacebar keyboard holds. Guarantees zero stuck states on pointercancel,
 * window blur, visibilitychange, or unmount.
 */
export function useBlowingInteraction({
  onStart,
  onStop,
}: UseBlowingInteractionOptions) {
  const [isBlowing, setIsBlowing] = useState(false);
  const sourcesRef = useRef<Set<string>>(new Set());
  const onStartRef = useRef(onStart);
  const onStopRef = useRef(onStop);

  useEffect(() => {
    onStartRef.current = onStart;
    onStopRef.current = onStop;
  }, [onStart, onStop]);

  const syncState = useCallback(() => {
    const active = sourcesRef.current.size > 0;
    setIsBlowing((prev) => {
      if (prev === active) return prev;
      if (active) {
        onStartRef.current();
      } else {
        onStopRef.current();
      }
      return active;
    });
  }, []);

  const activateSource = useCallback(
    (source: string) => {
      sourcesRef.current.add(source);
      syncState();
    },
    [syncState]
  );

  const releaseSource = useCallback(
    (source: string) => {
      if (sourcesRef.current.delete(source)) {
        syncState();
      }
    },
    [syncState]
  );

  const releaseAll = useCallback(() => {
    if (sourcesRef.current.size > 0) {
      sourcesRef.current.clear();
      syncState();
    }
  }, [syncState]);

  useEffect(() => {
    const isInteractiveField = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target.isContentEditable
      );
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat && !isInteractiveField(e.target)) {
        e.preventDefault();
        activateSource('spacebar');
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        releaseSource('spacebar');
      }
    };

    const handleWindowBlur = () => releaseAll();
    const handleVisibilityChange = () => {
      if (document.hidden) releaseAll();
    };
    const handleGlobalPointerEnd = () => {
      // Safety net if pointer capture fails on older touch webviews
      if (sourcesRef.current.has('pointer')) {
        releaseSource('pointer');
      }
    };

    window.addEventListener('keydown', handleKeyDown, { passive: false });
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pointerup', handleGlobalPointerEnd);
    window.addEventListener('pointercancel', handleGlobalPointerEnd);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pointerup', handleGlobalPointerEnd);
      window.removeEventListener('pointercancel', handleGlobalPointerEnd);
      sourcesRef.current.clear();
      onStopRef.current();
    };
  }, [activateSource, releaseSource, releaseAll]);

  const blowButtonHandlers = {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Fallback handled by window pointerup listener
      }
      activateSource('pointer');
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      releaseSource('pointer');
    },
    onPointerCancel: () => releaseSource('pointer'),
    onLostPointerCapture: () => releaseSource('pointer'),
    onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => e.preventDefault(),
  };

  return {
    isBlowing,
    blowButtonHandlers,
    activateSource,
    releaseSource,
    releaseAll,
  };
}
