import { OrbitControls } from '@react-three/drei';
import { GltfFurniture, ModelBoundary } from './FurnitureModel';
import { furnModel } from '../model/furnmodels';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Measure3D, type Measure3, type V3 } from './Measure3D';
import { Notes3D } from './Notes3D';
import { equipmentOf } from '../construction';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { convexMinus, halfPlane, pointInPolygon, polygonArea, projectOnSegment } from '../model/geometry';
import { houseFootprint } from '../model/plot';
import { buildingFootprint } from '../model/rooms';
import { outwardNormal } from '../model/wallgeom';
import { studDepth } from '../construction/framing';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { JOIST, roomTypeInfo } from '../model/defaults';
import { floorAbove, floorBelow, floorElevations, floorToFloor, sortedFloors, stairGeometry } from '../model/levels';
import { detectRooms, roomAt, type Room } from '../model/rooms';
import type { Floor, Point, Wall } from '../model/types';
import { isConcrete, isOuterKind } from '../model/types';
import { foundationPoly, plintPoints } from '../model/foundations';
import { activeFloor, useStore } from '../store';
import { doorSills, openDoors, bounds, buildStair, buildWalls, MM, type Box } from './build';
import { extendedWallTop, kneeOf, roofModel, roofOverWall, topRoofs, type RoofPoly } from '../model/roof';
import { ceilingAt } from '../model/ceiling';
import { colorMaterial, onTextureReady, texturedBox, threeMaterial } from './materials3d';
import { ConstructionView } from './ConstructionView';
import { builtRoofWindows, cutRoofPolys } from '../model/roofwindow';
import { RoofWindows3D } from './RoofWindows3D';
import { Balconies3D } from './Balconies3D';
import { solarGroups } from '../model/solar';
import { Solar3D } from './Solar3D';
import { floorAtHeight, walkLive, walkWorld, WalkControls, WalkJoystick } from './Walk';
import { loadQuality, Look, QUALITY_ORDER, saveQuality, Stars, type Quality } from './Look';
import { FilmBar, FilmRecorder, useSunFilm } from './SunFilm';
import { TourBar, TourCamera, TourDialog, tourLive, type TourRun, type TourState } from './TourFilm';
import { SunDialog } from '../ui/SunDialog';
import { GlassEnv, reflective } from './GlassEnv';
import { PlotLine } from './PlotLine';
import { terrain } from '../model/terrain';
import { PhotoDialog, PhotoRenderer } from './Photo';
import { isPbr, setPbr } from './pbr';
import { PLANT_TYPES, PlantMesh, onPlantTexture } from './Trees';
import { ForestRing, GrassBlades } from './Nature';
import { loadWeather, saveWeather, type Weather } from './skies';
import { Ceilings } from './Ceilings';
import { ceilingMaterial } from './ceilingMat';
import { profiledRoofGeometry, ROOF_PROFILES, type RoofProfile } from './roofProfile';
import { RoofTrim } from './RoofTrim';
import { FacadeDetails } from './Facade';
import { clock, eveningHour, lightSetup, loadLight, MONTHS, saveLight, type Daylight } from './daylight';
import { NightLights } from './NightLights';
import { FloorReflection } from './FloorReflection';
import { WindowLight } from './WindowLight';
import { InteriorTrim } from './InteriorTrim';
import { compassName } from '../model/north';
import { anyConstruction, SHOW_GROUPS, SHOW_PRESETS, type Show } from './visibility';
import { computeConstruction } from '../construction';
import { withStairOpenings } from '../model/stairpass';
import { voidRailings, windowVoids } from '../model/tallwindow';
import { groundCut, GROUND_WALL } from '../model/ground';
import { BUILTIN_MATERIALS, DEFAULT_MAT, getMaterial, GROUND_MATERIALS, roomDefaultMats, type MaterialDef } from '../model/materials';
import { furnDef, scaledParts } from '../model/furniture';
import { add, leftNormal, mul } from '../model/geometry';
import { wallDir } from '../model/ops';
import type { Furniture, House } from '../model/types';
import { chimneyOutline, chimneys, chimneysThrough, type Chimney } from '../model/chimney';
import { EDGE_COLOR, groundFloorOf, ISLAND_COLOR, pavingLift, pavingShape, pavingSorted } from '../model/paving';
import type { Paving } from '../model/types';

const CUT_HEIGHT = 1100; // mm, höjd för nedskurna väggar

// Delade material
const mat = {
  outer: new THREE.MeshStandardMaterial({ color: '#ece6da', roughness: 0.9 }),
  inner: new THREE.MeshStandardMaterial({ color: '#f7f5f1', roughness: 0.95 }),
  top: new THREE.MeshStandardMaterial({ color: '#3d434b', roughness: 0.8 }),
  // Vindskyddsskivan – syns inifrån när väggens insida är bortplockad
  windbreak: new THREE.MeshStandardMaterial({ color: '#6b7075', roughness: 0.95 }),
  selected: new THREE.MeshStandardMaterial({ color: '#8fb3f0', roughness: 0.8 }),
  door: new THREE.MeshStandardMaterial({ color: '#b08a5e', roughness: 0.7 }),
  frame: new THREE.MeshStandardMaterial({ color: '#fafafa', roughness: 0.6 }),
  glass: reflective(new THREE.MeshStandardMaterial({
    color: '#a9cbe6',
    roughness: 0.05,
    metalness: 0.1,
    transparent: true,
    opacity: 0.35,
  })),
  roof: new THREE.MeshStandardMaterial({ color: '#4a4f57', roughness: 0.85 }),
  gable: new THREE.MeshStandardMaterial({ color: '#ece6da', roughness: 0.9, side: THREE.DoubleSide }),
  ground: new THREE.MeshStandardMaterial({ color: '#b9c9a3', roughness: 1 }),
  stair: new THREE.MeshStandardMaterial({ color: '#c9a77c', roughness: 0.75 }),
};
const boxGeo = new THREE.BoxGeometry(1, 1, 1);

/** Polygon i planen (mm) uppsträckt till en kropp med höjden h (mm). Läggs ner med rotation -90° runt x. */
function prismGeo(pts: Point[], h: number) {
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x * MM, -p.y * MM)));
  return new THREE.ExtrudeGeometry(shape, { depth: h * MM, bevelEnabled: false });
}
const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 28);
const ballGeo = new THREE.SphereGeometry(0.5, 22, 14);
const coneGeo = new THREE.ConeGeometry(0.5, 1, 22);

// Lövverk: knöliga former i stället för släta klot och lådor, ljusare upptill och mörkare nedtill.
// Samma punkt flyttas alltid lika mycket (räknas från läget), så att ytan hänger ihop.
function foliage(g0: THREE.BufferGeometry, amount: number, seed: number, alongX = true) {
  // Slå ihop hörn som ligger på samma ställe, så att ytan blir mjukt rundad (inte kantig)
  g0.deleteAttribute('normal');
  g0.deleteAttribute('uv');
  const g = mergeVertices(g0, 1e-4);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const h = (x: number, y: number, z: number) => {
    const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed) * 43758.5453;
    return s - Math.floor(s);
  };
  const col: number[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = h(Math.round(v.x * 40), Math.round(v.y * 40), Math.round(v.z * 40));
    // Stora bulor (lågfrekvent) och små knölar
    const big = Math.sin(v.x * 9 + seed) * Math.sin(v.y * 7 + seed * 0.5) * Math.sin(v.z * 8 - seed) * 0.5;
    const k = 1 + amount * (big + (n - 0.5) * 0.6);
    // Häcken (låda) sträcks ut på längden: där blir det bara knölar i höjd och djup
    p.setXYZ(i, alongX ? v.x * k : v.x, v.y * k, v.z * k);
    const light = 0.78 + 0.32 * (v.y + 0.5) + (n - 0.5) * 0.18;
    col.push(light, light, light);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
const leafBallGeo = foliage(new THREE.IcosahedronGeometry(0.5, 4), 0.22, 1.3);
const leafBoxGeo = foliage(new THREE.BoxGeometry(1, 1, 1, 40, 10, 6), 0.12, 2.1, false);
const leafConeGeo = foliage(new THREE.ConeGeometry(0.5, 1, 26, 8), 0.12, 3.7);
/** Platta med ett av appens material, t.ex. kakel (UV i meter så att plattorna får rätt storlek) */
function TilePlane({ id, w, h, pos, rotY, selected }: { id: string; w: number; h: number; pos: [number, number, number]; rotY: number; selected?: boolean }) {
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h);
    return g;
  }, [w, h]);
  useEffect(() => () => geo.dispose(), [geo]);
  const def = BUILTIN_MATERIALS.find((m) => m.id === id);
  const m = selected ? mat.selected : def ? threeMaterial(def) : colorMaterial('#f0f0ee');
  return <mesh geometry={geo} material={m} position={pos} rotation={[0, rotY, 0]} receiveShadow />;
}

/** Spegel: en riktig spegelbild av rummet (bilden räknas om varje gång spegeln syns) */
function MirrorPlane({ w, h, pos }: { w: number; h: number; pos: [number, number, number] }) {
  const obj = useMemo(() => new Reflector(new THREE.PlaneGeometry(w, h), { textureWidth: 512, textureHeight: Math.round((512 * h) / w), color: 0xc8ccce, clipBias: 0.003 }), [w, h]);
  useEffect(() => () => {
    obj.geometry.dispose();
    obj.dispose();
  }, [obj]);
  return <primitive object={obj} position={pos} />;
}
const leafMats = new Map<string, THREE.MeshStandardMaterial>();
function leafMaterial(color: string) {
  let m = leafMats.get(color);
  if (!m) leafMats.set(color, (m = new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness: 0.95 })));
  return m;
}
const wheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 24).rotateZ(Math.PI / 2);
const discGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 32).rotateX(Math.PI / 2);
// Lådor med rundade kanter, i verklig storlek (meter). Sparas per storlek så att samma låda bara byggs en gång.
const roundCache = new Map<string, THREE.BufferGeometry>();
function roundBox(w: number, h: number, d: number, r: number) {
  const key = [w, h, d, r].map((v) => Math.round(v * 1000)).join('|');
  let g = roundCache.get(key);
  if (!g) roundCache.set(key, (g = new RoundedBoxGeometry(w, h, d, r > 0.03 ? 4 : 2, r)));
  return g;
}

/**
 * Form i väggens plan (s, h i mm) sträckt genom väggen (djup i meter), centrerad på väggens mittlinje.
 * Materialgrupper som väggarnas lådor: 5 = höger sida (−z), 4 = vänster sida (+z), 0 = kanterna (smygar).
 */
