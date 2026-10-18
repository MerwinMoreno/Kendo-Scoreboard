import { describe, expect, it } from 'vitest';
import { moveInOrder } from './queue-order.js';

describe('moveInOrder', () => {
  it('moves up and down', () => {
    expect(moveInOrder([1, 2, 3], 3, -1)).toEqual([1, 3, 2]);
    expect(moveInOrder([1, 2, 3], 1, 1)).toEqual([2, 1, 3]);
  });

  it('clamps at the ends and moves to the top', () => {
    expect(moveInOrder([1, 2, 3], 1, -1)).toEqual([1, 2, 3]);
    expect(moveInOrder([1, 2, 3], 3, 5)).toEqual([1, 2, 3]);
    expect(moveInOrder([1, 2, 3], 3, -Infinity)).toEqual([3, 1, 2]);
  });

  it('leaves the list unchanged for unknown ids and never mutates the input', () => {
    const ids = [1, 2, 3];
    expect(moveInOrder(ids, 9, 1)).toEqual([1, 2, 3]);
    moveInOrder(ids, 1, 1);
    expect(ids).toEqual([1, 2, 3]);
  });
});
