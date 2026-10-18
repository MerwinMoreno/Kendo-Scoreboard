/** Return a copy of `ids` with `id` moved by `delta` places, clamped to the ends. */
export function moveInOrder(ids: readonly number[], id: number, delta: number): number[] {
  const from = ids.indexOf(id);
  if (from === -1) return [...ids];
  const to = Math.min(ids.length - 1, Math.max(0, from + delta));
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}
