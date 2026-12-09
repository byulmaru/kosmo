import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getMediaDropResidual, getMediaReorderShift, resolveMediaDropIndex } from './mediaReorder';

const step = 164;

describe('getMediaReorderShift', () => {
  it('shifts the items between the source and a later target one slot earlier', () => {
    assert.equal(getMediaReorderShift(1, 0, 2, step), -step);
    assert.equal(getMediaReorderShift(2, 0, 2, step), -step);
  });

  it('shifts the items between the source and an earlier target one slot later', () => {
    assert.equal(getMediaReorderShift(1, 3, 1, step), step);
    assert.equal(getMediaReorderShift(2, 3, 1, step), step);
  });

  it('keeps every item in place when the target is the source', () => {
    assert.equal(getMediaReorderShift(0, 1, 1, step), 0);
    assert.equal(getMediaReorderShift(1, 1, 1, step), 0);
    assert.equal(getMediaReorderShift(2, 1, 1, step), 0);
  });

  it('leaves the dragged item to the pointer instead of shifting it', () => {
    assert.equal(getMediaReorderShift(0, 0, 2, step), 0);
    assert.equal(getMediaReorderShift(3, 3, 1, step), 0);
  });

  it('leaves items outside the moved range untouched', () => {
    assert.equal(getMediaReorderShift(3, 0, 2, step), 0);
    assert.equal(getMediaReorderShift(0, 1, 2, step), 0);
    assert.equal(getMediaReorderShift(0, 2, 1, step), 0);
    assert.equal(getMediaReorderShift(3, 2, 1, step), 0);
  });
});

describe('resolveMediaDropIndex', () => {
  it('keeps the index when the movement is less than half a step', () => {
    assert.equal(resolveMediaDropIndex(1, 3, 0, step), 1);
    assert.equal(resolveMediaDropIndex(1, 3, step / 2 - 1, step), 1);
    assert.equal(resolveMediaDropIndex(1, 3, -(step / 2 - 1), step), 1);
  });

  it('moves one slot later when dragged past half a step to the right', () => {
    assert.equal(resolveMediaDropIndex(0, 3, step / 2 + 1, step), 1);
    assert.equal(resolveMediaDropIndex(0, 3, step, step), 1);
  });

  it('moves one slot earlier when dragged past half a step to the left', () => {
    assert.equal(resolveMediaDropIndex(2, 3, -(step / 2 + 1), step), 1);
    assert.equal(resolveMediaDropIndex(2, 3, -step, step), 1);
  });

  it('moves multiple slots by rounding the translation to the nearest step', () => {
    assert.equal(resolveMediaDropIndex(0, 4, 2 * step + 10, step), 2);
    assert.equal(resolveMediaDropIndex(3, 4, -2 * step - 10, step), 1);
  });

  it('clamps the drop index to the first slot when dragged past the start', () => {
    assert.equal(resolveMediaDropIndex(2, 4, -10 * step, step), 0);
    assert.equal(resolveMediaDropIndex(1, 4, -step, step), 0);
  });

  it('clamps the drop index to the last slot when dragged past the end', () => {
    assert.equal(resolveMediaDropIndex(1, 4, 10 * step, step), 3);
    assert.equal(resolveMediaDropIndex(2, 4, step * 1.4, step), 3);
  });

  it('keeps a single item in place', () => {
    assert.equal(resolveMediaDropIndex(0, 1, 10 * step, step), 0);
    assert.equal(resolveMediaDropIndex(0, 1, -10 * step, step), 0);
  });
});

describe('getMediaDropResidual', () => {
  it('keeps the pointer offset when the item stays in its slot', () => {
    assert.equal(getMediaDropResidual(1, 1, 30, step), 30);
    assert.equal(getMediaDropResidual(1, 1, -30, step), -30);
  });

  it('subtracts the slots moved from the pointer offset', () => {
    assert.equal(getMediaDropResidual(0, 2, 2 * step + 10, step), 10);
    assert.equal(getMediaDropResidual(3, 1, -2 * step - 10, step), -10);
  });

  it('is zero when the pointer ends exactly on the new slot', () => {
    assert.equal(getMediaDropResidual(0, 1, step, step), 0);
    assert.equal(getMediaDropResidual(2, 0, -2 * step, step), 0);
  });
});