function faceGeo(pts: [number, number][], depth: number) {
  const shape = new THREE.Shape(pts.map(([s, h]) => new THREE.Vector2(s * MM, h * MM)));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(nor.getZ(i)) > 0.5) uv.setXY(i, pos.getX(i), pos.getY(i));
    else uv.setXY(i, pos.getZ(i), pos.getY(i));
  }
  uv.needsUpdate = true;
  const [cap, side] = g.groups;
  if (cap) {
    const half = cap.count / 2;
    g.clearGroups();
    g.addGroup(cap.start, half, 5);
    g.addGroup(cap.start + half, half, 4);
    if (side) g.addGroup(side.start, side.count, 0);
  }
  return g;
}

const matOf = (house: House, id: string | undefined | null, fallback: string) =>
  getMaterial(house, id) ?? getMaterial(house, fallback)!;

/** Vilket material varje sida av varje vägg har: rummets väggfärg, eller fasaden om sidan vetter ut */
function wallSideMaterials(house: House, floor: Floor, rooms: Room[], lower: Room[] = []) {
  const out = new Map<string, { left: MaterialDef; right: MaterialDef }>();
  const facade = matOf(house, house.facadeMat, DEFAULT_MAT.fasad);
  const inner = matOf(house, null, DEFAULT_MAT.vagg);
  for (const w of floor.walls) {
    const n = leftNormal(wallDir(w));
    const mid = mul(add(w.a, w.b), 0.5);
    // Saknas rum på den här våningen (t.ex. ut mot ett högt rum med en våning) gäller rummet under
    const at = (sgn: number) => {
      const q = add(mid, mul(n, sgn * (w.thickness / 2 + 60)));
      return roomAt(rooms, q) ?? (isOuterKind(w.kind) ? null : roomAt(lower, q));
    };
    const indoor = (r: Room | null | undefined) => !!r && r.type !== 'ute' && r.type !== 'carport';
    const side = (sgn: number) => {
      const r = at(sgn);
      // Egen färg på just den här sidan av väggen
      const own = sgn > 0 ? w.paint?.left : w.paint?.right;
      if (own && getMaterial(house, own)) return getMaterial(house, own)!;
      // Oisolerade väggar och stolpar: fasadpanel mot carport och ute, men rummets väggfärg inne i huset
      // (t.ex. en öppning med stolpar mellan två rum, eller ut mot ett luftrum)
      if (w.kind === 'kallvagg' || w.kind === 'oppen') {
        if (indoor(r)) return matOf(house, r!.tag?.wallMat, roomDefaultMats(r!.type).vagg);
        const o = at(-sgn);
        return !r && indoor(o) ? matOf(house, o!.tag?.wallMat, roomDefaultMats(o!.type).vagg) : facade;
      }
      // Betongväggar syns som betong, om man inte valt en egen väggfärg för rummet
      if (isConcrete(w)) return matOf(house, r?.tag?.wallMat, 'vagg-betong');
      if (r && r.type !== 'ute') return matOf(house, r.tag?.wallMat, roomDefaultMats(r.type).vagg);
      return isOuterKind(w.kind) ? facade : inner;
    };
    out.set(w.id, { left: side(1), right: side(-1) });
  }
  return out;
}

