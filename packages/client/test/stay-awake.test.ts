import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ScreenLock, StayAwake } from '../src/stayAwake.ts';

const TIMEOUT = 2000;

class FakeLock implements ScreenLock {
  #listeners: (() => void)[] = [];
  release = vi.fn(async () => this.takeBack());
  addEventListener(_type: 'release', listener: () => void): void {
    this.#listeners.push(listener);
  }
  takeBack(): void {
    for (const listener of this.#listeners) listener();
  }
}

function setup(requestLock?: () => Promise<ScreenLock>) {
  const page = { visible: true, playing: false };
  const start = vi.fn(async () => void (page.playing = true));
  const request = requestLock && vi.fn(requestLock);
  const awake = new StayAwake(
    { requestLock: request, video: { start, stop: () => (page.playing = false) }, isVisible: () => page.visible },
    TIMEOUT,
  );
  return { awake, page, start, request: request! };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

describe('StayAwake', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('holds a lock without needing the video, and lets go of it', async () => {
    const lock = new FakeLock();
    const { awake, page, start, request } = setup(async () => lock);
    awake.set(true);
    awake.set(true);
    await vi.advanceTimersByTimeAsync(TIMEOUT * 2);
    expect(request).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();

    awake.set(false);
    await settle();
    expect(lock.release).toHaveBeenCalledTimes(1);
    expect(page.playing).toBe(false);
  });

  it('plays the video at once where locks do not exist', () => {
    const { awake, page } = setup();
    awake.set(true);
    expect(page.playing).toBe(true);
    awake.set(false);
    expect(page.playing).toBe(false);
  });

  it('plays the video when a lock is refused', async () => {
    const { awake, page } = setup(() => Promise.reject(new Error('no')));
    awake.set(true);
    await settle();
    expect(page.playing).toBe(true);
  });

  it('plays the video when a request is never answered, without asking again', async () => {
    const { awake, page, request } = setup(() => new Promise(() => {}));
    awake.set(true);
    await vi.advanceTimersByTimeAsync(TIMEOUT - 1);
    expect(page.playing).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(page.playing).toBe(true);
    awake.refresh();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('replaces the video when a late lock arrives', async () => {
    let answer!: (lock: ScreenLock) => void;
    const { awake, page } = setup(() => new Promise((resolve) => (answer = resolve)));
    awake.set(true);
    await vi.advanceTimersByTimeAsync(TIMEOUT);
    expect(page.playing).toBe(true);
    answer(new FakeLock());
    await settle();
    expect(page.playing).toBe(false);
  });

  it('gives back a lock that arrives when it is no longer wanted', async () => {
    const lock = new FakeLock();
    const { awake, page } = setup(async () => lock);
    awake.set(true);
    awake.set(false);
    await vi.advanceTimersByTimeAsync(TIMEOUT);
    expect(lock.release).toHaveBeenCalledTimes(1);
    expect(page.playing).toBe(false);
  });

  it('falls back to the video when the lock is taken away during use', async () => {
    const lock = new FakeLock();
    const { awake, page } = setup(async () => lock);
    awake.set(true);
    await settle();
    lock.takeBack();
    expect(page.playing).toBe(true);
  });

  it('rests while the page is hidden and asks for a new lock afterwards', async () => {
    const lock = new FakeLock();
    const { awake, page, request } = setup(async () => lock);
    awake.set(true);
    await settle();
    page.visible = false;
    lock.takeBack();
    awake.refresh();
    expect(page.playing).toBe(false);

    page.visible = true;
    awake.refresh();
    await settle();
    expect(request).toHaveBeenCalledTimes(2);
    expect(page.playing).toBe(false);
  });

  it('tries the video again after the browser refused to play it', async () => {
    const { awake, page, start } = setup();
    start.mockRejectedValueOnce(new Error('press something first'));
    awake.set(true);
    await settle();
    expect(page.playing).toBe(false);
    awake.refresh();
    expect(page.playing).toBe(true);
  });
});
