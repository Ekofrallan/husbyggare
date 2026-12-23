import { HobSection } from './HobSection';
import { decorateFloor } from '../model/decorate';
import { clearMeasures, deleteMeasure, measureLabel, measureLength } from '../model/measure';
import type { House, Measure, Note, PlanText, PlanTextSize, Point } from '../model/types';
import { addText, deleteText, TEXT_PAPER, TEXT_SIZE_LABEL, updateText } from '../model/planText';
import type { TextDraft } from '../store';
import { calibrateUnderlay, isPdf, parseLength, parseScale, patchUnderlay, readUnderlayImage, readUnderlayPdf, setUnderlay } from '../model/underlay';
import { addNote, deleteNote, myName, noteShort, noteTime, replyNote, setMyName, updateNote } from '../model/notes';
import { describeItems, itemsBox, wholeRooms, type MultiItem } from '../model/multisel';
import { copySel, deleteSel, mirrorSel, pasteSel, rotateSel } from '../editor/multiActions';
import { mirrorHouse } from '../model/mirrorHouse';
import { autoAreaKind, houseAreas } from '../model/areas';
import { roomDescriptions } from '../model/roomdesc';
import { FURN_MODELS } from '../model/furnmodels';
import { equipmentOf } from '../construction';
import { canChangeFloor, equipCheck, equipInfo, freePlaceOn, fromPlace, toPlace, type Equip } from '../construction/equipment';
import type { EquipPlace } from '../model/types';
import { carCheck } from '../model/cars';
import { addDormer, DEFAULT_KNEE, dormerFront, gableTest, setKnee } from '../model/dormer';
import { kneeOf, roofModel, roofOverWall } from '../model/roof';
import { deletePaving, isHard, pavingMat, PAVING_DEFAULT, PAVING_KINDS, PAVING_MATS, pavingAmounts, updatePaving } from '../model/paving';
import type { Paving, PavingMat } from '../model/types';
import { ABOVE_ROOF, CHIMNEY_LABEL, chimneyOf } from '../model/chimney';
import { BARS_LABEL, SASH_LABEL, SHAPE_LABEL, windowSashes, type WindowBars, type WindowShape } from '../model/windowstyle';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ElPanel } from './ElPanel';
import { anyConstruction } from '../view3d/visibility';
import { formatArea, formatM } from '../editor/format';
import { OPENING_PRESETS, ROOM_TYPES, roomTypeInfo, SLIDE_MODELS, STAIR_RULES, WALL_PRESETS } from '../model/defaults';
import { FLOAT_FIX_LABEL, floatFix, floatInfo, type FloatFix } from '../model/floatstair';
import { clearUnder, floorAbove, floorElevations, floorHeight, floorToFloor, isBasement, sortedFloors, SPIRAL, spiralDefaultSweep, spiralHeadroom, stairBuild, stairGeometry, standUnder } from '../model/levels';
import {
  deleteOpening,
  deleteStair,
  deleteWall,
  breakWallMiddle,
  updateStair,
  newId,
  setWallLength,
  updateOpening,
  updateWall,
  upsertRoomTag,
  wallDir,
  wallLength,
} from '../model/ops';
import { detectRooms, isFloorRoom, roomAt, type Room } from '../model/rooms';
import type { Floor, Foundation, FoundationKind, Opening, RoomType, Stair, StairBuild, StairShape, Wall, WallKind } from '../model/types';
import { CONCRETE_WALL, isConcrete, isOuterKind } from '../model/types';
import { deleteFoundation, FOUNDATION_KINDS, foundationInfo, foundationSize, plintPoints, updateFoundation } from '../model/foundations';
import { activeFloor, useStore, type PanelTab } from '../store';
import { deleteZone } from '../model/zones';
import type { ZoneLine } from '../model/types';
import { NumberField, TextField } from './fields';
import { compassName, northDeg, planBearing } from '../model/north';
import { PlotSection } from './PlotSection';
import { PlanCheckSection } from './PlanCheckSection';
import { SunDialog } from './SunDialog';
import { SlopeSection } from './SlopeSection';
import { FurnitureCatalog } from './FurnitureCatalog';
import { BuildPanel } from './BuildPanel';
import { RoofSection } from './RoofSection';
import { SolarInRoofTab, SolarTool } from './SolarSection';
import { BalconyProps, BalconyTool } from './BalconySection';
import { RoofWindowProps, RoofWindowsInRoofTab, RoofWindowTool } from './RoofWindowSection';
import { MaterialPicker } from './MaterialPicker';
import { leftNormal } from '../model/geometry';
import { furnDef } from '../model/furniture';
import { doorStart, isPassable } from '../model/walkstart';
import { DEFAULT_MAT, isWetRoom, roomDefaultMats } from '../model/materials';
import { addFurniture, deleteFurniture, updateFurniture } from '../model/ops';
import type { Furniture } from '../model/types';
import { FLOOR_CUT_LABEL, isTallWindow, tallWindows, VOID_DEPTH, type FloorCut } from '../model/tallwindow';

const TABS: { id: PanelTab; label: string; tip: string }[] = [
  { id: 'hus', label: 'Hus', tip: 'Husets namn, väderstreck, fasad och takmaterial' },
  { id: 'vaning', label: 'Våning', tip: 'Våningens höjd, rummen och deras area' },
  { id: 'tak', label: 'Tak', tip: 'Taktyp, lutning, takstolar och nockar' },
  { id: 'bygg', label: 'Bygg', tip: 'Så byggs huset: grund, stomme, bjälklag, tak, VA, el och ventilation – med materiallista' },
];

export function PropertiesPanel() {
  const floor = useStore(activeFloor);
  const selection = useStore((s) => s.selection);
  const rooms = useMemo(() => detectRooms(floor), [floor]);
  const tool = useStore((s) => s.tool);
  const tab = useStore((s) => s.panelTab);
  const setPanelTab = useStore((s) => s.setPanelTab);
  // Slås någon del av stommen på i 3D: visa fliken Bygg (hur huset byggs)
  const buildMode = useStore((s) => anyConstruction(s.show));
  const wasBuild = useRef(buildMode);
  useEffect(() => {
    if (buildMode && !wasBuild.current) useStore.setState({ panelTab: 'bygg' });
    wasBuild.current = buildMode;
  }, [buildMode]);

  let content: React.ReactNode = null;
  const noteDraft = useStore((s) => s.noteDraft);
  const textDraft = useStore((s) => s.textDraft);
  const house = useStore((s) => s.house);
  const underlayEdit = useStore((s) => s.underlayEdit);
  if (underlayEdit && floor.underlay) content = <UnderlaySection floor={floor} />;
  else if (noteDraft) content = <NoteDraftForm at={noteDraft} />;
  else if (textDraft) content = <TextDraftForm />;
  else if (selection?.kind === 'text') {
    const t = (floor.texts ?? []).find((x) => x.id === selection.id);
    content = t ? <TextProps key={t.id} t={t} /> : null;
  } else if (selection?.kind === 'balcony') content = (floor.balconies ?? []).some((x) => x.id === selection.id) ? <BalconyProps id={selection.id} /> : null;
  else if (tool === 'balkong') content = <BalconyTool />;
  else if (selection?.kind === 'roofwin') content = (floor.roofWindows ?? []).some((x) => x.id === selection.id) ? <RoofWindowProps id={selection.id} /> : null;
  else if (tool === 'solceller') content = <SolarTool />;
  else if (tool === 'takfonster') content = <RoofWindowTool />;
  else if (tool === 'text') content = <TextList floor={floor} />;
  else if (selection?.kind === 'note') {
    const i = (floor.notes ?? []).findIndex((x) => x.id === selection.id);
    content = i >= 0 ? <NoteProps key={selection.id} n={floor.notes![i]} num={i + 1} /> : null;
  } else if (tool === 'lapp') content = <NoteList house={house} />;
  else if (tool === 'el') content = <ElPanel />;
  else if (tool === 'furniture') content = <FurnitureCatalog />;
  else if (tool === 'matt' && selection?.kind !== 'measure') content = <MeasureList floor={floor} />;
  else if (selection?.kind === 'measure') {
    const m = (floor.measures ?? []).find((x) => x.id === selection.id);
    content = m ? <MeasureProps m={m} /> : null;
  }
  else if (selection?.kind === 'wall') {
    const w = floor.walls.find((x) => x.id === selection.id);
    content = w ? <WallProps w={w} /> : null;
  } else if (selection?.kind === 'opening') {
    const o = floor.openings.find((x) => x.id === selection.id);
    content = o ? <OpeningProps o={o} floor={floor} /> : null;
  } else if (selection?.kind === 'furniture') {
    const fu = (floor.furniture ?? []).find((x) => x.id === selection.id);
    content = fu ? <FurnitureProps f={fu} /> : null;
  } else if (selection?.kind === 'foundation') {
    const fo = (floor.foundations ?? []).find((x) => x.id === selection.id);
    content = fo ? <FoundationProps f={fo} /> : null;
  } else if (selection?.kind === 'equip') {
    content = <EquipProps k={selection.key} />;
  } else if (selection?.kind === 'paving') {
    const pv = (floor.paving ?? []).find((x) => x.id === selection.id);
    content = pv ? <PavingProps p={pv} /> : null;
  } else if (selection?.kind === 'stair') {
    const st = (floor.stairs ?? []).find((x) => x.id === selection.id);
    content = st ? <StairProps s={st} floor={floor} /> : null;
  } else if (selection?.kind === 'zone') {
    const z = (floor.zones ?? []).find((x) => x.id === selection.id);
    content = z ? <ZoneProps z={z} rooms={rooms} /> : null;
  } else if (selection?.kind === 'room') {
    const r = roomAt(rooms, selection.at);
    content = r ? <RoomProps r={r} /> : null;
  } else if (selection?.kind === 'multi') {
    content = <MultiProps items={selection.items} floor={floor} rooms={rooms} />;
  }
  const showTab = !content;
  if (showTab)
    content =
      tab === 'hus' ? <HouseTab /> : tab === 'vaning' ? <FloorTab floor={floor} rooms={rooms} /> : tab === 'tak' ? <RoofTab /> : <BuildPanel />;
  return (
    <aside className="panel">
      <nav className="panel-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={showTab && tab === t.id}
            className={showTab && tab === t.id ? 'active' : ''}
            onClick={() => setPanelTab(t.id)}
            title={t.tip}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {!showTab && (
        <button className="panel-back" onClick={() => setPanelTab(tab)} title="Släpp markeringen och visa fliken igen">
          ← Tillbaka till {TABS.find((t) => t.id === tab)!.label.toLowerCase()}
        </button>
      )}
      <div className="panel-body">{content}</div>
    </aside>
  );
}

