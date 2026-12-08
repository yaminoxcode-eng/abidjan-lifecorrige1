'use strict';
(function () {
  if (window.__ABJ_COMMUNE_ACCESS_V2) return;
  window.__ABJ_COMMUNE_ACCESS_V2 = true;

  const ALLOWED = ['Le Plateau', 'Adjamé'];
  const RELATIONS = { 'Le Plateau': 3308306, 'Adjamé': 3377835 };
  const ZONE_INSET = 80;
  const boundaries = new Map();
  let lastDeniedNotice = 0;

  function pointOnSegment(p, a, b, tolerance = 2) {
    const dx=b.x-a.x,dz=b.z-a.z,den=dx*dx+dz*dz;
    const t=den?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/den)):0;
    return Math.hypot(p.x-(a.x+t*dx),p.z-(a.z+t*dz))<=tolerance;
  }
  function pointInRing(x,z,ring) {
    if(!Array.isArray(ring)||ring.length<4)return false;
    const p={x,z};let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const a=ring[j],b=ring[i];
      if(pointOnSegment(p,a,b,2))return true;
      if(((a.z>z)!==(b.z>z))&&(x<(b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x))inside=!inside;
    }
    return inside;
  }
  function pointInBoundary(x,z,polygon) {
    if(!polygon||!polygon.outer||!polygon.outer.some(r=>pointInRing(x,z,r)))return false;
    return !(polygon.inner||[]).some(r=>pointInRing(x,z,r));
  }
  function toWorld(lat,lon) {
    const origin={lat:5.315,lon:-4.015};
    return {
      x:(Number(lon)-origin.lon)*110900*Math.cos(origin.lat*Math.PI/180),
      z:-(Number(lat)-origin.lat)*110900
    };
  }
  function stitchRings(relation,ways,nodes,role) {
    const remaining=[];
    for(const member of relation.members||[]){
      if(member.type!=='way'||member.role!==role)continue;
      const way=ways.get(member.ref);
      if(!way||!Array.isArray(way.nodes)||way.nodes.length<2)continue;
      const pts=way.nodes.map(id=>nodes.get(id)).filter(Boolean);
      if(pts.length>=2)remaining.push({ids:way.nodes.filter(id=>nodes.has(id)),pts});
    }
    const rings=[];
    while(remaining.length){
      const first=remaining.shift(),ids=first.ids.slice(),pts=first.pts.slice();
      let guard=0;
      while(ids[0]!==ids[ids.length-1]&&guard++<1000){
        const end=ids[ids.length-1];
        const idx=remaining.findIndex(s=>s.ids[0]===end||s.ids[s.ids.length-1]===end);
        if(idx<0)break;
        const next=remaining.splice(idx,1)[0];
        if(next.ids[0]===end){
          ids.push(...next.ids.slice(1));pts.push(...next.pts.slice(1));
        }else{
          const revIds=next.ids.slice().reverse(),revPts=next.pts.slice().reverse();
          ids.push(...revIds.slice(1));pts.push(...revPts.slice(1));
        }
      }
      if(ids.length>=4&&ids[0]===ids[ids.length-1])rings.push(pts);
    }
    return rings;
  }
  function setBoundariesFromOSM(elements) {
    if(!Array.isArray(elements))return false;
    const byId=new Map(elements.filter(e=>e&&e.type==='way').map(e=>[e.id,e]));
    const nodes=new Map(elements.filter(e=>e&&e.type==='node'&&Number.isFinite(e.lat)&&Number.isFinite(e.lon)).map(e=>[e.id,toWorld(e.lat,e.lon)]));
    const next=new Map();
    for(const [name,id] of Object.entries(RELATIONS)){
      const relation=elements.find(e=>e&&e.type==='relation'&&Number(e.id)===id);
      if(!relation)continue;
      const polygon={
        relationId:id,
        outer:stitchRings(relation,byId,nodes,'outer'),
        inner:stitchRings(relation,byId,nodes,'inner')
      };
      if(polygon.outer.length)next.set(name,polygon);
    }
    if(next.size===2){
      boundaries.clear();
      for(const [name,polygon] of next)boundaries.set(name,polygon);
      console.info('Frontières OSM chargées : Plateau et Adjamé.');
      return true;
    }
    console.warn('Frontières OSM incomplètes ; les limites déjà vérifiées sont conservées.',next.size);
    return false;
  }
  async function loadBoundariesFromServer() {
    if(boundaries.size===2)return true;
    const api=String(window.ABJ_ONLINE_SERVER||'https://abidjan-lifecorrige1.onrender.com').replace(/\/$/,'');
    try{
      const response=await fetch(api+'/api/world/commune-boundaries',{method:'GET',cache:'force-cache'});
      if(!response.ok)throw new Error('HTTP '+response.status);
      const data=await response.json();
      const entries=Object.entries(data&&data.boundaries||{});
      if(!data||data.ok!==true||entries.length!==2)return false;
      const next=new Map();
      for(const [name,polygon] of entries){
        if(!ALLOWED.includes(name)||!polygon||!Array.isArray(polygon.outer)||!polygon.outer.length)return false;
        const cleanRings=rings=>(rings||[]).filter(r=>Array.isArray(r)&&r.length>=4).map(r=>r.map(p=>({x:Number(p.x),z:Number(p.z)})).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.z)));
        next.set(name,{relationId:Number(polygon.relationId),outer:cleanRings(polygon.outer),inner:cleanRings(polygon.inner)});
      }
      if(next.size!==2)return false;
      boundaries.clear();
      for(const [name,polygon] of next)boundaries.set(name,polygon);
      console.info('Frontières communes synchronisées depuis le serveur.');
      return true;
    }catch(error){
      console.warn('Frontières communes serveur indisponibles :',error.message);
      return false;
    }
  }
  function fallbackZoneAt(x,z) {
    if(!Array.isArray(COMMUNE_ZONES))return null;
    for(const name of ALLOWED){
      const zone=COMMUNE_ZONES.find(item=>item.name===name);
      if(zone&&x>=zone.x1&&x<=zone.x2&&z>=zone.z1&&z<=zone.z2)return zone;
    }
    return null;
  }
  function communeAt(x,z) {
    if(!Number.isFinite(Number(x))||!Number.isFinite(Number(z)))return null;
    for(const name of ALLOWED){
      const polygon=boundaries.get(name);
      if(polygon&&pointInBoundary(Number(x),Number(z),polygon))return name;
    }
    if(boundaries.size===2)return null;
    return (fallbackZoneAt(Number(x),Number(z))||{}).name||null;
  }
  function isCreator() {
    try{return typeof isCreatorAccount==='function'&&isCreatorAccount(activeGameAccount);}
    catch(_){return false;}
  }
  function isOpenWorld(x,z) {
    return !!communeAt(Number(x),Number(z));
  }
  function isAllowed(x,z) {
    return isCreator()||isOpenWorld(x,z);
  }
  function polygonCentroid(ring) {
    const pts=ring.slice(0,-1);
    if(!pts.length)return null;
    return {x:pts.reduce((s,p)=>s+p.x,0)/pts.length,z:pts.reduce((s,p)=>s+p.z,0)/pts.length};
  }
  function nearestInside(x,z,polygon) {
    for(const ring of polygon.outer||[]){
      const center=polygonCentroid(ring);
      if(!center)continue;
      if(pointInBoundary(center.x,center.z,polygon))return center;
      for(let i=1;i<ring.length;i++){
        const a=ring[i-1],b=ring[i],dx=b.x-a.x,dz=b.z-a.z,den=dx*dx+dz*dz;
        const t=den?Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/den)):0;
        const q={x:a.x+t*dx,z:a.z+t*dz};
        for(const n of [.01,.03,.07,.15,.3,.5,1]){
          const candidate={x:q.x+(center.x-q.x)*n,z:q.z+(center.z-q.z)*n};
          if(pointInBoundary(candidate.x,candidate.z,polygon))return candidate;
        }
      }
    }
    return null;
  }
  function safePosition(x,z) {
    x=Number(x)||0;z=Number(z)||0;
    if(isAllowed(x,z))return {x,z};
    let best=null;
    for(const name of ALLOWED){
      const polygon=boundaries.get(name);
      if(polygon){
        const p=nearestInside(x,z,polygon);
        if(p){const distance=Math.hypot(p.x-x,p.z-z);if(!best||distance<best.distance)best={...p,distance};}
      }
    }
    if(best)return {x:best.x,z:best.z};
    let fallback=null;
    for(const name of ALLOWED){
      const zone=COMMUNE_ZONES.find(item=>item.name===name);if(!zone)continue;
      const px=Math.max(zone.x1+ZONE_INSET,Math.min(zone.x2-ZONE_INSET,x));
      const pz=Math.max(zone.z1+ZONE_INSET,Math.min(zone.z2-ZONE_INSET,z));
      const distance=Math.hypot(px-x,pz-z);
      if(!fallback||distance<fallback.distance)fallback={x:px,z:pz,distance};
    }
    return fallback?{x:fallback.x,z:fallback.z}:{x:0,z:-1200};
  }
  function deny(message) {
    const now=Date.now();
    if(now-lastDeniedNotice>1800){
      lastDeniedNotice=now;
      if(typeof showMessage==='function')showMessage(message||'🔒 Zone verrouillée. Seuls Le Plateau et Adjamé sont accessibles.');
    }
  }
  function pathInside(points,check) {
    if(!Array.isArray(points)||points.length<2)return false;
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      if(!a||!b||!check(a.x,a.z)||!check(b.x,b.z))return false;
      const distance=Math.hypot(b.x-a.x,b.z-a.z),steps=Math.max(1,Math.ceil(distance/20));
      for(let j=1;j<steps;j++){
        const t=j/steps;
        if(!check(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t))return false;
      }
    }
    return true;
  }
  function pathAllowed(points){return pathInside(points,isAllowed);}
  function pathInsideOpenWorld(points){return pathInside(points,isOpenWorld);}
  function filterWays(ways,nodes,kind) {
    if(!Array.isArray(ways)||!nodes)return [];
    return ways.filter(way=>{
      const pts=(way.nodes||[]).map(id=>nodes.get(id)).filter(Boolean);
      if(pts.length<2)return false;
      if(kind==='road'){
        for(let i=1;i<pts.length;i++){
          const a=pts[i-1],b=pts[i];
          if(!isOpenWorld(a.x,a.z)||!isOpenWorld(b.x,b.z)||!isOpenWorld((a.x+b.x)/2,(a.z+b.z)/2))return false;
        }
        return true;
      }
      const center=pts.reduce((v,p)=>({x:v.x+p.x/pts.length,z:v.z+p.z/pts.length}),{x:0,z:0});
      return isOpenWorld(center.x,center.z);
    });
  }
  function filterInPlace(array,predicate) {
    if(!Array.isArray(array))return;
    for(let i=array.length-1;i>=0;i--)if(!predicate(array[i]))array.splice(i,1);
  }
  function wrap(name,handler) {
    const original=window[name];
    if(typeof original!=='function'||original.__abjAccessWrapped)return;
    const wrapped=function(){return handler(original,this,arguments);};
    wrapped.__abjAccessWrapped=true;
    window[name]=wrapped;
  }
  function removeInvalidNewEntities(array,startIndex) {
    if(!Array.isArray(array))return;
    for(let i=array.length-1;i>=startIndex;i--){
      const entity=array[i],p=entity&&entity.position;
      if(!p||!isOpenWorld(p.x,p.z)){
        if(entity&&typeof scene!=='undefined'&&scene)scene.remove(entity);
        array.splice(i,1);
      }
    }
  }

  // Les communes autorisées utilisent les frontières OSM exactes dès qu'elles sont chargées.
  const originalGetCommuneZoneAt=window.getCommuneZoneAt;
  if(typeof originalGetCommuneZoneAt==='function'){
    window.getCommuneZoneAt=function(x,z){
      const name=communeAt(Number(x),Number(z));
      return name&&Array.isArray(COMMUNE_ZONES)?COMMUNE_ZONES.find(zone=>zone.name===name)||null:originalGetCommuneZoneAt(x,z);
    };
  }

  wrap('enterBuilding',(original,ctx,args)=>{
    const door=args[0];
    if(door&&!isCreator()&&!isAllowed(door.x,door.z)){
      deny('🔒 Ce bâtiment se trouve dans une commune non autorisée. Accès limité au Plateau et à Adjamé.');
      return;
    }
    return original.apply(ctx,args);
  });
  wrap('startPlayerAtHome',(original,ctx,args)=>{
    const saved=doors.slice();
    if(!isCreator())doors.splice(0,doors.length,...saved.filter(d=>!(d&&d.home&&!d.buildingType)||isAllowed(d.x,d.z)));
    try{original.apply(ctx,args);}
    finally{doors.splice(0,doors.length,...saved);}
    if(player&&!currentInterior&&!isCreator()&&!isAllowed(player.position.x,player.position.z)){
      const safe=safePosition(player.position.x,player.position.z);
      player.position.set(safe.x,terrainHeight(safe.x,safe.z)+.02,safe.z);
      movementState.onGround=true;movementState.yVelocity=0;
      if(typeof saveLifeProgress==='function')saveLifeProgress(false);
      deny('🔒 Ton ancien emplacement était dans une commune fermée. Tu as été replacé dans une zone accessible.');
    }
  });
  wrap('updatePlayer',(original,ctx,args)=>{
    const before=player?{x:player.position.x,y:player.position.y,z:player.position.z}:null;
    const vehicleBefore=typeof drivingVehicle!=='undefined'&&drivingVehicle?drivingVehicle.position.clone():null;
    const result=original.apply(ctx,args);
    if(!player||currentInterior||(activeCourseGoRide&&activeCourseGoRide.boarded)||isCreator())return result;
    if(!isAllowed(player.position.x,player.position.z)){
      if(before)player.position.set(before.x,before.y,before.z);
      if(typeof drivingVehicle!=='undefined'&&drivingVehicle&&vehicleBefore)drivingVehicle.position.copy(vehicleBefore);
      deny('🔒 Passage bloqué : seules les communes du Plateau et d’Adjamé sont ouvertes.');
    }
    return result;
  });
  wrap('exitBuilding',(original,ctx,args)=>{
    const result=original.apply(ctx,args);
    if(player&&!currentInterior&&!isCreator()&&!isAllowed(player.position.x,player.position.z)){
      const safe=safePosition(player.position.x,player.position.z);
      player.position.set(safe.x,terrainHeight(safe.x,safe.z)+.02,safe.z);
      deny('🔒 Cette sortie mène à une commune fermée. Tu as été replacé dans une zone accessible.');
    }
    return result;
  });

  // Filtrage à la source : bâtiments, routes, arrêts et points d'intérêt hors communes ouvertes ne sont pas instanciés.
  wrap('buildOSMRoads',(original,ctx,args)=>{
    args[0]=filterWays(args[0],args[1],'road');
    return original.apply(ctx,args);
  });
  wrap('buildOSMBuildings',(original,ctx,args)=>{
    args[0]=filterWays(args[0],args[1],'building');
    return original.apply(ctx,args);
  });
  wrap('buildOSMNodePlaces',(original,ctx,args)=>{
    args[0]=(args[0]||[]).filter(e=>{
      const p=e&&e.type==='node'&&args[1]&&args[1].get(e.id);
      return p&&isOpenWorld(p.x,p.z);
    });
    return original.apply(ctx,args);
  });
  wrap('buildOSMTransitRoutes',(original,ctx,args)=>{
    const result=original.apply(ctx,args);
    if(typeof osmTransitRoutes!=='undefined')filterInPlace(osmTransitRoutes,r=>r&&Array.isArray(r.points)&&pathInsideOpenWorld(r.points));
    if(typeof transportStops!=='undefined')filterInPlace(transportStops,s=>s&&isOpenWorld(s.x,s.z));
    return result;
  });
  wrap('buildTrafficGraph',(original,ctx,args)=>{
    filterInPlace(osmRoadSegments,s=>s&&s.a&&s.b&&isOpenWorld(s.a.x,s.a.z)&&isOpenWorld(s.b.x,s.b.z)&&isOpenWorld((s.a.x+s.b.x)/2,(s.a.z+s.b.z)/2));
    filterInPlace(trafficRoadSegments,s=>s&&s.a&&s.b&&isOpenWorld(s.a.x,s.a.z)&&isOpenWorld(s.b.x,s.b.z)&&isOpenWorld((s.a.x+s.b.x)/2,(s.a.z+s.b.z)/2));
    return original.apply(ctx,args);
  });
  wrap('createNPCs',(original,ctx,args)=>{
    const start=Array.isArray(npcs)?npcs.length:0;
    const result=original.apply(ctx,args);
    removeInvalidNewEntities(npcs,start);
    return result;
  });
  wrap('createAbidjanTraffic',(original,ctx,args)=>{
    const start=Array.isArray(vehicles)?vehicles.length:0;
    const result=original.apply(ctx,args);
    removeInvalidNewEntities(vehicles,start);
    return result;
  });
  wrap('createVehicles',(original,ctx,args)=>{
    const start=Array.isArray(vehicles)?vehicles.length:0;
    const result=original.apply(ctx,args);
    removeInvalidNewEntities(vehicles,start);
    return result;
  });
  // Les constructions différées peuvent aussi créer des PNJ, véhicules, portes ou lieux.
  for(const name of ['buildMunicipalOffices','createDrivingSchools','createTransitDepots','createFuelStationsAndRepairGarages','createAbidjanAirport','createLandAndRentalParcels']){
    wrap(name,(original,ctx,args)=>{
      const npcStart=Array.isArray(npcs)?npcs.length:0;
      const vehicleStart=Array.isArray(vehicles)?vehicles.length:0;
      const result=original.apply(ctx,args);
      removeInvalidNewEntities(npcs,npcStart);
      removeInvalidNewEntities(vehicles,vehicleStart);
      if(Array.isArray(doors))filterInPlace(doors,d=>d&&isOpenWorld(d.x,d.z));
      if(Array.isArray(poi))filterInPlace(poi,p=>p&&isOpenWorld(p.x,p.z));
      if(Array.isArray(transportStops))filterInPlace(transportStops,s=>s&&isOpenWorld(s.x,s.z));
      return result;
    });
  }
  wrap('updateNPCs',(original,ctx,args)=>{
    const before=new Map((npcs||[]).map(n=>[n,{x:n.position.x,y:n.position.y,z:n.position.z}]));
    const result=original.apply(ctx,args);
    for(const npc of npcs||[]){
      if(!npc||!npc.position||isOpenWorld(npc.position.x,npc.position.z))continue;
      const p=before.get(npc);
      if(p)npc.position.set(p.x,p.y,p.z);
      else {const safe=safePosition(player?.position.x||0,player?.position.z||-1200);npc.position.set(safe.x,terrainHeight(safe.x,safe.z)+.02,safe.z);}
      if(npc.userData){npc.userData.direction?.set?.(0,0,1);npc.userData.changeTimer=0;}
    }
    return result;
  });
  wrap('updateVehicles',(original,ctx,args)=>{
    const before=new Map((vehicles||[]).map(v=>[v,{x:v.position.x,y:v.position.y,z:v.position.z}]));
    const result=original.apply(ctx,args);
    for(const vehicle of vehicles||[]){
      if(!vehicle||!vehicle.position||isOpenWorld(vehicle.position.x,vehicle.position.z))continue;
      const p=before.get(vehicle);
      if(p)vehicle.position.set(p.x,p.y,p.z);
      else {vehicle.visible=false;}
    }
    return result;
  });

  function courseGoCandidates(){
    if(!player||!Array.isArray(poi))return [];
    const pickup=currentInterior&&lastExteriorPosition?lastExteriorPosition:getPlayerMapPosition();
    return poi.filter(p=>p&&p.nom&&p.nom.length>2&&isAllowed(p.x,p.z)&&
      Math.hypot(p.x-pickup.x,p.z-pickup.z)>25&&Math.hypot(p.x-pickup.x,p.z-pickup.z)<Math.min(CITY_SIZE*.72,12000))
      .sort((a,b)=>Math.hypot(a.x-pickup.x,a.z-pickup.z)-Math.hypot(b.x-pickup.x,b.z-pickup.z)).slice(0,30);
  }
  wrap('renderCourseGoApp',(original,ctx,args)=>{
    const result=original.apply(ctx,args);
    if(!activeCourseGoRide){
      const select=document.getElementById('yangoDestination'),request=document.getElementById('yangoRequest');
      if(select){
        const candidates=courseGoCandidates();
        Array.from(select.options).forEach(option=>{const dest=candidates[Number(option.value)];if(!dest||!isAllowed(dest.x,dest.z))option.remove();});
        if(!select.options.length){const option=document.createElement('option');option.value='';option.textContent='Aucune destination disponible dans les communes ouvertes';select.appendChild(option);}
      }
      if(request)request.disabled=!select||!select.options.length||!select.value;
    }
    return result;
  });
  document.addEventListener('click',function(event){
    const button=event.target&&event.target.closest?event.target.closest('#yangoRequest'):null;
    if(!button||isCreator())return;
    const select=document.getElementById('yangoDestination'),candidates=courseGoCandidates();
    const destination=select&&candidates[Number(select.value)];
    const pickup=currentInterior&&lastExteriorPosition?lastExteriorPosition:(player&&player.position);
    if(!destination||!pickup||!isAllowed(pickup.x,pickup.z)||!isAllowed(destination.x,destination.z)){
      event.preventDefault();event.stopImmediatePropagation();deny('🔒 Course refusée : destination hors du Plateau et d’Adjamé.');return;
    }
    const roadPath=typeof buildCourseGoRoadPath==='function'?buildCourseGoRoadPath(pickup.x,pickup.z,destination.x,destination.z):null;
    if(!pathAllowed(roadPath||[{x:pickup.x,z:pickup.z},{x:destination.x,z:destination.z}])){
      event.preventDefault();event.stopImmediatePropagation();deny('🔒 Yango ne peut pas traverser une commune fermée. Choisis une destination au Plateau ou à Adjamé.');return;
    }
  },true);
  wrap('updateCourseGoRide',(original,ctx,args)=>{
    const ride=activeCourseGoRide;
    if(ride&&!isCreator()){
      if(ride.phase==='approach'&&(!isAllowed(ride.taxi.position.x,ride.taxi.position.z)||
        !pathAllowed([{x:ride.taxi.position.x,z:ride.taxi.position.z},ride.approachTarget]))){
        cancelCourseGoRide();deny('🔒 Le chauffeur ne peut pas entrer dans une commune fermée. Course annulée sans paiement.');return;
      }
      if(ride.phase==='riding'&&!pathAllowed(ride.points)){
        cancelCourseGoRide();deny('🔒 Itinéraire Yango bloqué : aucune traversée de commune fermée n’est autorisée.');return;
      }
    }
    const result=original.apply(ctx,args);
    if(ride&&activeCourseGoRide===ride&&!isCreator()&&!isAllowed(ride.taxi.position.x,ride.taxi.position.z)){
      cancelCourseGoRide();deny('🔒 Course annulée : le véhicule a atteint une limite de commune.');
    }
    return result;
  });

  const originalInitLeafletMap=window.initLeafletMap;
  if(typeof originalInitLeafletMap==='function'){
    window.initLeafletMap=function(){
      const result=originalInitLeafletMap.apply(this,arguments);
      if(result&&typeof L!=='undefined'&&leafletCommuneLayer){
        leafletCommuneLayer.clearLayers();
        COMMUNE_ZONES.forEach(zone=>{
          const center=worldToGeo((zone.x1+zone.x2)/2,(zone.z1+zone.z2)/2);
          const open=ALLOWED.includes(zone.name);
          L.marker([center.lat,center.lon],{interactive:true,keyboard:false,icon:L.divIcon({
            className:'commune-map-label',
            html:'<span>'+(open?'✓ ':'🔒 ')+escapeHTML(zone.name)+'</span>',
            iconSize:[116,26],iconAnchor:[58,13]
          })}).bindTooltip(open?zone.name+' · accessible':zone.name+' · verrouillée').addTo(leafletCommuneLayer);
        });
      }
      return result;
    };
  }

  window.ABJ_COMMUNE_ACCESS=Object.freeze({
    allowedCommunes:ALLOWED.slice(),
    setBoundariesFromOSM,
    loadBoundariesFromServer,
    filterWays,
    isAllowed:(x,z)=>isAllowed(x,z),
    communeAt:(x,z)=>communeAt(x,z),
    pathAllowed,
    pathInsideOpenWorld,
    get boundariesLoaded(){return boundaries.size===2;}
  });
  console.info('Accès communes V2 : frontières OSM, population et circulation limitées au Plateau et à Adjamé.');
})();
