'use strict';

const COMMUNE_ACCESS_ZONES = Object.freeze([
  { name: 'Le Plateau', x1: -1700, x2: 1700, z1: -2600, z2: 100 },
  { name: 'Adjamé', x1: -3600, x2: 700, z1: -7600, z2: -2600 }
]);
const ALLOWED_COMMUNES = Object.freeze(['Le Plateau', 'Adjamé']);
const COMMUNE_RELATIONS = Object.freeze({ 'Le Plateau': 3308306, 'Adjamé': 3377835 });
const ORIGIN = Object.freeze({ lat: 5.315, lon: -4.015 });
const boundaries = new Map();
let boundarySource = 'fallback';

function toWorld(lat, lon) {
  return {
    x: (Number(lon) - ORIGIN.lon) * 110900 * Math.cos(ORIGIN.lat * Math.PI / 180),
    z: -(Number(lat) - ORIGIN.lat) * 110900
  };
}
function pointOnSegment(p, a, b, tolerance = 2) {
  const dx = b.x - a.x, dz = b.z - a.z, den = dx * dx + dz * dz;
  const t = den ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / den)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz)) <= tolerance;
}
function pointInRing(x, z, ring) {
  if (!Array.isArray(ring) || ring.length < 4) return false;
  const p = { x, z };
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i];
    if (pointOnSegment(p, a, b, 2)) return true;
    if (((a.z > z) !== (b.z > z)) && (x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x)) inside = !inside;
  }
  return inside;
}
function pointInBoundary(x, z, polygon) {
  if (!polygon || !polygon.outer || !polygon.outer.some(ring => pointInRing(x, z, ring))) return false;
  return !(polygon.inner || []).some(ring => pointInRing(x, z, ring));
}
function stitchRings(relation, ways, nodes, role) {
  const remaining = [];
  for (const member of relation.members || []) {
    if (member.type !== 'way' || member.role !== role) continue;
    const way = ways.get(member.ref);
    if (!way || !Array.isArray(way.nodes) || way.nodes.length < 2) continue;
    const ids = way.nodes.filter(id => nodes.has(id));
    const points = ids.map(id => nodes.get(id));
    if (points.length >= 2) remaining.push({ ids, points });
  }
  const rings = [];
  while (remaining.length) {
    const first = remaining.shift(), ids = first.ids.slice(), points = first.points.slice();
    let guard = 0;
    while (ids[0] !== ids[ids.length - 1] && guard++ < 1000) {
      const end = ids[ids.length - 1];
      const index = remaining.findIndex(segment => segment.ids[0] === end || segment.ids[segment.ids.length - 1] === end);
      if (index < 0) break;
      const next = remaining.splice(index, 1)[0];
      if (next.ids[0] === end) {
        ids.push(...next.ids.slice(1)); points.push(...next.points.slice(1));
      } else {
        const reversedIds = next.ids.slice().reverse(), reversedPoints = next.points.slice().reverse();
        ids.push(...reversedIds.slice(1)); points.push(...reversedPoints.slice(1));
      }
    }
    if (ids.length >= 4 && ids[0] === ids[ids.length - 1]) rings.push(points);
  }
  return rings;
}
function setCommuneBoundariesFromElements(elements) {
  if (!Array.isArray(elements)) return false;
  const ways = new Map(elements.filter(item => item && item.type === 'way').map(item => [item.id, item]));
  const nodes = new Map(elements
    .filter(item => item && item.type === 'node' && Number.isFinite(item.lat) && Number.isFinite(item.lon))
    .map(item => [item.id, toWorld(item.lat, item.lon)]));
  const next = new Map();
  for (const [name, id] of Object.entries(COMMUNE_RELATIONS)) {
    const relation = elements.find(item => item && item.type === 'relation' && Number(item.id) === id);
    if (!relation) continue;
    const polygon = {
      relationId: id,
      outer: stitchRings(relation, ways, nodes, 'outer'),
      inner: stitchRings(relation, ways, nodes, 'inner')
    };
    if (polygon.outer.length) next.set(name, polygon);
  }
  if (next.size !== ALLOWED_COMMUNES.length) return false;
  boundaries.clear();
  for (const [name, polygon] of next) boundaries.set(name, polygon);
  boundarySource = 'openstreetmap';
  return true;
}
function clearCommuneBoundaries() {
  boundaries.clear();
  boundarySource = 'fallback';
}
function fallbackCommuneAt(position) {
  const x = Number(position.x), z = Number(position.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return COMMUNE_ACCESS_ZONES.find(zone =>
    x >= zone.x1 && x <= zone.x2 && z >= zone.z1 && z <= zone.z2
  ) || null;
}
function communeAtPosition(position = {}) {
  const x = Number(position.x), z = Number(position.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (boundaries.size === ALLOWED_COMMUNES.length) {
    for (const name of ALLOWED_COMMUNES) {
      const polygon = boundaries.get(name);
      if (pointInBoundary(x, z, polygon)) return { name, relationId: polygon.relationId };
    }
    return null;
  }
  return fallbackCommuneAt(position);
}
function isAllowedPosition(position, creatorBypass = false) {
  if (creatorBypass) return true;
  return !!communeAtPosition(position);
}
function polygonCentroid(ring) {
  const points = ring.slice(0, -1);
  if (!points.length) return null;
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    z: points.reduce((sum, point) => sum + point.z, 0) / points.length
  };
}
function nearestInside(x, z, polygon) {
  for (const ring of polygon.outer || []) {
    const center = polygonCentroid(ring);
    if (!center) continue;
    if (pointInBoundary(center.x, center.z, polygon)) return center;
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i], dx = b.x - a.x, dz = b.z - a.z, den = dx * dx + dz * dz;
      const t = den ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / den)) : 0;
      const edge = { x: a.x + t * dx, z: a.z + t * dz };
      for (const ratio of [0.01, 0.03, 0.07, 0.15, 0.3, 0.5, 1]) {
        const candidate = {
          x: edge.x + (center.x - edge.x) * ratio,
          z: edge.z + (center.z - edge.z) * ratio
        };
        if (pointInBoundary(candidate.x, candidate.z, polygon)) return candidate;
      }
    }
  }
  return null;
}
function nearestAllowedPosition(position = {}, inset = 80) {
  const x = Number.isFinite(Number(position.x)) ? Number(position.x) : 0;
  const z = Number.isFinite(Number(position.z)) ? Number(position.z) : 0;
  if (boundaries.size === ALLOWED_COMMUNES.length) {
    if (communeAtPosition({ x, z })) return { x, z, yaw: Number.isFinite(Number(position.yaw)) ? Number(position.yaw) : 0 };
    let best = null;
    for (const name of ALLOWED_COMMUNES) {
      const point = nearestInside(x, z, boundaries.get(name));
      if (!point) continue;
      const distance = Math.hypot(point.x - x, point.z - z);
      if (!best || distance < best.distance) best = { ...point, distance };
    }
    if (best) return { x: best.x, z: best.z, yaw: Number.isFinite(Number(position.yaw)) ? Number(position.yaw) : 0 };
  }
  let best = null;
  for (const zone of COMMUNE_ACCESS_ZONES) {
    const px = Math.max(zone.x1 + inset, Math.min(zone.x2 - inset, x));
    const pz = Math.max(zone.z1 + inset, Math.min(zone.z2 - inset, z));
    const distance = Math.hypot(px - x, pz - z);
    if (!best || distance < best.distance) best = { x: px, z: pz, distance, commune: zone.name };
  }
  return { x: best.x, z: best.z, yaw: Number.isFinite(Number(position.yaw)) ? Number(position.yaw) : 0 };
}
function parseOSMXml(xml) {
  if (typeof xml !== 'string' || !xml.includes('<osm')) return [];
  const elements = [];
  const parseAttributes = source => {
    const attrs = {};
    for (const match of source.matchAll(/([a-zA-Z_:][\w:.-]*)="([^"]*)"/g)) attrs[match[1]] = match[2];
    return attrs;
  };
  for (const match of xml.matchAll(/<node\b([^>]*?)\/>/g)) {
    const attrs = parseAttributes(match[1]);
    if (attrs.id && attrs.lat && attrs.lon) elements.push({
      type: 'node', id: Number(attrs.id), lat: Number(attrs.lat), lon: Number(attrs.lon)
    });
  }
  for (const match of xml.matchAll(/<way\b([^>]*)>([\s\S]*?)<\/way>/g)) {
    const attrs = parseAttributes(match[1]);
    const nodes = [...match[2].matchAll(/<nd\b([^>]*?)\/>/g)]
      .map(item => Number(parseAttributes(item[1]).ref)).filter(Number.isFinite);
    if (attrs.id && nodes.length) elements.push({ type: 'way', id: Number(attrs.id), nodes });
  }
  for (const match of xml.matchAll(/<relation\b([^>]*)>([\s\S]*?)<\/relation>/g)) {
    const attrs = parseAttributes(match[1]);
    const members = [...match[2].matchAll(/<member\b([^>]*?)\/>/g)].map(item => {
      const member = parseAttributes(item[1]);
      return { type: member.type, ref: Number(member.ref), role: member.role || '' };
    }).filter(item => item.type && Number.isFinite(item.ref));
    if (attrs.id) elements.push({ type: 'relation', id: Number(attrs.id), members });
  }
  return elements;
}

