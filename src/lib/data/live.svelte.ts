import { liveQuery } from 'dexie';
/** Reactive Dexie query for Svelte 5. `deps` reads any $state the query depends on, so it re-subscribes when it changes. */
export function live<T>(query: () => Promise<T> | T, initial: T, deps?: () => unknown): { readonly value: T } {
  let value = $state.raw(initial);
  $effect(() => {
    deps?.();
    const sub = liveQuery(query).subscribe({ next: (v) => (value = v) });
    return () => sub.unsubscribe();
  });
  return { get value() { return value; } };
}