function EquipProps({ k }: { k: string }) {
  const house = useStore((st) => st.house);
  const list = useMemo(() => equipmentOf(house), [house]);
  const e = list.find((x) => x.key === k);
  if (!e) return <p className="note">Den här tekniken finns inte längre (t.ex. för att uppvärmningen eller ventilationen ändrats).</p>;
  const { applyHouse } = useStore.getState();
  const setPlace = (pl: EquipPlace | null) =>
    applyHouse((h) => {
      const rest = { ...(h.equipment ?? {}) };
      if (pl) rest[k] = pl;
      else delete rest[k];
      return { ...h, equipment: rest };
    });
  const chk = equipCheck(house, list, e);
  const cur = toPlace(e);
  const floors = sortedFloors(house).filter((f) => f.walls.some((w) => w.kind === 'yttervagg'));
  /**
   * Flytta till en annan våning: en ledig plats mot en vägg, helst i ett teknik-, tvätt- eller förrådsrum.
   * Beredaren följer med fördelarskåpet och värmepumpen med aggregatet, om de inte är flyttade själva.
   */
  const moveTo = (floorId: string) => {
    const f = floors.find((x) => x.id === floorId);
    if (!f) return;
    let lst = list;
    const out: Record<string, EquipPlace> = {};
    const place = (x: Equip) => {
      const pl = freePlaceOn(lst, x, f, cur.p) ?? { ...toPlace(x), floorId };
      out[x.key] = pl;
      lst = lst.map((o) => (o.key === x.key ? { ...o, ...fromPlace(pl), floorId } : o));
    };
    place(e);
    const follower = k === 'fordelare' ? 'vvb' : k === 'aggregat' ? 'varmepump' : null;
    const fe = follower ? list.find((x) => x.key === follower && !x.locked && x.floorId === e.floorId) : undefined;
    if (fe) place(fe);
    applyHouse((h) => ({ ...h, equipment: { ...(h.equipment ?? {}), ...out } }));
    // Visa våningen den flyttades till, med delen fortfarande markerad
    useStore.getState().setFloor(floorId);
    useStore.getState().setSelection({ kind: 'equip', key: k });
  };
  return (
    <section>
      <h3>{e.label}</h3>
      <p className="note">{equipInfo(k).hint}</p>
      <p className="note">
        {e.locked
          ? 'Du har flyttat den hit – den ligger kvar här även om du ändrar rummen. Rör, kablar och kanaler dras från den här platsen.'
          : 'Automatisk plats: appen väljer platsen och flyttar den om du ändrar rummen. Dra den i ritningen (den fäster mot väggen) för att flytta den – Alt flyttar fritt.'}
      </p>
      {chk.warnings.map((w) => (
        <p key={w} className="warn">
          {w}
        </p>
      ))}
      {chk.info.length > 0 && <p className="note">{chk.info.join(' ')}</p>}
      {canChangeFloor(k) && floors.length > 1 && (
        <label className="field">
          <span>Våning</span>
          <select value={e.floorId} onChange={(ev) => moveTo(ev.target.value)}>
            {floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="row">
        <button onClick={() => setPlace({ ...cur, rot: (cur.rot + 90) % 360 })}>↻ Vrid</button>
        <button onClick={() => setPlace({ ...cur, rot: (cur.rot + 180) % 360 })}>⇅ Vänd</button>
        {!e.locked && <button onClick={() => setPlace(cur)}>🔒 Lås här</button>}
        {e.locked && (
          <button onClick={() => setPlace(null)} title="Låt appen välja platsen igen">
            ⟲ Automatisk plats
          </button>
        )}
      </div>
    </section>
  );
}

function PavingProps({ p }: { p: Paving }) {
  const { apply, setSelection } = useStore.getState();
  const set = (patch: Partial<Paving>) => apply((fl) => updatePaving(fl, p.id, patch));
  const kind = PAVING_KINDS.find((k) => k.id === p.kind)!;
  const a = pavingAmounts(p);
  const sv1 = (n: number) => n.toFixed(1).replace('.', ',');
  return (
    <section>
      <h3>{isHard(p.mat) ? 'Uppfart' : pavingMat(p.mat).label} – {kind.label.toLowerCase()}</h3>
      <label className="field">
        <span>Material</span>
        <select value={p.mat} onChange={(e) => set({ mat: e.target.value as PavingMat })}>
          {PAVING_MATS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      {p.kind === 'vag' && <NumberField label="Bredd" value={p.width ?? PAVING_DEFAULT.width} unit="mm" min={300} onCommit={(v) => set({ width: v })} />}
      {p.kind === 'rondell' && (
        <>
          <NumberField label="Ytterradie" value={p.r ?? PAVING_DEFAULT.r} unit="mm" min={300} onCommit={(v) => set({ r: v })} />
          {isHard(p.mat) && <NumberField label="Öns radie (0 = ingen ö)" value={p.island ?? PAVING_DEFAULT.island} unit="mm" min={0} onCommit={(v) => set({ island: v })} />}
        </>
      )}
      {p.kind === 'yta' && <NumberField label="Hörnens radie" value={p.r ?? PAVING_DEFAULT.corner} unit="mm" min={0} onCommit={(v) => set({ r: v })} />}
      <label className="check">
        <input type="checkbox" checked={p.edge !== false} onChange={(e) => set({ edge: e.target.checked })} /> Kantsten längs kanterna
      </label>
      <p className="note">
        Yta {sv1(a.area)} m²{a.edge > 0 ? `, kantsten ${sv1(a.edge)} m` : ''}{a.island > 0 ? `, planterad ö ${sv1(a.island)} m²` : ''}.{' '}
        {p.mat === 'grus'
          ? 'Grus: matjorden schaktas bort, geotextil, ca 30 cm bärlager 0–32 som packas och 5 cm slitlager 0–16 överst.'
          : p.mat === 'asfalt'
            ? 'Asfalt: matjorden schaktas bort, geotextil, ca 30 cm packat bärlager och 4 cm asfalt.'
            : p.mat === 'gras'
              ? 'Gräsmatta: ca 10 cm matjord som finplaneras, sedan sådd (eller färdig rullgräs). Vattna ofta de första veckorna.'
              : 'Rabatt: luckra och byt ut ca 30 cm mot planteringsjord, plantera och täck med bark mot ogräs.'}{' '}
        {isHard(p.mat) ? 'Ytan ska luta bort från huset så att vattnet rinner undan.' : 'Träd, buskar och blommor sätter du ut med Möbler → Trädgård.'}
      </p>
      <p className="note">
        {p.kind === 'vag'
          ? 'Dra i de vita handtagen för att forma kurvan, eller dra i ytan för att flytta den.'
          : p.kind === 'rondell'
            ? 'Dra i handtaget i mitten eller i ytan för att flytta den.' + (isHard(p.mat) ? ' En bil behöver en ytterradie på minst ca 6–7 m för att vända runt ön.' : '')
            : 'Dra i hörnhandtagen för att ändra storleken, eller i ytan för att flytta den.'}
      </p>
      <button
        className="danger"
        onClick={() => {
          apply((fl) => deletePaving(fl, p.id));
          setSelection(null);
        }}
      >
        Ta bort {isHard(p.mat) ? 'uppfart' : pavingMat(p.mat).label.toLowerCase()}
      </button>
    </section>
  );
}

function FoundationProps({ f }: { f: Foundation }) {
  const { apply, setSelection } = useStore.getState();
  const set = (patch: Partial<Foundation>) => apply((fl) => updateFoundation(fl, f.id, patch));
  const { w, d } = foundationSize(f);
  const x0 = Math.min(f.a.x, f.b.x);
  const y0 = Math.min(f.a.y, f.b.y);
  return (
    <section>
      <h3>Grund</h3>
      <label className="field">
        <span>Sort</span>
        <select
          value={f.kind}
          onChange={(e) => {
            e.target.blur();
            set({ kind: e.target.value as FoundationKind });
          }}
        >
          {FOUNDATION_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      <p className="note">{foundationInfo(f.kind).hint}</p>
      <NumberField label="Bredd" value={w} unit="mm" min={300} onCommit={(v) => set({ a: { x: x0, y: y0 }, b: { x: x0 + v, y: y0 + d } })} />
      <NumberField label="Djup" value={d} unit="mm" min={300} onCommit={(v) => set({ a: { x: x0, y: y0 }, b: { x: x0 + w, y: y0 + v } })} />
      <dl className="facts">
        <dt>Yta</dt>
        <dd>{((w * d) / 1e6).toFixed(1).replace('.', ',')} m²</dd>
        {f.kind === 'plintar' && (
          <>
            <dt>Plintar</dt>
            <dd>{plintPoints(f).length} st</dd>
          </>
        )}
      </dl>
      <p className="note">Dra grunden i ritningen för att flytta den. Mängder och arbetsordning finns i byggpanelen under Grund.</p>
      <button
        className="danger"
        onClick={() => {
          apply((fl) => deleteFoundation(fl, f.id));
          setSelection(null);
        }}
      >
        Ta bort grund
      </button>
    </section>
  );
}

function StairProps({ s, floor }: { s: Stair; floor: Floor }) {
  const { apply, setSelection } = useStore.getState();
  const house = useStore((x) => x.house);
  const g = stairGeometry(s, floorToFloor(floor));
  const set = (patch: Partial<Stair>) => apply((f) => updateStair(f, s.id, patch));
  const [lo, hi] = STAIR_RULES.stepRule;
  const riseOk = g.rise <= STAIR_RULES.maxRise;
  const ruleOk = g.stepRule >= lo && g.stepRule <= hi;
  const hasAbove = !!floorAbove(house, floor);
  const shape = s.shape ?? 'rak';
  const avail = g.before + g.after;
  const spiral = shape === 'spiral';
  const setShape = (v: StairShape) => {
    if (v === shape) return;
    if (v === 'spiral') return set({ shape: 'spiral', width: Math.max(s.width, SPIRAL.defaultD), sweep: undefined });
    // Från spiraltrappa: diametern blir en vanlig trappbredd igen
    const width = spiral ? 1000 : s.width;
    if (v === 'rak') set({ shape: 'rak', width, length: spiral ? Math.round(260 * g.treads) : Math.round(g.going * g.treads) });
    else if (spiral) set({ shape: v, width, going: 270, before: undefined });
    else set({ shape: v, going: Math.round(s.going ?? Math.min(300, Math.max(240, g.going))), before: undefined });
  };
  const turnLabel = g.turnSteps === 1 ? 'vilplan' : `${g.turnSteps} svängda steg`;
  return (
    <section>
      <h3>Trappa</h3>
      {!hasAbove && <p className="warn">Det finns ingen våning ovanför. Lägg till en med "＋ Våning ovan".</p>}
      <label className="field">
        <span>Form</span>
        <select
          value={shape}
          onChange={(e) => {
            e.target.blur();
            setShape(e.target.value as StairShape);
          }}
        >
          <option value="rak">Rak trappa</option>
          <option value="L">L-trappa (kvartsvängd)</option>
          <option value="U">U-trappa (halvsvängd)</option>
          <option value="spiral">Spiraltrappa</option>
        </select>
      </label>
      {spiral && <SpiralOptions s={s} floor={floor} set={set} />}
      {shape !== 'rak' && !spiral && (
        <>
          <label className="field">
            <span>Svängen</span>
            <select
              value={s.turnType ?? 'vilplan'}
              onChange={(e) => {
                e.target.blur();
                set({ turnType: e.target.value as 'vilplan' | 'svangd' });
              }}
            >
              <option value="vilplan">Vilplan</option>
              <option value="svangd">Svängda steg</option>
            </select>
          </label>
          <label className="field">
            <span>Svänger åt</span>
            <select
              value={s.turn ?? 'hoger'}
              onChange={(e) => {
                e.target.blur();
                set({ turn: e.target.value as 'vanster' | 'hoger' });
              }}
            >
              <option value="hoger">Höger</option>
              <option value="vanster">Vänster</option>
            </select>
          </label>
          <div className="field">
            <span>Steg före svängen</span>
            <span className="row">
              <button disabled={g.before <= 0} onClick={() => set({ before: g.before - 1 })}>−</button>
              <b style={{ minWidth: 28, textAlign: 'center' }}>{g.before}</b>
              <button disabled={g.before >= avail} onClick={() => set({ before: g.before + 1 })}>＋</button>
            </span>
          </div>
          <div className="field">
            <span>Steg efter svängen</span>
            <span className="row">
              <button disabled={g.after <= 0} onClick={() => set({ before: g.before + 1 })}>−</button>
              <b style={{ minWidth: 28, textAlign: 'center' }}>{g.after}</b>
              <button disabled={g.after >= avail} onClick={() => set({ before: g.before - 1 })}>＋</button>
            </span>
          </div>
          <p className="note">
            Hur många steg trappan har totalt bestäms av våningshöjden, så flyttar du ett steg före svängen försvinner ett efter.
          </p>
        </>
      )}
      {!spiral && <StairBuildOptions s={s} floor={floor} />}
      {spiral ? (
        <NumberField label="Diameter" value={s.width} unit="mm" min={SPIRAL.minD} onCommit={(v) => set({ width: Math.max(SPIRAL.minD, v) })} />
      ) : (
        <NumberField label="Bredd" value={s.width} unit="mm" min={600} onCommit={(v) => set({ width: v })} />
      )}
      {spiral ? null : shape === 'rak' ? (
        <NumberField label="Längd i planet" value={s.length} unit="mm" min={1000} onCommit={(v) => set({ length: v })} />
      ) : (
        <NumberField label="Stegdjup" value={Math.round(g.going)} unit="mm" min={150} onCommit={(v) => set({ going: v })} />
      )}
      <div className="row">
        <button onClick={() => set({ rotation: (s.rotation + 90) % 360 })}>↻ Vrid 90°</button>
        <button onClick={() => set({ rotation: (s.rotation + 180) % 360 })}>⇅ Vänd riktning</button>
      </div>
      <dl className="facts">
        <dt>Höjd att gå upp</dt>
        <dd>{Math.round(floorToFloor(floor))} mm</dd>
        <dt>Antal steg</dt>
        <dd>{g.rises} st</dd>
        {shape !== 'rak' && !spiral && (
          <>
            <dt>Uppdelning</dt>
            <dd>
              {g.before} steg + {turnLabel} + {g.after} steg
            </dd>
          </>
        )}
        <dt>Yta i planet</dt>
        <dd>
          {Math.round(g.sizeAlong)} × {Math.round(g.sizeAcross)} mm
        </dd>
        <dt>Steghöjd</dt>
        <dd className={riseOk ? '' : 'bad'}>{Math.round(g.rise)} mm</dd>
        <dt>{spiral ? 'Stegdjup i gånglinjen' : 'Stegdjup'}</dt>
        <dd>{Math.round(g.going)} mm</dd>
        <dt>2 × steghöjd + stegdjup</dt>
        <dd className={ruleOk ? 'good' : 'bad'}>{Math.round(g.stepRule)} mm</dd>
      </dl>
      <p className="note">
        Tumregel för en bekväm trappa: 2 × steghöjd + stegdjup ≈ {lo}–{hi} mm och steghöjd högst ca {STAIR_RULES.maxRise} mm.
        {!ruleOk && (spiral
          ? g.stepRule < lo ? ' Trappan är brant – välj mer vridning eller större diameter.' : ' Trappan är flack – välj mindre vridning.'
          : g.stepRule < lo ? ' Trappan är brant – gör den längre.' : ' Trappan är flack – den kan göras kortare.')}{' '}
        {shape !== 'rak' && !spiral && (g.turnSteps === 1
          ? ' Vilplanet görs minst lika djupt som trappan är bred.'
          : ' Svängda steg ska ha ungefär samma stegdjup som de raka på gånglinjen och inte bli för smala vid innersidan.')}{' '}
        Kontrollera alltid mot BBR.
      </p>
      <button
        className="danger"
        onClick={() => {
          apply((f) => deleteStair(f, s.id));
          setSelection(null);
        }}
      >
        Ta bort trappa
      </button>
    </section>
  );
}

/** Hur trappan bärs: massiv, vangstycken eller mittbalk – och vad det ger under trappan */
function StairBuildOptions({ s, floor }: { s: Stair; floor: Floor }) {
  const { apply } = useStore.getState();
  const set = (patch: Partial<Stair>) => apply((f) => updateStair(f, s.id, patch));
  const g = stairGeometry(s, floorToFloor(floor));
  const build = stairBuild(s);
  const shape = s.shape ?? 'rak';
  const stand = standUnder(s, g);
  const highest = g.steps.length ? Math.max(...g.steps.map((st) => clearUnder(s, g, st))) : 0;
  const m = (mm: number) => (mm / 1000).toFixed(2).replace('.', ',');
  return (
    <>
      <label className="field">
        <span>Bärs av</span>
        <select
          value={build}
          onChange={(e) => {
            e.target.blur();
            set({ build: e.target.value as StairBuild });
          }}
        >
          <option value="massiv">Massiv – stängd ner till golvet</option>
          <option value="vang">Vangstycken på var sida – öppet under</option>
          {shape === 'rak' && <option value="mittbalk">Mittbalk – öppet under</option>}
          <option value="svavande">Svävande – stegen sitter i väggen</option>
        </select>
      </label>
      <label className="field">
        <span>Räcke på öppna sidor</span>
        <select
          value={s.railing ?? 'spjalor'}
          onChange={(e) => {
            e.target.blur();
            set({ railing: e.target.value as 'spjalor' | 'glas' | 'inget' });
          }}
        >
          <option value="spjalor">Spjälor och handledare</option>
          <option value="glas">Glas och handledare</option>
          <option value="inget">Inget räcke och ingen ledstång</option>
        </select>
      </label>
      {(s.railing ?? 'spjalor') !== 'inget' && <p className="note">Mot väggen sitter en ledstång. Räcket och ledstången följer trappan 0,9 m över stegen (BBR).</p>}
      {s.railing === 'inget' && <p className="warn">En trappa ska ha ledstång, och räcke där det är öppet (BBR).</p>}
      {build === 'svavande' && <FloatOptions s={s} floor={floor} set={set} />}
      {build !== 'massiv' && build !== 'svavande' && (
        <>
          <label className="field">
            <span>{build === 'vang' ? 'Vangstycken av' : 'Mittbalk av'}</span>
            <select
              value={s.beamMat ?? 'limtra'}
              onChange={(e) => {
                e.target.blur();
                set({ beamMat: e.target.value as 'limtra' | 'stal' });
              }}
            >
              <option value="limtra">Limträ</option>
              <option value="stal">Stål</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={!!s.risers} onChange={(e) => set({ risers: e.target.checked })} />
            Sättsteg (stängt mellan stegen)
          </label>
          <dl className="facts">
            <dt>Fri höjd under översta steget</dt>
            <dd>{m(highest)} m</dd>
            <dt>Stå upprätt (2,0 m)</dt>
            <dd className={stand ? '' : 'bad'}>{stand ? `från steg ${stand.index + 1} av ${g.steps.length}` : 'går inte'}</dd>
          </dl>
          <p className="note">
            {build === 'vang'
              ? 'Stegen vilar på två snedställda bärande vangstycken, ett på var sida.'
              : 'Stegen vilar på en kraftig balk mitt under trappan.'}{' '}
            Under trappan blir det öppet – plats för förråd, ett skåp eller ett kontorshörn. Den streckade linjen i ritningen visar var
            man kan stå upprätt (2,0 m).
            {g.posts.length > 0 && build === 'vang' && ' Svängen bärs av en stolpe i ytterhörnet (eller av väggen bredvid).'}
            {!s.risers && ' Öppna steg: mellanrummet mellan stegen får inte vara större än 10 cm där barn vistas (BBR) – välj sättsteg eller en list.'}
          </p>
        </>
      )}
    </>
  );
}

/** Spiraltrappa: åt vilket håll och hur mycket den vrider sig, fri höjd och vad som gäller */
function SpiralOptions({ s, floor, set }: { s: Stair; floor: Floor; set: (p: Partial<Stair>) => void }) {
  const g = stairGeometry(s, floorToFloor(floor));
  const sweep = s.sweep ?? spiralDefaultSweep(g.rises);
  const head = spiralHeadroom(s, g);
  const m = (mm: number) => (mm / 1000).toFixed(2).replace('.', ',');
  const free = (s.width - SPIRAL.pole) / 2;
  const sweeps = [270, 315, 360, 405, 450, 495, 540];
  const name = (d: number) => (d === 270 ? '¾ varv' : d === 360 ? '1 varv' : d === 450 ? '1¼ varv' : d === 540 ? '1½ varv' : '');
  return (
    <>
      <label className="field">
        <span>Svänger åt</span>
        <select
          value={s.turn ?? 'hoger'}
          onChange={(e) => {
            e.target.blur();
            set({ turn: e.target.value as 'vanster' | 'hoger' });
          }}
        >
          <option value="hoger">Höger (medurs)</option>
          <option value="vanster">Vänster (moturs)</option>
        </select>
      </label>
      <label className="field">
        <span>Vrider sig</span>
        <select
          value={sweep}
          onChange={(e) => {
            e.target.blur();
            set({ sweep: Number(e.target.value) });
          }}
        >
          {sweeps.map((d) => (
            <option key={d} value={d}>
              {d}°{name(d) && ` (${name(d)})`}
            </option>
          ))}
        </select>
      </label>
      <dl className="facts">
        <dt>Fri bredd på stegen</dt>
        <dd className={free < 600 ? 'bad' : ''}>{Math.round(free)} mm</dd>
        {head !== null && (
          <>
            <dt>Fri höjd under varvet ovanför</dt>
            <dd className={head < 2000 ? 'bad' : ''}>{m(head)} m</dd>
          </>
        )}
      </dl>
      {head !== null && head < 2000 && <p className="warn">Man slår i huvudet där trappan går ett helt varv – välj mer vridning så att stegen blir glesare, eller mindre än ett varv.</p>}
      <p className="note">
        Kilformade plansteg runt en mittstolpe av stål, med räcke på utsidan. Hålet i bjälklaget blir runt och lika stort som trappan.
        Stegdjupet mäts i gånglinjen, en bit ut från stolpen. En spiraltrappa tar lite plats men är brantare och svårare att bära
        saker i – den passar bäst som extra trappa eller upp till ett loft. Som enda trappa bör diametern vara minst 1,6–1,8 m. Kontrollera mot BBR.
      </p>
    </>
  );
}

/** Svävande trappa: förstärkning av väggen och kontroll att stegen når en vägg */
function FloatOptions({ s, floor, set }: { s: Stair; floor: Floor; set: (p: Partial<Stair>) => void }) {
  const info = floatInfo(floor, s);
  const g = info.g;
  const stand = standUnder(s, g);
  const m = (mm: number) => (mm / 1000).toFixed(2).replace('.', ',');
  const highest = g.steps.length ? Math.max(...g.steps.map((st) => clearUnder(s, g, st))) : 0;
  const concrete = info.walls.length > 0 && info.walls.every((w) => isConcrete(w));
  return (
    <>
      <label className="field">
        <span>Väggen förstärks med</span>
        <select
          value={concrete ? 'massiv' : floatFix(s)}
          disabled={concrete}
          onChange={(e) => {
            e.target.blur();
            set({ wallFix: e.target.value as FloatFix });
          }}
        >
          {(Object.keys(FLOAT_FIX_LABEL) as FloatFix[]).map((k) => (
            <option key={k} value={k}>
              {FLOAT_FIX_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <dl className="facts">
        <dt>Steg som sitter i väggen</dt>
        <dd className={info.loose.length ? 'bad' : ''}>
          {g.steps.length - info.loose.length} av {g.steps.length}
        </dd>
        <dt>Fri höjd under översta steget</dt>
        <dd>{m(highest)} m</dd>
        <dt>Stå upprätt (2,0 m)</dt>
        <dd className={stand ? '' : 'bad'}>{stand ? `från steg ${stand.index + 1} av ${g.steps.length}` : 'går inte'}</dd>
      </dl>
      {info.warnings.map((t) => (
        <p key={t} className={t.startsWith('Den fria sidan') ? 'note' : 'warn'}>
          {t}
        </p>
      ))}
      <p className="note">
        Varje plansteg ({`70 mm`}) är fäst i väggen och har inget stöd på andra sidan – det blir helt öppet under trappan.
        Förstärkningen syns i stommen och finns i materiallistan. {concrete && 'Betongväggen bär stegen direkt (kemankare). '}
        En svävande trappa ska dimensioneras av en konstruktör.
      </p>
    </>
  );
}

function WallProps({ w }: { w: Wall }) {
  const { apply, setSelection } = useStore.getState();
  return (
    <section>
      <h3>Vägg</h3>
      <label className="field">
        <span>Typ</span>
        <select
          value={w.kind}
          onChange={(e) => {
            e.target.blur();
            const kind = e.target.value as WallKind;
            const p = WALL_PRESETS[kind];
            // Räcken är låga; blir räcket en vägg igen får den våningens vägghöjd
            const height =
              kind === 'racke'
                ? p.height
                : w.kind === 'racke'
                  ? floorHeight({ ...activeFloor(useStore.getState()), walls: activeFloor(useStore.getState()).walls.filter((x) => x.kind !== 'racke') })
                  : w.height;
            apply((f) => updateWall(f, w.id, { kind, thickness: p.thickness, bearing: p.bearing, height, concrete: false }));
          }}
        >
          {Object.entries(WALL_PRESETS).map(([k, p]) => (
            <option key={k} value={k}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      {w.kind === 'innervagg' && (w.concrete || isBasement(useStore.getState().house, activeFloor(useStore.getState()))) && (
        <label className="field">
          <span>Stomme</span>
          <select
            value={w.concrete ? 'betong' : 'regel'}
            onChange={(e) => {
              e.target.blur();
              const concrete = e.target.value === 'betong';
              apply((f) =>
                updateWall(f, w.id, concrete ? { concrete: true, thickness: CONCRETE_WALL, bearing: true } : { concrete: false, thickness: WALL_PRESETS.innervagg.thickness }),
              );
            }}
          >
            <option value="regel">Regelvägg (trä och gips)</option>
            <option value="betong">Betongvägg</option>
          </select>
        </label>
      )}
      <NumberField
        label="Längd (centrumlinje)"
        value={wallLength(w) / 1000}
        unit="m"
        decimals={2}
        onCommit={(v) => apply((f) => setWallLength(f, w.id, v * 1000))}
      />
      <NumberField
        label="Tjocklek"
        value={w.thickness}
        unit="mm"
        min={50}
        onCommit={(v) => apply((f) => updateWall(f, w.id, { thickness: v }))}
      />
      <NumberField
        label="Höjd"
        value={w.height}
        unit="mm"
        min={500}
        onCommit={(v) => apply((f) => updateWall(f, w.id, { height: v }))}
      />
      <DormerSection w={w} />
      {w.kind === 'racke' ? (
        <p className="note">Ett räcke bär aldrig något – det räknas inte som stöd för bjälklag, takstolar eller nockbalk och byggs inte upp till taket.</p>
      ) : (
        <label className="check">
          <input
            type="checkbox"
            checked={w.bearing}
            onChange={(e) => apply((f) => updateWall(f, w.id, { bearing: e.target.checked }))}
          />
          Bärande vägg
        </label>
      )}
      {isConcrete(w) && (
        <p className="note">
          Betongvägg: gjuts på plats eller ställs upp av betongelement och står på en förstärkt del av källargolvet. Den kan bära
          bjälklaget ovanför. Ytan spacklas och målas direkt – ingen gips. El och rör läggs i ingjutna rör eller utanpå väggen, så
          planera uttag och brytare innan den gjuts.
        </p>
      )}
      {w.kind === 'kallvagg' && (
        <p className="note">
          Oisolerad yttervägg: regelstomme med panel men utan isolering, ångspärr och gips – för carport, garage eller förråd. Väggen mot
          huset ska vara en vanlig (isolerad) yttervägg. Markera rummet och välj typen Carport.
        </p>
      )}
      {w.kind === 'oppen' && (
        <p className="note">
          Öppen sida: bara stolpar med en bärlina som bär taket. Ger rummet en kant (så att taket och carporten hänger ihop) men ingen
          vägg. Lägg plintar eller en platta under med Grund-verktyget.
        </p>
      )}
      {w.kind === 'racke' && (
        <p className="note">
          Ett räcke avgränsar rum som en vägg men är lågt och genomsiktligt. Mot ett luftrum eller trapphål ska det vara minst 1,1 m
          högt och inte gå att klättra på (BBR 8:23). Markera rummet på andra sidan och välj typen Luftrum för att ta bort golvet.
        </p>
      )}
      <WallPaint w={w} />
      <p className="note">
        Längden ändras genom att väggens slutpunkt flyttas. Dra väggen i ritningen för att flytta hela väggen.
      </p>
      <button
        style={{ marginBottom: 6 }}
        onClick={() => {
          apply((f) => breakWallMiddle(f, w.id) ?? f);
          setSelection(null);
        }}
      >
        Bryt väggen på mitten
      </button>
      <p className="note">
        En bruten vägg får en punkt i mitten. Dra i punkten för att göra ett hörn, eller dra i ena delen för att bygga ut
        den – nya väggar läggs in automatiskt. Du kan också dubbelklicka var som helst på en vägg för att bryta den där.
        Dubbelklicka på punkten för att ta bort brytningen.
      </p>
      <button
        className="danger"
        onClick={() => {
          apply((f) => deleteWall(f, w.id));
          setSelection(null);
        }}
      >
        Ta bort vägg
      </button>
    </section>
  );
}

/** Egen färg på en enskild vägg: en väljare för varje sida som vetter mot ett rum */
function WallPaint({ w }: { w: Wall }) {
  const floor = useStore(activeFloor);
  const apply = useStore((s) => s.apply);
  const rooms = useMemo(() => detectRooms(floor), [floor]);
  const n = leftNormal(wallDir(w));
  const mid = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
  const sides = ([1, -1] as const)
    .map((sgn) => {
      const r = roomAt(rooms, { x: mid.x + n.x * sgn * (w.thickness / 2 + 60), y: mid.y + n.y * sgn * (w.thickness / 2 + 60) });
      return { key: sgn > 0 ? ('left' as const) : ('right' as const), r };
    })
    .filter((s) => s.r && s.r.type !== 'ute' && s.r.type !== 'carport');
  if (!sides.length || w.kind === 'racke' || w.kind === 'oppen') return null;
  const same = sides.length === 2 && sides[0].r!.name === sides[1].r!.name;
  return (
    <>
      {sides.map(({ key, r }, i) => (
        <MaterialPicker
          key={key}
          label={`Väggens färg mot ${r!.name.toLowerCase()}${same ? (i === 0 ? ' (ena sidan)' : ' (andra sidan)') : ''}`}
          category="vagg"
          value={w.paint?.[key] ?? null}
          allowNone="Som resten av rummet"
          onChange={(id) => {
            const paint = { ...w.paint, [key]: id ?? undefined };
            apply((f) => updateWall(f, w.id, { paint: paint.left || paint.right ? paint : undefined }));
          }}
        />
      ))}
      <p className="note">Måla en enskild vägg, t.ex. en accentvägg. ∅ betyder att väggen har rummets väggfärg.</p>
    </>
  );
}

/** Fönster som går över två våningar: hur bjälklaget löses, och varningar */
function TallWindowOptions({ o, w, floor, set }: { o: Opening; w: Wall; floor: Floor; set: (p: Partial<Opening>) => void }) {
  const house = useStore((s) => s.house);
  const above = floorAbove(house, floor);
  if (!isTallWindow(o, w))
    return above ? (
      <p className="note">
        Ska fönstret gå över två våningar (t.ex. ett högt glasparti vid en trappa eller i ett rum med dubbel takhöjd)? Gör det högre än
        väggen ({w.height} mm räknat från golvet), så fortsätter det upp i väggen på {above.name}.
      </p>
    ) : null;
  const t = tallWindows(house, floor).find((x) => x.o.id === o.id);
  if (!t) return null;
  return (
    <>
      {above && (
        <p className="note">
          Fönstret är högre än väggen och går upp genom bjälklaget till {above.name}
          {t.upperHeight > 0 ? `, där det fortsätter ${t.upperHeight} mm upp från golvet` : ''}. Det ändras här, på våningen där det börjar.
        </p>
      )}
      {above && !t.luftrum && (
        <label className="field">
          <span>Bjälklaget vid fönstret</span>
          <select value={t.cut} onChange={(e) => set({ floorCut: e.target.value as FloorCut })}>
            {(Object.keys(FLOOR_CUT_LABEL) as FloorCut[]).map((k) => (
              <option key={k} value={k}>
                {FLOOR_CUT_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
      )}
      {above && t.luftrum && <p className="note">Rummet ovanför är ett luftrum, så golvet är redan borta innanför fönstret.</p>}
      {above && !t.luftrum && t.cut === 'schakt' && (
        <NumberField label="Schaktets djup (från väggen)" value={o.voidDepth ?? VOID_DEPTH} unit="mm" min={300} onCommit={(v) => set({ voidDepth: v })} />
      )}
      {above && !t.luftrum && (
        <p className="note">
          {t.cut === 'vaxel'
            ? 'Golvet ovanför går fram till fönstret och golvkanten syns genom glaset. Bjälkarna vid fönstret hängs i en växel (tvärbalk) som vilar på dubbla bjälkar på var sida.'
            : 'Golvet ovanför hålls borta längs fönstret, så att ljuset når ner. Kanten får dubbla bjälkar och en växel, och mot schaktet behövs ett räcke på minst 1,1 m.'}
        </p>
      )}
      {t.warnings.map((x) => (
        <p key={x} className="warn">
          {x}
        </p>
      ))}
    </>
  );
}

/** Fönstrets utseende: hel eller delad, och spröjs */
function WindowStyleOptions({ o, set }: { o: Opening; set: (patch: Partial<Opening>) => void }) {
  const sashes = windowSashes(o) as 1 | 2 | 3;
  const setShape = (shape: WindowShape | undefined) => {
    // Rimliga mått när formen väljs: runt blir lika högt som brett, halvcirkeln hälften så hög
    const patch: Partial<Opening> = { shape };
    if (shape === 'rund') patch.height = o.width;
    if (shape === 'halvcirkel') patch.height = Math.round(o.width / 2);
    set(patch);
  };
  return (
    <>
      <label className="field">
        <span>Form</span>
        <select value={o.shape ?? ''} onChange={(e) => setShape((e.target.value || undefined) as WindowShape | undefined)}>
          {(Object.keys(SHAPE_LABEL) as ('' | WindowShape)[]).map((k) => (
            <option key={k} value={k}>
              {SHAPE_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      {o.shape && (
        <p className="note">
          Formen ryms inom fönstrets bredd och höjd. Väggen byggs med ett vanligt rektangulärt hål med överstycke, och
          fönstret monteras i det – resten fylls ut runt formen.
        </p>
      )}
      {!o.shape && (
        <>
      <label className="field">
        <span>Bågar</span>
        <select value={sashes} onChange={(e) => set({ sashes: Number(e.target.value) as 1 | 2 | 3 })}>
          {([1, 2, 3] as const).map((k) => (
            <option key={k} value={k}>
              {SASH_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Spröjs</span>
        <select value={o.bars ?? ''} onChange={(e) => set({ bars: (e.target.value || undefined) as WindowBars | undefined })}>
          {(Object.keys(BARS_LABEL) as ('' | WindowBars)[]).map((k) => (
            <option key={k} value={k}>
              {BARS_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
        </>
      )}
    </>
  );
}

/** Hur mycket öppningens överkant sticker upp i taket (mm) vid närmaste hörn, eller 0 */
function intoRoof(house: ReturnType<typeof useStore.getState>['house'], floor: Floor, w: Wall, o: Opening): number {
  if (!isOuterKind(w.kind)) return 0;
  const rm = roofModel(house);
  if (!rm) return 0;
  const fe = floorElevations(house).get(floor.id) ?? 0;
  const top = o.sill + o.height;
  if (top > w.height + 1) return 0; // höga fönster genom flera våningar
  let worst = 0;
  for (const s of [o.offset - o.width / 2, o.offset + o.width / 2]) {
    const z = roofOverWall(rm, w, s, fe + 100);
    // Takets egen tjocklek (reglar, isolering, innertak) räknas in med ungefär 250 mm
    if (z !== null) worst = Math.max(worst, top - (z - fe - 250));
  }
  return worst > 20 ? Math.round(worst) : 0;
}

function OpeningProps({ o, floor }: { o: Opening; floor: Floor }) {
  const { apply, setSelection } = useStore.getState();
  const house = useStore((s) => s.house);
  const w = floor.walls.find((x) => x.id === o.wallId);
  const set = (patch: Partial<Opening>) => apply((f) => updateOpening(f, o.id, patch));
  const roofHit = w ? intoRoof(house, floor, w, o) : 0;
  return (
    <section>
      <h3>{o.kind === 'dorr' && o.leaves === 2 ? 'Pardörr' : OPENING_PRESETS[o.kind].label}</h3>
      <NumberField label="Bredd" value={o.width} unit="mm" min={300} onCommit={(v) => set({ width: v })} />
      <NumberField label="Höjd" value={o.height} unit="mm" min={300} onCommit={(v) => set({ height: v })} />
      {o.kind === 'fonster' && (
        <NumberField label="Bröstningshöjd" value={o.sill} unit="mm" onCommit={(v) => set({ sill: v })} />
      )}
      {o.kind === 'fonster' && <WindowStyleOptions o={o} set={set} />}
      {o.kind === 'fonster' && w && <TallWindowOptions o={o} w={w} floor={floor} set={set} />}
      {w && (
        <NumberField
          label="Avstånd från väggens start till mitt"
          value={o.offset}
          unit="mm"
          onCommit={(v) => set({ offset: v })}
        />
      )}
      {o.kind === 'skjutdorr' && (
        <>
          <label className="field">
            <span>Modell</span>
            <select
              value={o.model ?? 'glas'}
              onChange={(e) => {
                e.target.blur();
                set({ model: e.target.value as Opening['model'] });
              }}
            >
              {SLIDE_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <p className="note">{SLIDE_MODELS.find((m) => m.id === (o.model ?? 'glas'))?.hint}</p>
          <div className="row">
            <button onClick={() => set({ hingeAtStart: !o.hingeAtStart })}>Byt öppningshåll</button>
            {o.model === 'vagghangd' && <button onClick={() => set({ swing: (o.swing * -1) as 1 | -1 })}>Vänd sida</button>}
          </div>
        </>
      )}
      {o.kind === 'dorr' && (
        <>
          <label className="field">
            <span>Dörrblad</span>
            <select
              value={o.leaves === 2 ? '2' : '1'}
              onChange={(e) => {
                const two = e.target.value === '2';
                // En pardörr behöver vara bred nog för två blad; tillbaka till ett blad blir en vanlig dörr
                set(two ? { leaves: 2, width: Math.max(o.width, 1200) } : { leaves: undefined, width: o.width > 1000 ? 1000 : o.width });
              }}
            >
              <option value="1">Ett dörrblad</option>
              <option value="2">Två dörrblad (pardörr)</option>
            </select>
          </label>
          <div className="row">
            <button onClick={() => set({ swing: (o.swing * -1) as 1 | -1 })}>Vänd sida</button>
            {o.leaves !== 2 && <button onClick={() => set({ hingeAtStart: !o.hingeAtStart })}>Byt gångjärn</button>}
          </div>
        </>
      )}
      {isPassable(o) && <EntranceButton o={o} floor={floor} />}
      {roofHit > 0 && (
        <p className="warn">
          {o.kind === 'fonster'
            ? `Fönstret når upp i taket i ena hörnet (ungefär ${formatM(roofHit)} för högt där). Gör det lägre, sänk bröstningen eller flytta det längre in mot mitten där taket är högre. I 3D skärs det av mot taket.`
            : `Öppningen når upp i taket i ena hörnet (ungefär ${formatM(roofHit)} för högt där). Gör den lägre eller flytta den längre in mot mitten där taket är högre. I 3D skärs den av mot taket.`}
        </p>
      )}
      <p className="note">
        Dra {o.kind === 'fonster' ? 'fönstret' : 'dörren'} i ritningen för att flytta längs väggen. Kopiera med Ctrl+C och klistra in
        med Ctrl+V – sedan klickar du på väggarna där kopiorna ska sitta.
      </p>
      <div className="row">
        <button
          onClick={() => {
            useStore.getState().copyOpening(o);
            useStore.getState().startPaste();
          }}
        >
          ⧉ Kopiera och placera
        </button>
      </div>
      <button
        className="danger"
        onClick={() => {
          apply((f) => deleteOpening(f, o.id));
          setSelection(null);
        }}
      >
        Ta bort
      </button>
    </section>
  );
}

/** Gör dörren till entrén: gå-läget i 3D börjar utanför den */
function EntranceButton({ o, floor }: { o: Opening; floor: Floor }) {
  const start = useStore((s) => s.house.walkStart);
  const { applyHouse } = useStore.getState();
  if (start?.doorId === o.id)
    return (
      <div className="row">
        <span className="note">🚶 Entré – gå-läget i 3D börjar här.</span>
        <button onClick={() => applyHouse((h) => ({ ...h, walkStart: undefined }))}>Ta bort</button>
      </div>
    );
  return (
    <div className="row">
      <button
        title="Gå-läget i 3D börjar utanför den här dörren, vänd mot den"
        onClick={() => {
          const s = doorStart(floor, o);
          if (s) applyHouse((h) => ({ ...h, walkStart: s }));
        }}
      >
        🚶 Gör till entré (gå-läget börjar här)
      </button>
    </div>
  );
}

/** Ändra underlägget med ett reglage: hela dragningen blir ett enda ångra-steg */
function underlaySlider(patch: (v: number) => Parameters<typeof patchUnderlay>[1]) {
  const s = useStore.getState;
  return {
    onPointerDown: () => s().beginTransient(),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = Number(e.target.value);
      if (s().transientBase) s().transient((f) => patchUnderlay(f, patch(v)));
      else s().apply((f) => patchUnderlay(f, patch(v)));
    },
    onPointerUp: () => s().endTransient(),
  };
}

/** PDF-filen per våning hålls kvar (tills sidan laddas om), så att man kan bläddra mellan sidorna */
const underlayPdfs = new Map<string, File>();

/** Underlägg: en bild att rita ovanpå (inskannad ritning, foto av en planritning, nybyggnadskarta) */
function UnderlaySection({ floor }: { floor: Floor }) {
  const ue = useStore((s) => s.underlayEdit);
  const { apply, setUnderlayEdit } = useStore.getState();
  const fileRef = useRef<HTMLInputElement>(null);
  const [len, setLen] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [, setPdfTick] = useState(0);
  const pdf = underlayPdfs.get(floor.id) ?? null;
  const setPdf = (file: File | null) => {
    if (file) underlayPdfs.set(floor.id, file);
    else underlayPdfs.delete(floor.id);
    setPdfTick((t) => t + 1);
  };
  const [ratio, setRatio] = useState('');
  const u = floor.underlay;
  const load = async (file: File) => {
    setErr('');
    setBusy(true);
    try {
      const img = isPdf(file) ? await readUnderlayPdf(file) : await readUnderlayImage(file);
      setPdf(isPdf(file) ? file : null);
      const { view, viewport } = useStore.getState();
      // Bilden läggs mitt i det man ser, 80 % av bredden – skalan ställs in efteråt
      const c = { x: Math.round((viewport.w / 2 - view.ox) / view.scale), y: Math.round((viewport.h / 2 - view.oy) / view.scale) };
      const w = Math.round((viewport.w / view.scale) * 0.8);
      // Har våningen redan väggar läggs bilden ovanpå (annars döljs den av rummen)
      apply((f) => setUnderlay(f, { ...img, c, w, opacity: 0.6, onTop: f.underlay?.onTop ?? f.walls.length > 0 }));
      setUnderlayEdit({ mode: 'cal' });
    } catch {
      setErr(isPdf(file) ? 'PDF:en gick inte att läsa. Är den lösenordsskyddad? Prova annars att spara sidan som bild.' : 'Bilden gick inte att läsa. Prova en JPG-, PNG- eller PDF-fil.');
    } finally {
      setBusy(false);
    }
  };
  /** Byt sida i PDF:en – skalan och platsen behålls */
  const gotoPage = async (n: number) => {
    if (!pdf) return;
    setErr('');
    setBusy(true);
    try {
      const img = await readUnderlayPdf(pdf, n);
      apply((f) =>
        f.underlay ? patchUnderlay(f, { ...img, w: f.underlay.paperW ? (f.underlay.w * img.paperW) / f.underlay.paperW : f.underlay.w }) : f,
      );
    } catch {
      setErr('Sidan gick inte att läsa.');
    } finally {
      setBusy(false);
    }
  };
  const fileInput = (
    <input
      ref={fileRef}
      type="file"
      accept="image/*,application/pdf,.pdf"
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void load(file);
      }}
    />
  );
  if (!u)
    return (
      <>
        <h3>Underlägg</h3>
        <p className="note">
          Lägg en bild under ritningen – en inskannad ritning, ett foto av en planritning, nybyggnadskartan eller en PDF från
          arkitekten – och rita väggarna ovanpå. Du anger ett mått du känner på bilden (eller skalan, t.ex. 1:100) så att storleken
          blir rätt.
        </p>
        <button disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? 'Läser bilden …' : '🖼 Lägg in en bild eller PDF …'}
        </button>
        {err && <p className="warn">{err}</p>}
        {fileInput}
      </>
    );
  const cal = ue?.mode === 'cal' ? ue : null;
  const onImage = cal?.a && cal.b ? Math.hypot(cal.b.x - cal.a.x, cal.b.y - cal.a.y) : 0;
  const real = parseLength(len);
  const scaleN = parseScale(ratio);
  const applyRatio = () => {
    if (!scaleN) return;
    apply((f) => (f.underlay?.paperW ? patchUnderlay(f, { w: f.underlay.paperW * scaleN, scaled: true }) : f));
    setRatio('');
    setUnderlayEdit(null);
  };
  const applyScale = () => {
    if (!cal?.a || !cal.b || !real) return;
    apply((f) => (f.underlay ? { ...f, underlay: { ...calibrateUnderlay(f.underlay, cal.a!, cal.b!, real), scaled: true } } : f));
    setLen('');
    setUnderlayEdit(null);
  };
  return (
    <>
      <h3>Underlägg</h3>
      {cal ? (
        <div className="underlay-cal">
          <b>Ange skalan</b>
          <ol>
            <li className={cal.a ? 'done' : ''}>Klicka i ena änden av ett mått du känner på bilden (zooma in för att träffa rätt).</li>
            <li className={cal.b ? 'done' : ''}>Klicka i andra änden. Shift ger en rak linje.</li>
            <li>Skriv hur långt det är i verkligheten.</li>
          </ol>
          {cal.a && cal.b && (
            <>
              <label className="field">
                <span>Längd i verkligheten</span>
                <input
                  autoFocus
                  value={len}
                  placeholder="t.ex. 12,5 m eller 12500"
                  onChange={(e) => setLen(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && applyScale()}
                />
              </label>
              <p className="note">
                Just nu är det {formatM(onImage)} på bilden.
                {real ? ` Bilden blir ${real > onImage ? 'större' : 'mindre'} (× ${(real / onImage).toLocaleString('sv-SE', { maximumFractionDigits: 2 })}).` : ''}
              </p>
            </>
          )}
          {u.paperW && !cal.a && (
            <div className="underlay-ratio">
              <span>Eller skriv skalan som står på ritningen (gäller bara en PDF i originalstorlek):</span>
              <div className="row">
                <input
                  value={ratio}
                  placeholder="1:100"
                  onChange={(e) => setRatio(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && applyRatio()}
                />
                <button disabled={!scaleN} onClick={applyRatio}>
                  Använd skalan
                </button>
              </div>
            </div>
          )}
          <div className="row">
            <button className="primary" disabled={!real || !cal.b} onClick={applyScale}>
              Ställ in skalan
            </button>
            <button onClick={() => setUnderlayEdit(null)}>{u.scaled ? 'Avbryt' : 'Hoppa över'}</button>
          </div>
        </div>
      ) : (
        <p className="note">{u.scaled ? 'Skalan är inställd. Rita väggarna ovanpå bilden.' : 'Skalan är inte inställd än – ange ett mått du känner på bilden.'}</p>
      )}
      {!cal && (
        <div className="row">
          <button className={u.scaled ? '' : 'primary'} onClick={() => setUnderlayEdit({ mode: 'cal' })}>
            📏 Ange skala
          </button>
          <button className={ue?.mode === 'move' ? 'active' : ''} onClick={() => setUnderlayEdit(ue?.mode === 'move' ? null : { mode: 'move' })}>
            {ue?.mode === 'move' ? '✓ Klar' : '✥ Flytta bilden'}
          </button>
        </div>
      )}
      {(u.pages ?? 1) > 1 && (
        <div className="row underlay-pages">
          <span>
            Sida {u.page} av {u.pages}
          </span>
          {pdf ? (
            <>
              <button disabled={busy || (u.page ?? 1) <= 1} title="Föregående sida" onClick={() => void gotoPage((u.page ?? 1) - 1)}>
                ◀
              </button>
              <button disabled={busy || (u.page ?? 1) >= (u.pages ?? 1)} title="Nästa sida" onClick={() => void gotoPage((u.page ?? 1) + 1)}>
                ▶
              </button>
            </>
          ) : (
            <span className="note">välj PDF:en igen med Byt bild för att bläddra</span>
          )}
        </div>
      )}
      <label className="field">
        <span>Vridning: {(u.rot ?? 0).toLocaleString('sv-SE')}°</span>
        <input type="range" min={-45} max={45} step={0.5} value={u.rot ?? 0} {...underlaySlider((v) => ({ rot: v }))} />
      </label>
      <div className="row">
        <button title="Vrid 90° moturs" onClick={() => apply((f) => patchUnderlay(f, { rot: (((u.rot ?? 0) - 90 + 540) % 360) - 180 }))}>
          ↺ 90°
        </button>
        <button title="Vrid 90° medurs" onClick={() => apply((f) => patchUnderlay(f, { rot: (((u.rot ?? 0) + 90 + 540) % 360) - 180 }))}>
          ↻ 90°
        </button>
        <button disabled={!u.rot} onClick={() => apply((f) => patchUnderlay(f, { rot: 0 }))}>
          Rak
        </button>
      </div>
      <label className="field">
        <span>Synlighet: {Math.round(u.opacity * 100)} %</span>
        <input type="range" min={0.1} max={1} step={0.05} value={u.opacity} {...underlaySlider((v) => ({ opacity: v }))} />
      </label>
      <label className="check">
        <input type="checkbox" checked={!u.hidden} onChange={(e) => apply((f) => patchUnderlay(f, { hidden: !e.target.checked }))} /> Visa bilden
      </label>
      <label className="check">
        <input type="checkbox" checked={!!u.onTop} onChange={(e) => apply((f) => patchUnderlay(f, { onTop: e.target.checked }))} /> Ovanpå ritningen (när rummen
        döljer bilden)
      </label>
      <div className="row">
        <button disabled={busy} onClick={() => fileRef.current?.click()}>
          Byt bild …
        </button>
        <button
          className="danger"
          onClick={() => {
            setUnderlayEdit(null);
            apply((f) => setUnderlay(f, undefined));
          }}
        >
          Ta bort bilden
        </button>
      </div>
      {err && <p className="warn">{err}</p>}
      <p className="note">Bilden syns bara här i ritningen – inte i 3D och inte på utskrivna ritningar. Den sparas med huset.</p>
      {fileInput}
    </>
  );
}

/** Namnet man skriver som – sparas i webbläsaren */
function NameField() {
  const [name, setName] = useState(myName);
  return (
    <label className="field note-name">
      <span>Ditt namn</span>
      <input
        value={name}
        placeholder="Skriv ditt namn"
        onChange={(e) => setName(e.target.value)}
        onBlur={() => setMyName(name)}
      />
    </label>
  );
}

/** Enter skickar, Shift+Enter ger ny rad */
function enterSends(e: React.KeyboardEvent, send: () => void) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send();
  }
}

/** En ny lapp: skriv texten */
function NoteDraftForm({ at }: { at: Point }) {
  const [text, setText] = useState('');
  const [name, setName] = useState(myName);
  const send = () => {
    if (!text.trim()) return;
    if (name.trim()) setMyName(name);
    const st = useStore.getState();
    let id = '';
    st.apply((f) => {
      const r = addNote(f, at, text);
      id = r.id;
      return r.floor;
    });
    st.setSelection({ kind: 'note', id });
  };
  return (
    <section>
      <h3>Ny lapp</h3>
      {!myName() && (
        <label className="field note-name">
          <span>Ditt namn</span>
          <input value={name} placeholder="Så att andra ser vem som skrev" onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      <textarea
        className="note-input"
        autoFocus
        rows={4}
        value={text}
        placeholder="T.ex. Fråga om väggen här är bärande"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => enterSends(e, send)}
      />
      <div className="row">
        <button className="primary" disabled={!text.trim()} onClick={send}>
          Sätt upp lappen
        </button>
        <button onClick={() => useStore.getState().setNoteDraft(null)}>Avbryt</button>
      </div>
      <p className="note">Enter sätter upp lappen, Shift+Enter ger en ny rad. Lappen sparas med huset, så alla som öppnar huset ser den.</p>
    </section>
  );
}

/** Storleksknappar för en text */
function TextSizeRow({ size, onSize }: { size: PlanTextSize; onSize: (s: PlanTextSize) => void }) {
  return (
    <div className="row">
      {(['s', 'm', 'l'] as const).map((s) => (
        <button key={s} className={size === s ? 'active' : ''} onClick={() => onSize(s)} title={`${TEXT_PAPER[s].toLocaleString('sv-SE')} mm hög på en utskrift`}>
          {TEXT_SIZE_LABEL[s]}
        </button>
      ))}
    </div>
  );
}

/** En ny text: skriv den här, den syns i ritningen medan man skriver */
function TextDraftForm() {
  const d = useStore((s) => s.textDraft)!;
  const set = (p: Partial<TextDraft>) => useStore.setState((s) => ({ textDraft: s.textDraft ? { ...s.textDraft, ...p } : null }));
  const add = () => {
    if (!d.text?.trim()) return;
    const st = useStore.getState();
    let id = '';
    st.apply((f) => {
      const r = addText(f, d.at, d.arrow);
      id = r.id;
      return updateText(r.floor, id, { text: d.text!.trim(), ...(d.size && d.size !== 'm' ? { size: d.size } : {}) });
    });
    st.setSelection({ kind: 'text', id });
  };
  return (
    <section>
      <h3>{d.arrow ? 'Ny text med pil' : 'Ny text'}</h3>
      <textarea
        className="note-input"
        autoFocus
        rows={3}
        value={d.text ?? ''}
        placeholder="T.ex. Bärande vägg, Ny altan eller Befintligt träd"
        onChange={(e) => set({ text: e.target.value })}
        onKeyDown={(e) => enterSends(e, add)}
      />
      <TextSizeRow size={d.size ?? 'm'} onSize={(size) => set({ size })} />
      <div className="row">
        <button className="primary" disabled={!d.text?.trim()} onClick={add}>
          Sätt in texten
        </button>
        <button onClick={() => useStore.getState().setTextDraft(null)}>Avbryt</button>
      </div>
      <p className="note">Enter sätter in texten, Shift+Enter ger en ny rad. Texten kommer med på utskrivna ritningar.</p>
    </section>
  );
}

/** En text på ritningen: ändra texten, storleken och pilen */
function TextProps({ t }: { t: PlanText }) {
  const s = useStore.getState;
  return (
    <section>
      <h3>{t.arrow ? 'Text med pil' : 'Text'}</h3>
      <textarea
        className="note-input"
        rows={3}
        value={t.text}
        onFocus={() => s().beginTransient()}
        onChange={(e) => {
          const text = e.target.value;
          if (s().transientBase) s().transient((f) => updateText(f, t.id, { text }));
          else s().apply((f) => updateText(f, t.id, { text }));
        }}
        onBlur={() => {
          if (!t.text.trim()) {
            s().cancelTransient();
            s().apply((f) => deleteText(f, t.id));
            s().setSelection(null);
          } else s().endTransient();
        }}
      />
      <TextSizeRow size={t.size ?? 'm'} onSize={(size) => s().apply((f) => updateText(f, t.id, { size: size === 'm' ? undefined : size }))} />
      <div className="row">
        {t.arrow ? (
          <button onClick={() => s().apply((f) => updateText(f, t.id, { arrow: undefined }))}>Ta bort pilen</button>
        ) : (
          <button
            title="Pilen hamnar snett nedanför texten – dra i spetsen dit den ska peka"
            onClick={() => s().apply((f) => updateText(f, t.id, { arrow: { x: t.at.x + 1500, y: t.at.y + 1500 } }))}
          >
            ↘ Lägg till en pil
          </button>
        )}
        <button
          className="danger"
          onClick={() => {
            s().apply((f) => deleteText(f, t.id));
            s().setSelection(null);
          }}
        >
          Ta bort texten
        </button>
      </div>
      <p className="note">Dra i texten för att flytta den{t.arrow ? ' (pilspetsen ligger kvar) och i den runda pilspetsen för att peka på något annat' : ''}. Texten kommer med på utskrivna ritningar.</p>
    </section>
  );
}

/** Text-verktyget utan något markerat: hjälp och våningens texter */
function TextList({ floor }: { floor: Floor }) {
  const list = floor.texts ?? [];
  return (
    <section>
      <h3>Text och pilar</h3>
      <p className="note">
        Klicka i ritningen där texten ska stå. Vill du ha en pil: tryck där pilen ska peka, håll ner och dra till där texten ska
        stå. Texterna är lika stora som på en ritning i skala 1:100 och kommer med när du skriver ut ritningarna.
      </p>
      {list.length > 0 && (
        <ul className="room-list">
          {list.map((t) => (
            <li key={t.id} onClick={() => useStore.getState().setSelection({ kind: 'text', id: t.id })}>
              <span>{t.text.split('\n')[0]}</span>
              <b>{t.arrow ? '↗' : ''}</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** En lapp: läs, svara, bocka av */
function NoteProps({ n, num }: { n: Note; num: number }) {
  const { apply, setSelection } = useStore.getState();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(n.text);
  const [reply, setReply] = useState('');
  const save = () => {
    if (text.trim() && text.trim() !== n.text) apply((f) => updateNote(f, n.id, { text: text.trim() }));
    setEditing(false);
  };
  const send = () => {
    if (!reply.trim()) return;
    apply((f) => replyNote(f, n.id, reply));
    setReply('');
  };
  return (
    <section>
      <h3>
        Lapp {num} {n.done && <span className="note-done">✓ Avbockad</span>}
      </h3>
      <div className={`note-card${n.done ? ' done' : ''}`}>
        {editing ? (
          <>
            <textarea className="note-input" autoFocus rows={4} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => enterSends(e, save)} />
            <div className="row">
              <button className="primary" onClick={save}>
                Spara
              </button>
              <button
                onClick={() => {
                  setText(n.text);
                  setEditing(false);
                }}
              >
                Avbryt
              </button>
            </div>
          </>
        ) : (
          <p className="note-text">{n.text}</p>
        )}
        <small>
          {n.by || 'Okänd'} · {noteTime(n.time)}
          {!editing && (
            <button className="link" onClick={() => setEditing(true)}>
              Ändra
            </button>
          )}
        </small>
      </div>
      {(n.replies ?? []).map((r, i) => (
        <div key={i} className="note-card reply">
          <p className="note-text">{r.text}</p>
          <small>
            {r.by || 'Okänd'} · {noteTime(r.time)}
          </small>
        </div>
      ))}
      <textarea className="note-input" rows={2} value={reply} placeholder="Skriv ett svar…" onChange={(e) => setReply(e.target.value)} onKeyDown={(e) => enterSends(e, send)} />
      <div className="row">
        <button disabled={!reply.trim()} onClick={send}>
          Svara
        </button>
        <button className={n.done ? '' : 'primary'} onClick={() => apply((f) => updateNote(f, n.id, { done: !n.done }))}>
          {n.done ? 'Öppna igen' : '✓ Bocka av'}
        </button>
      </div>
      <NameField />
      <p className="note">Dra i lappen i ritningen för att flytta den. Alla lappar finns under verktyget Lapp (N).</p>
      <button
        className="danger"
        onClick={() => {
          apply((f) => deleteNote(f, n.id));
          setSelection(null);
        }}
      >
        Ta bort lappen
      </button>
    </section>
  );
}

/** Alla lappar i huset, våning för våning */
function NoteList({ house }: { house: House }) {
  const showNotes = useStore((s) => s.showNotes);
  const { setShowNotes, focusNote } = useStore.getState();
  const [showDone, setShowDone] = useState(false);
  const floors = sortedFloors(house).reverse().filter((f) => (f.notes ?? []).length > 0);
  const doneCount = house.floors.reduce((s, f) => s + (f.notes ?? []).filter((x) => x.done).length, 0);
  return (
    <section>
      <h3>Anteckningar</h3>
      <p className="note">
        Klicka i ritningen där lappen ska sitta och skriv, t.ex. "fråga om bärande vägg här". Den som öppnar huset kan svara och bocka
        av lappen när frågan är löst. Lapparna syns också i 3D, men kommer inte med på ritningarna man skriver ut.
      </p>
      <NameField />
      <label className="check">
        <input type="checkbox" checked={showNotes} onChange={(e) => setShowNotes(e.target.checked)} /> Visa lapparna i ritningen och i 3D
      </label>
      {floors.length === 0 && <p>Inga lappar i huset än.</p>}
      {floors.map((f) => {
        const list = (f.notes ?? []).map((x, i) => ({ x, i })).filter(({ x }) => showDone || !x.done);
        if (!list.length) return null;
        return (
          <div key={f.id}>
            <h4>{f.name}</h4>
            <ul className="room-list note-list">
              {list.map(({ x, i }) => (
                <li key={x.id} className={x.done ? 'done' : ''} onClick={() => focusNote(f.id, x.id)}>
                  <span>
                    <b>{x.done ? '✓' : i + 1}</b> {noteShort(x.text, 34)}
                  </span>
                  <i>{x.replies?.length ? `💬 ${x.replies.length}` : (x.by ?? '')}</i>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {doneCount > 0 && (
        <label className="check">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Visa avbockade ({doneCount})
        </label>
      )}
    </section>
  );
}

/** Ett mått från måttbandet */
function MeasureProps({ m }: { m: Measure }) {
  const { apply, setSelection } = useStore.getState();
  const dx = Math.abs(m.b.x - m.a.x);
  const dy = Math.abs(m.b.y - m.a.y);
  const slanted = dx > 5 && dy > 5;
  return (
    <section>
      <h3>Mått</h3>
      <p className="big">{measureLabel(measureLength(m))}</p>
      <dl className="facts">
        <dt>Längd</dt>
        <dd>{Math.round(measureLength(m)).toLocaleString('sv-SE')} mm</dd>
        {slanted && (
          <>
            <dt>Vågrätt</dt>
            <dd>{Math.round(dx).toLocaleString('sv-SE')} mm</dd>
            <dt>Lodrätt</dt>
            <dd>{Math.round(dy).toLocaleString('sv-SE')} mm</dd>
          </>
        )}
      </dl>
      <p className="note">Dra i en ände för att flytta den. Den fäster mot väggarnas ytor och hörn och möblernas kanter (Alt = fritt, Shift = vågrätt eller lodrätt).</p>
      <button
        className="danger"
        onClick={() => {
          apply((f) => deleteMeasure(f, m.id));
          setSelection(null);
        }}
      >
        Ta bort måttet
      </button>
    </section>
  );
}

/** Måttbandet: alla mått på våningen */
function MeasureList({ floor }: { floor: Floor }) {
  const { apply, setSelection } = useStore.getState();
  const list = floor.measures ?? [];
  return (
    <section>
      <h3>Måttband</h3>
      <p className="note">
        Klicka på två punkter i ritningen för att mäta. Punkterna fäster mot väggarnas färdiga ytor och hörn, kanterna i dörrar och
        fönster, och möblernas och trappornas kanter. Den andra punkten fäster gärna vinkelrätt mot en yta, så att du får kortaste
        avståndet. Håll Shift för vågrätt eller lodrätt och Alt för att mäta fritt. I 3D finns knappen Mät. Måtten som ligger kvar
        kommer med på utskrivna ritningar.
      </p>
      {list.length > 0 ? (
        <>
          <ul className="room-list">
            {list.map((m, i) => (
              <li key={m.id} onClick={() => setSelection({ kind: 'measure', id: m.id })}>
                <span>Mått {i + 1}</span>
                <b>{measureLabel(measureLength(m))}</b>
              </li>
            ))}
          </ul>
          <button
            className="danger"
            onClick={() => {
              apply(clearMeasures);
              setSelection(null);
            }}
          >
            Ta bort alla mått på våningen
          </button>
        </>
      ) : (
        <p>Inga mått på den här våningen än.</p>
      )}
    </section>
  );
}

/** Flera saker markerade */
function MultiProps({ items, floor, rooms }: { items: MultiItem[]; floor: Floor; rooms: Room[] }) {
  const clip = useStore((s) => s.clipMulti);
  const setSelection = useStore((s) => s.setSelection);
  const whole = wholeRooms(floor, items, rooms);
  const b = itemsBox(floor, items);
  return (
    <section>
      <h3>{items.length} saker markerade</h3>
      <p>{describeItems(items)}</p>
      <dl className="facts">
        {whole.length > 0 && (
          <>
            <dt>Hela rum</dt>
            <dd>{whole.map((r) => r.name).join(', ')}</dd>
          </>
        )}
        {b && (
          <>
            <dt>Ytan</dt>
            <dd>
              {formatM(b.x1 - b.x0)} × {formatM(b.y1 - b.y0)}
            </dd>
          </>
        )}
      </dl>
      <div className="row wrap">
        <button onClick={() => rotateSel(-90)} title="Vrid 90° moturs kring mitten (Q)">
          ↺ Vrid
        </button>
        <button onClick={() => rotateSel(90)} title="Vrid 90° medurs kring mitten (E)">
          ↻ Vrid
        </button>
        <button onClick={() => mirrorSel('x')} title="Spegla vänster–höger. Dörrar slår åt samma håll i det speglade rummet.">
          ⇆ Spegla
        </button>
        <button onClick={() => mirrorSel('y')} title="Spegla upp–ner">
          ⇅ Spegla
        </button>
      </div>
      <div className="row wrap">
        <button onClick={() => copySel()} title="Kopiera (Ctrl+C). Kopian kan klistras in på samma eller en annan våning.">
          ⧉ Kopiera
        </button>
        {clip && (
          <button onClick={() => pasteSel()} title="Klistra in (Ctrl+V)">
            📋 Klistra in
          </button>
        )}
        <button className="danger" onClick={() => deleteSel()} title="Ta bort allt som är markerat (Delete)">
          Ta bort
        </button>
        <button onClick={() => setSelection(null)} title="Släpp markeringen (Esc)">
          Avmarkera
        </button>
      </div>
      <p className="note">
        Dra i något av det markerade för att flytta allt. Piltangenterna flyttar 1 cm (med Shift 10 cm). Shift-klicka för att
        lägga till eller ta bort en sak, eller dra en ruta med Shift. Shift-klick i ett rum tar med väggarna runt det och det som
        står i rummet. Dörrar och fönster följer med sina väggar. Väggar som sitter ihop med det markerade töjs med.
      </p>
    </section>
  );
}

function ZoneProps({ z, rooms }: { z: ZoneLine; rooms: Room[] }) {
  const { apply, setSelection } = useStore.getState();
  // Zonerna på var sida om gränsen
  const mid = { x: (z.a.x + z.b.x) / 2, y: (z.a.y + z.b.y) / 2 };
  const L = Math.hypot(z.b.x - z.a.x, z.b.y - z.a.y);
  const n = L > 0 ? { x: -(z.b.y - z.a.y) / L, y: (z.b.x - z.a.x) / L } : { x: 0, y: 0 };
  const sides = [1, -1]
    .map((s) => roomAt(rooms, { x: mid.x + n.x * s * 150, y: mid.y + n.y * s * 150 }))
    .filter((r): r is Room => !!r);
  const split = sides.length === 2 && sides[0] !== sides[1];
  return (
    <section>
      <h3>Zongräns</h3>
      <p className="note">
        En osynlig gräns som delar rummet i zoner. Varje zon har egen rumstyp, area och golv och får egna regler för el, VA och
        ventilation (till exempel frånluft i köksdelen). Det blir ingen vägg – i 3D och på ritningen är det fortfarande ett rum.
      </p>
      {split ? (
        <ul className="room-list">
          {sides.map((r) => (
            <li key={r.key} onClick={() => setSelection({ kind: 'room', at: r.label })}>
              <i style={{ background: roomTypeInfo(r.type).color }} />
              <span>{r.name}</span>
              <b>{formatArea(r.area)}</b>
            </li>
          ))}
        </ul>
      ) : (
        <p className="warn">
          Gränsen delar inte rummet än. Båda ändarna måste sitta på en vägg (eller på en annan zongräns) – dra i ändarna.
        </p>
      )}
      <dl className="facts">
        <dt>Längd</dt>
        <dd>{formatM(L)}</dd>
      </dl>
      <p className="note">Klicka på en zon för att ge den namn och typ. Dra i ändarna för att flytta gränsen.</p>
      <button
        className="danger"
        onClick={() => {
          apply((f) => deleteZone(f, z.id));
          setSelection(null);
        }}
      >
        Ta bort zongränsen
      </button>
    </section>
  );
}

/** Fritext om ett rum. Sparas när man lämnar rutan, också när man klickar direkt i ritningen så att panelen byts. */
function RoomTextArea({ label, value, placeholder, rows, onSave }: { label: string; value: string; placeholder: string; rows: number; onSave: (t: string) => void }) {
  const [text, setText] = useState(value);
  const last = useRef({ text, value, onSave });
  last.current = { text, value, onSave };
  useEffect(() => setText(value), [value]);
  const commit = () => {
    const c = last.current;
    const t = c.text.trim();
    if (t === c.value) return;
    c.value = t; // sparas bara en gång
    c.onSave(t);
  };
  useEffect(() => commit, []);
  return (
    <label className="field">
      <span>{label}</span>
      <textarea className="note-input" rows={rows} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} onBlur={commit} />
    </label>
  );
}

/** Rumsbeskrivningen: egna ord om taket och övrigt, och vad appen redan vet om rummet */
function RoomDescSection({ r }: { r: Room }) {
  const house = useStore((s) => s.house);
  const floorId = useStore((s) => s.floorId);
  const d = useMemo(() => roomDescriptions(house).find((x) => x.floorId === floorId && x.key === r.key), [house, floorId, r.key]);
  if (!d) return null;
  // Rummet kan ha fått en etikett sedan rutan ritades (två fält efter varandra), så den aktuella läses vid sparandet
  const save = (patch: { ceilingText?: string; descText?: string }) =>
    useStore.getState().applyHouse((h) => ({
      ...h,
      floors: h.floors.map((f) => {
        if (f.id !== floorId) return f;
        const tag = roomAt(detectRooms(f), r.label)?.tag;
        return upsertRoomTag(f, { ...(tag ?? { id: newId('r'), at: r.label, name: r.name, type: r.type }), ...patch });
      }),
    }));
  const field = (key: 'ceilingText' | 'descText', label: string, placeholder: string, rows: number) => (
    <RoomTextArea key={`${floorId}:${Math.round(r.label.x)},${Math.round(r.label.y)}:${key}`} label={label} value={r.tag?.[key] ?? ''} placeholder={placeholder} rows={rows} onSave={(t) => save({ [key]: t || undefined })} />
  );
  const line = (label: string, list: string[]) => (
    <li>
      {label}: {list.length ? list.join(', ') : '–'}
    </li>
  );
  return (
    <>
      <h3>Rumsbeskrivning</h3>
      {field('ceilingText', 'Tak', 'T.ex. Målat vitt, eller vit träpanel', 1)}
      {field('descText', 'Övrigt', 'T.ex. Vita golvlister, dimmer vid sängen', 3)}
      <details>
        <summary>Det här kommer med av sig självt</summary>
        <ul className="area-bia">
          {line('Rumsnummer', [d.no])}
          {line('Takhöjd', [d.height])}
          {line('Golv', [d.golv])}
          {line('Väggar', [d.vagg])}
          {line('El', d.el)}
          {line('Värme och luft', d.klimat)}
          {line('Inredning och utrustning', d.inredning)}
        </ul>
      </details>
      <p className="note">Rumsbeskrivningen för hela huset finns under Ritningar… och kommer med i PDF:en.</p>
    </>
  );
}

/** Boarea eller biarea för rummet: automatiskt efter typen, eller eget val */
function AreaKindField({ r }: { r: Room }) {
  const house = useStore((s) => s.house);
  const floor = useStore((s) => s.house.floors.find((f) => f.id === s.floorId));
  const { apply, setSelection } = useStore.getState();
  if (!floor || r.type === 'luftrum' || r.type === 'ute') return null;
  const auto = autoAreaKind(house, floor, r) === 'boa' ? 'boarea' : 'biarea';
  return (
    <label className="field">
      <span>Räknas som (areor)</span>
      <select
        value={r.tag?.areaAs ?? ''}
        onChange={(e) => {
          e.target.blur();
          const tag = { ...r.tag, id: r.tag?.id ?? newId('r'), at: r.label, name: r.name, type: r.type, areaAs: (e.target.value || undefined) as 'boa' | 'bia' | undefined };
          apply((f) => upsertRoomTag(f, tag));
          setSelection({ kind: 'room', at: r.label });
        }}
      >
        <option value="">Automatiskt ({auto})</option>
        <option value="boa">Boarea (BOA)</option>
        <option value="bia">Biarea (BIA)</option>
      </select>
    </label>
  );
}

/** Husets areor per våning: BOA, BIA, BTA, OPA och byggnadsarean */
function AreaSection() {
  const house = useStore((s) => s.house);
  const a = useMemo(() => houseAreas(house), [house]);
  if (!a.floors.length) return null;
  const n = (v: number) => v.toFixed(1).replace('.', ',');
  const cells = (x: { boa: number; bia: number; bta: number; opa: number }) => [x.boa, x.bia, x.bta, x.opa].map((v, i) => <td key={i}>{n(v)}</td>);
  return (
    <>
      <h3>Areor (m²)</h3>
      <table className="area-table">
        <thead>
          <tr>
            <th />
            <th title="Boarea: bostadens golv innanför ytterväggarna, med innerväggar och trappor">BOA</th>
            <th title="Biarea: garage, teknikrum, uterum, förråd som bara nås utifrån och källare">BIA</th>
            <th title="Bruttoarea: våningen mätt till ytterväggarnas utsida">BTA</th>
            <th title="Öppenarea: carport, altan och balkong som är ritade med öppna sidor">OPA</th>
          </tr>
        </thead>
        <tbody>
          {a.floors.map((f) => (
            <tr key={f.id}>
              <th>{f.name}</th>
              {cells(f)}
            </tr>
          ))}
          {a.floors.length > 1 && (
            <tr className="sum">
              <th>Hela huset</th>
              {cells(a.total)}
            </tr>
          )}
        </tbody>
      </table>
      {a.biaParts.length > 0 && (
        <details>
          <summary>Vad som är biarea</summary>
          <ul className="area-bia">
            {a.biaParts.map((p, i) => (
              <li key={i}>
                {p.floor}: {p.room}, {n(p.area)} m² ({p.why})
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="note">
        Räknat enligt huvudreglerna i svensk standard (SS 21054).{a.low > 0.05 ? ` ${n(a.low)} m² golv under snedtaket är för lågt och räknas inte.` : ''} Klicka
        på ett rum för att välja om det är boarea eller biarea.
      </p>
    </>
  );
}

function RoomProps({ r }: { r: Room }) {
  const { apply, setSelection } = useStore.getState();
  const save = (name: string, type: RoomType) => {
    const tag = { ...r.tag, id: r.tag?.id ?? newId('r'), at: r.label, name, type };
    apply((f) => upsertRoomTag(f, tag));
    setSelection({ kind: 'room', at: r.label });
  };
  // Riktningen på rummets längsta vägg (insida), 0–179°
  const longest = (() => {
    let best = 0;
    let ang = 0;
    r.inner.forEach((p, i) => {
      const q = r.inner[(i + 1) % r.inner.length];
      const L = Math.hypot(q.x - p.x, q.y - p.y);
      if (L > best) {
        best = L;
        ang = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
      }
    });
    return ((Math.round(ang) % 180) + 180) % 180;
  })();
  const rot = r.tag?.floorRot ?? 0;
  const setMat = (patch: { floorMat?: string; wallMat?: string; floorRot?: number }) => {
    const tag = { ...r.tag, id: r.tag?.id ?? newId('r'), at: r.label, name: r.name, type: r.type, ...patch };
    apply((f) => upsertRoomTag(f, tag));
    setSelection({ kind: 'room', at: r.label });
  };
  return (
    <section>
      <h3>{r.zoneEdges ? 'Zon' : 'Rum'}</h3>
      {r.zoneEdges && (
        <p className="note">
          Den här ytan är en zon i ett större rum (avgränsad med en streckad zongräns). Den får egen typ, area och golv, men det
          finns ingen vägg mot resten av rummet.
        </p>
      )}
      <TextField label="Namn" value={r.name} onCommit={(v) => save(v, r.type)} />
      <label className="field">
        <span>Typ</span>
        <select
          value={r.type}
          onChange={(e) => {
            e.target.blur();
            const type = e.target.value as RoomType;
            // Byt även namn om det fortfarande är typens standardnamn
            const keepName = r.name !== roomTypeInfo(r.type).label;
            save(keepName ? r.name : roomTypeInfo(type).label, type);
          }}
        >
          {ROOM_TYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <AreaKindField r={r} />
      {r.type === 'carport' && (
        <p className="note">
          Carport/garage är ouppvärmd: ingen värme eller ventilation, den räknas inte i boytan eller Atemp och ingår inte i husets
          isolerade platta. Lägg ut en grund under den med Grund-verktyget. Väggarna kan vara oisolerade eller öppna sidor med stolpar.
        </p>
      )}
      {r.type === 'garage' && (
        <p className="note">
          Uppvärmt garage: ligger på husets isolerade platta och räknas in i Atemp och energiberäkningen, men inte i boytan. Det får
          värme och frånluft. Väggarna ut ska vara vanliga isolerade ytterväggar och porten en isolerad garageport. Väggen mot
          bostaden bör vara tät (brandcell), med en tät dörr.
        </p>
      )}
      {r.type === 'luftrum' && (
        <p className="note">
          Luftrum: här finns inget golv, så rummet på våningen under blir öppet ända upp hit. Väggarna mot resten av våningen bör
          vara räcken (välj väggtyp Räcke). Bjälklaget avväxlas runt öppningen.
        </p>
      )}
      <MaterialPicker
        label="Golv"
        category="golv"
        value={r.tag?.floorMat}
        allowNone={isWetRoom(r.type) ? 'Standard för våtrum (ljus klinker i 3D)' : 'Rumstypens färg'}
        onChange={(id) => setMat({ floorMat: id ?? undefined })}
      />
      {r.tag?.floorMat && (
        <div className="field">
          <span>Läggriktning</span>
          <div className="row wrap">
            <button className={rot === 0 ? 'active' : ''} onClick={() => setMat({ floorRot: 0 })} title="Brädorna går vänster–höger">
              ↔
            </button>
            <button className={rot === 90 ? 'active' : ''} onClick={() => setMat({ floorRot: 90 })} title="Brädorna går uppåt–nedåt">
              ↕
            </button>
            <button className={rot === 45 ? 'active' : ''} onClick={() => setMat({ floorRot: 45 })} title="Diagonalt">
              ⤡ 45°
            </button>
            <button className={rot === longest ? 'active' : ''} onClick={() => setMat({ floorRot: longest })}>
              Längs längsta väggen
            </button>
          </div>
          <NumberField label="Vinkel" value={rot} unit="°" onCommit={(v) => setMat({ floorRot: ((Math.round(v) % 180) + 180) % 180 })} />
        </div>
      )}
      <MaterialPicker
        label="Väggar (insida)"
        category="vagg"
        value={r.tag?.wallMat ?? roomDefaultMats(r.type).vagg}
        onChange={(id) => setMat({ wallMat: id ?? undefined })}
      />
      <dl className="facts">
        <dt>Golvarea</dt>
        <dd>{formatArea(r.area)}</dd>
        <dt>Omkrets (insida)</dt>
        <dd>{formatM(r.perimeter)}</dd>
      </dl>
      <p className="note">Rummet hittas automatiskt utifrån väggarna. Arean mäts på väggarnas insida.</p>
      <RoomDescSection r={r} />
    </section>
  );
}

function HouseTab() {
  const [sunOpen, setSunOpen] = useState(false);
  const house = useStore((s) => s.house);
  const { applyHouse } = useStore.getState();
  const houseTotal = useMemo(
    () => house.floors.reduce((s, f) => s + detectRooms(f).filter(isFloorRoom).reduce((a, r) => a + r.area, 0), 0),
    [house],
  );
  return (
    <section>
      <h3>Huset</h3>
      <TextField label="Husets namn" value={house.name} onCommit={(name) => applyHouse((h) => ({ ...h, name }))} />
      <label className="field">
        <span>Var är norr? (vridning medurs från uppåt i ritningen)</span>
        <span className="north-row">
          <input
            type="range"
            min={0}
            max={355}
            step={5}
            value={northDeg(house)}
            onChange={(e) => {
              const v = Number(e.target.value);
              applyHouse((h) => ({ ...h, north: v }));
            }}
          />
          <b>{northDeg(house)}°</b>
          <span className="muted">{house.north === undefined ? 'uppåt antas' : `uppåt = ${compassName(planBearing(house, { x: 0, y: -1 }))}`}</span>
        </span>
      </label>
      <button className="sun-open" onClick={() => setSunOpen(true)} title="Soltimmar i rummen och på tomten, månad för månad">
        ☀ Sol och skugga …
      </button>
      {sunOpen && <SunDialog onClose={() => setSunOpen(false)} />}
      <SlopeSection />
      <dl className="facts">
        <dt>Golvarea, hela huset</dt>
        <dd>{formatArea(houseTotal)}</dd>
        <dt>Våningar</dt>
        <dd>{house.floors.length} st</dd>
      </dl>
      <div className="mirror-house">
        <span>Spegelvänd hela huset</span>
        <div className="row">
          <button
            title="Alla våningar, taket, uppfarten och tomtytorna, tekniken och måtten speglas kring husets mitt. Tomtgränsen och norr ligger kvar."
            onClick={() => {
              useStore.getState().setSelection(null);
              applyHouse((h) => mirrorHouse(h, 'x'));
            }}
          >
            ⇆ Vänster–höger
          </button>
          <button
            title="Alla våningar, taket, uppfarten och tomtytorna, tekniken och måtten speglas kring husets mitt. Tomtgränsen och norr ligger kvar."
            onClick={() => {
              useStore.getState().setSelection(null);
              applyHouse((h) => mirrorHouse(h, 'y'));
            }}
          >
            ⇅ Upp–ner
          </button>
        </div>
      </div>
      <AreaSection />
      <PlanCheckSection />
      <PlotSection />
      <h3>Utsida</h3>
      <MaterialPicker
        label="Fasad"
        category="fasad"
        value={house.facadeMat ?? DEFAULT_MAT.fasad}
        onChange={(id) => applyHouse((h) => ({ ...h, facadeMat: id ?? undefined }))}
      />
      <MaterialPicker
        label="Tak"
        category="tak"
        value={house.roofMat ?? DEFAULT_MAT.tak}
        onChange={(id) => applyHouse((h) => ({ ...h, roofMat: id ?? undefined }))}
      />
      <details className="keys-box">
        <summary>Kortkommandon</summary>
        <dl className="keys">
        <dt>V</dt>
        <dd>Markera</dd>
        <dt>R</dt>
        <dd>Rum (rektangel)</dd>
        <dt>W</dt>
        <dd>Vägg</dd>
        <dt>D / F</dt>
        <dd>Dörr / fönster</dd>
        <dt>T</dt>
        <dd>Trappa</dd>
        <dt>M</dt>
        <dd>Möbler</dd>
        <dt>Q / E</dt>
        <dd>Vrid möbel</dd>
        <dt>PgUp / PgDn</dt>
        <dd>Byt våning</dd>
        <dt>Ctrl+Z / Y</dt>
        <dd>Ångra / gör om</dd>
        <dt>G</dt>
        <dd>Grund</dd>
        <dt>Z</dt>
        <dd>Zongräns (dela ett rum i zoner)</dd>
        <dt>Ctrl+S</dt>
        <dd>Spara</dd>
        <dt>Ctrl+C / V</dt>
        <dd>Kopiera / klistra in dörr eller fönster</dd>
        <dt>Delete</dt>
        <dd>Ta bort markerat</dd>
        </dl>
      </details>
    </section>
  );
}

function RoofTab() {
  return (
    <section>
      <h3>Tak</h3>
      <RoofSection />
      <RoofWindowsInRoofTab />
      <SolarInRoofTab />
    </section>
  );
}

function FloorTab({ floor, rooms }: { floor: Floor; rooms: Room[] }) {
  const house = useStore((s) => s.house);
  const { setSelection } = useStore.getState();
  const total = rooms.filter(isFloorRoom).reduce((s, r) => s + r.area, 0);
  const houseTotal = useMemo(
    () => house.floors.reduce((s, f) => s + detectRooms(f).filter(isFloorRoom).reduce((a, r) => a + r.area, 0), 0),
    [house],
  );
  const wallsBy = (k: WallKind) => floor.walls.filter((w) => w.kind === k).reduce((s, w) => s + wallLength(w), 0);
  const doors = floor.openings.filter((o) => o.kind !== 'fonster').length;
  const windows = floor.openings.filter((o) => o.kind === 'fonster').length;
  return (
    <section>
      <FloorSection floor={floor} />
      <UnderlaySection floor={floor} />
      <DecorSection floor={floor} />
      <h3>Rum – {floor.name}</h3>
      {rooms.length === 0 ? (
        <p className="note">Inga slutna rum än.</p>
      ) : (
        <ul className="room-list">
          {rooms
            .slice()
            .sort((a, b) => b.area - a.area)
            .map((r) => (
              <li key={r.key} onClick={() => setSelection({ kind: 'room', at: r.label })}>
                <i style={{ background: roomTypeInfo(r.type).color }} />
                <span>{r.name}</span>
                <b>{formatArea(r.area)}</b>
              </li>
            ))}
          <li className="total">
            <span>Summa {floor.name.toLowerCase()}</span>
            <b>{formatArea(total)}</b>
          </li>
          {house.floors.length > 1 && (
            <li className="total">
              <span>Hela huset</span>
              <b>{formatArea(houseTotal)}</b>
            </li>
          )}
        </ul>
      )}
      <h3>Sammanställning</h3>
      <dl className="facts">
        <dt>Yttervägg</dt>
        <dd>{formatM(wallsBy('yttervagg'))}</dd>
        <dt>Innervägg</dt>
        <dd>{formatM(wallsBy('innervagg'))}</dd>
        {wallsBy('kallvagg') > 0 && (
          <>
            <dt>Oisolerad vägg</dt>
            <dd>{formatM(wallsBy('kallvagg'))}</dd>
          </>
        )}
        {wallsBy('oppen') > 0 && (
          <>
            <dt>Öppen sida</dt>
            <dd>{formatM(wallsBy('oppen'))}</dd>
          </>
        )}
        {wallsBy('racke') > 0 && (
          <>
            <dt>Räcke</dt>
            <dd>{formatM(wallsBy('racke'))}</dd>
          </>
        )}
        <dt>Dörrar</dt>
        <dd>{doors} st</dd>
        <dt>Fönster</dt>
        <dd>{windows} st</dd>
      </dl>
    </section>
  );
}

/** Inred rummen: lägger ut småsaker automatiskt (kan ångras, och läggs om nästa gång) */
function DecorSection({ floor }: { floor: Floor }) {
  const { apply } = useStore.getState();
  const n = (floor.furniture ?? []).filter((f) => f.auto).length;
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <h3>Inredning</h3>
      <div className="row">
        <button
          onClick={() => {
            let added = 0;
            apply((fl) => {
              const r = decorateFloor(fl, useStore.getState().house);
              added = r.added;
              return r.floor;
            });
            setMsg(added ? `${added} saker utlagda. Ångra med ↶ om du inte vill ha dem.` : 'Hittade inget att lägga ut – ställ först ut möbler (soffa, säng, bord) i rummen.');
          }}
          title="Lägger ut kuddar, tavlor, växter, skålar, böcker, mattor och gardiner efter möblerna i rummen"
        >
          {n ? 'Inred rummen igen' : 'Inred rummen'}
        </button>
        {n > 0 && (
          <button
            onClick={() => {
              apply((fl) => ({ ...fl, furniture: (fl.furniture ?? []).filter((f) => !f.auto) }));
              setMsg(null);
            }}
          >
            Ta bort småsakerna
          </button>
        )}
      </div>
      <p className="note">
        {msg ??
          (n
            ? `${n} småsaker är utlagda automatiskt. Trycker du igen läggs de om efter hur möblerna står nu – saker du själv ställt ut rörs inte.`
            : 'Lägger ut kuddar i soffan, tavlor ovanför soffan och sängen, skål och vas på borden, böcker, en matta under soffbordet, växter i hörnen, gardiner vid fönstren, kakel och fläkt i köket och handdukar och badrumsmatta i badrummet.')}
      </p>
    </>
  );
}

function FloorSection({ floor }: { floor: Floor }) {
  const house = useStore((s) => s.house);
  const { applyHouse, apply, deleteFloor } = useStore.getState();
  const elev = floorElevations(house).get(floor.id) ?? 0;
  const lvl = (mm: number) => `${mm >= 0 ? '+' : '−'}${(Math.abs(mm) / 1000).toFixed(2).replace('.', ',')} m`;
  return (
    <>
      <h3>Våning</h3>
      <TextField
        label="Namn"
        value={floor.name}
        onCommit={(name) => applyHouse((h) => ({ ...h, floors: h.floors.map((f) => (f.id === floor.id ? { ...f, name } : f)) }))}
      />
      {kneeOf(floor) ? (
        <NumberField
          label="Innerväggarnas höjd (där innertaket blir plant)"
          value={floorHeight(floor)}
          unit="mm"
          min={1000}
          onCommit={(v) => apply((f) => ({ ...f, walls: f.walls.map((w) => (w.kind === 'racke' || isOuterKind(w.kind) ? w : { ...w, height: v })) }))}
        />
      ) : (
        <NumberField
          label="Vägghöjd (alla väggar på våningen)"
          value={floorHeight(floor)}
          unit="mm"
          min={1000}
          onCommit={(v) => apply((f) => ({ ...f, walls: f.walls.map((w) => (w.kind === 'racke' ? w : { ...w, height: v })) }))}
        />
      )}
      <KneeSection floor={floor} />
      <dl className="facts">
        <dt>Golvnivå</dt>
        <dd>{lvl(elev)}</dd>
        <dt>Golv till golv</dt>
        <dd>{floorToFloor(floor)} mm</dd>
      </dl>
      {house.floors.length > 1 && (
        <button
          className="danger"
          onClick={() => {
            if (confirm(`Ta bort ${floor.name} med allt på den? (Går att ångra med Ctrl+Z)`)) deleteFloor(floor.id);
          }}
        >
          Ta bort {floor.name.toLowerCase()}
        </button>
      )}
    </>
  );
}

/** Vindsvåning under snedtak: knäväggar (bara på översta våningen, där taket sitter) */
function KneeSection({ floor }: { floor: Floor }) {
  const house = useStore((s) => s.house);
  const { apply } = useStore.getState();
  if (floor.level < 0 || floorAbove(house, floor)) return null;
  const knee = kneeOf(floor);
  const pitch = house.roof?.pitch ?? 27;
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={!!knee}
          onChange={(e) => {
            const gable = gableTest(roofModel(house), floorElevations(house).get(floor.id) ?? 0);
            apply((f) => setKnee(f, e.target.checked ? DEFAULT_KNEE : null, gable));
          }}
        />{' '}
        Vindsvåning under
        snedtak (knäväggar)
      </label>
      {knee && (
        <>
          <NumberField label="Knäväggarnas höjd" value={knee} unit="mm" min={300} onCommit={(v) => apply((f) => setKnee(f, Math.max(300, v)))} />
          <p className="note">
            Taket vilar på de låga ytterväggarna (knäväggarna). Innertaket följer snedtaket upp till innerväggarnas höjd och är plant
            därovanför. Vill du ha fönster i en gavel kan du göra gavelväggen högre. En takkupa lägger du till genom att markera en
            knävägg på långsidan.
          </p>
          {pitch < 35 && (
            <p className="note">
              Taket lutar {pitch}°. En vindsvåning blir rymligare med brantare tak, ca 38–45° (ändra under fliken Tak).
            </p>
          )}
        </>
      )}
    </>
  );
}

/** Takkupa på en knävägg (vindsvåning) */
function DormerSection({ w }: { w: Wall }) {
  const house = useStore((s) => s.house);
  const floor = useStore((s) => activeFloor(s));
  const { apply, setSelection } = useStore.getState();
  const knee = kneeOf(floor);
  const info = useMemo(() => roofModel(house)?.dormers.find((d) => d.wallId === w.id), [house, w.id]);
  if (!knee || !isOuterKind(w.kind)) return null;
  const isDormer = w.height > knee + 100;
  return (
    <>
      <h3>Takkupa</h3>
      {isDormer ? (
        <>
          {info ? (
            info.problem ? (
              <p className="warn">{info.problem}</p>
            ) : (
              <p className="note">
                Väggen är högre än knäväggarna och blir framsidan på en takkupa. Ändra väggens höjd för att göra kupan högre eller lägre,
                och sätt ett fönster i den.
              </p>
            )
          ) : (
            <p className="note">Väggen är högre än knäväggarna. På en gavel blir det plats för fönster; på långsidan blir den en takkupa.</p>
          )}
          {info && (
            <label className="field">
              <span>Kupans tak</span>
              <select value={w.dormer ?? 'sadel'} onChange={(e) => apply((f) => updateWall(f, w.id, { dormer: e.target.value as 'sadel' | 'pulpet' }))}>
                <option value="sadel">Sadeltak</option>
                <option value="pulpet">Pulpettak</option>
              </select>
            </label>
          )}
          <button onClick={() => apply((f) => updateWall(f, w.id, { height: knee }))}>Ta bort takkupan (sänk väggen)</button>
        </>
      ) : (
        <>
          <p className="note">Lägg en takkupa mitt på väggen. Väggen delas och mittbiten höjs till {dormerFront(knee)} mm så att ett fönster får plats.</p>
          <button
            onClick={() => {
              let id: string | null = null;
              const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
              apply((f) => {
                const r = addDormer(f, w.id, Math.min(2400, Math.max(1200, L - 1200)), dormerFront(knee));
                if (!r) return f;
                id = r.id;
                return r.floor;
              });
              if (id) setSelection({ kind: 'wall', id });
              else alert('Det gick inte att dela väggen där – flytta fönstret eller dörren i mitten av väggen först.');
            }}
          >
            ＋ Lägg till takkupa
          </button>
        </>
      )}
    </>
  );
}

const COLORS = ['#f6f5f2', '#d9d4ca', '#9a9a96', '#3a3a3a', '#6b7a8f', '#8fa7b8', '#7d9b7a', '#c9b79c', '#b5835a', '#a07a52', '#8a3b2e', '#d8b44a'];

/** Skorstenen till en kamin eller eldstad: hur den går och vad som ska tänkas på */
function CarInfo({ f }: { f: Furniture }) {
  const house = useStore((st) => st.house);
  const floor = useStore((st) => activeFloor(st));
  const c = useMemo(() => carCheck(house, floor, f), [house, floor, f]);
  return (
    <>
      <p className="note">
        {(f.w / 1000).toFixed(2).replace('.', ',')} m bred (utan backspeglar), {(f.d / 1000).toFixed(2).replace('.', ',')} m lång och{' '}
        {(f.h / 1000).toFixed(2).replace('.', ',')} m hög. Ändra måtten nedan om du har en viss bil i tankarna. {c.info.join(' ')}
      </p>
      {c.warnings.map((w) => (
        <p key={w} className="warn">
          {w}
        </p>
      ))}
    </>
  );
}

function ChimneyInfo({ f }: { f: Furniture }) {
  const house = useStore((st) => st.house);
  const c = chimneyOf(house, f.id);
  if (!c) return null;
  const via = c.through.map((x) => x.name).join(' och ');
  return (
    <>
      <p className="note">
        {CHIMNEY_LABEL[c.kind]} ({c.kind === 'stal' ? `Ø ${c.size / 10} cm` : `${c.size / 10} × ${c.size / 10} cm`}) går rakt upp
        {via ? ` genom bjälklaget till ${via}` : ''}
        {c.roofZ !== null ? ' och ut genom taket' : ''}, totalt {(c.length / 1000).toFixed(1).replace('.', ',')} m. Mynningen hamnar {(ABOVE_ROOF / 1000).toFixed(1).replace('.', ',')} m över
        taket där den går ut. Skorstenen följer med när eldstaden flyttas.
      </p>
      <p className="note">
        Bakom eldstaden står ett obrännbart väggskydd och framför den ett golvskydd. Följ tillverkarens avstånd till brännbart material. Eldstaden ska
        anmälas till kommunen och besiktas av skorstensfejaren innan den används.
      </p>
      {c.warnings.map((w) => (
        <p key={w} className="warn">
          {w}
        </p>
      ))}
    </>
  );
}

function FurnitureProps({ f }: { f: Furniture }) {
  const { apply, setSelection } = useStore.getState();
  const def = furnDef(f.type);
  const set = (patch: Partial<Furniture>) => apply((fl) => updateFurniture(fl, f.id, patch));
  return (
    <section>
      <h3>{def?.name ?? 'Möbel'}</h3>
      {def?.chimney && <ChimneyInfo f={f} />}
      {def?.cat === 'bilar' && <CarInfo f={f} />}
      {(f.type === 'spis' || f.type === 'hallflakt') && <HobSection f={f} />}
      <NumberField label="Bredd" value={f.w} unit="mm" min={100} onCommit={(v) => set({ w: v })} />
      <NumberField label="Djup" value={f.d} unit="mm" min={100} onCommit={(v) => set({ d: v })} />
      <NumberField label="Höjd" value={f.h} unit="mm" min={5} onCommit={(v) => set({ h: v })} />
      {(def?.decor || (f.z ?? 0) > 0) && (
        <NumberField label="Höjd över golvet" value={f.z ?? 0} unit="mm" min={0} onCommit={(v) => set({ z: v > 0 ? v : undefined })} />
      )}
      {FURN_MODELS[f.type] && (
        <>
          <label className="field">
            <span>Utseende i 3D</span>
            <select
              value={f.look ?? 'modell'}
              onChange={(e) => {
                e.target.blur();
                set({ look: e.target.value === 'enkel' ? 'enkel' : undefined });
              }}
            >
              <option value="modell">Verklighetstrogen</option>
              <option value="enkel">Enkel (byggd i appen)</option>
            </select>
          </label>
          <p className="note">
            {f.look === 'enkel'
              ? 'Den enkla möbeln får färgen du väljer nedan.'
              : `${FURN_MODELS[f.type].style}. Färgen nedan gäller bara den enkla möbeln. Modellen sträcks till måtten ovan.`}
          </p>
          {f.look !== 'enkel' && (f.w !== FURN_MODELS[f.type].size[0] || f.d !== FURN_MODELS[f.type].size[1] || f.h !== FURN_MODELS[f.type].size[2]) && (
            <button
              onClick={() => {
                const [w, d, h] = FURN_MODELS[f.type].size;
                set({ w, d, h });
              }}
              title="Så ser modellen ut som den är tänkt, utan att sträckas"
            >
              Modellens mått ({FURN_MODELS[f.type].size.map((v) => Math.round(v / 10)).join(' × ')} cm)
            </button>
          )}
        </>
      )}
      <NumberField label="Vinkel" value={f.rotation} unit="°" min={-360} onCommit={(v) => set({ rotation: ((Math.round(v) % 360) + 360) % 360 })} />
      <div className="field">
        <span>Färg</span>
        <div className="colors">
          {COLORS.map((c) => (
            <button key={c} className={`color${f.color === c ? ' active' : ''}`} style={{ background: c }} onClick={() => set({ color: c })} />
          ))}
          <input type="color" value={f.color} onChange={(e) => set({ color: e.target.value })} title="Valfri färg" />
        </div>
      </div>
      <div className="row">
        <button onClick={() => set({ rotation: (f.rotation + 270) % 360 })}>↺ Vrid</button>
        <button onClick={() => set({ rotation: (f.rotation + 90) % 360 })}>↻ Vrid</button>
        <button
          onClick={() => {
            let id: string | null = null;
            apply((fl) => {
              const r = addFurniture(fl, f.type, { x: f.center.x + 300, y: f.center.y + 300 }, f.rotation);
              if (!r) return fl;
              id = r.id;
              return updateFurniture(r.floor, r.id, { w: f.w, d: f.d, h: f.h, color: f.color, hobVent: f.hobVent });
            });
            if (id) setSelection({ kind: 'furniture', id });
          }}
        >
          ⧉ Kopiera
        </button>
      </div>
      <p className="note">Dra möbeln i ritningen för att flytta den – den fäster mot väggar. Håll Alt för att ställa den fritt. Vrid med det blå handtaget (15°-steg, Shift = fritt) eller Q/E (Shift+Q/E = 15°).</p>
      <button
        className="danger"
        onClick={() => {
          apply((fl) => deleteFurniture(fl, f.id));
          setSelection(null);
        }}
      >
        Ta bort möbel
      </button>
    </section>
  );
}
