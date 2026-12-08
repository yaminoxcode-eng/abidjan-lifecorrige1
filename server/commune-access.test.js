'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { communeAtPosition, isAllowedPosition, nearestAllowedPosition } = require('./commune-access');

test('Plateau and Adjamé are the only default accessible communes', () => {
  assert.equal(communeAtPosition({ x: 0, z: -1200 }).name, 'Le Plateau');
  assert.equal(communeAtPosition({ x: -1200, z: -5000 }).name, 'Adjamé');
  assert.equal(isAllowedPosition({ x: 5000, z: 2000 }), false);
  assert.equal(isAllowedPosition({ x: 5000, z: 2000 }, true), true);
});

test('the nearest safe spawn is always inside an authorized commune', () => {
  for (const position of [{ x: 9000, z: 4000 }, { x: -10000, z: -12000 }, { x: 0, z: 0 }]) {
    const safe = nearestAllowedPosition(position);
    assert.equal(isAllowedPosition(safe), true);
  }
});
