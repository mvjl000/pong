/** The parts of a `WakeLockSentinel` that matter here. */
export interface ScreenLock {
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

/** What the browser offers for keeping the screen on; keeps the logic testable without one. */
export interface AwakeMethods {
  /** Missing on pages without HTTPS and in older browsers. */
  requestLock?: (() => Promise<ScreenLock>) | undefined;
  /** Second choice: browsers usually keep the screen on while a video plays. */
  video?: { start(): Promise<void>; stop(): void } | undefined;
  isVisible(): boolean;
}

/**
 * Keeps the screen on while it is wanted. Prefers a wake lock, and plays a silent video if the
 * lock is missing, refused, taken back, or not answered in time.
 */
export class StayAwake {
  readonly #methods: AwakeMethods;
  readonly #lockTimeoutMs: number;
  #wanted = false;
  #lock: ScreenLock | null = null;
  #isRequesting = false;
  #isVideoOn = false;
  #timeout: ReturnType<typeof setTimeout> | undefined;

  constructor(methods: AwakeMethods, lockTimeoutMs: number) {
    this.#methods = methods;
    this.#lockTimeoutMs = lockTimeoutMs;
  }

  set(wanted: boolean): void {
    if (wanted === this.#wanted) return;
    this.#wanted = wanted;
    if (wanted) {
      this.refresh();
      return;
    }
    this.#stopVideo();
    const lock = this.#lock;
    this.#lock = null;
    void lock?.release().catch(() => {});
  }

  /** Tries again for whatever is missing. Call when the page reappears or the user does something. */
  refresh(): void {
    if (!this.#wanted) return;
    if (!this.#methods.isVisible()) {
      // The browser gives up the lock by itself.
      this.#stopVideo();
      return;
    }
    if (this.#lock) return;
    if (!this.#methods.requestLock) {
      this.#startVideo();
      return;
    }
    if (!this.#isRequesting) void this.#request(this.#methods.requestLock);
    if (!this.#isVideoOn) this.#timeout ??= setTimeout(() => this.#startVideo(), this.#lockTimeoutMs);
  }

  async #request(requestLock: () => Promise<ScreenLock>): Promise<void> {
    this.#isRequesting = true;
    let lock: ScreenLock;
    try {
      lock = await requestLock();
    } catch {
      this.#isRequesting = false;
      this.#startVideo();
      return;
    }
    this.#isRequesting = false;
    if (!this.#wanted) {
      void lock.release().catch(() => {});
      return;
    }
    this.#lock = lock;
    this.#stopVideo();
    lock.addEventListener('release', () => {
      if (this.#lock !== lock) return;
      this.#lock = null;
      // Taken back while in use, for example to save power. Asking again at once could go on forever.
      this.#startVideo();
    });
  }

  #startVideo(): void {
    clearTimeout(this.#timeout);
    this.#timeout = undefined;
    const { video, isVisible } = this.#methods;
    if (!video || this.#isVideoOn || this.#lock || !this.#wanted || !isVisible()) return;
    this.#isVideoOn = true;
    // Some browsers refuse to play until someone presses something, which leads to `refresh`.
    video.start().catch(() => (this.#isVideoOn = false));
  }

  #stopVideo(): void {
    clearTimeout(this.#timeout);
    this.#timeout = undefined;
    if (!this.#isVideoOn) return;
    this.#isVideoOn = false;
    this.#methods.video!.stop();
  }
}

/**
 * Connects `StayAwake` to this page, for as long as the page lives.
 * @param videoUrl a silent video to fall back to. It plays behind the page, whose content has to
 *   cover it: browsers ignore videos that are tiny or off screen.
 */
export function createStayAwake(lockTimeoutMs: number, videoUrl?: string): StayAwake {
  const awake = new StayAwake(
    {
      requestLock: navigator.wakeLock && (() => navigator.wakeLock.request('screen')),
      video: videoUrl === undefined ? undefined : backgroundVideo(videoUrl),
      isVisible: () => document.visibilityState === 'visible',
    },
    lockTimeoutMs,
  );
  const refresh = () => awake.refresh();
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pointerup', refresh);
  window.addEventListener('keydown', refresh);
  return awake;
}

function backgroundVideo(url: string): AwakeMethods['video'] {
  let video: HTMLVideoElement | null = null;
  return {
    start() {
      if (!video) {
        video = document.createElement('video');
        video.src = url;
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.setAttribute('aria-hidden', 'true');
        video.style.cssText =
          'position:fixed;inset:0;width:100%;height:100%;object-fit:cover;z-index:-1;pointer-events:none';
        document.body.append(video);
      }
      return video.play();
    },
    stop() {
      video?.pause();
      video?.remove();
      video = null;
    },
  };
}