/** viewer = någon tittar via en läslänk: några få knappar och inget går att ändra */
export default function View3D({ viewer = false }: { viewer?: boolean }) {
  const floor = useStore(activeFloor);
  const wallDisplay = useStore((s) => s.wallDisplay);
  const show = useStore((s) => s.show);
  const selection = useStore((s) => s.selection);
  const showNotes = useStore((s) => s.showNotes);
  const setWallDisplay = useStore((s) => s.setWallDisplay);
  const buildMode = anyConstruction(show);
  const [filterOpen, setFilterOpen] = useState(false);

  const house = useStore((s) => s.house);
  // Gå-läget: gå omkring i huset i ögonhöjd
  const [walking, setWalk] = useState(false);
  // Rundturen: kameran går av sig själv (och kan sparas som film)
  const [tourOpen, setTourOpen] = useState(false);
  const [tour, setTour] = useState<TourRun | null>(null);
  const [tourState, setTourState] = useState<TourState>({ busy: null, file: null, error: null });
  const rec = tour?.record ?? null;
  const walk = walking || !!tour;
  const viewRef = useRef<HTMLDivElement>(null);
  // Måttband i 3D: punkterna man klickat på (sparas inte)
  const [measuring, setMeasuring] = useState(false);
  const [m3, setM3] = useState<Measure3[]>([]);
  const onMeasurePoint = useCallback((p: V3) => setM3((l) => (l.length && !l[l.length - 1].b ? [...l.slice(0, -1), { ...l[l.length - 1], b: p }] : [...l, { a: p }])), []);
  const [savedStart, setSavedStart] = useState(false);
  // Snygg eller snabb bild (sparas i webbläsaren)
  const [quality, setQuality] = useState<Quality>(loadQuality);
  // Himmelsljus och himmel i både snygg och mellan
  const nice = quality !== 'snabb';
  // Fotograferade material i snygg bild (läses när materialen skapas under ritningen nedan)
  setPbr(quality === 'snygg');
  const [photo, setPhoto] = useState(false);
  // Tid på dygnet och årstid (sparas i webbläsaren)
  const [pickedLight, setLightState] = useState<Daylight>(loadLight);
  // Solfilmen: klockan går av sig själv från soluppgång till solnedgång
  const film = useSunFilm(pickedLight.month);
  const light = useMemo(() => (film.hour === null ? pickedLight : { ...pickedLight, hour: film.hour }), [pickedLight, film.hour]);
  const [sunOpen, setSunOpen] = useState(false);
  const [lightOpen, setLightOpen] = useState(false);
  // Väder (bara snygg bild): mulet ger mjukt ljus utan skarpa skuggor
  const [weatherPicked, setWeatherPicked] = useState<Weather>(loadWeather);
  const weather: Weather = quality === 'snygg' ? weatherPicked : 'sol';
  const overcast = weather === 'mulet' ? 0.15 : 1;
  const setLight = (d: Daylight) => {
    saveLight(d);
    setLightState(d);
  };
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const world = useMemo(() => (walking && !tour ? walkWorld(house, floor) : null), [walking, !tour, house]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!walking || tour) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setWalk(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [walking, tour]);
  const cut = wallDisplay === 'nere' && !walk ? CUT_HEIGHT : undefined;
  const elev = useMemo(() => floorElevations(house), [house]);
  // Som i Sims: våningarna ovanför den aktiva visas inte
  // (i gå-läget syns hela huset)
  const visible = useMemo(() => sortedFloors(house).filter((f) => walk || f.level <= floor.level), [house, floor.level, walk]);
  const top = useMemo(() => sortedFloors(house).at(-1)!, [house]);
  const roof = useMemo(() => roofModel(house), [house]);
  // Takfönstren skär hål i taket (bara i bilden)
  const roofWins = useMemo(() => builtRoofWindows(house), [house]);
  const roofPolys = useMemo(() => (roof ? cutRoofPolys(topRoofs(roof), roofWins) : []), [roof, roofWins]);
  const b = useMemo(() => bounds(house.floors), [house]);
  const baseY = (elev.get(floor.id) ?? 0) * MM;
  const construction = useMemo(() => (buildMode ? computeConstruction(house) : null), [buildMode, house]);

  // Kameran ställs om när vyn öppnas, när ett annat hus läses in och när man trycker på knappen
  const [camToken, setCamToken] = useState(0);
  const resetCamera = () => setCamToken((t) => t + 1);
  useEffect(resetCamera, [house.name, floor.walls.length > 0]);

  // Solen: var den står vid vald tid och månad, vriden efter var norr är
  const ls = useMemo(() => lightSetup(house, light), [house, light]);
  const sun = ls.sun;
  const night = ls.night;
  const lateHouse = useDeferredValue(house);
  // Under filmen får glasets spegling vara som den var när filmen började
  const glassSky = useRef(ls.sky);
  if (film.hour === null) glassSky.current = ls.sky;
  return (
    <div className={`view3d${rec ? ' filming' : ''}`} ref={viewRef}>
      {/* Medan en film görs har bilden filmens storlek, och krymps så att den får plats på skärmen */}
      <div
        className="view3d-frame"
        style={rec ? { width: rec.w, height: rec.h, transform: `scale(${Math.min((viewRef.current?.clientWidth ?? rec.w) / rec.w, (viewRef.current?.clientHeight ?? rec.h) / rec.h)})` } : undefined}
      >
      <Canvas
        resize={{ offsetSize: true }}
        // Bilden ritas bara om när något ändras (sparar ström), utom i gå-läget där man rör sig hela tiden
        frameloop={rec && !tour!.live ? 'never' : walk ? 'always' : 'demand'}
        // Skärpa: högst 1,5 gånger skärmens punkter i snygg bild, 1,25 i mellan och 1 i snabb
        dpr={rec ? 1 : quality === 'snygg' ? [1, 1.5] : quality === 'mellan' ? [1, 1.25] : 1}
        shadows="soft"
        camera={{ position: [12, 10, 14], fov: 45, near: 0.1, far: 500 }}
        onCreated={(state) => {
          // Endast för felsökning under utveckling
          if (import.meta.env.DEV) (window as unknown as { __r3f: unknown }).__r3f = state;
        }}
      >
        {!nice && <color attach="background" args={[night > 0.5 ? '#1a2235' : '#e9eef2']} />}
        {night > 0.6 && <Stars night={night} />}
        {nice && <GlassEnv material={mat.glass} center={b.center} sky={glassSky.current} deps={[lateHouse, pickedLight, floor.level < 0]} />}
        <TextureInvalidator />
        <Measure3D active={measuring} list={m3} onPoint={onMeasurePoint} />
        {showNotes && !viewer && !photo && !tour && film.hour === null && <Notes3D floors={visible} elev={elev} />}
        <FilmRecorder film={film} title={`${house.name} · ${MONTHS[light.month - 1]}`} />
        <Look quality={quality} sun={sun} sky={ls.sky} night={night} elevation={ls.elevation} weather={weather} />
        <EyeAdapt house={house} night={night} />
        {/* Dagsljus genom fönstren när man står inne (bara snygg bild) */}
        {quality === 'snygg' && show.innervagg && !anyConstruction(show) && (
          <WindowLight house={house} sky={ls.sky} sun={sun} sunIntensity={ls.sunIntensity} night={night} overcast={overcast} />
        )}
        {/* Speglingar i golvet i rummet man står i (bara snygg bild) */}
        {quality === 'snygg' && show.golv && show.innervagg && !anyConstruction(show) && <FloorReflection house={house} />}
        {/* Dis mot horisonten: marken tonar bort i himlens färg i stället för att sluta i en kant */}
        <fog attach="fog" args={[night > 0.5 ? '#0d1424' : nice ? '#d3dee6' : '#e9eef2', 90, 380]} />
        {/* Med himmelsljuset (snygg bild) behövs mindre fyllnadsljus */}
        <hemisphereLight ref={hemiRef} args={[night > 0.5 ? '#8fa3cc' : '#ffffff', '#b9c9a3', (nice ? 0.4 : 0.9) * ls.sky]} />
        <PhotoRenderer sun={sunRef} hemi={hemiRef} center={b.center} size={b.size} night={night} />
        <directionalLight
          ref={sunRef}
          position={[b.center[0] + sun[0], sun[1], b.center[1] + sun[2]]}
          intensity={(nice ? 2 : 1.6) * ls.sunIntensity * overcast + 0.12 * night}
          color={night > 0.5 ? '#9fb3d9' : ls.sunColor}
          castShadow
          shadow-mapSize={quality === 'snygg' ? [4096, 4096] : [2048, 2048]}
          shadow-normalBias={0.04}
          shadow-camera-left={-b.size}
          shadow-camera-right={b.size}
          shadow-camera-top={b.size}
          shadow-camera-bottom={-b.size}
          shadow-camera-near={1}
          shadow-camera-far={80}
          shadow-bias={-0.0005}
        >
          <object3D attach="target" position={[b.center[0], 0, b.center[1]]} />
        </directionalLight>

        <Ground house={house} center={b.center} visible={floor.level >= 0 && !show.grund && !show.va && !show.vent} />
        {floor.level >= 0 && !show.grund && !show.va && !show.vent && <PavingMeshes house={house} selection={selection} />}
        {floor.level >= 0 && !show.grund && !show.va && !show.vent && <PlotLine house={house} />}
        {/* Grässtrån och skogskant i snygg bild */}
        {quality === 'snygg' && floor.level >= 0 && !show.grund && !show.va && !show.vent && (
          <group userData={{ ute: true }}>
            <GrassBlades house={lateHouse} center={b.center} />
            <ForestRing house={lateHouse} center={b.center} sky={ls.sky} />
          </group>
        )}

        {construction && (
          <>
            <ConstructionView
              layers={construction}
              enabled={show}
              maxZ={(elev.get(floor.id) ?? 0) + floorToFloor(floor)}
              activeFloorId={floor.id}
              showRoof={floor.id === top.id}
            />
          </>
        )}
        {visible.map((f) => (
          <FloorGroup
            // Ny kvalitet = nya material, så våningen byggs om
            key={f.id + (quality === 'snygg' ? '+' : '')}
            floor={f}
            y={(elev.get(f.id) ?? 0) * MM}
            active={f.id === floor.id}
            cut={f.id === floor.id ? cut : undefined}
            fillJoist={f.level < (walk ? top.level : floor.level)}
            walk={walk}
            open={tour?.tour.open}
            stairsBelow={(() => {
              const fb = floorBelow(house, f);
              // Trapphål och schakt längs höga fönster från våningen under
              const holes = fb ? [...(fb.stairs ?? []).flatMap((st) => stairGeometry(st, floorToFloor(fb)).parts), ...windowVoids(house, fb)] : [];
              // Hål där en skorsten från en våning längre ner går upp genom golvet
              return [...holes, ...chimneysThrough(house, f).map((c) => chimneyOutline(c, 5))];
            })()}
            selection={f.id === floor.id ? selection : null}
            show={show}
            night={night}
          />
        ))}
        {show.yttervagg && !show.bjalklag && !show.stomme && <Balconies3D floorIds={visible.map((f) => f.id)} glass={mat.glass} />}
        {/* Taklampor, tända på kvällen */}
        {show.innervagg && (night > 0 || show.mobler) && !anyConstruction(show) && <NightLights house={house} floors={visible} elev={elev} night={night} shadows={quality === 'snygg'} fixtures={show.mobler && !cut} />}

        {(show.innervagg || show.mobler) && (
          <Chimneys house={house} visible={visible} active={floor} cut={cut} roofShown={!!roof && show.yttertak && (walk || (wallDisplay === 'hela' && floor.id === top.id))} />
        )}

        {roof && show.yttertak && (walk || (wallDisplay === 'hela' && floor.id === top.id)) && (
          <>
            <RoofMesh
              profile={isPbr() ? ROOF_PROFILES[matOf(house, house.roofMat, DEFAULT_MAT.tak).id] : undefined}
              polys={roofPolys}
              roofMat={threeMaterial(matOf(house, house.roofMat, DEFAULT_MAT.tak), { double: true })} wallMat={threeMaterial(matOf(house, house.facadeMat, DEFAULT_MAT.fasad), { double: true })} />
            {/* Takfotsbrädor, vindskivor, nockpannor, hängrännor och stuprör */}
            <Solar3D groups={solarGroups(house)} />
            <RoofWindows3D wins={roofWins} model={roof} glass={mat.glass} />
            <RoofTrim house={house} model={roof} roofColor={matOf(house, house.roofMat, DEFAULT_MAT.tak).color} />
          </>
        )}

        {/* Innertak, väggar upp till taket och synliga balkar */}
        {roof && show.innervagg && !cut && (walk || floor.id === top.id) && <Ceilings house={house} model={roof} floors={visible} />}

        <CameraRig token={camToken} center={b.center} size={b.size} baseY={baseY} />
        {tour ? (
          <TourCamera
            run={tour}
            onEnd={() => {}}
            onProgress={(part, left) => setTourState((s) => ({ ...s, busy: { part, left } }))}
            onFile={(blob, error) => {
              setTour(null);
              resetCamera();
              setTourState({
                busy: null,
                error: blob ? null : (error ?? 'okänt fel'),
                file: blob && { url: URL.createObjectURL(blob), name: `${house.name.replace(/[\\/:*?"<>|]/g, '')} – rundtur.${blob.type.startsWith('video/mp4') ? 'mp4' : 'webm'}`, mb: blob.size / 1e6 },
              });
            }}
          />
        ) : world ? (
          <WalkControls world={world} />
        ) : (
          <OrbitControls
            makeDefault
            maxPolarAngle={Math.PI / 2 - 0.05}
            minDistance={2}
            maxDistance={120}
            enableDamping
          />
        )}
      </Canvas>
      </div>

      {viewer && (
        <div className="viewer-controls">
          {!walk && (
            <div className="seg">
              <button
                className={wallDisplay === 'hela' ? 'active' : ''}
                onClick={() => {
                  setWallDisplay('hela');
                  useStore.getState().setFloor(top.id);
                }}
              >
                Hela huset
              </button>
              {sortedFloors(house)
                .reverse()
                .map((f) => (
                  <button
                    key={f.id}
                    className={wallDisplay === 'nere' && f.id === floor.id ? 'active' : ''}
                    onClick={() => {
                      setWallDisplay('nere');
                      useStore.getState().setFloor(f.id);
                    }}
                  >
                    {f.name}
                  </button>
                ))}
            </div>
          )}
          <button onClick={() => setLight({ ...light, hour: night > 0.5 ? 13 : eveningHour(light.month) })}>{night > 0.5 ? '☀ Dag' : '🌙 Kväll'}</button>
          <button
            onClick={() => {
              const q = QUALITY_ORDER[(QUALITY_ORDER.indexOf(quality) + 1) % QUALITY_ORDER.length];
              if (q === 'snygg' && TOUCH && !confirm('Snygg bild hämtar ungefär 75 MB och kräver en snabb telefon. Fortsätta? (Avbryt ger mellanläget.)')) return setQuality('mellan');
              saveQuality(q);
              setQuality(q);
            }}
            title="Bildens kvalitet. Välj Snabb om det hackar."
          >
            {quality === 'snygg' ? '✨ Snygg' : quality === 'mellan' ? '◐ Mellan' : '⚡ Snabb'}
          </button>
          <button
            className="primary"
            onClick={() => {
              if (walk) resetCamera();
              setWalk(!walk);
            }}
          >
            {walk ? '✕ Sluta gå' : '🚶 Gå runt i huset'}
          </button>
        </div>
      )}
      <div className="view3d-controls" hidden={viewer || !!tour}>
        <div className="filter">
          <button className={filterOpen ? 'active' : ''} onClick={() => setFilterOpen(!filterOpen)} title="Välj vad som ska synas">
            ☰ Visa: {showSummary(show)} {filterOpen ? '▴' : '▾'}
          </button>
          {filterOpen && <FilterList show={show} />}
        </div>
        <div className="seg">
          <button className={wallDisplay === 'hela' ? 'active' : ''} onClick={() => setWallDisplay('hela')}>
            Hela väggar
          </button>
          <button className={wallDisplay === 'nere' ? 'active' : ''} onClick={() => setWallDisplay('nere')}>
            Väggar nere
          </button>
        </div>
        {!walk && <button onClick={resetCamera}>⟲ Kamera</button>}
        <button
          className={measuring ? 'active' : ''}
          onClick={() => {
            setMeasuring(!measuring);
            setM3([]);
          }}
          title="Måttband: klicka på två ställen (väggar, golv, möbler) för att se avståndet"
        >
          📏 Mät
        </button>
        {measuring && m3.length > 0 && <button onClick={() => setM3([])}>Rensa mått</button>}
        <button
          className={walk ? 'active' : ''}
          onClick={() => {
            if (walk) resetCamera();
            setWalk(!walk);
          }}
          title="Gå omkring i huset som en person, i ögonhöjd"
        >
          {walk ? '✕ Sluta gå' : '🚶 Gå runt'}
        </button>
        <button
          onClick={() => {
            const q = QUALITY_ORDER[(QUALITY_ORDER.indexOf(quality) + 1) % QUALITY_ORDER.length];
            saveQuality(q);
            setQuality(q);
          }}
          title={
            quality === 'snygg'
              ? 'Snygg bild: himmelsljus, mjuka skuggor i hörnen och skarpa kanter. Klicka för mellanläget.'
              : quality === 'mellan'
                ? 'Mellan: himmelsljus och skuggor men inga skuggor i hörnen – lättare för datorn. Klicka för snabb bild (äldre datorer, telefon).'
                : 'Snabb bild: enkelt ljus för äldre datorer och telefoner. Klicka för snygg bild.'
          }
        >
          {quality === 'snygg' ? '✨ Snygg' : quality === 'mellan' ? '◐ Mellan' : '⚡ Snabb'}
        </button>
        <div className="filter">
          <button className={lightOpen ? 'active' : ''} onClick={() => setLightOpen(!lightOpen)} title="Välj tid på dygnet och årstid – solen står där den skulle stå vid huset">
            {night > 0.5 ? '🌙' : '☀'} {clock(light.hour)} {MONTHS[light.month - 1].slice(0, 3)}
          </button>
          {lightOpen && (
            <div className="filter-list light-panel">
              <label>
                Klockan {clock(light.hour)}
                <input type="range" min={4} max={23.5} step={0.25} value={light.hour} onChange={(e) => setLight({ ...light, hour: +e.target.value })} />
              </label>
              <label>
                Månad: {MONTHS[light.month - 1]}
                <input type="range" min={1} max={12} step={1} value={light.month} onChange={(e) => setLight({ ...light, month: +e.target.value })} />
              </label>
              {quality === 'snygg' && (
                <div className="filter-presets">
                  {(['sol', 'mulet'] as const).map((w) => (
                    <button
                      key={w}
                      className={weatherPicked === w ? 'active' : ''}
                      onClick={() => {
                        saveWeather(w);
                        setWeatherPicked(w);
                      }}
                    >
                      {w === 'sol' ? '☀ Sol' : '☁ Mulet'}
                    </button>
                  ))}
                </div>
              )}
              <div className="filter-presets">
                <button onClick={() => setLight({ ...light, hour: 8 })}>Morgon</button>
                <button onClick={() => setLight({ ...light, hour: 13 })}>Mitt på dagen</button>
                <button onClick={() => setLight({ ...light, hour: eveningHour(light.month) })}>Kväll</button>
              </div>
              <button
                className="primary"
                onClick={() => {
                  setLightOpen(false);
                  film.start();
                }}
                title="Se hur solen och skuggorna flyttar sig från soluppgång till solnedgång"
              >
                ▶ Spela upp dagen
              </button>
              <button
                onClick={() => {
                  setLightOpen(false);
                  setSunOpen(true);
                }}
              >
                Soltimmar för rum och uteplats …
              </button>
              <div className="light-info">
                {ls.elevation > 0
                  ? `Solen står i ${compassName(ls.azimuth)}, ${Math.round(ls.elevation)}° över horisonten.`
                  : 'Solen har gått ner – lamporna är tända.'}
                {house.north === undefined ? ' (Var norr är har inte valts – uppåt i ritningen antas vara norr.)' : ''}
              </div>
            </div>
          )}
        </div>
        {!walk && (
          <button onClick={() => setPhoto(true)} title="Räkna fram en mycket verklighetstrogen bild från kameran som den står nu">
            📷 Fotobild
          </button>
        )}
        {!walk && (
          <button onClick={() => setTourOpen(true)} title="Gör en film där kameran går runt i huset av sig själv">
            🎬 Rundtur
          </button>
        )}
        {walk && (
          <button
            title="Spara platsen där du står (och hållet du tittar åt) som startpunkt för gå-läget"
            onClick={() => {
              const s = walkLive.s;
              if (!s) return;
              const f = floorAtHeight(house, s.z);
              useStore.getState().applyHouse((h) => ({ ...h, walkStart: { floorId: f.id, p: { ...s.p }, yaw: s.yaw } }));
              setSavedStart(true);
              setTimeout(() => setSavedStart(false), 1800);
            }}
          >
            {savedStart ? '✓ Sparad som start' : '📍 Börja här nästa gång'}
          </button>
        )}
      </div>
      {film.hour !== null && <FilmBar film={film} month={light.month} />}
      {sunOpen && (
        <SunDialog
          month={light.month}
          onMonth={(month) => setLight({ ...pickedLight, month })}
          onPlay={() => {
            setSunOpen(false);
            film.start();
          }}
          onClose={() => setSunOpen(false)}
        />
      )}
      {walking && !tour && <WalkJoystick />}
      {tour && !rec && (
        <TourBar
          run={tour}
          onStop={() => {
            tourLive.playing = false;
            setTour(null);
            resetCamera();
          }}
        />
      )}
      {tourOpen && (
        <TourDialog
          house={house}
          hidden={!!tour && !rec}
          state={tourState}
          onRun={(r) => {
            useStore.getState().setSelection(null);
            setMeasuring(false);
            if (film.hour !== null) film.stop();
            tourLive.t = 0;
            tourLive.playing = !r.record;
            setTourState({ busy: r.record ? { part: 0, left: NaN } : null, file: null, error: null });
            setTour(r);
          }}
          onCancel={() => {
            if (tour) resetCamera();
            setTour(null);
            if (tourState.file) URL.revokeObjectURL(tourState.file.url);
            setTourState({ busy: null, file: null, error: null });
          }}
          onClose={() => {
            if (tourState.file) URL.revokeObjectURL(tourState.file.url);
            setTourState({ busy: null, file: null, error: null });
            setTourOpen(false);
          }}
        />
      )}
      {photo && (
        <PhotoDialog
          onClose={() => setPhoto(false)}
          prepare={async () => {
            // Bilden behöver himlen och himmelsljuset
            useStore.getState().setSelection(null);
            if (!nice) {
              saveQuality('snygg');
              setQuality('snygg');
            }
            await new Promise((r) => setTimeout(r, nice ? 50 : 400));
          }}
        />
      )}
      <div className="view3d-hint" hidden={film.hour !== null || !!tour}>
        {viewer && TOUCH
          ? walk
            ? 'Ringen: gå, även rakt igenom dörrar · dra i bilden: titta runt'
            : 'Dra: snurra · två fingrar: zooma och flytta'
          : measuring
          ? 'Klicka på två ställen för att mäta mellan dem · dra för att snurra kameran som vanligt · klicka på Mät igen för att sluta'
          : walk
          ? 'W A S D eller pilarna: gå och vrid · dra i bilden: titta runt · Shift: spring · Esc: sluta gå'
          : 'Vänster musknapp: snurra · höger: flytta · scroll: zooma' + (viewer ? '' : ' · klicka för att markera')}
      </div>
    </div>
  );
}

