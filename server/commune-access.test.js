'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  communeAtPosition,
  isAllowedPosition,
  nearestAllowedPosition,
  setCommuneBoundariesFromElements,
  clearCommuneBoundaries,
  getBoundaryStatus
} = require('./commune-access');

function geoNode(id, x, z) {
  const origin = { lat: 5.315, lon: -4.015 };
  return {
    type: 'node',
    id,
    lat: origin.lat - z / 110900,
    lon: origin.lon + x / (110900 * Math.cos(origin.lat * Math.PI / 180))
  };
}
function boundaryFixture() {
  const elements = [];
  const addSquare = (relationId, wayId, startNode, x1, z1, x2, z2) => {
    const coords = [[x1,z1],[x2,z1],[x2,z2],[x1,z2]];
    const ids = coords.map((point,i)=>startNode+i);
    coords.forEach((point,i)=>elements.push(geoNode(ids[i],point[0],point[1])));
    elements.push({type:'way',id:wayId,nodes:[...ids,ids[0]]});
    elements.push({type:'relation',id:relationId,members:[{type:'way',ref:wayId,role:'outer'}]});
  };
  addSquare(3308306, 1001, 1, -1000, -1000, 1000, 1000);
  addSquare(3377835, 1002, 11, -3000, -3000, -1500, -1500);
  return elements;
}

test('Plateau and Adjamé are the only default accessible communes', () => {
  clearCommuneBoundaries();
  assert.equal(communeAtPosition({ x: 0, z: -1200 }).name, 'Le Plateau');
  assert.equal(communeAtPosition({ x: -1200, z: -5000 }).name, 'Adjamé');
  assert.equal(isAllowedPosition({ x: 5000, z: 2000 }), false);
  assert.equal(isAllowedPosition({ x: 5000, z: 2000 }, true), true);
});

test('OSM administrative polygons replace overlapping rectangle estimates', () => {
  clearCommuneBoundaries();
  assert.equal(setCommuneBoundariesFromElements(boundaryFixture()), true);
  assert.deepEqual(getBoundaryStatus(), {
    source: 'openstreetmap',
    loaded: true,
    communes: ['Le Plateau', 'Adjamé']
  });
  assert.equal(communeAtPosition({x:0,z:0}).name, 'Le Plateau');
  assert.equal(communeAtPosition({x:-2200,z:-2200}).name, 'Adjamé');
  // Ce point est dans l'ancien rectangle du Plateau, mais hors du polygone réel de test.
  assert.equal(isAllowedPosition({x:1400,z:0}), false);
  clearCommuneBoundaries();
});

test('the nearest safe spawn is always inside an authorized commune polygon', () => {
  clearCommuneBoundaries();
  assert.equal(setCommuneBoundariesFromElements(boundaryFixture()), true);
  for (const position of [{x:9000,z:4000},{x:-10000,z:-12000},{x:0,z:0}]) {
    const safe = nearestAllowedPosition(position);
    assert.equal(isAllowedPosition(safe), true);
  }
  clearCommuneBoundaries();
});

test('the Overpass loader accepts a verified boundary response', async () => {
  clearCommuneBoundaries();
  const elements = boundaryFixture();
  const loaded = await require('./commune-access').loadCommuneBoundaries({
    endpoints: ['https://mock-overpass.invalid/api/interpreter'],
    fetchImpl: async () => ({ok:true,json:async()=>({elements})}),
    silent: true
  });
  assert.equal(loaded, true);
  assert.equal(getBoundaryStatus().loaded, true);
  clearCommuneBoundaries();
});
