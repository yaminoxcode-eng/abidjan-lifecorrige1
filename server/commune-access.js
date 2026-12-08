'use strict';

const COMMUNE_ACCESS_ZONES = Object.freeze([
  { name: 'Le Plateau', x1: -1700, x2: 1700, z1: -2600, z2: 100 },
  { name: 'Adjamé', x1: -3600, x2: 700, z1: -7600, z2: -2600 }
]);
const ALLOWED_COMMUNES = Object.freeze(['Le Plateau', 'Adjamé']);

function communeAtPosition(position = {}) {
  const x = Number(position.x), z = Number(position.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return COMMUNE_ACCESS_ZONES.find(zone =>
    x >= zone.x1 && x <= zone.x2 && z >= zone.z1 && z <= zone.z2
  ) || null;
}

function isAllowedPosition(position, creatorBypass = false) {
  if (creatorBypass) return true;
  return !!communeAtPosition(position);
}

function nearestAllowedPosition(position = {}, inset = 80) {
  const x = Number.isFinite(Number(position.x)) ? Number(position.x) : 0;
  const z = Number.isFinite(Number(position.z)) ? Number(position.z) : 0;
  let best = null;
  for (const zone of COMMUNE_ACCESS_ZONES) {
    const px = Math.max(zone.x1 + inset, Math.min(zone.x2 - inset, x));
    const pz = Math.max(zone.z1 + inset, Math.min(zone.z2 - inset, z));
    const distance = Math.hypot(px - x, pz - z);
    if (!best || distance < best.distance) best = { x: px, z: pz, distance, commune: zone.name };
  }
  return { x: best.x, z: best.z, yaw: Number.isFinite(Number(position.yaw)) ? Number(position.yaw) : 0 };
}

module.exports = { COMMUNE_ACCESS_ZONES, ALLOWED_COMMUNES, communeAtPosition, isAllowedPosition, nearestAllowedPosition };