const TOUCH = window.matchMedia?.('(pointer: coarse)').matches ?? false;

/** Kort text om vad som syns – namnet på en snabbval om det stämmer, annars antal */
function showSummary(show: Show) {
  const p = SHOW_PRESETS.find((x) => (Object.keys(x.show) as (keyof Show)[]).every((k) => x.show[k] === show[k]));
  if (p) return p.label;
  const n = Object.values(show).filter(Boolean).length;
  return n === 0 ? 'inget' : `${n} delar`;
}

/** Filterlistan: kryssa i vilka delar av huset som ska synas */
function FilterList({ show }: { show: Show }) {
  const { toggleShow, setShow } = useStore.getState();
  return (
    <div className="filter-list">
      <div className="filter-presets">
        {SHOW_PRESETS.map((p) => (
          <button key={p.id} onClick={() => setShow(p.show)}>
            {p.label}
          </button>
        ))}
      </div>
      {SHOW_GROUPS.map((g) => (
        <div key={g.title} className="filter-group">
          <h4>{g.title}</h4>
          {g.items.map((it) => (
            <label key={it.label} className={`check${it.soon ? ' disabled' : ''}`}>
              <input type="checkbox" disabled={it.soon} checked={it.id ? show[it.id] : false} onChange={() => it.id && toggleShow(it.id)} />
              {it.label}
              {it.soon && <small> (kommer)</small>}
            </label>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Placerar kameran snett ovanför huset. Körs när token ändras och när kontrollerna blivit klara. */
/** Ritar om bilden när en textur har laddats klart */
function TextureInvalidator() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    onTextureReady(() => invalidate());
    onPlantTexture(() => invalidate());
    return () => {
      onTextureReady(null);
      onPlantTexture(null);
    };
  }, [invalidate]);
  return null;
}

function CameraRig({ token, center, size, baseY }: { token: number; center: [number, number]; size: number; baseY: number }) {
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null;
  const invalidate = useThree((s) => s.invalidate);
  const camera = useThree((s) => s.camera);
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  useEffect(() => {
    // Smal ruta → backa längre så att hela huset syns
    const d = (size * 1.2) / Math.min(1, Math.max(0.4, aspect));
    const target = new THREE.Vector3(center[0], baseY + 0.8, center[1]);
    camera.position.set(center[0] + d * 0.75, baseY + d * 0.8, center[1] + d);
    camera.lookAt(target);
    if (controls) {
      controls.target.copy(target);
      controls.update();
    }
    invalidate();
  }, [token, controls]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function FloorGroup({
  floor,
  y,
  active,
  cut,
  fillJoist,
  stairsBelow,
  selection,
  show,
  walk,
  open,
  night = 0,
}: {
  /** Dörrar som står öppna (rundturen) */
  open?: Set<string>;
  night?: number;
  floor: Floor;
  y: number;
  active: boolean;
  cut?: number;
  fillJoist: boolean;
  stairsBelow: Point[][];
  selection: ReturnType<typeof useStore.getState>['selection'];
  show: Show;
  walk?: boolean;
}) {
  const house = useStore((s) => s.house);
  const rooms = useMemo(() => detectRooms(floor), [floor]);
  const lowest = sortedFloors(house)[0]?.id === floor.id;
  const slope = useMemo(() => terrain(house), [house]);
  // Väggarna slutar under taket: ytterväggar alltid mot takytan (räknat på väggens yttersida, där taket är lägst),
  // på en vindsvåning även innerväggarna mot innertaket
  const clip = useMemo(() => {
    const rm = roofModel(house);
    const fe = floorElevations(house).get(floor.id) ?? 0;
    const knee = kneeOf(floor);
    return rm
      ? (w: Wall, s: number) => {
          const d = wallDir(w);
          const p = { x: w.a.x + d.x * s, y: w.a.y + d.y * s };
          if (!isOuterKind(w.kind)) {
            if (!knee) return null;
            const z = ceilingAt(rm, floor, fe, p);
            return z === null ? null : z - fe;
          }
          const z = roofOverWall(rm, w, s, fe + 100);
          // En bit under takytan så att väggen inte flimrar igenom den
          return z === null ? null : z - fe - 40;
        }
      : null;
  }, [house, floor]);
  const boxes = useMemo(() => {
    const above = floorAbove(house, floor);
    // Bjälklaget fylls bara ut där våningen ovanför faktiskt finns – en del med en våning slutar vid sin vägghöjd
    const upper = fillJoist && above ? buildingFootprint(above).outer : [];
    const under = (p: Point) =>
      upper.some((poly) => pointInPolygon(p, poly) || poly.some((q, i) => projectOnSegment(p, q, poly[(i + 1) % poly.length]).dist < 250));
    // Under ett förlängt övre tak byggs ytterväggarna upp till takfoten
    const rm = roofModel(house);
    const fe = floorElevations(house).get(floor.id) ?? 0;
    const walls = buildWalls(
      withStairOpenings(house, floor),
      cut,
      (w) =>
        Math.max(
          fillJoist && under({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }) ? JOIST : 0,
          isOuterKind(w.kind) ? extendedWallTop(rm, floor.id, w.a, w.b, fe + w.height) : 0,
        ),
      clip,
      (w) => outwardNormal(w, rooms),
    );
    const stairs = above ? (floor.stairs ?? []).flatMap((st) => buildStair(st, floorToFloor(floor), floor.walls)) : [];
    // Räcken runt öppna schakt längs höga fönster från våningen under
    const below = floorBelow(house, floor);
    const rails = voidRailings(house, below);
    if (rails.length) walls.push(...buildWalls({ ...floor, walls: rails, openings: [] }, cut));
    // Där en vägg på den här våningen inte står på någon vägg under (t.ex. över ett högt rum med en våning)
    // förlängs väggen ner genom bjälklaget, så att golvets kant inte står öppen
    if (below && !lowest) {
      // En innervägg ska täckas helt av väggen under, annars syns en springa bredvid den. Ytterväggar får avvika lite
      const onWall = (p: Point, w: Wall) =>
        below.walls.some((v) => v.kind !== 'racke' && v.kind !== 'oppen' && projectOnSegment(p, v.a, v.b).dist < (isOuterKind(w.kind) ? v.thickness / 2 + 60 : Math.max(0, (v.thickness - w.thickness) / 2) + 5));
      const supported = (w: Wall) => {
        const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
        const n = Math.max(2, Math.ceil(L / 200));
        let ok = 0;
        for (let i = 0; i <= n; i++) if (onWall({ x: w.a.x + ((w.b.x - w.a.x) * i) / n, y: w.a.y + ((w.b.y - w.a.y) * i) / n }, w)) ok++;
        return ok / (n + 1) > 0.5;
      };
      // …men inte över en trappa som går upp genom bjälklaget: där ska det vara fri höjd
      const f2f = floorToFloor(below);
      const holes = (below.stairs ?? []).map((st) => stairGeometry(st, f2f).outline);
      const edge = floor.walls
        .filter((w) => w.kind !== 'racke' && w.kind !== 'oppen')
        .flatMap((w) => {
          // Står väggen mest på en vägg under byggs bara de bitar som sticker ut utanför den
          const mostly = supported(w);
          const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
          const d = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
          const n = { x: -d.y, y: d.x };
          // Bara där väggen själv når in över trappan (en vägg precis intill trapphålet får sin kant)
          const reach = Math.max(0, w.thickness / 2 - 30);
          const blocked = (s: number) => {
            const p = { x: w.a.x + d.x * s, y: w.a.y + d.y * s };
            if (mostly && onWall(p, w)) return true;
            return holes.some((h) => [0, reach, -reach].some((o) => pointInPolygon({ x: p.x + n.x * o, y: p.y + n.y * o }, h)));
          };
          // Dela väggen i de bitar som inte ligger över en trappa
          const parts: Wall[] = [];
          const step = 50;
          let start: number | null = null;
          for (let s = 0; s <= L + 1e-6; s += step) {
            const sc = Math.min(s, L);
            if (!blocked(sc)) {
              if (start === null) start = sc;
            } else if (start !== null) {
              if (sc - step - start > 50) parts.push({ ...w, id: `${w.id}~${parts.length}`, a: { x: w.a.x + d.x * start, y: w.a.y + d.y * start }, b: { x: w.a.x + d.x * (sc - step), y: w.a.y + d.y * (sc - step) } });
              start = null;
            }
          }
          if (start !== null && L - start > 50) parts.push(start === 0 ? w : { ...w, id: `${w.id}~${parts.length}`, a: { x: w.a.x + d.x * start, y: w.a.y + d.y * start } });
          return parts.map((p) => ({ ...p, height: JOIST + 0.3 }));
        });
      if (edge.length)
        walls.push(
          ...buildWalls({ ...floor, walls: edge, openings: [] }).map((bx) => ({
            ...bx,
            key: bx.key + '-bj',
            wallId: bx.wallId?.split('~')[0],
            pos: [bx.pos[0], bx.pos[1] - (JOIST + 0.3) * MM, bx.pos[2]] as [number, number, number],
          })),
        );
    }
    const all = [...(open ? openDoors(walls, floor, open) : walls), ...(show.golv && show.innervagg ? doorSills(floor, lowest ? 15 : JOIST - 5) : []), ...stairs].filter((bx) =>
      bx.kind === 'racke'
        ? show.innervagg
        : bx.part === 'wall'
        ? bx.kind && isOuterKind(bx.kind)
          ? show.yttervagg
          : show.innervagg
        : bx.part === 'stair'
          ? show.trappor
          : show.oppningar,
    );
    if (show.innervagg) return all;
    // Utan innerväggar tas även ytterväggens insida bort: bara fasadskiktet ligger kvar,
    // så att regelverket (och senare el och vatten) syns inifrån
    const skins = new Map<string, { n: Point; shift: number; skin: number; plainSide: 1 | -1 }>();
    for (const w of floor.walls) {
      if (w.kind !== 'yttervagg') continue;
      const n = outwardNormal(w, rooms);
      if (!n) continue;
      const skin = Math.max(20, Math.min(45, (w.thickness - studDepth(w)) / 2 - 2));
      const ln = leftNormal(wallDir(w));
      skins.set(w.id, { n, shift: w.thickness / 2 - skin / 2, skin, plainSide: n.x * ln.x + n.y * ln.y > 0 ? -1 : 1 });
    }
    return all.map((bx) => {
      const sk = bx.part === 'wall' && bx.wallId ? skins.get(bx.wallId) : undefined;
      if (!sk) return bx;
      return {
        ...bx,
        key: bx.key + '-skin',
        plainSide: sk.plainSide,
        pos: [bx.pos[0] + sk.n.x * sk.shift * MM, bx.pos[1], bx.pos[2] + sk.n.y * sk.shift * MM] as [number, number, number],
        size: [bx.size[0], bx.size[1], sk.skin * MM] as [number, number, number],
      };
    });
  }, [floor, cut, fillJoist, house, rooms, show.yttervagg, show.innervagg, show.trappor, show.oppningar, show.golv, open]);
  const selRoom = selection?.kind === 'room' ? roomAt(rooms, selection.at) : null;
  const lowerRooms = useMemo(() => {
    const b = floorBelow(house, floor);
    return b ? detectRooms(b) : [];
  }, [house, floor]);
  const sides = useMemo(() => wallSideMaterials(house, floor, rooms, lowerRooms), [house, floor, rooms, lowerRooms]);
  return (
    <group position={[0, y, 0]}>
      {show.golv && lowest && (floor.foundations ?? []).map((f) => <FoundationMesh key={f.id} f={f} selected={selection?.kind === 'foundation' && selection.id === f.id} floorId={floor.id} />)}
      {show.golv && rooms.filter((r) => r.type !== 'luftrum').map((r) => (
        <RoomFloor
          key={r.key}
          room={r}
          selected={selRoom?.key === r.key}
          holes={stairsBelow}
          floorId={floor.id}
          dim={!active}
          ceiling={!lowest && show.innervagg}
          material={getMaterial(house, r.tag?.floorMat ?? roomDefaultMats(r.type).golv)}
        />
      ))}
      {/* Det markerade och glaset ritas bit för bit, allt annat ihopslaget till en kropp per material */}
      {boxes.filter((bx) => bx.part === 'glass' || isSelected(bx, selection)).map((bx) => (
        <BoxMesh key={bx.key} b={bx} selected={isSelected(bx, selection)} floorId={floor.id} sides={bx.wallId ? sides.get(bx.wallId) : undefined} />
      ))}
      <MergedBoxes boxes={boxes} selection={selection} floorId={floor.id} sides={sides} />
      {/* Golvlister och taklister */}
      {show.innervagg && <InteriorTrim house={house} floor={floor} rooms={rooms} cut={cut} />}
      {/* Fönsterbleck, foder, fönsterbänkar, handtag, sockel, knutbrädor och entrélampa */}
      {show.innervagg && (
        <FacadeDetails house={house} floor={floor} rooms={rooms} lowest={lowest} show={{ outer: show.yttervagg, inner: show.innervagg, openings: show.oppningar }} cut={cut} clip={clip} night={night} open={open} />
      )}
      {show.mobler && !anyConstruction(show) && <EquipMeshes floorId={floor.id} selection={selection} />}
      {(floor.furniture ?? []).filter((fu) => show.mobler || furnDef(fu.type)?.outdoor).map((fu) => (
        <FurnitureMesh key={fu.id} f={fu} selected={(selection?.kind === 'furniture' && selection.id === fu.id) || (selection?.kind === 'multi' && selection.items.some((i) => i.kind === 'furniture' && i.id === fu.id))} floorId={floor.id} ground={furnDef(fu.type)?.outdoor && Math.abs(y) < 0.01 ? slope : null} />
      ))}
    </group>
  );
}

function isSelected(b: Box, sel: ReturnType<typeof useStore.getState>['selection']) {
  if (!sel) return false;
  if (sel.kind === 'wall') return b.part === 'wall' && b.wallId === sel.id;
  if (sel.kind === 'opening') return !!b.openingId && b.openingId === sel.id;
  if (sel.kind === 'stair') return !!b.stairId && b.stairId === sel.id;
  if (sel.kind === 'multi')
    return sel.items.some((i) => (i.kind === 'wall' && b.part === 'wall' && b.wallId === i.id) || (i.kind === 'stair' && b.stairId === i.id));
  return false;
}

type WallSides = { left: MaterialDef; right: MaterialDef };

/** Formen för en väggbit, dörr eller karm. Delad låda (1 × 1 × 1) när den bara behöver skalas. */
/**
 * Ögat vänjer sig: inne i huset är det mycket mindre ljus än ute, så kameran ställer upp exponeringen
 * (som en riktig kamera eller ögat) när den är innanför väggarna, och ner igen ute. Mjukt, på ungefär en halv sekund.
 */
function EyeAdapt({ house, night }: { house: House; night: number }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const inside = useMemo(() => {
    const polys = houseFootprint(house).outer;
    const el = floorElevations(house);
    const topMm = Math.max(...house.floors.map((f) => (el.get(f.id) ?? 0) + Math.max(2400, ...f.walls.map((w) => w.height))));
    return (x: number, y: number, z: number) => y < topMm * MM && y > -3 && polys.some((p) => pointInPolygon({ x: x / MM, y: z / MM }, p));
  }, [house]);
  useEffect(() => () => {
    gl.toneMappingExposure = 1;
  }, [gl]);
  useFrame(({ camera }, dt) => {
    const p = camera.position;
    // Inne: ljusare på dagen, nästan som ute på natten (då lyser lamporna)
    const want = inside(p.x, p.y, p.z) ? 1 + 0.75 * (1 - Math.min(1, night)) : 1;
    const cur = gl.toneMappingExposure;
    if (Math.abs(want - cur) < 0.005) {
      if (cur !== want) gl.toneMappingExposure = want;
      return;
    }
    gl.toneMappingExposure = cur + (want - cur) * Math.min(1, dt * 6);
    invalidate();
  });
  return null;
}

function boxShape(b: Box, textured: boolean): THREE.BufferGeometry {
  return b.face ? faceGeo(b.face, b.size[2]) : b.prism ? prismGeo(b.prism.pts, b.prism.h1 - b.prism.h0) : textured ? texturedBox(b.size[0], b.size[1], b.size[2], b.u ?? 0, b.pos[1]) : boxGeo;
}

/** Material: ett för hela biten, eller ett per sida (+x, −x, +y (ovansida), −y, +z (vänster sida), −z (höger sida)) */
function boxMaterials(b: Box, selected: boolean, sides?: WallSides): THREE.Material | THREE.Material[] {
  if (b.part === 'glass') return mat.glass;
  if (b.part === 'door') return selected ? mat.selected : mat.door;
  if (b.part === 'frame') return selected ? mat.selected : mat.frame;
  if (b.part === 'stair') return selected ? mat.selected : mat.stair;
  if (selected) return [mat.selected, mat.selected, mat.top, mat.selected, mat.selected, mat.selected];
  if (sides) {
    const L = b.plainSide === 1 ? mat.windbreak : threeMaterial(sides.left);
    const R = b.plainSide === -1 ? mat.windbreak : threeMaterial(sides.right);
    // Ändarna syns vid ytterhörnen – ge dem fasaden om väggen vetter ut
    const E = sides.right.category === 'fasad' ? R : L;
    return [E, E, mat.top, E, L, R];
  }
  const side = b.kind && isOuterKind(b.kind) ? mat.outer : mat.inner;
  return [side, side, mat.top, side, side, side];
}

/** Hörnbitar: ovansida/undersida (grupp 0) som väggarnas ovansida, sidorna (grupp 1) i väggsidans material */
const prismMaterials = (b: Box, m: THREE.Material | THREE.Material[]) => (Array.isArray(m) ? (b.prismSide ? [mat.top, b.prismSide === 1 ? m[4] : m[5]] : m[0]) : m);

function selectBox(e: ThreeEvent<MouseEvent>, b: Box, floorId: string) {
  e.stopPropagation();
  if (e.delta > 4) return; // det var ett kameradrag, inte ett klick
  const s = useStore.getState();
  if (s.floorId !== floorId) s.setFloor(floorId);
  if (b.stairId) s.setSelection({ kind: 'stair', id: b.stairId });
  else if (b.openingId) s.setSelection({ kind: 'opening', id: b.openingId });
  else if (b.wallId) s.setSelection({ kind: 'wall', id: b.wallId });
}

/**
 * Alla väggbitar, karmar, dörrar och trappsteg på våningen ihopslagna till en kropp per material –
 * några få saker för grafikkortet att rita i stället för hundratals. owner säger vilken bit varje triangel hör till.
 */
function MergedBoxes({ boxes, selection, floorId, sides }: { boxes: Box[]; selection: ReturnType<typeof useStore.getState>['selection']; floorId: string; sides: Map<string, WallSides> }) {
  const merged = useMemo(() => {
    const by = new Map<THREE.Material, { pos: number[]; nor: number[]; uv: number[]; owner: Box[] }>();
    const m4 = new THREE.Matrix4(), n3 = new THREE.Matrix3(), v = new THREE.Vector3();
    for (const b of boxes) {
      if (b.part === 'glass' || isSelected(b, selection)) continue;
      const sd = b.wallId ? sides.get(b.wallId) : undefined;
      const textured = b.part === 'wall' && !!sd;
      const g = boxShape(b, textured);
      const ms = b.prism ? prismMaterials(b, boxMaterials(b, false, sd)) : boxMaterials(b, false, sd);
      const one = b.prism || b.face || textured;
      if (b.prism) m4.makeRotationX(-Math.PI / 2).setPosition(0, b.prism.h0 * MM, 0);
      else m4.compose(new THREE.Vector3(...b.pos), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rotY), one ? new THREE.Vector3(1, 1, 1) : new THREE.Vector3(...b.size));
      n3.getNormalMatrix(m4);
      const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
      const total = g.index ? g.index.count : P.count;
      const groups = Array.isArray(ms) ? g.groups : [{ start: 0, count: total, materialIndex: 0 }];
      for (const gr of groups) {
        const m = Array.isArray(ms) ? ms[gr.materialIndex ?? 0] : ms;
        let t = by.get(m);
        if (!t) by.set(m, (t = { pos: [], nor: [], uv: [], owner: [] }));
        const end = Math.min(total, gr.start + gr.count);
        for (let k = gr.start; k < end; k++) {
          const i = g.index ? g.index.getX(k) : k;
          v.fromBufferAttribute(P, i).applyMatrix4(m4);
          t.pos.push(v.x, v.y, v.z);
          v.fromBufferAttribute(N, i).applyMatrix3(n3).normalize();
          t.nor.push(v.x, v.y, v.z);
          t.uv.push(U.getX(i), U.getY(i));
          if ((k - gr.start) % 3 === 0) t.owner.push(b);
        }
      }
      if (g !== boxGeo) g.dispose();
    }
    return [...by].map(([m, t]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(t.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(t.uv, 2));
      return { m, g, owner: t.owner };
    });
  }, [boxes, selection, sides]);
  useEffect(() => () => merged.forEach((x) => x.g.dispose()), [merged]);
  return (
    <>
      {merged.map((x) => (
        <mesh
          key={x.m.uuid}
          geometry={x.g}
          material={x.m}
          castShadow
          receiveShadow
          onClick={(e) => {
            const b = x.owner[e.faceIndex ?? -1];
            if (b) selectBox(e, b, floorId);
          }}
        />
      ))}
    </>
  );
}

function BoxMesh({
  b,
  selected,
  floorId,
  sides,
}: {
  b: Box;
  selected: boolean;
  floorId: string;
  sides?: { left: MaterialDef; right: MaterialDef };
}) {
  const textured = b.part === 'wall' && !!sides;
  const geometry = useMemo(
    () => boxShape(b, textured),
    [b.face, b.prism, textured, b.size[0], b.size[1], b.size[2], b.u, b.pos[1]], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => () => {
    if (geometry !== boxGeo) geometry.dispose();
  }, [geometry]);
  const materials = useMemo(() => boxMaterials(b, selected, sides), [b.part, b.kind, b.plainSide, selected, sides]); // eslint-disable-line react-hooks/exhaustive-deps
  const onClick = (e: ThreeEvent<MouseEvent>) => selectBox(e, b, floorId);

  if (b.face)
    return (
      <mesh
        geometry={geometry}
        material={Array.isArray(materials) ? materials : [materials, materials, materials, materials, materials, materials]}
        position={b.pos}
        rotation={[0, b.rotY, 0]}
        castShadow={b.part !== 'glass'}
        receiveShadow
        onClick={onClick}
      />
    );
  if (b.prism)
    return (
      <mesh
        geometry={geometry}
        material={prismMaterials(b, materials)}
        position={[0, b.prism.h0 * MM, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        castShadow
        receiveShadow
        onClick={onClick}
      />
    );
  return (
    <mesh
      geometry={geometry}
      material={materials}
      position={b.pos}
      rotation={[0, b.rotY, 0]}
      scale={textured ? 1 : b.size}
      castShadow={b.part !== 'glass'}
      receiveShadow
      onClick={onClick}
    />
  );
}

const concrete = new THREE.MeshStandardMaterial({ color: '#c9c6bf', roughness: 0.95 });

/** Egen grund i "färdigt hus": betongytan (plattor) eller plintarnas toppar */
function FoundationMesh({ f, selected, floorId }: { f: import('../model/types').Foundation; selected: boolean; floorId: string }) {
  const geos = useMemo(() => {
    if (f.kind === 'plintar')
      return plintPoints(f).map((p) => ({
        g: prismGeo([{ x: p.x - 150, y: p.y - 150 }, { x: p.x + 150, y: p.y - 150 }, { x: p.x + 150, y: p.y + 150 }, { x: p.x - 150, y: p.y + 150 }], 70),
        y: -0.02,
      }));
    // Husets isolerade platta ligger i golvnivå, den oisolerade lite under
    return [{ g: prismGeo(foundationPoly(f), 100), y: f.kind === 'platta' ? -0.098 : -0.106 }];
  }, [f]);
  useEffect(() => () => geos.forEach((x) => x.g.dispose()), [geos]);
  return (
    <>
      {geos.map((x, i) => (
        <mesh
          key={i}
          geometry={x.g}
          material={selected ? mat.selected : concrete}
          position={[0, x.y, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
          onClick={(e) => {
            e.stopPropagation();
            if (e.delta > 4) return;
            const s = useStore.getState();
            if (s.floorId !== floorId) s.setFloor(floorId);
            s.setSelection({ kind: 'foundation', id: f.id });
          }}
        />
      ))}
    </>
  );
}

/**
 * Marken (gräset): en stor yta runt huset med hål över källaren och där en källartrappa går ner,
 * och låga stödmurar runt en utvändig nedgång.
 */
function Ground({ house, center, visible }: { house: House; center: [number, number]; visible: boolean }) {
  const cut = useMemo(() => groundCut(house), [house]);
  const slope = useMemo(() => terrain(house), [house]);
  const geo = useMemo(() => {
    const S = 400000; // 400 m åt varje håll – kanten försvinner i diset vid horisonten
    const cx = center[0] / MM;
    const cy = center[1] / MM;
    const outer: Point[] = [
      { x: cx - S, y: cy - S },
      { x: cx + S, y: cy - S },
      { x: cx + S, y: cy + S },
      { x: cx - S, y: cy + S },
    ];
    const v = (p: Point) => new THREE.Vector2(p.x, p.y);
    const holes = cut.cellars.map((c) => (polygonArea(c) > 0 ? c.slice().reverse() : c));
    const all = [...outer, ...holes.flat()];
    const tris = THREE.ShapeUtils.triangulateShape(outer.map(v), holes.map((h) => h.map(v)));
    let pieces = tris.map((t) => t.map((i) => all[i]));
    for (const c of cut.stairs) pieces = pieces.flatMap((p) => convexMinus(p, c));
    // Lutande mark: ytan delas tvärs lutningen så att den kan böja sig
    if (slope)
      for (const t of slope.breaks) {
        const a = { x: slope.u.x * t, y: slope.u.y * t };
        const q = { x: a.x - slope.u.y, y: a.y + slope.u.x };
        pieces = pieces.flatMap((p) => [halfPlane(p, a, q, 1), halfPlane(p, a, q, -1)]).filter((p) => p.length >= 3 && Math.abs(polygonArea(p)) > 1);
      }
    const pos: number[] = [];
    const nor: number[] = [];
    for (const p of pieces)
      for (let i = 1; i + 1 < p.length; i++) {
        let [A, B, C] = [p[0], p[i], p[i + 1]];
        if ((B.x - A.x) * -(C.y - A.y) - -(B.y - A.y) * (C.x - A.x) < 0) [B, C] = [C, B];
        for (const q of [A, B, C]) {
          pos.push(q.x * MM, -q.y * MM, slope ? slope.at(q) * MM : 0);
          const g = slope ? slope.grade(q) : 0;
          const l = Math.hypot(g, 1);
          nor.push(slope ? (-g * slope.u.x) / l : 0, slope ? (g * slope.u.y) / l : 0, 1 / l);
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    // Texturkoordinater i meter (gräsets bild upprepas efter sin storlek)
    const uv: number[] = [];
    for (let i = 0; i < pos.length; i += 3) uv.push(pos[i], pos[i + 1]);
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    return g;
  }, [cut, center, slope]);
  useEffect(() => () => geo.dispose(), [geo]);
  const wallMat = useMemo(() => colorMaterial('#b9b8b2'), []);
  return (
    <group visible={visible} userData={{ ute: true }}>
      <mesh
        geometry={geo}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.01, 0]}
        receiveShadow
        material={threeMaterial(GROUND_MATERIALS.gras)}
        onClick={(e) => {
          e.stopPropagation();
          useStore.getState().setSelection(null);
        }}
      />
      {cut.walls.map((w, i) => {
        const t = GROUND_WALL.thickness;
        const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
        const mx = (w.a.x + w.b.x) / 2 + (w.out.x * t) / 2;
        const my = (w.a.y + w.b.y) / 2 + (w.out.y * t) / 2;
        const ang = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
        return (
          <mesh
            key={i}
            position={[mx * MM, ((w.z0 + w.z1) / 2) * MM, my * MM]}
            rotation={[0, -ang, 0]}
            material={wallMat}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[(L + 2 * t) * MM, (w.z1 - w.z0) * MM, t * MM]} />
          </mesh>
        );
      })}
    </group>
  );
}

/** Teknik (fördelarskåp, elcentral, aggregat, värmepump …) som enkla lådor i det färdiga huset. Klick markerar. */
function EquipMeshes({ floorId, selection }: { floorId: string; selection: ReturnType<typeof useStore.getState>['selection'] }) {
  const house = useStore((s) => s.house);
  const later = useDeferredValue(house);
  const list = useMemo(() => equipmentOf(later).filter((e) => e.floorId === floorId), [later, floorId]);
  const elev = useMemo(() => floorElevations(later), [later]);
  const base = elev.get(floorId) ?? 0;
  return (
    <>
      {list.map((e) => {
        const sel = selection?.kind === 'equip' && selection.key === e.key;
        const h = (e.z1 - e.z0) * MM;
        // Delarna har höjd över nollnivån – i våningens grupp räknas den från golvet
        const z0 = e.z0 > base - 1 ? e.z0 - base : e.z0;
        const ang = Math.atan2(e.along.y, e.along.x);
        return (
          <mesh
            key={e.key}
            geometry={e.round ? cylGeo : boxGeo}
            material={sel ? mat.selected : colorMaterial(e.color)}
            position={[e.c.x * MM, (z0 * MM) + h / 2, e.c.y * MM]}
            rotation={[0, -ang, 0]}
            scale={[e.w * MM, h, e.d * MM]}
            castShadow
            receiveShadow
            onClick={(ev) => {
              ev.stopPropagation();
              if (ev.delta > 4) return;
              const s = useStore.getState();
              if (s.floorId !== floorId) s.setFloor(floorId);
              s.setSelection({ kind: 'equip', key: e.key });
            }}
          />
        );
      })}
    </>
  );
}

/** Uppfarter på tomten: ytan, en planterad ö och kantsten. Klick markerar uppfarten. */
function PavingMeshes({ house, selection }: { house: House; selection: ReturnType<typeof useStore.getState>['selection'] }) {
  const gf = groundFloorOf(house);
  const list = pavingSorted(gf?.paving);
  return (
    <group userData={{ ute: true }}>
      {list.map((p) => (
        <PavingMesh key={p.id} p={p} floorId={gf!.id} selected={selection?.kind === 'paving' && selection.id === p.id} />
      ))}
    </group>
  );
}

function PavingMesh({ p, floorId, selected }: { p: Paving; floorId: string; selected: boolean }) {
  const shape = useMemo(() => pavingShape(p), [p]);
  const v = (q: Point) => new THREE.Vector2(q.x * MM, -q.y * MM);
  const geo = useMemo(() => {
    const ccw = (pts: Point[], wantCcw: boolean) => ((polygonArea(pts) < 0) === wantCcw ? pts.slice().reverse() : pts);
    const sh = new THREE.Shape(ccw(shape.outer, true).map(v));
    for (const h of shape.holes) sh.holes.push(new THREE.Path(ccw(h, false).map(v)));
    return new THREE.ShapeGeometry(sh, 6);
  }, [shape]); // eslint-disable-line react-hooks/exhaustive-deps
  const islands = useMemo(() => shape.holes.map((h) => new THREE.ExtrudeGeometry(new THREE.Shape(h.map(v)), { depth: 0.12, bevelEnabled: false })), [shape]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    geo.dispose();
    islands.forEach((g) => g.dispose());
  }, [geo, islands]);
  const edges = useMemo(() => {
    if (p.edge === false) return [];
    const out: { pos: [number, number, number]; len: number; ang: number }[] = [];
    for (const l of shape.edges)
      for (let i = 1; i < l.length; i++) {
        const a = l[i - 1];
        const b = l[i];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 1) continue;
        out.push({ pos: [((a.x + b.x) / 2) * MM, 0.04, ((a.y + b.y) / 2) * MM], len: (len + 40) * MM, ang: -Math.atan2(b.y - a.y, b.x - a.x) });
      }
    return out;
  }, [shape, p.edge]);
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 4) return;
    const s = useStore.getState();
    if (s.floorId !== floorId) s.setFloor(floorId);
    s.setSelection({ kind: 'paving', id: p.id });
  };
  return (
    <group>
      <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, pavingLift(p.mat), 0]} receiveShadow material={selected ? mat.selected : threeMaterial(GROUND_MATERIALS[p.mat])} onClick={onClick} />
      {islands.map((g, i) => (
        <mesh key={i} geometry={g} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} material={colorMaterial(ISLAND_COLOR)} castShadow receiveShadow onClick={onClick} />
      ))}
      {edges.map((e, i) => (
        <mesh key={'k' + i} geometry={boxGeo} position={e.pos} rotation={[0, e.ang, 0]} scale={[e.len, 0.08, 0.1]} material={colorMaterial(EDGE_COLOR)} receiveShadow onClick={onClick} />
      ))}
    </group>
  );
}

/** Vitt innertak sett underifrån (golvets yta vänd nedåt) */
const underCeiling = ceilingMaterial(THREE.BackSide);

function RoomFloor({
  room,
  selected,
  holes,
  floorId,
  dim,
  material,
  ceiling,
}: {
  ceiling?: boolean;
  room: Room;
  selected: boolean;
  holes: Point[][];
  floorId: string;
  dim: boolean;
  material: MaterialDef | null;
}) {
  const geo = useMemo(() => {
    const v = (p: Point) => new THREE.Vector2(p.x * MM, -p.y * MM);
    // Trapphål från våningen under (trappans konvexa delar). Golvet delas i trianglar, och trappdelarna
    // dras bort från varje triangel – det fungerar för alla rumsformer och för trappor som bara delvis
    // ligger under rummet (t.ex. en L-trappa vars första lopp står i ett luftrum).
    const box = (pts: Point[]) => [Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y))];
    const [rx0, rx1, ry0, ry1] = box(room.inner);
    const cuts = holes.filter((h) => {
      const [x0, x1, y0, y1] = box(h);
      return x1 > rx0 && x0 < rx1 && y1 > ry0 && y0 < ry1;
    });
    if (cuts.length) {
      const ccw = polygonArea(room.inner) > 0 ? room.inner : room.inner.slice().reverse();
      const tris = THREE.ShapeUtils.triangulateShape(ccw.map(v), []);
      let pieces = tris.map((t) => t.map((i) => ccw[i]));
      for (const c of cuts) pieces = pieces.flatMap((p) => convexMinus(p, c));
      const pos: number[] = [];
      for (const p of pieces)
        for (let i = 1; i + 1 < p.length; i++) {
          // Varje triangel ska vända uppåt (rummet kan vara ritat åt båda hållen)
          let [A, B, C] = [p[0], p[i], p[i + 1]];
          if ((B.x - A.x) * -(C.y - A.y) - -(B.y - A.y) * (C.x - A.x) < 0) [B, C] = [C, B];
          for (const q of [A, B, C]) pos.push(q.x * MM, -q.y * MM, 0);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(pos.filter((_, i) => i % 3 !== 2), 2));
      g.computeVertexNormals();
      return g;
    }
    const shape = new THREE.Shape(room.inner.map(v));
    return new THREE.ShapeGeometry(shape);
  }, [room.inner, holes]);
  useEffect(() => () => geo.dispose(), [geo]);
  const color = selected ? '#bcd2f7' : roomTypeInfo(room.type).color;

  return (
    <>
    <mesh
      geometry={geo}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, 0.005, 0]}
      receiveShadow
      onClick={(e) => {
        e.stopPropagation();
        if (e.delta > 4) return;
        const s = useStore.getState();
        if (s.floorId !== floorId) s.setFloor(floorId);
        s.setSelection({ kind: 'room', at: room.label });
      }}
    >
      {material && !selected ? (
        <primitive object={threeMaterial(material, { rotation: room.tag?.floorRot })} attach="material" />
      ) : (
        <meshStandardMaterial color={color} roughness={0.85} />
      )}
    </mesh>
    {/* Innertak för våningen under: samma yta, vit, sedd underifrån */}
    {ceiling && <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -JOIST * MM, 0]} material={underCeiling} receiveShadow />}
    </>
  );
}

