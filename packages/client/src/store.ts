/** Minimal observable value, shaped for React's `useSyncExternalStore`. */
export class Store<T extends object> {
  #value: T;
  readonly #listeners = new Set<() => void>();

  constructor(initial: T) {
    this.#value = initial;
  }

  get = (): T => this.#value;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Merges changes and notifies only if something is actually different. */
  set(changes: Partial<T>): void {
    const keys = Object.keys(changes) as (keyof T)[];
    if (keys.every((key) => Object.is(this.#value[key], changes[key]))) return;
    this.#value = { ...this.#value, ...changes };
    for (const listener of this.#listeners) listener();
  }
}