async function loadCommuneBoundaries(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') return false;
  const endpoints = options.endpoints || [
    'https://overpass.nchc.org.tw/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.openstreetmap.ru/api/interpreter'
  ];
  const query = '[out:json][timeout:25];relation(id:3377835,3308306);out body;>;out skel qt;';
  for (const endpoint of endpoints) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 6500);
    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'Accept': 'application/json', 'User-Agent': 'AbidjanLifeOnline/2.0' },
        body: 'data=' + encodeURIComponent(query),
        signal: controller.signal
      });
      if (!response.ok) throw new Error('Overpass HTTP ' + response.status);
      const data = await response.json();
      if (setCommuneBoundariesFromElements(data && data.elements)) return true;
    } catch (error) {
      if (options.silent !== true) console.warn('Frontières OSM non disponibles via ' + endpoint + ':', error.message);
    } finally {
      clearTimeout(timeout);
    }
  }
  // Repli direct sur l'API OSM : les réponses XML évitent de dépendre d'un miroir Overpass saturé.
  try {
    const relationEntries = Object.entries(COMMUNE_RELATIONS);
    const xmlParts = await Promise.all(relationEntries.map(async ([name, id]) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), options.osmApiTimeoutMs || 10000);
      try {
        const response = await fetchImpl('https://api.openstreetmap.org/api/0.6/relation/' + id + '/full', {
          method: 'GET',
          headers: { 'Accept': 'application/xml', 'User-Agent': 'AbidjanLifeOnline/2.0' },
          signal: controller.signal
        });
        if (!response.ok) throw new Error('OSM API HTTP ' + response.status + ' pour ' + name);
        return await response.text();
      } finally {
        clearTimeout(timeout);
      }
    }));
    const elements = xmlParts.flatMap(parseOSMXml);
    if (setCommuneBoundariesFromElements(elements)) {
      if (options.silent !== true) console.info('Frontières OSM chargées via l’API relation directe.');
      return true;
    }
  } catch (error) {
    if (options.silent !== true) console.warn('API OSM directe indisponible :', error.message);
  }
  return false;
}
function getCommuneBoundaries() {
  const result = {};
  for (const [name, polygon] of boundaries) result[name] = {
    relationId: polygon.relationId,
    outer: polygon.outer.map(ring => ring.map(point => ({ x: point.x, z: point.z }))),
    inner: polygon.inner.map(ring => ring.map(point => ({ x: point.x, z: point.z })))
  };
  return result;
}
function getBoundaryStatus() {
  return { source: boundarySource, loaded: boundaries.size === ALLOWED_COMMUNES.length, communes: [...boundaries.keys()] };
}

module.exports = {
  COMMUNE_ACCESS_ZONES,
  ALLOWED_COMMUNES,
  COMMUNE_RELATIONS,
  communeAtPosition,
  isAllowedPosition,
  nearestAllowedPosition,
  setCommuneBoundariesFromElements,
  clearCommuneBoundaries,
  loadCommuneBoundaries,
  parseOSMXml,
  getCommuneBoundaries,
  getBoundaryStatus
};
