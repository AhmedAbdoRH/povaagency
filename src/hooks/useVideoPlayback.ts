import { useCallback, useEffect, useRef, useState } from 'react';
import {
  claimVideoPlayback,
  registerVideoPlayer,
  releaseVideoPlayback,
} from '../lib/videoPlayback';

interface UseVideoPlaybackOptions {
  /** Stable id for this player; must be unique on the page. */
  id: string;
  /** Stop the video as soon as it leaves the viewport. Defaults to true. */
  pauseWhenOutOfView?: boolean;
}

/**
 * Local playing state for one video, tied to the page-wide single-player rule.
 *
 * - `play()` claims playback, which stops any other playing video.
 * - The returned `containerRef` must wrap the video: once it leaves the
 *   viewport the video stops (pause, not just mute).
 */
export function useVideoPlayback<T extends HTMLElement = HTMLDivElement>({
  id,
  pauseWhenOutOfView = true,
}: UseVideoPlaybackOptions) {
  const [isPlaying, setIsPlaying] = useState(false);
  const containerRef = useRef<T>(null);

  const stop = useCallback(() => {
    setIsPlaying(false);
    releaseVideoPlayback(id);
  }, [id]);

  const play = useCallback(() => {
    claimVideoPlayback(id);
    setIsPlaying(true);
  }, [id]);

  // Another player claiming playback stops this one.
  useEffect(() => registerVideoPlayer(id, stop), [id, stop]);

  useEffect(() => {
    if (!isPlaying || !pauseWhenOutOfView) return;
    const element = containerRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            setIsPlaying(false);
            releaseVideoPlayback(id);
          }
        }
      },
      { threshold: 0 }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [id, isPlaying, pauseWhenOutOfView]);

  return { isPlaying, play, stop, containerRef };
}

/** Tracks the visitor's reduced-motion preference so autoplay can honour it. */
export function usePrefersReducedMotion(): boolean {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return prefersReducedMotion;
}