function FurnitureMesh({ f, selected, floorId, ground }: { f: Furniture; selected: boolean; floorId: string; ground?: ReturnType<typeof terrain> }) {
  // Saker ute följer markens lutning: långa (staket, häck, bil) lutar med, träd och buskar står rakt
  const place = useMemo(() => {
    const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (-f.rotation * Math.PI) / 180);
    // Saker på väggen eller ovanpå andra möbler
    if (!ground) return { y: (f.z ?? 0) * MM, q: yaw };
    const r = (f.rotation * Math.PI) / 180;
    const end = (lx: number, ly: number) => ground.at({ x: f.center.x + lx * Math.cos(r) - ly * Math.sin(r), y: f.center.y + lx * Math.sin(r) + ly * Math.cos(r) });
    const zx = [end(-f.w / 2, 0), end(f.w / 2, 0)], zy = [end(0, -f.d / 2), end(0, f.d / 2)];
    if (Math.max(f.w, f.d) < 1500 || /trad|gran/.test(f.type)) return { y: ground.at(f.center) * MM, q: yaw };
    const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(f.d > 1000 ? -Math.atan2(zy[1] - zy[0], f.d) : 0, 0, Math.atan2(zx[1] - zx[0], f.w)));
    return { y: ((f.w >= f.d ? zx[0] + zx[1] : zy[0] + zy[1]) / 2) * MM, q: yaw.multiply(tilt) };
  }, [f, ground]);
  const parts = useMemo(() => scaledParts(f), [f]);
  const plant = !!furnDef(f.type)?.plant;
  // Möbelns delar slås ihop till en kropp per material (färre saker för grafikkortet att rita).
  // Speglar ritas för sig.
  const { merged, mirrors, tiles } = useMemo(() => {
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const mirrors: { w: number; h: number; pos: [number, number, number] }[] = [];
    const tiles: { id: string; w: number; h: number; pos: [number, number, number]; rotY: number }[] = [];
    const m4 = new THREE.Matrix4();
    for (const p of parts) {
      const h = (p.z1 - p.z0) * MM;
      if (h <= 0) continue;
      if (p.c === 'mirror' && !selected) {
        mirrors.push({ w: p.w * MM, h, pos: [p.x * MM, ((p.z0 + p.z1) / 2) * MM, (p.y + p.d / 2 + 1) * MM] });
        continue;
      }
      // Yta med ett av appens material (kakel bakom köksbänken): en platta som vetter framåt, eller åt sidan om den är smal
      if (p.c.startsWith('tex:')) {
        const side = p.w < p.d;
        const zc = ((p.z0 + p.z1) / 2) * MM;
        if (side) tiles.push({ id: p.c.slice(4), w: p.d * MM, h, rotY: p.x < 0 ? Math.PI / 2 : -Math.PI / 2, pos: [(p.x + (p.x < 0 ? p.w / 2 : -p.w / 2) + (p.x < 0 ? 1 : -1)) * MM, zc, p.y * MM] });
        else tiles.push({ id: p.c.slice(4), w: p.w * MM, h, rotY: 0, pos: [p.x * MM, zc, (p.y + p.d / 2 + 1) * MM] });
        continue;
      }
      // Växternas gröna delar blir lövverk
      const leaf = plant && p.c === 'main' && (p.s === 'ball' || p.s === 'cone' || p.s === 'box');
      // Lådor får rundade kanter: angivet mått eller en liten avrundning efter storleken
      const minDim = Math.min(p.w, p.d, p.z1 - p.z0);
      const r = p.s === 'box' && !leaf ? Math.min(p.r ?? Math.min(10, minDim * 0.2), minDim * 0.49) : 0;
      const m =
        p.c === 'glass' ? colorMaterial('', true) : p.c === 'mirror' ? colorMaterial('#c8ccce') : selected && p.c === 'main' ? mat.selected : leaf ? leafMaterial(f.color) : colorMaterial(p.c === 'main' ? f.color : p.c);
      const base = leaf
        ? p.s === 'ball' ? leafBallGeo : p.s === 'cone' ? leafConeGeo : leafBoxGeo
        : r >= 1 ? roundBox(p.w * MM, h, p.d * MM, r * MM)
        : p.s === 'cyl' ? cylGeo : p.s === 'ball' ? ballGeo : p.s === 'cone' ? coneGeo : p.s === 'wheel' ? wheelGeo : p.s === 'disc' ? discGeo : boxGeo;
      const scale = r >= 1 ? new THREE.Vector3(1, 1, 1) : new THREE.Vector3(p.w * MM, h, p.d * MM);
      m4.compose(new THREE.Vector3(p.x * MM, ((p.z0 + p.z1) / 2) * MM, p.y * MM), new THREE.Quaternion(), scale);
      // Alla bitar som samma sort (utan index) så att de går att slå ihop
      const c = base.clone().applyMatrix4(m4);
      const g = c.index ? c.toNonIndexed() : c;
      if (g !== c) c.dispose();
      if (!byMat.has(m)) byMat.set(m, []);
      byMat.get(m)!.push(g);
    }
    const merged: { m: THREE.Material; g: THREE.BufferGeometry }[] = [];
    for (const [m, list] of byMat) {
      const g = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (g) {
        merged.push({ m, g });
        if (list.length > 1) list.forEach((x) => x.dispose());
      } else for (const x of list) merged.push({ m, g: x });
    }
    return { merged, mirrors, tiles };
  }, [parts, plant, selected, f.color]);
  useEffect(() => () => merged.forEach((x) => x.g.dispose()), [merged]);
  const model = furnModel(f);
  const coded = (
    <>
      {merged.map((x, i) => (
        <mesh key={i} geometry={x.g} material={x.m} castShadow={!(x.m as THREE.MeshStandardMaterial).transparent} receiveShadow />
      ))}
      {mirrors.map((x, i) => (
        <MirrorPlane key={'m' + i} w={x.w} h={x.h} pos={x.pos} />
      ))}
      {tiles.map((x, i) => (
        <TilePlane key={'t' + i} {...x} selected={selected} />
      ))}
    </>
  );
  return (
    <group
      position={[f.center.x * MM, place.y, f.center.y * MM]}
      quaternion={place.q}
      userData={{ ute: !!furnDef(f.type)?.outdoor }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.delta > 4) return;
        const s = useStore.getState();
        if (s.floorId !== floorId) s.setFloor(floorId);
        s.setSelection({ kind: 'furniture', id: f.id });
      }}
    >
      {isPbr() && PLANT_TYPES.has(f.type) ? (
        // Riktig växt med löv och bark (snygg bild)
        <PlantMesh f={f} selected={selected} />
      ) : model ? (
        // Färdig 3D-modell: den byggda möbeln visas medan modellen laddas, och om den inte går att ladda
        <ModelBoundary fallback={coded}>
          <Suspense fallback={coded}>
            <GltfFurniture f={f} m={model} selected={selected} />
          </Suspense>
        </ModelBoundary>
      ) : (
        coded
      )}
    </group>
  );
}

