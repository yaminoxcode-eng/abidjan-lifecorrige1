'use strict';
(function () {
  if (window.__ABJ_COMMUNE_ACCESS_V1) return;
  window.__ABJ_COMMUNE_ACCESS_V1 = true;

  const ALLOWED = new Set(['Le Plateau', 'Adjamé']);
  const ZONE_INSET = 80;
  let lastDeniedNotice = 0;

  function zoneAt(x, z) {
    if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(z)) || !Array.isArray(COMMUNE_ZONES)) return null;
    // Priorité aux deux communes ouvertes : les rectangles OSM actuels se chevauchent.
    for (const name of ['Le Plateau', 'Adjamé']) {
      const zone = COMMUNE_ZONES.find(item => item.name === name);
      if (zone && x >= zone.x1 && x <= zone.x2 && z >= zone.z1 && z <= zone.z2) return zone;
    }
    return null;
  }

  function isCreator() {
    try { return typeof isCreatorAccount === 'function' && isCreatorAccount(activeGameAccount); }
    catch (_) { return false; }
  }

  function isAllowed(x, z) {
    return isCreator() || !!zoneAt(Number(x), Number(z));
  }

  function safePosition(x, z) {
    let best = null;
    for (const name of ['Le Plateau', 'Adjamé']) {
      const zone = COMMUNE_ZONES.find(item => item.name === name);
      if (!zone) continue;
      const px = Math.max(zone.x1 + ZONE_INSET, Math.min(zone.x2 - ZONE_INSET, Number(x) || 0));
      const pz = Math.max(zone.z1 + ZONE_INSET, Math.min(zone.z2 - ZONE_INSET, Number(z) || 0));
      const distance = Math.hypot(px - (Number(x) || 0), pz - (Number(z) || 0));
      if (!best || distance < best.distance) best = { x: px, z: pz, distance };
    }
    return best || { x: 0, z: -1200 };
  }

  function deny(message) {
    const now = Date.now();
    if (now - lastDeniedNotice > 1800) {
      lastDeniedNotice = now;
      if (typeof showMessage === 'function') showMessage(message || '🔒 Zone verrouillée. Seuls Le Plateau et Adjamé sont accessibles.');
    }
  }

  function pathAllowed(points) {
    if (!Array.isArray(points) || points.length < 2) return false;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (!a || !b || !isAllowed(a.x, a.z) || !isAllowed(b.x, b.z)) return false;
      const distance = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.ceil(distance / 20));
      for (let j = 1; j < steps; j++) {
        const t = j / steps;
        if (!isAllowed(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
      }
    }
    return true;
  }

  // Les deux communes autorisées sont prioritaires dans le HUD et les systèmes qui lisent la commune.
  const originalGetCommuneZoneAt = getCommuneZoneAt;
  getCommuneZoneAt = function (x, z) {
    return zoneAt(x, z) || originalGetCommuneZoneAt(x, z);
  };

  // Empêche aussi l'entrée dans un bâtiment situé dans une commune verrouillée.
  const originalEnterBuilding = enterBuilding;
  enterBuilding = function (door) {
    if (door && !isCreator() && !isAllowed(door.x, door.z)) {
      deny('🔒 Ce bâtiment se trouve dans une commune non autorisée. Accès limité au Plateau et à Adjamé.');
      return;
    }
    return originalEnterBuilding.apply(this, arguments);
  };

  // Un ancien emplacement sauvegardé hors zone ne doit pas enfermer le joueur au démarrage.
  const originalStartPlayerAtHome = startPlayerAtHome;
  startPlayerAtHome = function () {
    const savedDoors = doors.slice();
    if (!isCreator()) {
      const allowedHomes = savedDoors.filter(d => !(d && d.home && !d.buildingType) || isAllowed(d.x, d.z));
      doors.splice(0, doors.length, ...allowedHomes);
    }
    try { originalStartPlayerAtHome.apply(this, arguments); }
    finally { doors.splice(0, doors.length, ...savedDoors); }
    if (player && !currentInterior && !isAllowed(player.position.x, player.position.z)) {
      const safe = safePosition(player.position.x, player.position.z);
      player.position.set(safe.x, terrainHeight(safe.x, safe.z) + 0.02, safe.z);
      movementState.onGround = true;
      movementState.yVelocity = 0;
      if (typeof saveLifeProgress === 'function') saveLifeProgress(false);
      deny('🔒 Ton ancien emplacement était dans une commune fermée. Tu as été replacé au Plateau ou à Adjamé.');
    }
  };

  // Contrôle après le moteur de déplacement (y compris la conduite des véhicules personnels).
  const originalUpdatePlayer = updatePlayer;
  updatePlayer = function (delta) {
    const before = player ? { x: player.position.x, z: player.position.z, y: player.position.y } : null;
    const vehicleBefore = typeof drivingVehicle !== 'undefined' && drivingVehicle
      ? { x: drivingVehicle.position.x, y: drivingVehicle.position.y, z: drivingVehicle.position.z }
      : null;
    originalUpdatePlayer.apply(this, arguments);
    if (!player || currentInterior || (activeCourseGoRide && activeCourseGoRide.boarded) || isCreator()) return;
    if (!isAllowed(player.position.x, player.position.z)) {
      if (before) player.position.set(before.x, before.y, before.z);
      if (typeof drivingVehicle !== 'undefined' && drivingVehicle && vehicleBefore) {
        drivingVehicle.position.set(vehicleBefore.x, vehicleBefore.y, vehicleBefore.z);
      }
      deny('🔒 Passage bloqué : seules les communes du Plateau et d’Adjamé sont ouvertes.');
    }
  };

  // Une sortie d'intérieur ramène toujours dans une zone autorisée.
  const originalExitBuilding = exitBuilding;
  exitBuilding = function () {
    const result = originalExitBuilding.apply(this, arguments);
    if (player && !currentInterior && !isCreator() && !isAllowed(player.position.x, player.position.z)) {
      const safe = safePosition(player.position.x, player.position.z);
      player.position.set(safe.x, terrainHeight(safe.x, safe.z) + 0.02, safe.z);
      deny('🔒 Cette sortie mène à une commune fermée. Tu as été replacé dans une zone accessible.');
    }
    return result;
  };

  // CourseGo : ne propose que les destinations accessibles.
  const originalRenderCourseGoApp = renderCourseGoApp;
  function courseGoCandidates() {
    if (!player || !Array.isArray(poi)) return [];
    const pickup = currentInterior && lastExteriorPosition ? lastExteriorPosition : getPlayerMapPosition();
    return poi.filter(p => p && p.nom && p.nom.length > 2 &&
      Math.hypot(p.x - pickup.x, p.z - pickup.z) > 25 &&
      Math.hypot(p.x - pickup.x, p.z - pickup.z) < Math.min(CITY_SIZE * .72, 12000))
      .sort((a, b) => Math.hypot(a.x - pickup.x, a.z - pickup.z) - Math.hypot(b.x - pickup.x, b.z - pickup.z))
      .slice(0, 30);
  }
  renderCourseGoApp = function () {
    const result = originalRenderCourseGoApp.apply(this, arguments);
    if (!activeCourseGoRide) {
      const select = document.getElementById('yangoDestination');
      const request = document.getElementById('yangoRequest');
      if (select) {
        const candidates = courseGoCandidates();
        Array.from(select.options).forEach(option => {
          const destination = candidates[Number(option.value)];
          if (!destination || !isAllowed(destination.x, destination.z)) option.remove();
        });
        if (select.options.length && !Array.from(select.options).some(option => option.value === select.value)) {
          select.selectedIndex = 0;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (!select.options.length) {
          const option = document.createElement('option');
          option.value = '';
          option.textContent = 'Aucune destination disponible dans les communes ouvertes';
          select.appendChild(option);
        }
      }
      if (request) request.disabled = !select || !select.options.length || !select.value;
    }
    return result;
  };

  // Vérification avant le gestionnaire de commande Yango : destination ET trajet complet.
  document.addEventListener('click', function (event) {
    const button = event.target && event.target.closest ? event.target.closest('#yangoRequest') : null;
    if (!button || isCreator()) return;
    const select = document.getElementById('yangoDestination');
    const candidates = courseGoCandidates();
    const destination = select && candidates[Number(select.value)];
    const pickup = currentInterior && lastExteriorPosition ? lastExteriorPosition : (player ? player.position : null);
    if (!destination || !pickup || !isAllowed(pickup.x, pickup.z) || !isAllowed(destination.x, destination.z)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      deny('🔒 Course refusée : destination hors du Plateau et d’Adjamé.');
      return;
    }
    const roadPath = typeof buildCourseGoRoadPath === 'function'
      ? buildCourseGoRoadPath(pickup.x, pickup.z, destination.x, destination.z)
      : null;
    const fallbackPath = [{ x: pickup.x, z: pickup.z }, { x: destination.x, z: destination.z }];
    if (!pathAllowed(roadPath || fallbackPath)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      deny('🔒 Yango ne peut pas traverser une commune fermée. Choisis une destination au Plateau ou à Adjamé.');
      return;
    }
    // Le point de prise en charge est lui aussi choisi sur une route des communes ouvertes.
    if (Array.isArray(osmRoadSegments)) {
      const originalRoads = osmRoadSegments.slice();
      const safeRoads = originalRoads.filter(segment => segment && segment.a && segment.b &&
        isAllowed(segment.a.x, segment.a.z) && isAllowed(segment.b.x, segment.b.z) &&
        isAllowed((segment.a.x + segment.b.x) / 2, (segment.a.z + segment.b.z) / 2));
      osmRoadSegments.splice(0, osmRoadSegments.length, ...safeRoads);
      Promise.resolve().then(() => osmRoadSegments.splice(0, osmRoadSegments.length, ...originalRoads));
    }
  }, true);

  // Défense supplémentaire contre un trajet Yango modifié ou un ancien itinéraire invalide.
  const originalUpdateCourseGoRide = updateCourseGoRide;
  updateCourseGoRide = function (delta) {
    const ride = activeCourseGoRide;
    if (ride && !isCreator()) {
      if (ride.phase === 'approach' &&
          (!isAllowed(ride.taxi.position.x, ride.taxi.position.z) ||
           !pathAllowed([{ x: ride.taxi.position.x, z: ride.taxi.position.z }, ride.approachTarget]))) {
        cancelCourseGoRide();
        deny('🔒 Le chauffeur ne peut pas entrer dans une commune fermée. Course annulée sans paiement.');
        return;
      }
      if (ride.phase === 'riding' && !pathAllowed(ride.points)) {
        cancelCourseGoRide();
        deny('🔒 Itinéraire Yango bloqué : aucune traversée de commune fermée n’est autorisée.');
        return;
      }
    }
    originalUpdateCourseGoRide.apply(this, arguments);
    if (ride && activeCourseGoRide === ride && !isCreator() && !isAllowed(ride.taxi.position.x, ride.taxi.position.z)) {
      cancelCourseGoRide();
      deny('🔒 Course annulée : le véhicule a atteint une limite de commune.');
    }
  };

  // Affiche clairement les zones verrouillées sur la carte des communes.
  const originalInitLeafletMap = initLeafletMap;
  initLeafletMap = function () {
    const result = originalInitLeafletMap.apply(this, arguments);
    if (result && typeof L !== 'undefined' && leafletCommuneLayer) {
      leafletCommuneLayer.clearLayers();
      COMMUNE_ZONES.forEach(zone => {
        const center = worldToGeo((zone.x1 + zone.x2) / 2, (zone.z1 + zone.z2) / 2);
        const open = ALLOWED.has(zone.name);
        L.marker([center.lat, center.lon], {
          interactive: true, keyboard: false,
          icon: L.divIcon({
            className: 'commune-map-label',
            html: '<span>' + (open ? '✓ ' : '🔒 ') + escapeHTML(zone.name) + '</span>',
            iconSize: [116, 26], iconAnchor: [58, 13]
          })
        }).bindTooltip(open ? zone.name + ' · accessible' : zone.name + ' · verrouillée').addTo(leafletCommuneLayer);
      });
    }
    return result;
  };

  window.ABJ_COMMUNE_ACCESS = Object.freeze({
    allowedCommunes: ['Le Plateau', 'Adjamé'],
    isAllowed: (x, z) => isAllowed(x, z),
    communeAt: (x, z) => (zoneAt(x, z) || {}).name || null
  });
  console.info('Accès communes activé : Le Plateau + Adjamé. Contrôle client et serveur.');
})();
