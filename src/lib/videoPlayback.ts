/**
 * One shared "currently playing" video for the whole page.
 *
 * Every player registers a stop callback under a stable id. Starting a video
 * claims playback, which stops whichever player held it before, so a visitor
 * can never end up with two videos running at once. Players that scroll out of
 * view release playback themselves.
 */

type StopPlayback = () => void;

const players = new Map<string, StopPlayback>();
let activePlayerId: string | null = null;

/** Register a player's stop callback. Returns the cleanup for unmount. */
export function registerVideoPlayer(id: string, stop: StopPlayback): () => void {
  players.set(id, stop);
  return () => {
    if (players.get(id) === stop) players.delete(id);
    if (activePlayerId === id) activePlayerId = null;
  };
}

/** Take playback for this player, stopping whichever one held it before. */
export function claimVideoPlayback(id: string): void {
  if (activePlayerId === id) return;
  const previous = activePlayerId;
  activePlayerId = id;
  if (previous) players.get(previous)?.();
}

/** Give playback up (the player stopped on its own). */
export function releaseVideoPlayback(id: string): void {
  if (activePlayerId === id) activePlayerId = null;
}

export function getActiveVideoId(): string | null {
  return activePlayerId;
}