/**
 * Skorstenar från kaminer och eldstäder: rakt upp genom de synliga våningarna och – när taket visas –
 * ut genom taket till mynningen. Klick markerar eldstaden.
 */
function Chimneys({ house, visible, active, cut, roofShown }: { house: House; visible: Floor[]; active: Floor; cut?: number; roofShown: boolean }) {
  const elev = useMemo(() => floorElevations(house), [house]);
  const list = useMemo(() => chimneys(house), [house]);
  const ids = new Set(visible.map((f) => f.id));
  const pieces: { key: string; c: Chimney; z0: number; z1: number; color: string; wider?: number }[] = [];
  for (const c of list) {
    const path = [c.floor, ...c.through].filter((f) => ids.has(f.id));
    if (!path.length) continue;
    const lastVis = path[path.length - 1];
    let z1 = lastVis.id === c.last.id ? (roofShown ? c.top : (c.roofZ ?? c.top)) : (elev.get(lastVis.id) ?? 0) + floorToFloor(lastVis);
    if (cut !== undefined && path.some((f) => f.id === active.id)) z1 = Math.min(z1, (elev.get(active.id) ?? 0) + cut);
    const ceil1 = (elev.get(c.floor.id) ?? 0) + floorToFloor(c.floor);
    const roofZ = c.roofZ ?? Infinity;
    const stal = c.kind === 'stal';
    const seg = (key: string, a: number, b: number, color: string, wider?: number) => b - a > 1 && pieces.push({ key: c.f.id + "-" + key, c, z0: a, z1: b, color, wider });
    seg('rum', c.z0, Math.min(z1, ceil1, roofZ), stal ? '#2a2a2b' : '#ddd6ca');
    seg('inne', ceil1, Math.min(z1, roofZ), stal ? '#9ea4a9' : '#d8d2c8');
    seg('ute', roofZ, z1, stal ? '#b9bec3' : '#8b4a3c');
    // Plåt runt skorstenen där den går ut genom taket
    if (roofShown && c.roofZ !== null && z1 > c.roofZ + 150) seg('plat', c.roofZ - 40, c.roofZ + 110, '#3a3d40', 1.22);
    if (z1 >= c.top - 1) seg('huv', c.top, c.top + (stal ? 120 : 60), stal ? '#6f757a' : '#3a3d40', stal ? 1.5 : 1.15);
  }
  return (
    <>
      {pieces.map((p) => {
        const s = p.c.size * (p.wider ?? 1) * MM;
        const h = (p.z1 - p.z0) * MM;
        return (
          <mesh
            key={p.key}
            geometry={p.c.kind === 'stal' ? cylGeo : boxGeo}
            material={colorMaterial(p.color)}
            position={[p.c.center.x * MM, ((p.z0 + p.z1) / 2) * MM, p.c.center.y * MM]}
            rotation={[0, (-p.c.f.rotation * Math.PI) / 180, 0]}
            scale={[s, h, s]}
            castShadow
            receiveShadow
            onClick={(e) => {
              e.stopPropagation();
              if (e.delta > 4) return;
              const st = useStore.getState();
              if (st.floorId !== p.c.floor.id) st.setFloor(p.c.floor.id);
              st.setSelection({ kind: 'furniture', id: p.c.f.id });
            }}
          />
        );
      })}
    </>
  );
}

/** Tak från takmotorn: takytor och gavlar som egna geometrier, UV i meter */
/** Takkupornas väggar inifrån (som innerväggarna) */
const dormerInsideMat = new THREE.MeshStandardMaterial({ color: '#f3f1ec', roughness: 0.95, side: THREE.DoubleSide });

function RoofMesh({ polys, roofMat, wallMat, profile }: { polys: RoofPoly[]; roofMat: THREE.Material; wallMat: THREE.Material; profile?: RoofProfile }) {
  const geos = useMemo(() => {
    const make = (kind: RoofPoly['kind']) => {
      const pos: number[] = [];
      const uv: number[] = [];
      for (const p of polys.filter((x) => x.kind === kind)) {
        const V = p.pts.map((q) => new THREE.Vector3(q.x * MM, q.z * MM, q.y * MM));
        const n = new THREE.Vector3().crossVectors(V[1].clone().sub(V[0]), V[2].clone().sub(V[0])).normalize();
        const a = new THREE.Vector3(p.along.x, 0, p.along.y);
        let w = new THREE.Vector3().crossVectors(n, a);
        if (w.lengthSq() < 1e-6) w = new THREE.Vector3(0, 1, 0);
        w.normalize();
        // Väggar (gavlar): u längs planet, v = höjd
        const uAxis = kind === 'wall' ? new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), n).normalize() : a;
        const vAxis = kind === 'wall' ? new THREE.Vector3(0, 1, 0) : w;
        for (let i = 1; i + 1 < V.length; i++)
          for (const P of [V[0], V[i], V[i + 1]]) {
            pos.push(P.x, P.y, P.z);
            uv.push(P.dot(uAxis), P.dot(vAxis));
          }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return g;
    };
    // Takkupornas väggar får en vit insida en bit innanför fasaden
    const pos: number[] = [];
    for (const p of polys) {
      if (!p.inside) continue;
      const off = (q: { x: number; y: number; z: number }) => new THREE.Vector3((q.x + p.inside!.x * 30) * MM, q.z * MM, (q.y + p.inside!.y * 30) * MM);
      const V = p.pts.map(off);
      for (let i = 1; i + 1 < V.length; i++) for (const P of [V[0], V[i], V[i + 1]]) pos.push(P.x, P.y, P.z);
    }
    const inner = new THREE.BufferGeometry();
    inner.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    inner.computeVertexNormals();
    return { roof: profile ? profiledRoofGeometry(polys, profile) : make('roof'), wall: make('wall'), inner };
  }, [polys, profile]);
  useEffect(() => () => {
    geos.roof.dispose();
    geos.wall.dispose();
    geos.inner.dispose();
  }, [geos]);
  return (
    <group>
      <mesh geometry={geos.roof} material={roofMat} castShadow receiveShadow />
      <mesh geometry={geos.wall} material={wallMat} castShadow receiveShadow />
      <mesh geometry={geos.inner} material={dormerInsideMat} receiveShadow />
    </group>
  );
}
