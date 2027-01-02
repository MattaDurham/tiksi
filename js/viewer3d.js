import { openingProblems } from './opening-validation.js';
import { openingDimensions } from './opening-dimensions.js';
import { openingProfileValue, openingGridFields } from './opening-profile-edit.js';
import { mountServiceTrace } from './service-trace.js';
import { modelAnnotations } from './model-annotations.js';
import { faceTotals, wallSideTotals } from './room-faces.js';
import { currentScopeTarget } from './model-focus.js';
import { fixtureLabel } from './fixtures.js';
import { measureRoom, measureFace, measureOpening, measureFixture, measureObjects, combineMeasured } from './scope-takeoff.js';
import { floorReviewText } from './scan-surfaces.js';
import { EVIDENCE_STATES, EVIDENCE_COLORS, evidenceState, setEvidence, elementEvidenceRecord } from './evidence.js';
import { withUncertainty } from './uncertainty-view.js';
// 3D model view: a rendering, not a debug scene.
// Physically based sun + sky with soft shadows, image-based lighting, ambient occlusion,
// bloom and SMAA through one persistent WebGL context; orbit / walk / top / section camera
// modes; selection and hover outlines; measure and photo-pin tools; notes pinned with a
// right-click; point clouds, meshes and Gaussian splats as reference scans; a still-image renderer.

import { environmentSun, dayOfYear, dateForDay, daysInYear, validTimeZone } from './solar.js';
import { setModelXray } from './model-xray.js';
import { lightingSettings, normalizeLighting, lampLevel, kelvinToRgb, matchingPreset, applyPreset, LIGHTING_PRESETS, PRESET_LABELS, LIGHTING_RANGES } from './lighting.js';
import { classifyFixture, groupFixtures, polygonArea, roomLumens, candela, fixtureSummary, FIXTURE_LABELS, DOWNLIGHT_HALF_ANGLE } from './fixture-lights.js';
import * as THREE from 'three';
import { elementReference, productReference } from './product-reference.js';
import { panelChoices, panelChoicesHtml, choosePanel } from './panel-choices.js';
import { componentCardHtml, modelPanelHtml, bindModelPanel, partComponentName } from './model-panel.js';
import { beginGeometryEdit, restoreGeometryEdit, revertGeometryEdit, endGeometryHold } from './edit-history.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

import {
  ws, activeProperty, defaultEnv, uid, touch, onChange, units, fmtLen, fmtArea, polyArea, countsAsFloor,
  escapeHtml, deleteFile, getFile, materialById, isoToday, propertyProjects,
  ensureLevels, wallsOn, roomsOn, wallHeightOf, levelOfWall, levelOfRoom, levelHeight, topOfLevels, openingsOn,
} from './store.js';
import { placeScanBytes, proposalSummary } from './scan2plan.js';
import { bringInScenes } from './sketchup-scenes.js';
import { refreshStandardViews, standardCount } from './standard-views.js';
import { chooseScanPlacement } from './scanplace.js';
import { proposeFixtures, openFixtureReview, fixtureInspectorHtml, bindFixtureInspector, addFixtureHtml, addFixture } from './fixtures-ui.js';
import { materialSelectHtml } from './materials.js';
import { pendingTextureJobs, setTextureQuality, setTextureLimits, beginTextureBuild, setTextureUse } from './textures.js';
import { qualityProfile, stillDimensions, effectiveQuality, deviceQualityChoice, chooseDeviceQuality, deviceLimits, touchDevice, scanTooLarge, megabytes, QUALITY_NAMES } from './render-quality.js';
import { icon } from './icons.js';
import { buildPropertyGroup, buildFixtureGroup, buildTrimGroup, buildGround, modelBounds, roomCentres, wallCapPolygons, disposeBuilt, wallInteriorMaterialId } from './geometry.js';
import { wallFaceLabels, wallSides, doorLeaves, doorShownOpen, setDoorShownOpen, doorGlass, plainOpening } from './wall-solids.js';
import { SECTION_KINDS, SECTION_LABELS, MAX_SECTIONS, TURN_SNAP_DEG, moveSnapStep, snapTo, quatRotate, planeNormal, planeOf, flipped, rangeAlong, movedTo, makeSection, normalizeSections, levelHeightOf, cutsOffTop } from './section-planes.js';
import { addPhotoFromFile, photoUrl, photoById, revokePhotoUrls, photoBytes, ensureCameraFacts } from './photos-store.js';
import { normalizeView, defaultHfov, hfovOf, viewFrame, viewForPin, FOV_MIN, FOV_MAX, FOUND_SOURCES } from './photo-match.js';
import { wallAnchor, sheetPlacement, viewForSheet, PRINT_SIZES, DEFAULT_PRINT } from './pins.js';
import { addDocumentFromFile, documentCanvas, setDocumentPage, isPdfDocument } from './documents.js';
import { poseFromView, viewFromPose, lookAtPose, solvePose, lensFromHfov, hfovOfLens, project as projectPose, poseFromMatrix } from './camera-solve.js';
import { takenAtMs } from './photo-exif.js';
import { LENSES, lensById, vfovForLens, describeView, dragFov, lensFrameRect, DEFAULT_VFOV, VFOV_MIN } from './lens.js';
import { KF, keyframeRow, keyframeModelPose, keyframeLens, nearestKeyframe, sharpKeyframes, segmentsOf, decodePng16, depthPoints, alignSession } from './polycam-cameras.js';
import { addPosition, removePosition, picturesOf, positionLabel, renderingName, renderSize, ROLE_LABELS } from './positions.js';
import {
  loadScanObject, applyScanTransform, disposeScanObject, redoSplatAfterContextLoss,
  scanStats, dropScanToFloor, centerScanOnModel, releaseSplatRenderer, splatDrawables, splatBusy,
} from './scans.js';
import { attachSketchupNavigation } from './sketchup-nav.js';
import { diskWorkspace } from './disk-workspace.js';
import { ModelBatches } from './model-batch.js';
import { ModelMirrors } from './model-mirrors.js';
import { groupMember, groupLabel, groupChange, memberKey, uniqueMembers, toggleMember, scanVersion } from './component-groups.js';
import { fieldInspector, groupInspector } from './field-inspector.js';
import { slotForMaterial } from './model-materials.js';
import { componentKeyOf, isInstanceNode } from './model-components.js';
import { obstacleKind, wallClearances, applyAutoClearances, dropAutoClearances } from './trim-obstacles.js';
import { modelObjectTree, objectChain, objectForClick, objectBelow, objectOffset, setObjectOffset, applyPartOffsets, objectBox, sameComponent } from './model-objects.js';
import { renderObjectList, showListTab, revealInList, objectThing, hiddenState } from './object-list.js';
import { TRIM_STYLES, trimTemplate, swapTrimProduct, swapWainscot, setFrameLayout, setTrimY, trimExtent, trimStyle, trimProduct, trimLabel, isField, roomFaces,
  boardPart, boardBox, placeBoard, removeBoard, copyBoard, restoreBoard, restoreAllBoards, boardName, boardPlace, boardChanges } from './trims.js';
import { trimDesign, designValues, setDesignParam, stickySnap, SCOPE_LABELS } from './trim-design.js';
import { rememberComparisonPick } from './trim-comparison-scope.js';
import { openMouldingChoices, trimPanelHtml, bindTrimPanel, addTrimHtml, bindAddTrim, boardPanelHtml, bindBoardPanel } from './trim-panel.js';
import { boardDims, sectionDims, besideOf, nearestHold, roundStick } from './trim-dims.js';
import { createPaintTool } from './paint-tool.js';
import { paintFace, regionLabel, trimDivides, wallPartFinish } from './wall-regions.js';
import { PIECE_KINDS, pieceRecord, clickGroupIds, assignProject } from './project-pieces.js';
import { walkTarget, glideMs } from './walk-hops.js';
import { walkStep, settle, isClear, findClear, glideEnd } from './walk-collide.js';
import { projectBlockHtml, bindProjectBlock, newProjectRecord } from './project-pieces-ui.js';
import { catalogItem } from './trim-catalog.js';
import { carriesTrim, droppedTrim, endTrimDrag } from './product-drag.js';
import { objectPanelHtml, bindObjectPanel, multiPanelHtml, bindMultiPanel, planTagHtml, bindPlanTag } from './object-panel.js';
import { ensureCanonTag, nameTag } from './tags.js';
import { CANON, UNTAGGED, UNTAGGED_LABEL, tagById, tagIdOf, tagCounts, assignTag, addTag, renameTag, setTagColor, setTagShown, deleteTag, keysOnTag, planKey, forgetScanTags, tagShown, setHidden, hiddenKeys, showAllHidden, PHASES, PHASE_LABEL, phaseCounts, phaseShown, setPhaseShown, phaseOfKey, setPhase } from './tags.js';
import { openingView, setOpeningView, fittedPosition, fittedFov, addSavedView, updateSavedView, renameSavedView, deleteSavedView, moveSavedView, applySavedTags, applySavedHidden, modelState, keepShowing } from './saved-views.js';
import { programForTag, programTagModels, programTagSelection, setProgramGroup } from './program-tags.js';
import { viewRenderingName } from './view-renderings.js';
import { stampBytes, labelFor } from './rendering-stamp.js';
import { onScreen, setOnScreen, onScreenChange, setMenuProvider, refreshPane } from './tiksi-menu.js';
import { detectModelTags, applyModelTagVisibility, applyPlanTagVisibility, partKeyForObject, partByKey, partName, planKeyOf, modelParts, partKey, nodeName } from './tags-scene.js';

// ---------- persistent GPU state (one context for the life of the page) ----------
let renderer = null, pmrem = null;
let uncertaintyShown = false;

// ---------- per-mount state ----------
let el = null, wrapEl = null, inspEl = null, hud = {};
let scene = null, camera = null, controls = null, nav = null, walk = null, composer = null, passes = {};
let sky = null, envSky = null, sun = null, hemi = null, envRT = null, skyScene = null, panoTex = null, panoId = null;
let modelGroup = null, groundGroup = null, scanRoot = null, pinRoot = null, noteRoot = null, lightRoot = null, measureRoot = null, markupRoot = null;
let dimRoot = null;               // the dimensions EDIT BY DRAGGING draws on trim (trim-dims.js)
let annotRoot = null, annotLabels = [];   // DIMENSIONS, ROOMS and NUMBERS: lines in the scene, labels over the view
let cameraRoot = null, positionRoot = null;   // photo cameras and numbered photo positions
let prop = null;
let selection = null;          // {kind:'wall'|'room'|'opening'|'scan'|'pin'|'note', id}
let serviceTrace = null;
let inspection = null, holdTimer = 0;
let selectionVersion = 0;      // late mount focus must not replace a newer user selection
let tagPicks = [];             // tag keys (tags.js) of the selected objects; Shift-click adds more
// The selected objects one by one: { key, keys (the tag keys it covers), scanId (its model, or
// null for a plan object), name, sel (the selection that shows it) }. One click picks one whole
// object; Shift-click adds more. Empty while a whole model, a pin or a note is selected.
let picked = [];
let lastClick = null;          // the last click on the model, to tell a double-click
let hoverTarget = null;
let mode = 'orbit';            // orbit | walk | top
let tool = 'select';           // select | measure | pin | note | fov | paint
let paintHover = [];           // the meshes PAINT would paint under the pointer (paint-tool.js)
let lensPick = null;           // the lens preset the view is set to (lens.js), fitted again when the window changes shape
let fovDrag = null;            // { y, vfov } while the FIELD OF VIEW tool drags
// PARALLEL: the stop past the narrow end of the field of view, where the sides no longer
// converge. The perspective camera still moves as usual (orbit, pan, zoom); a parallel camera
// copies it each frame and shows what it frames at the orbit target, so switching keeps the
// picture's size there. TOP turns it on; `parallelFromTop` notes that, so leaving TOP turns
// it off again unless it was chosen on its own.
let parallel = false, parallelFromTop = false, orthoCam = null;
const PARALLEL_BACK = 500, PARALLEL_DEPTH = 2500;   // m: the parallel camera stands this far back along its view, and sees this far
const PARALLEL_SNAP = 40;      // px the FIELD OF VIEW drag goes past the narrowest angle to reach PARALLEL
let xray = false;
// Section cuts (section-planes.js), per property and kept across remounts:
// { on, planes: [{ id, kind, q, pos }], active: id of the plane whose handles show, done }.
// `done` is DONE in the section bar: the cuts stay, the planes and their handles are put away.
const sectionsByProp = {};
const emptySection = () => ({ on: false, planes: [], active: null });
let section = emptySection();
let sectionSnap = true, sectionSheets = true;   // snapping, and the floating sheets with their handles
let clipPlanes = [];           // THREE.Plane per cut, in step with section.planes while the cut is on
let sheetRoot = null, secMove = null, secTurn = null, secDragAt = -Infinity;
let framesLeft = 0, lastT = 0, tween = null, resizeObs = null;
// Imported models drawn grouped by look (model-batch.js); built lazily as models arrive.
let batches = null;
let mirrors = null;
// While the camera moves the frame skips ambient occlusion (and SMAA where MSAA already smooths
// edges); the full frame follows once it has been still this long.
const SETTLE_MS = 150;
let lastMotion = -Infinity, lastFrameFast = false, aoWanted = true;
let cameraLight = null, detailLight = null;
// Keep the camera light useful across a room and soft when inspecting a surface up close.
const CAMERA_LIGHT_CD = 10;
const CAMERA_LIGHT_SOFT_RADIUS = 2.7;
const frameCounts = { fastFrames: 0, fullFrames: 0, shadowRefreshes: 0, skyBakes: 0, modelBuilds: 0 };
function markMotion() { lastMotion = performance.now(); }
const moving = () => performance.now() - lastMotion < SETTLE_MS;
// The sun's shadow map is drawn only when something it depends on changed (the sun, the
// model, what is shown, the section); camera moves never need it, since it covers the model.
function invalidateShadows() { if (renderer) renderer.shadowMap.needsUpdate = true; }
let pinPhotoId = null;         // photo being placed by the PIN PHOTO tool
let pinBatch = false;          // placing unpinned photos one after another
let match = null;              // MATCH PHOTO: {id, aspect, hfov, el} while a photo is laid over the view
let matchOpacity = 0.5, matchBeside = false;   // how the photo is shown; kept between matches
let matchResume = null;        // a match in progress when a disk save remounts the view
const ORBIT_POLAR = Math.PI * 0.495, MATCH_POLAR = Math.PI - 0.01, BASE_FOV = 50;
let measureDraft = null;       // first measure point
const measures = [];           // {a, b, line, label}
const scanObjs = {};           // scanId -> Object3D
const scanState = {};          // scanId -> 'loading' | 'ready' | 'missing' | 'failed' | 'hidden' (not loaded: it has not been shown yet) | 'too-large' (not loaded: over this device's size limit)
const pinObjs = {};            // photoId -> {group, sprite, line, dot, aspect}
const noteObjs = {};           // noteId -> {group, sprite, aspect, place}
const cameraObjs = {};         // photoId -> camera pyramid group
const positionObjs = {};       // positionId -> numbered marker group
let polycamFolder = null;      // the Polycam export folder chosen this session: { name, files: Map stem -> {camera, image, depth, confidence} }
let movingNoteId = null;       // note being re-placed by the NOTE tool (null: the tool adds one)
let rightPress = null;         // a right-click (or Ctrl-click) in progress: opens the menu if it does not drag
let ctxMenu = null, noteEditor = null;
// Markup mode over the view (markup-layer.js): ink and numbered notes. The layer is fetched the
// first time it is wanted (MARK UP is chosen, or the property already has markups over the
// model), so a phone's first open of the app does not download it.
let markup = null, markupLoading = null, markupUsed = false;
const walkKeys = {};
let walkLocked = false, dragLook = null;
let walkFloor = 0;             // elevation of the level the walk started on (eye height sits 1.6 m above)
// Going to a spot (walk-hops.js): a double-click or a double tap on the floor, or on anything
// else, glides toward it. A single mouse click captures the mouse for free-look where the page
// has a keyboard to walk with.
let walkGlide = null;          // { from, to, yaw0, yaw1, t0, ms } while gliding
let walkClick = null;          // the last single click or tap while walking, { t, x, y, centre }
let clientMode = false;        // the client page in the lab (client-view.js): looking only
// What the client page plugs in: { states: [{ id, label }], show(), setShow(id), furniture(),
// setFurniture(on), hasFurniture, viewsChanged(openViewId, shown), viewApplied(view),
// renderings: [{ id, view, label, day, thumb }], openRendering(id) }. The left pane and the phone panel offer these and the saved
// views, orbit and walk; nothing can be selected, edited or saved.
let clientControls = null;
// MODEL BESIDE (model-beside.js): the model in a pane next to another page. It shows the
// picture and its own buttons over it; the left pane and the inspector stay with the page, and
// the keyboard reaches the model only after a click in it.
let besideMode = false;
let keysHere = true;           // the last press was in the model (always so on the MODEL page)
function notePress(e) { keysHere = !!(el && el.contains(e.target)); }
export function setClientMode(on, controls) { clientMode = !!on; clientControls = on ? controls || null : null; if (scene) { renderViews(); refreshPane(); } }
// The client page's renderings as the left pane and the phone panel list them: "Living · Rendering 2".
function clientRenderings() {
  const rs = clientControls && Array.isArray(clientControls.renderings) ? clientControls.renderings : [];
  const views = new Map((prop.savedViews || []).map(v => [v.id, v.name])), seen = new Map();
  return rs.filter(r => views.has(r.view)).map(r => {
    const n = (seen.get(r.view) || 0) + 1; seen.set(r.view, n);
    const count = rs.filter(x => x.view === r.view).length;
    return { id: r.id, thumb: r.thumb || '', label: views.get(r.view) + ' · ' + (r.label || 'Rendering' + (count > 1 ? ' ' + n : '')) };
  });
}
function clientMenuGroups() {
  const c = clientControls;
  const groups = [
    { title: 'Saved views', screen: { id: 'model.views', on: onScreen('model.views', true), label: 'The saved views along the top of the model' }, items:
      (prop.savedViews || []).map(v => ({ label: v.name, icon: 'camera', active: v.id === activeViewId, data: { viewGo: v.id }, title: v.name + ': go to this view', run: () => goToView(v.id) })) },
  ];
  if (c && c.states.length > 1) groups.push({ title: 'Show', items: c.states.map(st => ({ label: st.label, icon: st.id === c.show() ? 'check' : 'layers', active: st.id === c.show(), data: { clientShow: st.id }, run: () => { c.setShow(st.id); refreshPane(); } })) });
  groups.push({ title: 'Camera', items: [
    { label: 'Orbit', key: 'O', icon: 'rotate', act: 'orbit', active: mode === 'orbit', run: () => setMode('orbit') },
    { label: 'Walk through', key: 'W', icon: 'walk', act: 'walk', active: mode === 'walk', run: () => setMode(mode === 'walk' ? 'orbit' : 'walk') },
  ] });
  if (c && c.hasFurniture) groups.push({ title: 'Display', items: [
    { label: 'Furniture', icon: c.furniture() ? 'eye' : 'eye-off', act: 'furniture', active: c.furniture(), pressed: c.furniture(), run: () => { c.setFurniture(!c.furniture()); refreshPane(); } },
  ] });
  // The renderings, a small picture each under the name of its view: a click opens the picture
  // over the model.
  const rs = clientRenderings();
  if (rs.length) groups.push({ title: 'Renderings', grid: true, items: rs.map(r => ({ label: r.label, pic: r.thumb, icon: r.thumb ? null : 'image', data: { clientRendering: r.id }, title: r.label + ': open this rendering over the model', run: () => c.openRendering(r.id) })) });
  // Lower when the model moves slowly on this computer or phone.
  groups.push({ title: 'Quality', items: QUALITY_NAMES.map(id => ({ label: id[0].toUpperCase() + id.slice(1), icon: quality() === id ? 'check' : 'settings', active: quality() === id, data: { quality: id }, run: () => { fieldAction('quality', id); refreshPane(); } })) });
  return groups;
}
// Levels switched off in the LEVELS section, per property, kept across remounts.
const hiddenLevelsByProp = {};
let pmremTimer = 0, envDirty = true, sunDirty = true;
let pressed = null;
let toastTimer = 0;
// Bumped on every mount; async loaders compare their captured token so work started by a
// previous mount never lands in (or doubles up inside) the next one.
let mountId = 0;
let pendingScanFocus = null;
export function focusScanOnMount(id) { pendingScanFocus=id; }
let exportingStill = false, exportRequest = false, exportDialog = null;
const raycaster = new THREE.Raycaster();
raycaster.params.Points = { threshold: 0.05 };
// three's default Line threshold is 1 m: far too fat a corridor for helper lines to pick through.
raycaster.params.Line = { threshold: 0.02 };
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion();
const walkEuler = new THREE.Euler(0, 0, 0, 'YXZ');

// The phone layout fills the screen; 1.5x stays sharp at arm's length and keeps orbiting smooth
// and the battery cooler than a phone's native 3x.
const PHONE_MAX_DPR = 1.5;
// The quality this device draws at (render-quality.js). A computer with a mouse or trackpad uses
// the setting saved with the property, as it always has, whatever its window width or layout. A
// touch device (phone or tablet) keeps its own choice in this browser's storage (Medium until it
// makes one), in either layout: it is never saved with the property, so the Mac's setting and
// the phone's stay apart.
function browserStorage() { try { return window.localStorage; } catch (e) { return null; } }
const ownQuality = () => touchDevice(window);
let unsavedDeviceQuality = null;   // the choice for this visit when the browser refuses storage
function quality() {
  // The client page starts at the highest quality on every device; a client who lowers it keeps
  // that choice on that device, as here.
  const choice = deviceQualityChoice(browserStorage()) || unsavedDeviceQuality;
  if (clientMode) return QUALITY_NAMES.includes(choice) ? choice : 'ultra';
  return effectiveQuality({ touch: ownQuality(), shared: prop && prop.env && prop.env.quality, choice });
}
function memoryLimits() { return deviceLimits({ touch: ownQuality(), quality: quality() }); }
// Texture sizes and how many generated textures are kept follow the device too.
function applyTextureLimits() {
  const l = memoryLimits();
  setTextureQuality(l.textureQuality);
  setTextureLimits({ bytes: l.textureBytes, sets: l.textureSets });
}
let appliedQuality = null;   // what the drawing settings were last set from
function dpr() { const q = qualityProfile(quality()); return Math.min((window.devicePixelRatio || 1) * q.scale, fieldLayout() ? Math.min(q.maxDpr, PHONE_MAX_DPR) : q.maxDpr); }
// World Y of the highest ceiling: the height the whole model spans (framing, shadows, the section range).
function modelTop() { return topOfLevels(prop); }
function lowestElevation() { return prop.levels.reduce((m, l) => Math.min(m, l.elevation), Infinity); }
function hiddenLevels() { return hiddenLevelsByProp[prop.id] || (hiddenLevelsByProp[prop.id] = new Set()); }
function requestRender(n) { framesLeft = Math.max(framesLeft, n || 2); }

// ---------- defaults for old data ----------
function ensureDefaults(p) {
  const defaults = defaultEnv();
  p.env = normalizeLighting(Object.assign({}, defaults, p.env || {}), p.env || {});
  const date = new Date(p.env.date + 'T00:00:00Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== p.env.date) p.env.date = defaults.date;
  if (!validTimeZone(p.env.timeZone)) p.env.timeZone = defaults.timeZone;
  if (!Number.isFinite(p.env.xrayOpacity)) p.env.xrayOpacity = defaults.xrayOpacity;
  p.env.xrayOpacity = Math.max(0, Math.min(1, p.env.xrayOpacity));
  p.photos = p.photos || [];
  p.notePins = p.notePins || [];
  p.scans = p.scans || [];
  p.rooms = p.rooms || []; p.walls = p.walls || []; p.openings = p.openings || [];
  ensureLevels(p);
  for (const s of p.scans) {
    s.pos = s.pos || [0, 0, 0];
    if (s.rotY == null) s.rotY = 0;
    if (s.scale == null) s.scale = 1;
    if (s.visible == null) s.visible = true;
    if (s.pointSize == null) s.pointSize = 0.012;
    s.pointColor = s.pointColor || 'rgb';
    s.budget = s.budget || 2000000;
    if (!s.kind) s.kind = (s.format === 'ply') ? 'points' : (['obj', 'glb', 'gltf'].includes(s.format) ? 'mesh' : 'points');
  }
}

// ---------- renderer ----------
function ensureRenderer() {
  if (renderer) return renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false }); }
  catch (e) { renderer = null; throw Object.assign(new Error('This browser could not start 3D graphics.'), { cause: e, graphics: true }); }
  // Three passes each light's distance through to this shader. A negative distance is
  // reserved here for the soft radius of the fixture and camera lights.
  THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace(
    'float distanceFalloff =', `
    if ( cutoffDistance < 0.0 ) {
      float d2 = lightDistance * lightDistance;
      float r2 = cutoffDistance * cutoffDistance;
      float shoulder = max( 0.0, 1.0 - 0.5 * d2 / r2 );
      return 1.0 / ( d2 + r2 * shoulder * shoulder );
    }
    float distanceFalloff =`);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping || THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  // PCF with a wide sample radius (set on the sun): soft, alias-free shadow edges at grazing
  // sun angles. r185 has retired PCFSoftShadowMap in favour of this kernel.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.localClippingEnabled = true;
  renderer.domElement.className = 'v-canvas';
  pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  // three's own listeners (added by the constructor, so they run first) keep the context
  // restorable and start a fresh GL state; these do what three cannot (see graphicsRestored).
  renderer.domElement.addEventListener('webglcontextlost', graphicsLost);
  renderer.domElement.addEventListener('webglcontextrestored', graphicsRestored);
  return renderer;
}

// ---------- messages over the view ----------
// A panel over the canvas for the moments there is no picture to trust: the graphics context
// is gone, or a frame would not draw. Styled inline: it must show whatever else failed.
const NOTICE_STYLE = 'position:absolute;inset:0;z-index:7;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;background:rgba(9,12,15,0.92);color:var(--ink,#e9eef3);font:14px/1.45 var(--sans,sans-serif);';
// A failed frame is cleared by the next good one, and a good one comes from moving the view: so
// that message is a strip along the bottom which lets every touch and click through to the
// view, except on its own button.
const BANNER_STYLE = 'position:absolute;left:0;right:0;bottom:0;z-index:7;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px 14px;padding:12px 16px calc(12px + env(safe-area-inset-bottom, 0px));text-align:center;pointer-events:none;background:rgba(9,12,15,0.92);border-top:1px solid var(--red,#e05252);color:var(--ink,#e9eef3);font:13px/1.4 var(--sans,sans-serif);';
const notices = {};   // kind -> element
function noticeHtml(message, reload) {
  return `<p style="margin:0;max-width:34em">${escapeHtml(message)}</p>${reload ? '<button type="button" class="btn" data-reload style="width:auto;padding:10px 18px;pointer-events:auto">RELOAD</button>' : ''}`;
}
function showNotice(kind, message, reload = false, banner = false) {
  if (!wrapEl) return;
  let box = notices[kind];
  if (!box || box.parentElement !== wrapEl) {
    box = document.createElement('div');
    box.className = 'v-notice'; box.dataset.notice = kind; box.setAttribute('role', 'alert'); box.style.cssText = banner ? BANNER_STYLE : NOTICE_STYLE;
    wrapEl.appendChild(box);
    notices[kind] = box;
  }
  box.innerHTML = noticeHtml(message, reload);
  const button = box.querySelector('[data-reload]');
  if (button) button.onclick = () => location.reload();
}
function hideNotice(kind) { const box = notices[kind]; if (box) { box.remove(); delete notices[kind]; } }

// ---------- losing the graphics context ----------
// A phone takes graphics memory back from a page that is in the background or when memory is
// short; a desktop can do the same after a very large still. three re-uploads geometry and
// ordinary textures from their source data once the context returns, and makes every render
// target again, empty. So what was drawn into a target is gone until it is drawn again: the
// sun's shadow map and the sky lighting. Nothing would ask for a frame either, so the view
// stayed blank until a touch. While the context is away the view says so; a reload is offered
// if it has not come back after CONTEXT_WAIT_MS on screen.
const CONTEXT_WAIT_MS = 4000;
let contextLost = false, contextTimer = 0;
function contextNotice(waited) {
  showNotice('graphics', waited
    ? 'The 3D view lost its graphics memory and has not got it back. Reload to open the model again.'
    : 'The 3D view lost its graphics memory. Waiting for it to come back…', waited);
}
// The wait only counts while the page is on screen: a phone gives the context back when the
// page returns to the front, and that must not be met by a reload prompt.
function armContextTimer() {
  clearTimeout(contextTimer);
  if (!contextLost || document.visibilityState === 'hidden') return;
  contextTimer = setTimeout(() => { if (contextLost) contextNotice(true); }, CONTEXT_WAIT_MS);
}
document.addEventListener('visibilitychange', armContextTimer);
function graphicsLost() {
  contextLost = true;
  clearTimeout(pmremTimer);
  contextNotice(false);
  armContextTimer();
}
function graphicsRestored() {
  contextLost = false;
  clearTimeout(contextTimer);
  hideNotice('graphics');
  // The generator's own buffers and shader belonged to the old context.
  if (pmrem) pmrem.dispose();
  pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  if (!scene || !composer) return;   // MODEL is not open: the next mount builds everything
  renderFailed = false;
  hideNotice('draw');
  if (envRT) { envRT.dispose(); envRT = null; }
  scene.environment = null;
  if (mirrors) mirrors.clear();
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  // Buffers for smoothing, shading, outlines and glow at this device's quality and size.
  applyQuality();
  // Sky lighting first, then the shader warm-up it triggers, then the shadows and a frame.
  programsWarm = false;
  regenEnvMap();
  invalidateShadows();
  // Splats keep their unpacked data on the graphics card: have it made again (scans.js).
  let splats = false;
  for (const obj of Object.values(scanObjs)) splats = redoSplatAfterContextLoss(obj) || splats;
  requestRender(splats ? 8 : 4);
}

// ---------- scene ----------
function setupScene() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#0c1013');
  camera = new THREE.PerspectiveCamera(50, 1, 0.05, 3000);
  camera.position.set(10, 8, 12);

  sky = makeSky(false);
  scene.add(sky);
  // A second sky without the sun disc bakes the environment map: the disc's radiance
  // overflows half-float render targets and turns the whole PMREM into NaN.
  envSky = makeSky(true);
  skyScene = new THREE.Scene();
  skyScene.add(envSky);

  sun = new THREE.DirectionalLight(0xfff4e6, 2);
  sun.castShadow = true;
  // normalBias must stay below the 16 mm casing depth, or the wall beside every casing samples
  // the map in front of the trim and a lit "stitch" line opens along the joint.
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.008;
  sun.shadow.radius = 3;
  scene.add(sun);
  scene.add(sun.target);

  hemi = new THREE.HemisphereLight(0xdfe6ee, 0x6b7a4a, 0.7);
  scene.add(hemi);

  // CAMERA LIGHT: a soft lamp just above the camera that goes where it goes. It stays in the
  // scene at zero when it is off, so turning it on never recompiles a shader.
  cameraLight = new THREE.PointLight(0xfff3e4, 0, -CAMERA_LIGHT_SOFT_RADIUS, 2);
  cameraLight.name = 'camera light';
  scene.add(cameraLight);

  // An illustrative work light, angled across the view to pick out the faces of trim.
  // It has no shadow map: the sun and real fixture settings remain independent.
  detailLight = new THREE.DirectionalLight(0xfff9f0, 0);
  detailLight.name = 'angled light';
  scene.add(detailLight, detailLight.target);

  lightRoot = new THREE.Group(); lightRoot.name = 'nightlights'; scene.add(lightRoot);
  scanRoot = new THREE.Group(); scanRoot.name = 'scans'; scene.add(scanRoot);
  pinRoot = new THREE.Group(); pinRoot.name = 'pins'; scene.add(pinRoot);
  noteRoot = new THREE.Group(); noteRoot.name = 'notes'; scene.add(noteRoot);
  cameraRoot = new THREE.Group(); cameraRoot.name = 'photo cameras'; scene.add(cameraRoot);
  positionRoot = new THREE.Group(); positionRoot.name = 'photo positions'; scene.add(positionRoot);
  measureRoot = new THREE.Group(); measureRoot.name = 'measures'; scene.add(measureRoot);
  dimRoot = new THREE.Group(); dimRoot.name = 'trim dimensions'; scene.add(dimRoot); dimSig = '';
  annotRoot = new THREE.Group(); annotRoot.name = 'annotations'; scene.add(annotRoot);
  markupRoot = new THREE.Group(); markupRoot.name = 'markup ink'; scene.add(markupRoot);
  sheetRoot = new THREE.Group(); sheetRoot.name = 'section planes'; scene.add(sheetRoot);
  batches = new ModelBatches();
  scene.add(batches.root);
  mirrors = new ModelMirrors();
  scene.add(mirrors.root);
  invalidateShadows();

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.minDistance = 0.05;   // close enough to read a pinned sheet; the wheel aims at the surface under the cursor
  controls.maxDistance = 400;
  controls.addEventListener('change', () => { markMotion(); requestRender(2); });
  nav = attachSketchupNavigation(controls, {
    pickPoint: e => { if (!scene || !modelGroup) return null; const hit = pick(e, { pins: false, notes: false, ground: true }); return hit ? hit.point : null; },
    canOrbit: () => mode !== 'top',
    // FIELD OF VIEW takes the left drag for itself (the middle button still orbits).
    leftFree: () => tool === 'fov',
    keepDistance: () => parallel && mode !== 'walk',
    // While one finger draws a markup it does not also turn the view; two fingers still do.
    oneFinger: () => !(markup && markup.fingerDraws()) && tool !== 'fov',
    onChange: () => { markMotion(); requestRender(2); },
  });

  walk = new PointerLockControls(camera, renderer.domElement);
  walk.disconnect();
  walk.addEventListener('lock', () => { walkLocked = true; setHint(''); });
  walk.addEventListener('unlock', () => { walkLocked = false; setHint(''); });
  walk.addEventListener('change', () => { markMotion(); requestRender(2); });

  // A section plane has two sets of handles at once: an arrow that slides it along its own
  // normal, reaching out past two rings that turn it. While one drags, the other is switched
  // off, so a press where the arrow crosses a ring slides the plane and does not turn it too.
  secMove = new TransformControls(camera, renderer.domElement);
  secMove.setMode('translate'); secMove.setSpace('local'); secMove.showX = false; secMove.showY = false; secMove.setSize(1.5);
  secTurn = new TransformControls(camera, renderer.domElement);
  secTurn.setMode('rotate'); secTurn.setSpace('local'); secTurn.showZ = false; secTurn.setSize(0.8);
  for (const [g, other] of [[secMove, secTurn], [secTurn, secMove]]) {
    g.addEventListener('dragging-changed', e => {
      secDragAt = performance.now();
      other.enabled = !e.value;
      controls.enabled = !e.value && mode !== 'walk';
      if (!e.value) renderSectionBar();
    });
    g.addEventListener('objectChange', sectionDragged);
    g.addEventListener('change', () => requestRender(2));
    scene.add(g.getHelper());
  }
}

const SKY_SCALE = 0.3, ENV_SKY_SCALE = 0.35;
function makeSky(forEnv) {
  const s = new Sky();
  s.scale.setScalar(2000);
  // The environment bake has no sun disc (the DirectionalLight is the sun) and is scaled so
  // the sky's irradiance sits in a believable ratio to direct sunlight: about 4:1 key to fill
  // on a clear day, so shadows stay open and neutral instead of black and blue.
  if (forEnv) s.material.uniforms.showSunDisc.value = 0;
  s.material.uniforms.cloudCoverage.value = 0.35;
  s.material.uniforms.cloudDensity.value = 0.45;
  // Scale the sky into the same range as the sun-lit model and clamp it so bloom and the
  // PMREM never see infinities. Keep the visible sun below the bloom threshold too.
  let fs = s.material.fragmentShader;
  fs = fs.replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( min( texColor * ' + (forEnv ? ENV_SKY_SCALE : SKY_SCALE) + ', vec3( 2.0 ) ), 1.0 );');
  s.material.fragmentShader = fs;
  s.material.needsUpdate = true;
  return s;
}

function setupComposer() {
  const w = Math.max(1, wrapEl.clientWidth), h = Math.max(1, wrapEl.clientHeight);
  composer = new EffectComposer(renderer);
  passes.render = new RenderPass(scene, camera);
  passes.gtao = new GTAOPass(scene, camera, w, h);
  passes.gtao.output = GTAOPass.OUTPUT.Default;
  passes.gtao.blendIntensity = 0.85;
  passes.gtao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.2, thickness: 1, scale: 1.1, samples: 16, distanceFallOff: 1, screenSpaceRadius: false });
  passes.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, radiusExponent: 1, rings: 2, samples: 16 });
  // The shading pass draws every surface once more with its own material to learn which way
  // each pixel faces. A SketchUp model arrives with no normals in its geometry and with every
  // face two-sided (half of them face away from the room): drawn one-sided from normals that
  // are not there, the pass read every wall as facing nowhere and shaded the whole interior
  // to half its brightness, which showed as the view going dark each time the camera stopped.
  // The facing worked out on screen from the surface itself, front or back, is right for every
  // model, and it is what the shading looks at anyway.
  passes.gtao.normalMaterial.flatShading = true;
  passes.gtao.normalMaterial.side = THREE.DoubleSide;
  passes.gtao.normalMaterial.needsUpdate = true;
  // Splats are drawn by Spark inside the render pass; they must not feed the AO normal buffer.
  // Nor may photo-pin and note cards: under the pass's override material a sprite is no
  // billboard but a flat quad in world space, which shades the floor and darkens the card.
  const gtaoRender = passes.gtao.render.bind(passes.gtao);
  passes.gtao.render = (...args) => {
    const hidden = hideSplats();
    for (const o of [pinRoot, noteRoot, markupRoot, ...sectionOverlays()]) if (o && o.visible) { o.visible = false; hidden.push(o); }
    gtaoRender(...args);
    hidden.forEach(o => { o.visible = true; });
  };

  // The selection: a thick orange edge with a soft halo, nearly as strong where the selected
  // thing is behind something else, over a tint of its whole surface, so its full extent reads
  // at a glance (addSelectionFill).
  passes.outline = new OutlinePass(new THREE.Vector2(w, h), scene, camera);
  passes.outline.visibleEdgeColor.set(SELECT_EDGE);
  passes.outline.hiddenEdgeColor.set(SELECT_EDGE_HIDDEN);
  passes.outline.edgeStrength = 6; passes.outline.edgeThickness = 2.4; passes.outline.edgeGlow = 0.6;
  addSelectionFill(passes.outline);
  passes.hover = new OutlinePass(new THREE.Vector2(w, h), scene, camera);
  passes.hover.visibleEdgeColor.set('#f6d5a6');
  passes.hover.hiddenEdgeColor.set('#5a4024');
  passes.hover.edgeStrength = 3; passes.hover.edgeThickness = 1.6; passes.hover.edgeGlow = 0;
  passes.hover.enabled = false;
  for (const p of [passes.outline, passes.hover]) {
    const orig = p.render.bind(p);
    p.render = (...args) => {
      const hidden = hideSplats();
      // The floating section sheets are not surfaces: they must not hide an outline behind them.
      for (const o of sectionOverlays()) if (o && o.visible) { o.visible = false; hidden.push(o); }
      const restore = batches ? batches.beginOutline(p) : () => {};
      try { orig(...args); } finally { restore(); hidden.forEach(o => { o.visible = true; }); }
    };
    enableMaskClipping(p.prepareMaskMaterial);
  }

  // Let bloom build gradually in strong highlights. A hard cutoff made bright paint
  // throw a halo across the darker fixture details beside it.
  passes.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.28, 0.4, 3);
  passes.bloom.highPassUniforms.smoothWidth.value = 1.5;
  passes.smaa = new SMAAPass();
  passes.output = new OutputPass();
  // Grade the displayed tones in the existing output pass, so the same control works on
  // moving frames, low quality and image exports without another full-screen pass.
  passes.output.uniforms.viewContrast = { value: 0 };
  passes.output.material.fragmentShader = passes.output.material.fragmentShader
    .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\n uniform float viewContrast;')
    .replace('gl_FragColor = sRGBTransferOETF( gl_FragColor );', `
      gl_FragColor = sRGBTransferOETF( gl_FragColor );
      if (viewContrast > 0.0) {
        vec3 rgb = clamp(gl_FragColor.rgb, 0.0, 1.0);
        float y = clamp(dot(rgb, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
        // An S curve with fixed black, white and midtone points. Bias the pivot high
        // enough to separate the shades of light-painted surfaces.
        const float pivot = 0.6;
        float inv = 1.0 - y;
        if (y < pivot) gl_FragColor.rgb = rgb * pow(y / pivot, viewContrast);
        else gl_FragColor.rgb = 1.0 - (1.0 - rgb) * pow(inv / (1.0 - pivot), viewContrast);
      }`);
  for (const p of [passes.render, passes.gtao, passes.outline, passes.hover, passes.bloom, passes.smaa, passes.output]) composer.addPass(p);
}

const SELECT_EDGE = '#ff9d2e', SELECT_EDGE_HIDDEN = '#e07f22';
// OutlinePass adds its edge to the picture, so over a white wall an orange edge comes out white.
// The selection's overlay paints instead: the edge (blurred, so it fades out) and a tint over
// everything the selected meshes cover, fainter where something else is in front of them.
// Its mask is 0 in red where the selected meshes are drawn, and 1 in green where hidden.
export const SELECT_FILL = { color: '#ff9d2e', visible: 0.24, hidden: 0.16 };
function addSelectionFill(pass) {
  const m = pass.overlayMaterial;
  if (!m || !m.uniforms || !m.uniforms.maskTexture || !m.uniforms.edgeTexture1) { console.warn('the selection tint could not be added to the outline'); return; }
  m.uniforms.fillColor = { value: new THREE.Color(SELECT_FILL.color) };
  m.uniforms.fillVisible = { value: SELECT_FILL.visible };
  m.uniforms.fillHidden = { value: SELECT_FILL.hidden };
  m.fragmentShader = `varying vec2 vUv;
    uniform sampler2D maskTexture;
    uniform sampler2D edgeTexture1;
    uniform sampler2D edgeTexture2;
    uniform float edgeStrength;
    uniform float edgeGlow;
    uniform vec3 fillColor;
    uniform float fillVisible;
    uniform float fillHidden;
    void main() {
      vec4 e1 = texture2D(edgeTexture1, vUv);
      vec4 e2 = texture2D(edgeTexture2, vUv);
      vec4 mask = texture2D(maskTexture, vUv);
      vec4 edge = e1 + e2 * edgeGlow;
      float cover = clamp(edgeStrength * mask.r * edge.a, 0.0, 1.0);
      vec3 colour = edge.a > 0.0001 ? clamp(edge.rgb / edge.a, 0.0, 1.0) : fillColor;
      float fill = (1.0 - mask.r) * mix(fillVisible, fillHidden, step(0.5, mask.g));
      float a = cover + fill * (1.0 - cover);
      gl_FragColor = vec4(colour * cover + fillColor * fill * (1.0 - cover), a);
    }`;
  // Painted over the picture (premultiplied): the picture keeps 1 - a of itself.
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
  m.needsUpdate = true;
}
function hideSplats() {
  const hidden = [];
  for (const o of splatDrawables()) if (o.visible) { o.visible = false; hidden.push(o); }
  return hidden;
}

// OutlinePass draws the selection mask with its own ShaderMaterial, which carries no clipping
// chunks, so in SECTION the outline of the cut-away part of a wall would float above the cut.
// Splice three's clipping includes into it; applySection() then hands it the plane.
function enableMaskClipping(m) {
  if (!m || m.userData.clipReady) return;
  m.vertexShader = m.vertexShader
    .replace('#include <batching_pars_vertex>', '#include <batching_pars_vertex>\n#include <clipping_planes_pars_vertex>')
    .replace('#include <project_vertex>', '#include <project_vertex>\n#include <clipping_planes_vertex>');
  m.fragmentShader = m.fragmentShader
    .replace('#include <packing>', '#include <packing>\n#include <clipping_planes_pars_fragment>')
    .replace('void main() {', 'void main() {\n#include <clipping_planes_fragment>');
  m.clipping = true;
  m.userData.clipReady = true;
  m.needsUpdate = true;
}
// The sheets and handles of the section planes: drawn over the model, never part of it.
function sectionOverlays() { return [sheetRoot, secMove && secMove.getHelper(), secTurn && secTurn.getHelper()]; }
// Every pass material that re-renders scene geometry and must respect the section cut.
function passClipMaterials() {
  const list = [];
  if (passes.gtao) list.push(passes.gtao.normalMaterial);
  for (const p of [passes.outline, passes.hover]) if (p) list.push(p.depthMaterial, p.prepareMaskMaterial);
  return list.filter(Boolean);
}

function applyQuality() {
  const q = quality();
  appliedQuality = q;
  configureRenderQuality(q);
  resize();
}

function configureRenderQuality(name, forExport = false) {
  const q = qualityProfile(name);
  aoWanted = q.ao;
  passes.gtao.enabled = q.ao;
  passes.gtao.updateGtaoMaterial({ samples: q.aoSamples });
  passes.bloom.enabled = q.bloom;
  // MSAA belongs on the composer's HDR buffers, not the unused default framebuffer.
  // Query this format: MAX_SAMPLES alone may overstate half-float support.
  const gl = renderer.getContext();
  const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
  const samples = Math.max(0, ...Array.from(supported || []).filter(n => n <= (forExport ? 0 : q.samples)));
  for (const target of [composer.renderTarget1, composer.renderTarget2]) {
    if (target.samples !== samples) { target.dispose(); target.samples = samples; }
  }
  const size = Math.min(q.shadow, renderer.capabilities.maxTextureSize);
  if (sun.shadow.mapSize.x !== size) {
    sun.shadow.mapSize.set(size, size);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    invalidateShadows();
  }
}

// ---------- model ----------
// The colour maps on the surfaces in the scene now (walls and floors, the ground, imported
// models): the texture store never frees a set that is on one of them (textures.js).
function texturesOnScreen() {
  const out = new Set();
  const visit = o => {
    if (!o.isMesh || !o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && m.map) out.add(m.map.source);
  };
  for (const root of [modelGroup, groundGroup, scanRoot]) if (root) root.traverse(visit);
  return out;
}

let lastStructure = null, lastFixtureRecords = new Map(), lastTrimRecords = new Map();
// What of the trim divides wall faces into regions (wall-regions.js): the walls are redrawn when
// this changes. A drag in progress keeps the regions it started with and redraws once at its end.
let lastRegionSig = '';
function regionSig() {
  if (trimDrag) return lastRegionSig;
  return lastRegionSig = JSON.stringify((prop.trims || []).filter(trimDivides).map(t => [t.id, t.wallId, t.side, t.f0, t.f1, t.style, t.product, t.y, t.h]));
}
function rebuildModel() {
  paintHover = [];
  trimDesignMemo = null;
  refreshTrimObstacles();
  const structure = JSON.stringify([prop.id, quality(), memoryLimits().textureQuality, prop.levels, prop.walls, prop.openings, prop.rooms, prop.tags, prop.tagOf, prop.hidden, prop.modelSourceId, xray, prop.env.xrayOpacity, [...hiddenLevels()], ws.data.materials, regionSig()]);
  const records = new Map(prop.fixtures.map(f => [f.id, JSON.stringify(f)]));
  const trimRecords = new Map((prop.trims || []).map(t => [t.id, JSON.stringify(t)]));
  if (modelGroup && lastStructure === structure) {
    // Wall trim follows its records one by one, so a drag rebuilds only the sections it moves.
    for (const level of modelGroup.userData.levels || []) {
      for (const child of [...level.group.children]) if (child.userData.kind === 'trim' && trimRecords.get(child.userData.id) !== lastTrimRecords.get(child.userData.id)) {
        level.group.remove(child); disposeBuilt(child);
      }
      const walls = wallsOn(prop, level.id), byId = new Map(walls.map(w => [w.id, w]));
      const view = { walls, rooms: roomsOn(prop, level.id), wallHeight: levelHeight(prop, level.id) };
      let openings = null;
      for (const t of prop.trims || []) {
        const wall = byId.get(t.wallId);
        if (!wall || trimRecords.get(t.id) === lastTrimRecords.get(t.id)) continue;
        level.group.add(buildTrimGroup(t, wall, view, openings || (openings = openingsOn(prop, level.id)), {}));
      }
    }
    for (const level of modelGroup.userData.levels || []) {
      for (const child of [...level.group.children]) if (child.userData.kind === 'fixture' && records.get(child.userData.id) !== lastFixtureRecords.get(child.userData.id)) {
        level.group.remove(child); disposeBuilt(child);
      }
      for (const fixture of prop.fixtures) if (fixture.level === level.id && records.get(fixture.id) !== lastFixtureRecords.get(fixture.id)) level.group.add(buildFixtureGroup(fixture, {}));
    }
    applyPlanTagVisibility(prop, modelGroup);
    if (xray) setModelXray(modelGroup, prop.env.xrayOpacity);
  } else {
    frameCounts.modelBuilds++;
    beginTextureBuild();
    if (modelGroup) { scene.remove(modelGroup); disposeBuilt(modelGroup); }
    modelGroup = buildPropertyGroup(prop, { xray, xrayOpacity: prop.env.xrayOpacity, hiddenLevels: hiddenLevels() });
    modelGroup.visible = !prop.modelSourceId; scene.add(modelGroup);
  }
  lastStructure = structure; lastFixtureRecords = records; lastTrimRecords = trimRecords;
  invalidateShadows();
  rebuildNightLights();
  applySection();
  fitShadow();
  updateOutlineTargets();
  buildAnnotations();
  renderObjectsSoon();
  requestRender(3);
}

// ---------- dimensions, room names and opening numbers ----------
// Three switches in the Display group, kept with the property: DIMENSIONS (each wall's centre-line
// length), ROOMS (name and floor area) and NUMBERS (each door and window's mark, as on the
// DOCUMENTS schedule). The dimension lines are drawn in the scene over everything; every label
// is a tag over the view, kept on its point each frame, so it reads the same from any angle.
const ANNOT_KEYS = { dims: 'showDims', rooms: 'showRoomLabels', numbers: 'showOpeningNumbers' };
function annotShown(kind) { return !!(prop && prop.env && prop.env[ANNOT_KEYS[kind]]); }
function toggleAnnot(kind, on) {
  const next = on == null ? !annotShown(kind) : !!on;
  if (next === annotShown(kind)) return;
  prop.env[ANNOT_KEYS[kind]] = next;
  buildAnnotations();
  touch();
  renderHud();
}
const ANNOT_LINE = new THREE.LineBasicMaterial({ color: 0xe8973a, depthTest: false, depthWrite: false, transparent: true, opacity: 0.9 });
function buildAnnotations() {
  if (!annotRoot || !wrapEl) return;
  for (const c of [...annotRoot.children]) { annotRoot.remove(c); c.geometry.dispose(); }
  for (const l of annotLabels) l.el.remove();
  annotLabels = [];
  if (!annotShown('dims') && !annotShown('rooms') && !annotShown('numbers')) { requestRender(2); return; }
  const a = modelAnnotations(prop, { hidden: hiddenLevels(), fmtLen, fmtArea });
  const label = (cls, html, at) => {
    const el = document.createElement('div');
    el.className = 'v-annot ' + cls; el.innerHTML = html;
    wrapEl.appendChild(el);
    annotLabels.push({ el, at: new THREE.Vector3(...at) });
  };
  if (annotShown('dims') && a.dims.length) {
    const pts = [];
    for (const d of a.dims) {
      pts.push(...d.a, ...d.b);
      for (const [p, q] of d.ticks) pts.push(...p, ...q);
      label('v-annot-dim', escapeHtml(d.text), d.at);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(g, ANNOT_LINE);
    lines.renderOrder = 20; lines.raycast = () => {};
    annotRoot.add(lines);
  }
  if (annotShown('rooms')) for (const r of a.rooms) label('v-annot-room', `<b>${escapeHtml(r.name)}</b><span>${escapeHtml(r.text)}</span>`, r.at);
  if (annotShown('numbers')) for (const o of a.openings) label('v-annot-num ' + (o.type === 'window' ? 'window' : 'door'), escapeHtml(o.text), o.at);
  requestRender(2);
}
// Each label over its point; hidden behind the camera, or where a section cut takes its point away.
const _annot = new THREE.Vector3();
function updateAnnotLabels() {
  if (!annotLabels.length) return;
  const w = wrapEl.clientWidth, h = wrapEl.clientHeight, cam = viewCamera();
  const cuts = section.on ? clipPlanes : [];
  for (const l of annotLabels) {
    const cut = cuts.some(p => p.distanceToPoint(l.at) < 0);
    _annot.copy(l.at).project(cam);
    const vis = !cut && _annot.z < 1 && _annot.z > -1 && Math.abs(_annot.x) < 1.1 && Math.abs(_annot.y) < 1.1;
    l.el.style.display = vis ? '' : 'none';
    if (vis) l.el.style.transform = `translate(${((_annot.x + 1) / 2 * w).toFixed(0)}px, ${((1 - _annot.y) / 2 * h).toFixed(0)}px) translate(-50%, -50%)`;
  }
}

function rebuildGround() {
  if (groundGroup) { scene.remove(groundGroup); disposeBuilt(groundGroup); }
  groundGroup = buildGround(prop, { showGrid: prop.env.showGrid, studio: prop.env.sky === 'studio' });
  groundGroup.visible = prop.env.showGround !== false && !lookingUp;
  scene.add(groundGroup);
  invalidateShadows();
  requestRender(2);
}

// ---------- light fixtures ----------
// Indoors the light comes from the sky's fill and from the light fixtures (fixture-lights.js):
// each fixture found in a shown imported model, at the output a fixture of its kind puts out,
// and one estimated ceiling light in each traced room that has no fixture drawn in it (rooms on
// a hidden level get none). One scale turns lumens into the viewer's light units for every
// fixture, so fixtures keep their true proportions to each other; the balance against the sun is
// that of a camera exposed for the interior, since a screen cannot show both at their real ratio.
const LUMEN_SCALE = 0.1;
// Bound how much one fixture can light its own housing or an adjacent surface at full
// output. The soft radius grows with the source's candela and the falloff rejoins inverse
// square once the light has spread out. The dimmer still scales light at every distance.
const FIXTURE_PEAK_IRRADIANCE = 8;
// Lights are worked out for every pixel of every lit surface, so their number is capped: a
// computer lights this many of each kind, a touch device its own limit (render-quality.js
// deviceLimits). Over the cap, the fixtures in the camera's room come first, then the nearest.
// The number of lights does not change while the camera moves, so no shader is rebuilt for it.
const LAMP_CAP = { point: 24, cone: 32 };
let lampSources = [], lampPools = { point: [], cone: [] }, lampKey = null, lampsDirty = false;
const scanFixtures = {};   // scan id -> fixtures in the model's own space (found once per load)

// Find the light fixtures in a loaded model, in the model's own space (its placement taken off).
function findScanFixtures(scan, obj) {
  const keep = { p: obj.position.clone(), q: obj.quaternion.clone(), s: obj.scale.clone() };
  obj.position.set(0, 0, 0); obj.quaternion.identity(); obj.scale.set(1, 1, 1);
  obj.updateMatrixWorld(true);
  const parts = [], box = new THREE.Box3();
  try {
    for (const part of modelParts(obj)) {
      const name = partName(part);
      if (!classifyFixture(name) || !isVisibleChain(part.object)) continue;
      box.setFromObject(part.object);
      if (!box.isEmpty()) parts.push({ name, min: box.min.toArray(), max: box.max.toArray() });
    }
  } finally {
    obj.position.copy(keep.p); obj.quaternion.copy(keep.q); obj.scale.copy(keep.s);
    obj.updateMatrixWorld(true);
  }
  scanFixtures[scan.id] = groupFixtures(parts);
}

// The wall-mounted pieces of a model that trim keeps off (trim-obstacles.js): outlets, plates,
// thermostats, radiators and heater covers. Found once per load (the outermost matching piece
// of a component), measured again from the scene whenever the walls or the model move.
const trimObstacleNodes = {};   // scan id -> [{ node, key, name, kind }]
let trimObstacleSig = '';
function findTrimObstacles(scan, obj) {
  const list = [], hit = new Set(), seen = new Map();
  const inner = obj.userData && obj.userData.inner;
  const instances = [];
  if (inner) inner.traverse(o => { if (isInstanceNode(o)) instances.push(o); });
  const inside = o => { for (let q = o.parent; q && q !== obj; q = q.parent) if (hit.has(q)) return true; return false; };
  if (instances.length) {
    for (const o of instances) {
      const key = componentKeyOf(o), n = seen.get(key) || 0;
      seen.set(key, n + 1);
      const link = scan.componentProducts && scan.componentProducts[key];
      const name = o.userData.sketchupComponent || '';
      const kind = obstacleKind(name) || obstacleKind(link && link.name);
      if (!kind || inside(o)) continue;
      hit.add(o);
      list.push({ node: o, key: key + '#' + n, name: (link && link.name) || name, kind });
    }
  } else {
    // A model without components: its named parts.
    for (const part of modelParts(obj)) {
      const name = partName(part), kind = obstacleKind(name);
      if (kind) list.push({ node: part.object, key: 'part:' + part.path, name, kind });
    }
  }
  trimObstacleNodes[scan.id] = list;
  trimObstacleSig = '';
}
const _corner = new THREE.Vector3();
function trimObstaclePieces(obj, list) {
  obj.updateMatrixWorld(true);
  return list.map(({ node, key, name, kind }) => {
    const pts = [];
    node.traverse(m => {
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      const b = m.geometry.boundingBox;
      if (!b || b.isEmpty()) return;
      for (let i = 0; i < 8; i++) {
        _corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m.matrixWorld);
        pts.push([_corner.x, _corner.z, _corner.y]);
      }
    });
    return { key, name, kind, pts };
  });
}
// Bring every wall's automatic trim clearances up to date with the models loaded now. A model
// not loaded keeps the entries it had; a model deleted loses them. True when any changed.
function refreshTrimObstacles() {
  if (!prop || !Array.isArray(prop.walls)) return false;
  const loaded = (prop.scans || []).filter(s => scanObjs[s.id] && trimObstacleNodes[s.id]);
  const sig = JSON.stringify([prop.id, (prop.walls || []).map(w => [w.id, w.ax, w.ay, w.bx, w.by, w.thickness, w.level, w.height]), prop.levels,
    loaded.map(s => [s.id, s.pos, s.rot, s.rotY, s.scale, s.flip, s.partOffsets, trimObstacleNodes[s.id].length]), (prop.scans || []).map(s => s.id)]);
  if (sig === trimObstacleSig) return false;
  trimObstacleSig = sig;
  let changed = dropAutoClearances(prop.walls, new Set((prop.scans || []).map(s => s.id)));
  for (const scan of loaded) {
    const pieces = trimObstaclePieces(scanObjs[scan.id], trimObstacleNodes[scan.id]);
    const byWall = wallClearances(prop.walls, pieces, { elevationOf: w => levelOfWall(prop, w).elevation || 0, heightOf: w => wallHeightOf(prop, w) });
    if (applyAutoClearances(prop.walls, scan.id, byWall)) changed = true;
  }
  if (changed) touch();
  return changed;
}

// Every light source in the view, in world space.
function collectLampSources() {
  const out = [];
  for (const scan of prop.scans) {
    const obj = scanObjs[scan.id];
    if (obj) findScanFixtures(scan, obj); // internal transforms and hidden parts can change after load
    const list = scanFixtures[scan.id];
    if (!obj || !list || scan.visible === false || !obj.visible) continue;
    obj.updateMatrixWorld(true);
    list.forEach((f, i) => out.push({ ...f, id: scan.id + ':' + i, pos: new THREE.Vector3(...f.at).applyMatrix4(obj.matrixWorld) }));
  }
  const hidden = hiddenLevels();
  for (const r of roomCentres(prop)) {
    if (hidden.has(r.level)) continue;
    const room = (prop.rooms || []).find(x => x.id === r.id);
    const holds = s => s.pos.y >= r.y - 0.05 && s.pos.y <= r.top + 0.3 && pointInPolygon(s.pos.x, s.pos.z, room.pts);
    if (out.some(s => s.kind !== 'room' && holds(s))) continue;
    out.push({ kind: 'room', label: FIXTURE_LABELS.room, lumens: roomLumens(polygonArea(room.pts)), kelvin: null, cone: false, id: r.id, room: r.id, pos: new THREE.Vector3(r.x, r.top - 0.12, r.z) });
  }
  return out;
}

function rebuildNightLights() {
  lampsDirty = false;
  while (lightRoot.children.length) { const c = lightRoot.children.pop(); disposeBuilt(c); }
  lampSources = collectLampSources();
  // Fallback illumination is illustrative; it must not invent visible fixtures.
  const limit = memoryLimits().roomLights;
  const angle = THREE.MathUtils.degToRad(DOWNLIGHT_HALF_ANGLE);
  lampPools = { point: [], cone: [] };
  for (const kind of ['point', 'cone']) {
    const n = lampSources.filter(s => (s.cone ? 'cone' : 'point') === kind).length;
    const count = Math.min(n, limit || LAMP_CAP[kind]);
    for (let i = 0; i < count; i++) {
      const light = kind === 'cone' ? new THREE.SpotLight(0xffffff, 0, 0, angle, 0.5, 2) : new THREE.PointLight(0xffffff, 0, 0, 2);
      if (light.isSpotLight) lightRoot.add(light.target);
      light.userData.source = null;
      lampPools[kind].push(light);
      lightRoot.add(light);
    }
  }
  lampKey = null;
  placeRoomLights();
  if (programsWarm) warmPrograms();
}

// Put the lights at the sources that get one. Called before every drawn frame; it does nothing
// unless the sources chosen have changed.
function placeRoomLights() {
  const c = camera.position;
  const here = cameraRoom();
  const inHere = s => !!here && s.pos.y >= here.y - 0.05 && s.pos.y <= here.top + 0.3 && pointInPolygon(s.pos.x, s.pos.z, here.pts);
  const parts = [];
  for (const kind of ['point', 'cone']) {
    const pool = lampPools[kind];
    let chosen = lampSources.filter(s => (s.cone ? 'cone' : 'point') === kind);
    if (pool.length < chosen.length) {
      const far = s => (inHere(s) ? 0 : 1e6) + s.pos.distanceToSquared(c);
      chosen = chosen.map(s => [far(s), s]).sort((a, b) => a[0] - b[0]).slice(0, pool.length).map(x => x[1]);
      chosen.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);   // a steady order: a source keeps its light
    }
    parts.push(chosen);
  }
  const key = parts.map(list => list.map(s => s.id).join('|')).join('/');
  if (key === lampKey) return;
  lampKey = key;
  ['point', 'cone'].forEach((kind, k) => lampPools[kind].forEach((light, i) => {
    const s = parts[k][i];
    light.userData.source = s;
    light.position.copy(s.pos);
    if (light.isSpotLight) { light.target.position.copy(s.pos).y -= 1; light.target.updateMatrixWorld(); }
  }));
  lightLamps();
}
// The traced room the camera stands in, with its floor and ceiling heights, or null.
function cameraRoom() {
  const c = camera.position;
  for (const r of prop.rooms || []) {
    if (!r.pts || r.pts.length < 3) continue;
    const lvl = levelOfRoom(prop, r), top = lvl.elevation + levelHeight(prop, lvl.id);
    if (c.y >= lvl.elevation - 0.05 && c.y < top - 0.05 && pointInPolygon(c.x, c.z, r.pts)) return { pts: r.pts, y: lvl.elevation, top };
  }
  return null;
}
// Each light's strength and colour from its source: lumens, the dimmer and the time of day.
let lampLevelNow = 0;
function lightLamps() {
  const lit = lightingSettings(prop.env);
  const dim = lampLevelNow * lit.lampBrightness;
  const fallback = kelvinToRgb(lit.lampKelvin);
  for (const kind of ['point', 'cone']) for (const light of lampPools[kind]) {
    const s = light.userData.source;
    if (!s) { light.intensity = 0; continue; }
    const strength = LUMEN_SCALE * candela(s.lumens, light.isSpotLight ? DOWNLIGHT_HALF_ANGLE : null);
    light.intensity = dim * strength;
    light.distance = -Math.sqrt(strength / FIXTURE_PEAK_IRRADIANCE);
    const [r, g, b] = s.kelvin ? kelvinToRgb(s.kelvin) : fallback;
    light.color.setRGB(r, g, b);
  }
}

function fitShadow() {
  const b = modelBounds(prop);
  let H = modelTop();
  const bounds = new THREE.Box3(new THREE.Vector3(b.minX, lowestElevation(), b.minY), new THREE.Vector3(b.maxX, H, b.maxY));
  for (const scan of prop.scans) {
    if (scan.visible === false || scan.kind !== 'mesh' || !scanObjs[scan.id]) continue;
    bounds.union(new THREE.Box3().setFromObject(scanObjs[scan.id]));
  }
  H = bounds.max.y - bounds.min.y;
  const center = bounds.getCenter(new THREE.Vector3());
  // Hug the model's bounding sphere: every unit of slack here is wasted shadow texels.
  const R = Math.max(Math.hypot(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z, H) / 2 * 1.05, 4);
  sun.target.position.copy(center);
  const c = sun.shadow.camera;
  c.left = -R; c.right = R; c.top = R; c.bottom = -R;
  c.near = R * 0.5; c.far = R * 5.5;
  c.updateProjectionMatrix();
  sun.userData.radius = R;
  sunDirty = true;
  lampsDirty = true;   // what is shown or where it stands changed: so may the light fixtures
  invalidateShadows();
}

// ---------- environment: sun, sky, IBL, night ----------
function currentSun() {
  try { return environmentSun(prop.env); }
  catch { return environmentSun({ ...prop.env, sunMode: 'manual' }); }
}
const smooth = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);
function northVector() {
  const n = THREE.MathUtils.degToRad(prop.env.north || 0);
  return new THREE.Vector3(Math.sin(n), 0, -Math.cos(n));
}
function eastVector() {
  const n = THREE.MathUtils.degToRad(prop.env.north || 0);
  return new THREE.Vector3(Math.cos(n), 0, Math.sin(n));
}
function sunDirection(elDeg, azDeg) {
  const el = THREE.MathUtils.degToRad(elDeg), az = THREE.MathUtils.degToRad(azDeg);
  const N = northVector(), E = eastVector();
  return N.multiplyScalar(Math.cos(az) * Math.cos(el)).add(E.multiplyScalar(Math.sin(az) * Math.cos(el))).add(new THREE.Vector3(0, Math.sin(el), 0)).normalize();
}
// Civil twilight ends around -6 deg; the sky shader has gone dark by then.
function isNight() { return currentSun().elevation < -6; }
// True once the chosen panorama has actually been decoded; until then the dynamic sky stands in.
function panoReady() { return prop.env.sky === 'pano' && !!panoTex && panoId === prop.env.panoPhotoId; }

function applyEnvironment() {
  const env = prop.env;
  const lit = lightingSettings(env);
  const { elevation: el, azimuth } = currentSun();
  // Continuous dusk: the sun fades out just below the horizon, night fades in through civil
  // twilight (-2 .. -6 deg), and everything keyed on "night" blends across that band.
  const sunUp = smooth(el, -1, 5);                            // direct sun present
  const nightMix = smooth(-el, 2, 6);                         // 0 by day, 1 after civil dusk
  const dusk = THREE.MathUtils.clamp(el / 18, 0, 1);          // 0 at horizon, 1 above 18 deg
  const dir = sunDirection(Math.max(el, -8), azimuth);
  const usePano = panoReady();

  // Sky (also the stand-in while a panorama is missing or still decoding).
  sky.visible = env.sky === 'dynamic' || (env.sky === 'pano' && !usePano);
  for (const s of [sky, envSky]) {
    const u = s.material.uniforms;
    u.sunPosition.value.copy(dir);
    u.turbidity.value = THREE.MathUtils.lerp(2.2 + (1 - dusk) * 6, 2, nightMix);
    u.rayleigh.value = THREE.MathUtils.lerp(0.9 + (1 - dusk) * 2.2, 0.6, nightMix);
    u.mieCoefficient.value = THREE.MathUtils.lerp(0.003 + (1 - dusk) * 0.02, 0.002, nightMix);
    u.mieDirectionalG.value = 0.82;
  }

  // Sun by day (warm and low near the horizon, white overhead); once it has set the same light
  // becomes a cool moon that brightens through twilight. Key stays about 4:1 against the fill.
  const R = sun.userData.radius || 10;
  const sunWas = sun.position.clone();
  if (sunUp > 0) {
    sun.color.setHex(0xfff1dc).lerp(new THREE.Color(0xffa860), 1 - dusk);
    sun.intensity = lit.sunStrength * sunUp * (0.6 + 2.6 * Math.pow(Math.sin(THREE.MathUtils.degToRad(Math.max(el, 0.5))), 0.6));
    sun.position.copy(sun.target.position).addScaledVector(dir, R * 3);
  } else {
    const moon = sunDirection(38, azimuth + 160);
    sun.color.setHex(0x9fb4d6);
    sun.intensity = lit.sunStrength * 0.28 * nightMix;
    sun.position.copy(sun.target.position).addScaledVector(moon, R * 3);
  }
  // Fill is mostly the neutral hemisphere (skylight plus warm ground bounce) with a smaller
  // share of the blue sky IBL, so neutral surfaces in shade read grey rather than blue.
  const dayHemi = new THREE.Color(0xe8e6e0).lerp(new THREE.Color(0xf0c8a0), (1 - dusk) * 0.5);
  hemi.color.copy(dayHemi).lerp(new THREE.Color(0x2a3b55), nightMix);
  hemi.groundColor.setHex(0x6b7a4a).lerp(new THREE.Color(0x0d1014), nightMix);
  hemi.intensity = THREE.MathUtils.lerp(0.65 + 0.1 * dusk, 0.2, nightMix);
  scene.environmentIntensity = env.sky === 'studio' ? 0.9 : THREE.MathUtils.lerp(0.45 + 0.1 * dusk, 0.3, nightMix);
  if (interiorFill && nightMix < 1) {
    // Inside there is no sky to bounce light around, so fake the bounce: warmer, stronger ambient.
    const k = 1 - nightMix;
    hemi.color.lerp(new THREE.Color(0xe9e2d6), k); hemi.groundColor.lerp(new THREE.Color(0x8c8478), k);
    hemi.intensity = THREE.MathUtils.lerp(hemi.intensity, 0.9, k); scene.environmentIntensity *= 1 + 0.3 * k;
  }
  // FILL LIGHT scales the sky and ground light together; the sun is SUN's.
  hemi.intensity *= lit.fill;
  scene.environmentIntensity *= lit.fill;
  // CORNER SHADING: how dark corners and contact lines get; 0 skips the pass altogether.
  passes.gtao.blendIntensity = lit.shading;
  cameraLight.intensity = CAMERA_LIGHT_CD * lit.cameraLight;
  passes.output.uniforms.viewContrast.value = lit.contrast;
  // A work light stays useful after dark, when the viewer reduces camera exposure.
  detailLight.intensity = lit.detailLight * THREE.MathUtils.lerp(1, 2, nightMix);
  // A camera would open up at dusk; lift the exposure as the sun drops, then settle for night.
  renderer.toneMappingExposure = lit.exposure * 0.85 * THREE.MathUtils.lerp(1 + 0.45 * (1 - dusk), 0.6, nightMix);

  // Distant neutral haze hides the ground edge without bleaching the model or blooming.
  const fogColor = env.sky === 'studio' ? new THREE.Color(0x171d23) : new THREE.Color(0x9cabb4).lerp(new THREE.Color(0x101923), nightMix);
  const b = modelBounds(prop);
  const span = Math.max(b.maxX - b.minX, b.maxY - b.minY, 8);
  if (usePano) scene.fog = null;
  else scene.fog = new THREE.Fog(fogColor, Math.max(span * 12, 150), Math.max(span * 40, 600));

  // ROOM LIGHTS: the fixtures (rebuildNightLights). 'auto' comes up through dusk, 'on' is always
  // lit, 'off' never; LAMP LEVEL dims them all and LAMP COLOR colours those with no stated colour.
  const lampMix = lampLevel(lit.lamps, nightMix);
  lampLevelNow = lampMix;
  lightRoot.visible = lampMix > 0 && lit.lampBrightness > 0;
  lightLamps();
  if (modelGroup && modelGroup.userData.glass) {
    const g = modelGroup.userData.glass;
    g.emissive.setHex(0xffcf9a);
    g.emissiveIntensity = 0.5 * (lit.lamps === 'off' ? 0 : nightMix) * Math.min(lit.lampBrightness, 1.5);
  }
  // Background / IBL per sky mode. The sky lighting is baked again only when what it is baked
  // from has changed (skyBakeKey): this runs for every slider step, and for walking in or out
  // of a room, which changes the fill light and nothing in the sky.
  const stale = !envRT || skyBakeKey() !== skyBaked;
  if (env.sky === 'studio') {
    scene.background = new THREE.Color(0x171d23);
    if (stale) scheduleEnvMap(0);
  } else if (env.sky === 'pano') {
    if (usePano) scene.background = panoTex;
    else { scene.background = null; loadPano(env.panoPhotoId); }
    if (stale) scheduleEnvMap(usePano ? 0 : 120);
  } else {
    scene.background = null;
    if (stale) scheduleEnvMap(120);
  }
  envDirty = false;
  // The shadow map depends on where the sun is, not on its colour or the exposure.
  if (!sun.position.equals(sunWas)) invalidateShadows();
  requestRender(3);
}

// What the sky lighting is baked from, as text: the studio room, a panorama, or the sky's own
// settings (where the sun is and how hazy it is).
let skyBaked = null;
function skyBakeKey() {
  if (prop.env.sky === 'studio') return 'studio';
  if (panoReady()) return 'pano:' + panoId;
  const u = envSky.material.uniforms, d = u.sunPosition.value;
  return 'sky:' + [d.x, d.y, d.z, u.turbidity.value, u.rayleigh.value, u.mieCoefficient.value, u.mieDirectionalG.value].map(v => v.toFixed(5)).join(',');
}
// PMREM from the sky is a few ms; throttle it while a slider drags.
function scheduleEnvMap(delay) {
  clearTimeout(pmremTimer);
  pmremTimer = setTimeout(regenEnvMap, delay);
}
function regenEnvMap() {
  if (!scene || contextLost) return;   // a restored context bakes it again (graphicsRestored)
  const env = prop.env;
  let rt = null;
  if (env.sky === 'studio') {
    const room = new RoomEnvironment();
    rt = pmrem.fromScene(room, 0.04);
    room.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  } else if (panoReady()) {
    rt = pmrem.fromEquirectangular(panoTex);
  } else {
    // Dynamic sky, or a panorama that is missing / still decoding: there is always an IBL.
    rt = pmrem.fromScene(skyScene, 0, 0.1, 3000);
  }
  if (envRT) envRT.dispose();
  envRT = rt;
  skyBaked = skyBakeKey();
  frameCounts.skyBakes++;
  scene.environment = rt.texture;
  // Shader variants depend on the environment map being present, so the first bake is the
  // earliest moment the warm-up compiles the programs the frames will actually use.
  if (!programsWarm) { programsWarm = true; warmPrograms(); }
  requestRender(3);
}
let programsWarm = false;

let panoNagged = false, panoPending = null, panoMissing = null;
async function loadPano(id) {
  if (!id) { if (!panoNagged) toast('Choose a panorama photo in the ENVIRONMENT panel (add a 2:1 image with PIN PHOTO > ADD PHOTO).'); panoNagged = true; return; }
  // applyEnvironment() calls this on every slider tick until the texture lands: load each id once.
  if (panoPending === id || panoMissing === id) return;
  panoPending = id;
  const token = mountId;
  const url = photoById(prop, id) ? await photoUrl(id) : null;
  if (token !== mountId || !scene) return;
  if (!url) {
    // The record or its bytes are gone (JSON-only import, cleared storage): say so and keep the sky.
    panoPending = null; panoMissing = id;
    toast('Panorama photo is missing; using the dynamic sky instead.', 'warn', 5000);
    return;
  }
  new THREE.TextureLoader().load(url, tex => {
    if (token !== mountId || !scene) { tex.dispose(); return; }
    if (panoTex) panoTex.dispose();
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    panoTex = tex; panoId = id; panoPending = null;
    if (prop.env.sky === 'pano') applyEnvironment();
  }, undefined, () => {
    if (token !== mountId) return;
    panoPending = null; panoMissing = id;
    toast('Panorama photo could not be decoded; using the dynamic sky instead.', 'warn', 5000);
  });
}

function updateSun() {
  sunDirty = false;
  invalidateShadows();
  sun.shadow.camera.updateProjectionMatrix();
}

// ---------- section cuts ----------
// Each cut is a plane (section-planes.js) that clips the model, fills the walls it passes
// through, and floats in the view as a transparent sheet with handles to move and turn it.
const activeSection = () => section.planes.find(s => s.id === section.active) || null;
const turnSnap = () => TURN_SNAP_DEG * Math.PI / 180;
// The box the cuts range over: the traced model and every imported model that is showing.
let sectionBoxCache = null;
function sectionBox() {
  if (sectionBoxCache) return sectionBoxCache;
  const b = modelBounds(prop);
  const box = new THREE.Box3(new THREE.Vector3(b.minX, lowestElevation(), b.minY), new THREE.Vector3(b.maxX, modelTop(), b.maxY));
  for (const w of prop.walls) box.max.y = Math.max(box.max.y, levelOfWall(prop, w).elevation + wallHeightOf(prop, w));
  for (const scan of prop.scans) {
    if (scan.visible === false || !scanObjs[scan.id]) continue;
    const sb = new THREE.Box3().setFromObject(scanObjs[scan.id]);
    if (Number.isFinite(sb.min.x) && Number.isFinite(sb.max.x)) box.union(sb);
  }
  return (sectionBoxCache = box);
}
// How far a plane can slide: from just outside one face of the model to just outside the other.
function sectionRange(s) {
  const box = sectionBox();
  const [lo, hi] = rangeAlong(planeNormal(s.q), { min: box.min.toArray(), max: box.max.toArray() });
  return { lo, hi, min: lo - 0.3, max: hi + 0.3 };
}
// What the bar shows for a plane: a flat cut reads as its elevation, any other as its distance
// in from the face of the model it starts at; plus the way it faces and how far it leans.
function sectionReadout(s) {
  const { n, d } = planeOf(s);
  const flat = Math.abs(n[1]) > 0.9999;
  const deg = v => { const r = Math.round(v * 10) / 10; return (Object.is(r, -0) ? 0 : r) + '°'; };
  return {
    d, flat,
    label: fmtLen(flat ? s.pos[1] : d - sectionRange(s).lo),
    angle: flat ? (n[1] > 0 ? 'FLAT' : 'FLAT, FROM BELOW') : 'TURN ' + deg((Math.atan2(n[0], n[2]) * 180 / Math.PI + 360) % 360) + ' · TILT ' + deg(Math.asin(Math.max(-1, Math.min(1, n[1]))) * 180 / Math.PI),
  };
}

let capMeshes = [];            // the dark fill of each cut, in step with section.planes
function disposeCap(i) {
  const m = capMeshes[i];
  if (!m) return;
  scene.remove(m); m.geometry.dispose(); m.material.dispose();
  capMeshes[i] = null;
}
function rebuildCap(i) {
  disposeCap(i);
  if (!section.on || !modelGroup || !modelGroup.visible) return;
  const { n, d } = planeOf(section.planes[i]);
  const polys = wallCapPolygons(prop, n, d, { hiddenLevels: hiddenLevels() });
  if (!polys.length) return;
  const P = [], I = [];
  for (const poly of polys) {
    const base = P.length / 3;
    // A hair inside the part that is kept, so the fill never fights the cut edge for depth.
    for (const p of poly) P.push(p[0] - n[0] * 0.0008, p[1] - n[1] * 0.0008, p[2] - n[2] * 0.0008);
    for (let k = 1; k + 1 < poly.length; k++) I.push(base, base + k, base + k + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setIndex(I);
  geo.computeVertexNormals();
  // Architectural section fill: dark, matte, lit from either side. Its own plane never clips
  // it, but every other cut does, so two cuts that cross leave no fill hanging in the gap.
  const mat = new THREE.MeshStandardMaterial({ color: 0x262c33, roughness: 0.95, side: THREE.DoubleSide });
  mat.userData.noClip = true;
  mat.clippingPlanes = clipPlanes.filter((_, j) => j !== i);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  scene.add(mesh);
  capMeshes[i] = mesh;
}

// The floating sheet of each plane: a tinted rectangle with a border, sized to the model as
// the plane sees it. The group sits at the plane's own point and turns with it, so the
// handles attach to the group; the rectangle inside is shifted to cover the model.
const SHEET_COLOR = 0xe8973a;
let sheetGeo = null, sheetEdgeGeo = null;
function sheetGeometries() {
  if (!sheetGeo) {
    sheetGeo = new THREE.PlaneGeometry(1, 1);
    sheetEdgeGeo = new THREE.BufferGeometry().setFromPoints([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
  }
}
function rebuildSheets() {
  for (const g of [secMove, secTurn]) if (g) g.detach();
  if (!sheetRoot) return;
  for (const g of [...sheetRoot.children]) {
    sheetRoot.remove(g);
    g.traverse(o => { if (o.material) o.material.dispose(); });
  }
  if (!section.on) return;
  sheetGeometries();
  section.planes.forEach((s, i) => {
    const g = new THREE.Group();
    g.userData.sectionId = s.id;
    const fill = new THREE.Mesh(sheetGeo, new THREE.MeshBasicMaterial({ color: SHEET_COLOR, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    const edge = new THREE.LineLoop(sheetEdgeGeo, new THREE.LineBasicMaterial({ color: SHEET_COLOR, transparent: true, opacity: 0.9, fog: false }));
    for (const o of [fill, edge]) { o.material.userData.noClip = true; o.renderOrder = 6; g.add(o); }
    sheetRoot.add(g);
    placeCutSheet(i);
  });
  syncSectionHandles();
}
function placeCutSheet(i) {
  const s = section.planes[i], g = sheetRoot && sheetRoot.children[i];
  if (!s || !g) return;
  g.position.fromArray(s.pos); g.quaternion.fromArray(s.q);
  const box = sectionBox(), ux = quatRotate(s.q, [1, 0, 0]), uy = quatRotate(s.q, [0, 1, 0]);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < 8; k++) {
    const c = [(k & 1 ? box.max.x : box.min.x) - s.pos[0], (k & 2 ? box.max.y : box.min.y) - s.pos[1], (k & 4 ? box.max.z : box.min.z) - s.pos[2]];
    const x = c[0] * ux[0] + c[1] * ux[1] + c[2] * ux[2], y = c[0] * uy[0] + c[1] * uy[1] + c[2] * uy[2];
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const M = 0.4, on = s.id === section.active;
  for (const o of g.children) {
    o.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0);
    o.scale.set(x1 - x0 + 2 * M, y1 - y0 + 2 * M, 1);
    o.material.opacity = o.isMesh ? (on ? 0.14 : 0.06) : (on ? 0.95 : 0.4);
  }
}
// The handles sit on the active plane; none in a walk, on the phone layout, or with the sheets hidden.
function syncSectionHandles() {
  if (!secMove || !sheetRoot) return;
  const i = section.on ? section.planes.findIndex(s => s.id === section.active) : -1;
  const g = i >= 0 ? sheetRoot.children[i] : null;
  // While marking up, the handles are put away: a drawing finger or pen would drag the cut.
  const sheets = sectionSheets && !section.done;
  const show = !!g && sheets && mode !== 'walk' && !fieldLayout() && !(markup && markup.isOn());
  sheetRoot.visible = sheets;
  for (const h of [secMove, secTurn]) {
    if (!show) h.detach();
    else if (h.object !== g) h.attach(g);
  }
  secMove.setTranslationSnap(sectionSnap ? moveSnapStep(units()) : null);
  secTurn.setRotationSnap(sectionSnap ? turnSnap() : null);
  requestRender(2);
}
// A handle moved the active plane's sheet: the plane follows it.
function sectionDragged() {
  const s = activeSection(), g = secMove && (secMove.object || secTurn.object);
  if (!s || !g) return;
  s.pos = g.position.toArray(); s.q = g.quaternion.toArray();
  sectionMoved(section.planes.indexOf(s));
  updateSectionReadout();
}
// One plane moved or turned: the same planes keep clipping, only their numbers change.
function sectionMoved(i) {
  const s = section.planes[i], p = clipPlanes[i];
  if (!s || !p) return applySection();
  const { n, d } = planeOf(s);
  p.normal.set(-n[0], -n[1], -n[2]); p.constant = d;
  rebuildCap(i);
  placeCutSheet(i);
  invalidateShadows();
  requestRender(2);
}
function applySection() {
  sectionBoxCache = null;
  // three keeps the side where normal . p + constant >= 0: the opposite of the cut-away side.
  clipPlanes = section.on ? section.planes.map(s => { const { n, d } = planeOf(s); return new THREE.Plane(new THREE.Vector3(-n[0], -n[1], -n[2]), d); }) : [];
  const planes = clipPlanes.length ? clipPlanes : null;
  for (let i = Math.max(capMeshes.length, section.planes.length) - 1; i >= 0; i--) disposeCap(i);
  capMeshes = [];
  if (planes) section.planes.forEach((_, i) => rebuildCap(i));
  rebuildSheets();
  const visit = o => {
    const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    for (const m of mats) {
      if (m.userData && m.userData.noClip) continue;
      // The cut opens the view, not the building: the part cut away still keeps the sun out.
      m.clippingPlanes = planes; m.clipShadows = false;
    }
  };
  if (modelGroup) modelGroup.traverse(visit);
  if (lightRoot) lightRoot.traverse(visit);
  if (scanRoot) scanRoot.traverse(o => { if (!(o.userData && o.userData.splatDraw)) visit(o); });
  // GTAO's normal/depth prepass and the outline masks re-render the geometry with their own
  // materials; without the planes they would shade and outline the part that was cut away.
  for (const m of passClipMaterials()) { m.clippingPlanes = planes; m.needsUpdate = true; }
  invalidateShadows();
  requestRender(2);
  keepSoon();
}
// Anything on the cut-away side of a plane is not on screen and must not be picked, unless
// its material is exempt from clipping (section caps, pin cards).
function clippedAway(h) {
  if (!clipPlanes.some(p => p.distanceToPoint(h.point) < -1e-4)) return false;
  const m = h.object.material;
  return !(m && m.userData && m.userData.noClip);
}

function newSection(kind) {
  const box = sectionBox(), c = box.getCenter(new THREE.Vector3());
  const s = makeSection(kind, c.toArray(), camera.getWorldDirection(_v).toArray(), sectionSnap);
  const step = moveSnapStep(units());
  if (kind === 'level') {
    // Start above every wall. Rounding down to the nearest snap would shave the tops off.
    s.pos[1] = sectionSnap ? Math.ceil(box.max.y / step) * step : box.max.y;
  } else if (sectionSnap) s.pos = movedTo(s, snapTo(planeOf(s).d, step));
  return s;
}
function addSection(kind) {
  if (!SECTION_KINDS.includes(kind)) return;
  if (section.planes.length >= MAX_SECTIONS) { toast('A view holds up to ' + MAX_SECTIONS + ' section cuts. Remove one first.', 'warn'); return; }
  const s = newSection(kind);
  section.planes.push(s); section.active = s.id; section.on = true; section.done = false;
  applySection(); renderHud();
}
function removeSection(id) {
  const i = section.planes.findIndex(s => s.id === id);
  if (i < 0) return;
  section.planes.splice(i, 1);
  if (section.active === id) section.active = section.planes.length ? section.planes[Math.min(i, section.planes.length - 1)].id : null;
  if (!section.planes.length) section.on = false;
  applySection(); renderHud();
}
function selectSection(id) {
  if (!section.planes.some(s => s.id === id)) return;
  section.active = id;
  section.planes.forEach((_, i) => placeCutSheet(i));
  syncSectionHandles(); renderSectionBar();
}
function flipSection() {
  const s = activeSection();
  if (!s) return;
  s.q = flipped(s.q);
  sectionMoved(section.planes.indexOf(s));
  renderSectionBar();
}
// Slide the active plane to distance `d` along its own normal (a flat cut: to that elevation).
function slideSection(d) {
  const s = activeSection();
  if (!s || !Number.isFinite(d)) return;
  s.pos = movedTo(s, d);
  sectionMoved(section.planes.indexOf(s));
}
// The phone layout keeps one plane: choosing a direction swaps the active plane for a fresh one.
function setSectionKind(kind) {
  if (!SECTION_KINDS.includes(kind)) return;
  const i = section.planes.findIndex(s => s.id === section.active);
  const s = newSection(kind);
  if (i >= 0) section.planes[i] = s; else section.planes.push(s);
  section.active = s.id; section.on = true;
  applySection(); renderHud();
}
function setSectionSnap(on) { sectionSnap = !!on; syncSectionHandles(); renderSectionBar(); }
// DONE: a clean section, with no floating planes, handles or controls over the view; EDIT CUTS
// brings them back.
function setSectionDone(done) {
  section.done = !!done;
  syncSectionHandles(); renderSectionBar(); setHint(''); refreshPane();
}
function setSectionSheets(on) { sectionSheets = !!on; syncSectionHandles(); renderSectionBar(); }

// ---------- camera framing ----------
function boundsInfo() {
  const b = modelBounds(prop);
  const H = modelTop();
  const cx = (b.minX + b.maxX) / 2, cz = (b.minY + b.maxY) / 2;
  const span = Math.max(b.maxX - b.minX, b.maxY - b.minY, 6);
  const radius = Math.hypot(b.maxX - b.minX, b.maxY - b.minY, H) / 2;
  return { b, H, cx, cz, span, radius };
}
function fitDistance(radius) {
  const fov = THREE.MathUtils.degToRad(camera.fov);
  // A portrait phone is about 0.46 wide to 1 tall; fit to it so the model is not cut off.
  const aspect = Math.max(0.35, camera.aspect || 1);
  const hfov = 2 * Math.atan(Math.tan(fov / 2) * aspect);
  return radius / Math.sin(Math.min(fov, hfov) / 2) * 1.08;
}
// The standard views, as SketchUp has them: each looks at the model from one side. FRONT looks
// from the model's front (+z, the plan's bottom edge) toward the back; LEFT from -x, RIGHT from
// +x, BACK from -z. The four sides keep FRONT's slight lift so floors and sills read. TOP looks
// straight down, north up the screen; BOTTOM straight up from under the ground, which is hidden
// while the camera is below it.
export const STANDARD_VIEWS = [['top', 'Top'], ['bottom', 'Bottom'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'], ['iso', 'Iso']];
const SIDE_DIRS = { front: [0.02, 0.26, 1], back: [-0.02, 0.26, -1], left: [-1, 0.26, 0.02], right: [1, 0.26, -0.02] };
function presetView(name, immediate) {
  if (!immediate && (name === 'frame' || name === 'iso') && cutsOffTop(section)) {
    // Leave the saved tab before clearing the cut so autosave keeps its section intact.
    keepInView();
    activeViewId = null;
    section = sectionsByProp[prop.id] = emptySection();
    applySection(); renderHud(); renderViews();
  }
  const { H, cx, cz, radius } = boundsInfo();
  const target = new THREE.Vector3(cx, H * 0.45, cz);
  let dir;
  // Elevations around 35 deg: high enough that sight lines clear the far walls and reach the
  // floors (a dollhouse read), low enough that facades and openings still show.
  if (SIDE_DIRS[name]) dir = new THREE.Vector3(...SIDE_DIRS[name]);
  else if (name === 'iso') dir = new THREE.Vector3(-0.72, 0.62, 0.72);
  else if (name === 'top') dir = northVector().multiplyScalar(-0.002).add(new THREE.Vector3(0, 1, 0));
  else if (name === 'bottom') dir = northVector().multiplyScalar(-0.002).add(new THREE.Vector3(0, -1, 0));
  else dir = new THREE.Vector3(0.66, 0.74, 0.8);
  dir.normalize();
  const flat = name === 'top' || name === 'bottom';
  const dist = fitDistance(radius) * (flat ? 1.15 : 1);
  if (name === 'bottom') target.y = 0;
  const pos = target.clone().addScaledVector(dir, dist);
  if (name === 'top') target.y = 0;
  setLookingUp(name === 'bottom');
  flyTo(pos, target, immediate ? 0 : 650);
}
// Under the model (BOTTOM, or a saved view from below): orbiting may go below the horizon and the
// ground is put away so it does not cover the model. Any other view puts both back.
let lookingUp = false;
function setLookingUp(on) {
  on = !!on && !match;
  if (on === lookingUp) return;
  lookingUp = on;
  if (controls) { controls.maxPolarAngle = on ? MATCH_POLAR : (match ? MATCH_POLAR : ORBIT_POLAR); }
  if (groundGroup) groundGroup.visible = !on && prop.env.showGround !== false;
  invalidateShadows();
  requestRender(2);
}
// Fly to look at any object from a pleasant three-quarter angle.
function frameObject(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  if (obj.userData && obj.userData.bounds) box.copy(obj.userData.bounds).applyMatrix4(obj.matrixWorld);
  frameBox(box);
}
function frameBox(box) {
  if (box.isEmpty() || !isFinite(box.min.x)) return;
  const centre = new THREE.Vector3(), size = new THREE.Vector3();
  box.getCenter(centre); box.getSize(size);
  const radius = Math.max(size.length() / 2, 0.5);
  const dir = new THREE.Vector3(0.6, 0.45, 0.75).normalize();
  if (mode === 'walk') setMode('orbit');
  setLookingUp(false);
  flyTo(centre.clone().addScaledVector(dir, fitDistance(radius)), centre, 700);
}
function flyTo(pos, target, ms) {
  if (!ms) {
    tween = null;   // going there at once ends a flight already under way
    camera.position.copy(pos); controls.target.copy(target); controls.update();
    requestRender(3); return;
  }
  tween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: target.clone(), start: performance.now(), t: 0, ms };
  requestRender(2);
}
function stepTween() {
  // Wall-clock based so a slow frame rate shortens the animation instead of stretching it.
  tween.t = (performance.now() - tween.start) / tween.ms;
  const k = tween.t >= 1 ? 1 : (1 - Math.cos(Math.PI * tween.t)) / 2;
  camera.position.lerpVectors(tween.p0, tween.p1, k);
  controls.target.lerpVectors(tween.t0, tween.t1, k);
  camera.lookAt(controls.target);
  if (tween.t >= 1) { tween = null; controls.update(); }
}

// ---------- modes ----------
// `resume` (a view kept across a rebuild, rememberView) puts a walk back where it was.
function setMode(next, resume) {
  if (match && next !== 'orbit') endMatch();
  if (next === 'walk' && markup && markup.isOn()) markup.setOn(false);
  if (mode === 'walk' && next !== 'walk') {
    if (walkLocked) walk.unlock();
    walk.disconnect();
    dragLook = null;
    for (const k of Object.keys(walkKeys)) delete walkKeys[k];
    walkGlide = null; walkClick = null; solidNear = null;
  }
  mode = next;
  if (lookingUp && next !== 'orbit') setLookingUp(false);
  controls.enabled = next !== 'walk';
  controls.enableRotate = next !== 'top';
  nav.refresh();
  // A photo can look up at a ceiling; ordinary orbiting stays above the horizon.
  controls.maxPolarAngle = match || lookingUp ? MATCH_POLAR : ORBIT_POLAR;
  if (next === 'top') { if (!parallel) setParallel(true, true); }
  else if (parallelFromTop) setParallel(false);
  if (next === 'walk') { if (resume) resumeWalk(resume); else startWalk(); }
  else if (next === 'top') presetView('top');
  else if (next === 'orbit' && camera.position.y < 0.3 && !lookingUp) camera.position.y = 0.3;
  if (next !== 'walk') { controls.target.y = Math.max(controls.target.y, 0); controls.update(); }
  syncSectionHandles();
  renderHud();
  requestRender(3);
}

// A walk carried over a rebuild of MODEL (another device's change): the same floor, the same
// place, looking the same way. Without this the rebuild left the person in orbit where they
// stood, and their next drag to look round swung them out through the wall beside them.
function resumeWalk(kept) {
  walkFloor = kept.walk.floor;
  camera.position.fromArray(kept.position);
  camera.position.y = walkFloor + 1.6;
  camera.up.set(0, 1, 0);
  camera.lookAt(_v.fromArray(kept.target));
  walk.connect(renderer.domElement);
  solidNear = null;
  wantWalkIndex();
}

function startWalk() {
  const { cx, cz } = boundsInfo();
  let sx = cx, sz = cz;
  const look = new THREE.Vector3(cx, 1.5, cz);
  // Start in the selected room, else the largest one: a third of the way along its long axis,
  // looking down the length of the room so the first view is the widest one.
  // Rooms on a hidden level are not walkable; the floor is the chosen room's level.
  const hidden = hiddenLevels();
  const rooms = (prop.rooms || []).filter(r => r.pts && r.pts.length > 2 && !hidden.has(levelOfRoom(prop, r).id));
  const selRoom = selection && selection.kind === 'room' && rooms.find(r => r.id === selection.id);
  // Start in the largest measured room, never in an unscanned area.
  // On the client page a walk starts where the person is looking from, when that is inside a room.
  const here = clientMode && rooms.filter(countsAsFloor).find(x => pointInPolygon(camera.position.x, camera.position.z, x.pts)
    && camera.position.y >= levelOfRoom(prop, x).elevation - 0.05 && camera.position.y <= levelOfRoom(prop, x).elevation + levelHeight(prop, levelOfRoom(prop, x).id) + 0.3);
  if (here) {
    walkFloor = levelOfRoom(prop, here).elevation;
    camera.getWorldDirection(_v); _v.y = 0;
    if (_v.lengthSq() < 1e-6) _v.set(0, 0, -1);
    _v.normalize();
    camera.position.y = walkFloor + 1.6;
    standClear(camera.position.x, camera.position.z);
    camera.lookAt(camera.position.x + _v.x * 5, walkFloor + 1.45, camera.position.z + _v.z * 5);
    walk.connect(renderer.domElement);
    return;
  }
  const r = selRoom || rooms.filter(countsAsFloor).sort((a, b) => polyArea(b.pts) - polyArea(a.pts))[0];
  walkFloor = r ? levelOfRoom(prop, r).elevation : 0;
  look.y += walkFloor;
  if (r) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of r.pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const longX = (maxX - minX) >= (maxY - minY);
    const mx = (minX + maxX) / 2, my = (minY + maxY) / 2;
    if (longX) { sx = minX + (maxX - minX) * 0.3; sz = my; look.set(maxX, walkFloor + 1.45, my); }
    else { sx = mx; sz = minY + (maxY - minY) * 0.3; look.set(mx, walkFloor + 1.45, maxY); }
  }
  camera.position.set(sx, walkFloor + 1.6, sz);
  standClear(sx, sz);
  if (look.distanceTo(camera.position) < 0.5) look.set(camera.position.x, walkFloor + 1.5, camera.position.z - 5);
  camera.lookAt(look);
  walk.connect(renderer.domElement);
  if (!clientMode) toast(fieldLayout() ? 'WALK: drag to look around, double-tap a spot to go there.' : 'WALK: WASD / arrows move, Shift runs. Drag to look, or click the view to capture the mouse. Double-click a spot to go there. Esc exits.', 'info', 5000);
}

// ---------- solid surfaces while walking (walk-collide.js) ----------
// Everything drawn is solid to a person walking: the plan's walls, trim, windows and fixtures,
// and every mesh of an imported model. What lets them through is what a person walks through:
// a door (the plan's door leaves, and the parts of an imported model that are named as doors),
// and what a section cut has cut away. Point clouds and splats have no surface to stop at.
// A body is tested at knee, waist and eye height above the floor it walks on.
const WALK_HEIGHTS = [0.45, 1.0, 1.6];
const SOLID_REACH = 1.5;       // metres round the person within which meshes are kept to hand
const WALK_INDEX_MIN = 1500;   // triangles from which a mesh beside the person is tested through a tree
const walkCaster = new THREE.Raycaster();
const _solidBox = new THREE.Box3(), _solidN = new THREE.Vector3(), _solidM = new THREE.Matrix3();
let solidNear = null;          // { x, z, floor, at, list } : the meshes near the person, kept between steps
const doorNamed = new WeakMap();
const DOOR_WORD = /\bdoors?\b/i;
// Whether a mesh of an imported model is a door by its name or the names it sits under (the
// nearest name that says what the part is decides, as it does for tags).
function namedAsDoor(mesh) {
  let known = doorNamed.get(mesh);
  if (known === undefined) {
    known = false;
    for (let o = mesh; o && !(o.userData && o.userData.kind === 'scan'); o = o.parent) {
      const n = nodeName(o);
      if (!n || !nameTag(n)) continue;
      known = nameTag(n) === 'openings' && DOOR_WORD.test(n.replace(/_+/g, ' '));
      break;
    }
    doorNamed.set(mesh, known);
  }
  return known;
}
// The solid meshes whose boxes come within `reach` metres of (x, z) between the heights tested.
function solidsWithin(x, z, reach) {
  const list = [], lo = walkFloor + WALK_HEIGHTS[0] - 0.05, hi = walkFloor + WALK_HEIGHTS[WALK_HEIGHTS.length - 1] + 0.05;
  const visit = (o, scan) => {
    if (o.visible === false) return;
    const u = o.userData || {};
    if (u.pickBox || u.helper || u.drawingProxy || u.splatDraw) return;
    if (o.isMesh && o.geometry && !u.noCollide && !o.isInstancedMesh && !o.isBatchedMesh && !(scan && namedAsDoor(o))) {
      const g = o.geometry;
      if (g.boundingBox === null) g.computeBoundingBox();
      _solidBox.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
      if (_solidBox.max.y >= lo && _solidBox.min.y <= hi && _solidBox.max.x >= x - reach && _solidBox.min.x <= x + reach && _solidBox.max.z >= z - reach && _solidBox.min.z <= z + reach) {
        list.push({ mesh: o, box: _solidBox.clone(), indexed: (g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3 >= WALK_INDEX_MIN });
      }
    }
    for (const c of o.children) visit(c, scan);
  };
  scene.updateMatrixWorld();
  if (modelGroup) visit(modelGroup, false);
  if (scanRoot) for (const w of scanRoot.children) {
    const kind = w.userData && w.userData.scanKind;
    if (kind !== 'points' && kind !== 'splat') visit(w, true);
  }
  return list;
}
// The meshes near the person: gathered again once they have moved a little, or a second has
// passed (a model finishing loading, a tag switched off).
function solidsNear(x, z) {
  const now = performance.now();
  if (solidNear && solidNear.floor === walkFloor && now - solidNear.at < 1000 && Math.hypot(x - solidNear.x, z - solidNear.z) < 0.4) return solidNear.list;
  solidNear = { x, z, floor: walkFloor, at: now, list: solidsWithin(x, z, SOLID_REACH) };
  return solidNear.list;
}
// The nearest solid surface along a level ray, over `heights` above the walk's floor, among
// `list`: { distance, nx, nz } or null.
function solidHit(list, x, z, dx, dz, far, heights) {
  const x1 = x + dx * far, z1 = z + dz * far;
  const minX = Math.min(x, x1) - 0.01, maxX = Math.max(x, x1) + 0.01, minZ = Math.min(z, z1) - 0.01, maxZ = Math.max(z, z1) + 0.01;
  let best = null;
  walkCaster.near = 0; walkCaster.far = far;
  for (const h of heights) {
    const y = walkFloor + h;
    walkCaster.ray.origin.set(x, y, z);
    walkCaster.ray.direction.set(dx, 0, dz);
    for (const s of list) {
      const b = s.box;
      if (b.max.x < minX || b.min.x > maxX || b.max.z < minZ || b.min.z > maxZ || b.max.y < y || b.min.y > y) continue;
      const hits = [];
      if (s.indexed && pickIndex && pickIndex.raycastIndexed) pickIndex.raycastIndexed(s.mesh, walkCaster, hits);
      else s.mesh.raycast(walkCaster, hits);
      for (const hit of hits) {
        if (best && hit.distance >= best.distance) continue;
        if (clippedAway(hit)) continue;
        best = hit;
      }
    }
  }
  if (!best) return null;
  if (!best.face) return { distance: best.distance, nx: 0, nz: 0 };
  _solidN.copy(best.face.normal).applyNormalMatrix(_solidM.getNormalMatrix(best.object.matrixWorld));
  return { distance: best.distance, nx: _solidN.x, nz: _solidN.z };
}
// What walk-collide.js asks: the surface a body at (x, z) meets along (dx, dz).
function solidCast(x, z, dx, dz, far) {
  return solidHit(solidsNear(x, z), x, z, dx, dz, far, WALK_HEIGHTS);
}
// Put the person at (x, z), or at the nearest place beside it where a body stands clear.
function standClear(x, z) {
  solidNear = null;
  const list = solidsWithin(x, z, 4);
  const at = findClear(x, z, (px, pz, dx, dz, far) => solidHit(list, px, pz, dx, dz, far, WALK_HEIGHTS));
  if (at) { camera.position.x = at.x; camera.position.z = at.z; }
  wantWalkIndex();
}
// The trees that keep walking beside a heavy mesh quick (pick-index.js) come when first wanted.
function wantWalkIndex() {
  if (!pickIndex) import('./pick-index.js').then(m => { if (!pickIndex) pickIndex = m; }).catch(() => { /* three's own test is slower and no less right */ });
}
// For checks: whether a body may stand at (x, z) on the walk's floor, and where `steps` steps
// of (mx, mz) from there end (walkProbe), against the surfaces as drawn.
export function walkSolidState(x, z) {
  if (!scene) return null;
  solidNear = null;
  return { clear: isClear(x, z, solidCast), solids: solidsNear(x, z).length, floor: walkFloor };
}
export function walkProbe(x, z, mx, mz, steps = 1) {
  if (!scene) return null;
  solidNear = null;
  let at = { x, z }, blocked = false;
  for (let i = 0; i < steps; i++) { at = walkStep(at, mx, mz, solidCast); blocked = blocked || at.blocked; }
  return { x: at.x, z: at.z, blocked, clear: isClear(at.x, at.z, solidCast) };
}

// ---------- going to a spot ----------
// The distance along the floor from the person toward (x, z) to the first solid surface, or Infinity.
function solidAhead(x, z) {
  const fx = camera.position.x, fz = camera.position.z;
  const dx = x - fx, dz = z - fz, dist = Math.hypot(dx, dz);
  if (dist < 1e-3) return Infinity;
  const list = solidsWithin((fx + x) / 2, (fz + z) / 2, dist / 2 + 1);
  const hit = solidHit(list, fx, fz, dx / dist, dz / dist, dist + 0.5, WALK_HEIGHTS);
  return hit ? hit.distance : Infinity;
}
function glideTo(x, z) {
  const from = camera.position.clone();
  const to = new THREE.Vector3(x, walkFloor + 1.6, z);
  const dist = Math.hypot(to.x - from.x, to.z - from.z);
  if (dist < 0.05) return;
  walkEuler.setFromQuaternion(camera.quaternion);
  const yaw0 = walkEuler.y, pitch = walkEuler.x;
  // Turn to face the way the person goes, the short way round.
  let yaw1 = Math.atan2(-(to.x - from.x), -(to.z - from.z));
  while (yaw1 - yaw0 > Math.PI) yaw1 -= Math.PI * 2;
  while (yaw1 - yaw0 < -Math.PI) yaw1 += Math.PI * 2;
  walkGlide = { from, to, yaw0, yaw1, pitch: pitch * 0.4, pitch0: pitch, t0: performance.now(), ms: glideMs(dist) };
  requestRender(2);
}
function stepGlide() {
  const g = walkGlide;
  const k = Math.min(1, (performance.now() - g.t0) / g.ms), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  camera.position.lerpVectors(g.from, g.to, e);
  walkEuler.set(g.pitch0 + (g.pitch - g.pitch0) * Math.min(1, k * 2), g.yaw0 + (g.yaw1 - g.yaw0) * Math.min(1, k * 1.6), 0, 'YXZ');
  camera.quaternion.setFromEuler(walkEuler);
  if (k >= 1) walkGlide = null;
  return true;
}
// A double-click or double tap while walking: glide toward the spot under it, stopping short of
// the first solid thing on the way and ending where a body stands clear.
function walkJump(e) {
  if (!scene) return;
  const hit = pick(e, { pins: false, notes: false, ground: true });
  if (!hit || !hit.point) return;
  const from = { x: camera.position.x, z: camera.position.z };
  const target = walkTarget(from, { x: hit.point.x, z: hit.point.z }, solidAhead(hit.point.x, hit.point.z));
  if (!target) return;
  const list = solidsWithin((from.x + target.x) / 2, (from.z + target.z) / 2, target.dist / 2 + 1);
  const end = glideEnd(from, target, (px, pz, dx, dz, far) => solidHit(list, px, pz, dx, dz, far, WALK_HEIGHTS));
  if (end) glideTo(end.x, end.z);
}
// A click or tap while walking. The second of two in quick succession goes to the spot (the
// middle of the view while the mouse is captured, where the pointer has no place of its own);
// a single mouse click captures the mouse for free-look where there is a keyboard to walk with.
function walkClicked(e) {
  const now = performance.now(), reach = e.pointerType === 'touch' ? 30 : 8;
  const first = walkClick;
  if (first && now - first.t < 450 && (first.centre || Math.hypot(e.clientX - first.x, e.clientY - first.y) < reach)) {
    walkClick = null;
    const rect = renderer.domElement.getBoundingClientRect();
    walkJump(first.centre ? { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 } : { clientX: first.x, clientY: first.y });
    return;
  }
  walkClick = { t: now, x: e.clientX, y: e.clientY, centre: walkLocked };
  if (e.pointerType === 'touch' || tapWalking() || walkLocked) return;
  try { walk.lock(); } catch (err) { /* drag-look keeps working */ }
}
function tapWalking() { return clientMode || fieldLayout() || touchDevice(); }

function stepWalk(dt) {
  if (walkGlide) {
    if (Object.keys(walkKeys).length) walkGlide = null;
    else return stepGlide();
  }
  const run = walkKeys.ShiftLeft || walkKeys.ShiftRight;
  const speed = (run ? 3.6 : 1.7) * dt;
  let fwd = 0, side = 0;
  if (walkKeys.KeyW || walkKeys.ArrowUp) fwd += 1;
  if (walkKeys.KeyS || walkKeys.ArrowDown) fwd -= 1;
  if (walkKeys.KeyD || walkKeys.ArrowRight) side += 1;
  if (walkKeys.KeyA || walkKeys.ArrowLeft) side -= 1;
  if (!fwd && !side) return false;
  camera.getWorldDirection(_v); _v.y = 0; _v.normalize();
  _v2.crossVectors(_v, camera.up).normalize();
  const move = _v.multiplyScalar(fwd).add(_v2.multiplyScalar(side)).normalize().multiplyScalar(speed);
  // Surfaces are solid: the step stops a body short of them and slides along them.
  const from = { x: camera.position.x, z: camera.position.z };
  let to = walkStep(from, move.x, move.z, solidCast);
  // Held fast somewhere no body could stand (the model changed round the person, or the walk
  // began inside something): let them walk out of it.
  if (to.x === from.x && to.z === from.z && !isClear(from.x, from.z, solidCast) && !settle(from.x, from.z, solidCast)) to = { x: from.x + move.x, z: from.z + move.z };
  camera.position.x = to.x; camera.position.z = to.z;
  camera.position.y = walkFloor + 1.6;
  return true;
}

// ---------- render loop ----------
function tick(time) {
  if (!scene) return;
  if (exportingStill) return;
  const dt = Math.min(0.05, (time - (lastT || time)) / 1000);
  lastT = time;
  let active = false;
  if (tween) { stepTween(); active = true; }
  else if (mode === 'walk') { if (stepWalk(dt)) active = true; }
  else if (controls.update(dt)) active = true;
  if (active || dragLook) markMotion();
  if (active || splatBusy()) requestRender(2);
  // The camera has come to rest after fast frames: draw the full-quality one.
  if (lastFrameFast && !moving()) requestRender(1);
  // Procedural textures attach to shared materials asynchronously (textures.js synthesises them in
  // idle slices). Redraw at a gentle cadence while that is happening, and a few frames once it is
  // done, so surfaces do not stay flat until the next interaction.
  if (pendingTextureJobs() > 0) {
    texturesPending = true;
    if (time - lastTextureRedraw > 400) { lastTextureRedraw = time; requestRender(1); }
  } else if (texturesPending) {
    texturesPending = false;
    // New maps mean new shader variants; compile the lit and unlit ones here rather than on
    // the first step into a room.
    warmPrograms();
    invalidateShadows();
    requestRender(3);
  }
  // Nothing can be drawn into a lost context; what is waiting is drawn when it returns.
  if (contextLost) return;
  if (framesLeft > 0) {
    framesLeft--;
    // One bad frame must not kill the animation loop for the rest of the session. It must not
    // leave a stale picture looking current either: say so until a frame draws again.
    try {
      renderFrame();
      if (renderFailed) { renderFailed = false; hideNotice('draw'); }
    } catch (e) {
      if (!renderFailed) {
        renderFailed = true;
        console.error('render failed', e);
        showNotice('draw', 'MODEL could not draw this view (' + errMsg(e) + '). Move the view to try again, or reload.', true, true);
      }
    }
  }
  // Markup ink and note numbers follow the camera this frame drew.
  if (markup) markup.frame();
}
let renderFailed = false;
let texturesPending = false, lastTextureRedraw = 0;

// Inside the house there is no sky to bounce light around, so fake the bounce: more, warmer
// ambient and the room fixtures at a daytime level while the camera is within a room.
let interiorFill = false;
function updateInteriorFill() {
  // Inside = within a room's polygon and between that room's floor and ceiling (its level's band).
  let inside = false;
  const y = camera.position.y;
  for (const r of prop.rooms || []) {
    if (!r.pts || r.pts.length < 3) continue;
    const lvl = levelOfRoom(prop, r);
    if (y < lvl.elevation - 0.05 || y >= lvl.elevation + levelHeight(prop, lvl.id) - 0.05) continue;
    if (pointInPolygon(camera.position.x, camera.position.z, r.pts)) { inside = true; break; }
  }
  if (inside === interiorFill) return;
  interiorFill = inside;
  applyEnvironment();
}
function pointInPolygon(px, py, pts) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

const _lampOffset = new THREE.Vector3();
// `still`: a frame that must be complete whatever the camera is doing (image export).
function renderFrame(still = false) {
  if (sunDirty) updateSun();
  updateInteriorFill();
  // Each level's ceilings show only while the camera is below that level's top (or walking),
  // so orbiting above the house reads as a dollhouse and stepping inside closes the lid.
  const levels = modelGroup && modelGroup.userData.levels;
  if (levels) for (const l of levels) {
    const shown = prop.env.showCeilings !== false && (mode === 'walk' || camera.position.y < l.top - 0.05);
    // No new shadow map: hidden ceilings still keep the sun out (sunThroughOpenings).
    if (l.ceilings.visible !== shown) l.ceilings.visible = shown;
  }
  if (lampsDirty) rebuildNightLights();
  if (lampPools.point.length + lampPools.cone.length < lampSources.length) placeRoomLights();
  updatePins();
  updateNotes();
  updateMatchMarkers();
  updateMeasureLabels();
  updateDimLabels();
  updateAnnotLabels();
  updateCompass();
  // Fast frames while the camera moves: the passes are switched, never resized or reallocated.
  const fast = !still && moving();
  passes.gtao.enabled = aoWanted && passes.gtao.blendIntensity > 0 && !fast;
  // The camera light rides just above and behind the eye, so it lights what is in view without
  // a hot spot on the nearest wall.
  if (cameraLight.intensity > 0) cameraLight.position.copy(camera.position).add(_lampOffset.set(0, 0.35, 0.25).applyQuaternion(camera.quaternion));
  if (detailLight.intensity > 0) {
    // Only the direction matters. The shallow angle makes room-facing bevels and
    // returns read differently from the front, even without ambient occlusion.
    detailLight.position.set(-0.43, 0.85, 0.30).applyQuaternion(camera.quaternion);
    detailLight.updateMatrixWorld();
  }
  passes.smaa.enabled = !(fast && composer.renderTarget1.samples > 0);
  lastFrameFast = fast;
  frameCounts[fast ? 'fastFrames' : 'fullFrames']++;
  mirrors.update(scanObjs, camera, { enabled: !xray && !uncertaintyShown,
    textureSize: quality() === 'low' ? 256 : quality() === 'medium' ? 512 : 1024 });
  const restoreTrace = !still && serviceTrace?.mask(scanObjs);
  try { renderModelFrame(still); } finally { if (restoreTrace) restoreTrace(); }
}
function renderModelFrame(still) {
  if (batches.beginFrame(scanObjs, uncertaintyShown)) invalidateShadows();
  if (renderer.shadowMap.needsUpdate) frameCounts.shadowRefreshes++;
  if (renderer.shadowMap.needsUpdate) sunThroughOpenings();
  const cam = viewCamera();
  usePassCamera(cam);
  // The parallel camera stands PARALLEL_BACK further off, so the distance haze starts that much later.
  const fog = cam.isOrthographicCamera && scene.fog && scene.fog.isFog ? scene.fog : null;
  if (fog) { fog.near += PARALLEL_BACK; fog.far += PARALLEL_BACK; }
  try {
    mirrors.render(renderer, scene, cam, { exclude: [pinRoot, noteRoot, cameraRoot, positionRoot, measureRoot, dimRoot, markupRoot, annotRoot,
      ...sectionOverlays()] });
    mirrors.draw(() => {
      if (uncertaintyShown) withUncertainty([modelGroup, scanRoot], uncertaintyRecord, () => composer.render()); else composer.render();
    });
    if (!still) serviceTrace?.render(renderer, cam);
  }
  finally { batches.endFrame(); if (fog) { fog.near -= PARALLEL_BACK; fog.far -= PARALLEL_BACK; } }
}

// The sun reaches inside only through windows and doors. What is hidden just to see in (the
// ceilings over the dollhouse view or switched off, a hidden storey, the walls, floors, ceilings
// and roof on a hidden tag) is still there between the sun and the rooms, so the shadow map is
// drawn with it in place. The view itself never shows it: the map is drawn on its own, with a
// camera that sees nothing, and then everything is put back as it was. Called inside a
// beginFrame/endFrame pair, when the shadow map is due; it leaves the map drawn.
const STRUCTURE_TAGS = ['walls', 'floor', 'ceiling', 'roof'].map(k => CANON[k].id);
let sunOnlyCamera = null, sunOnlyTarget = null;
function sunThroughOpenings() {
  const revealed = [];
  const levels = modelGroup && modelGroup.userData.levels;
  if (levels) for (const l of levels) for (const g of [l.group, l.ceilings]) if (!g.visible) { g.visible = true; revealed.push(g); }
  const overrides = {};
  for (const id of STRUCTURE_TAGS) if (!tagShown(prop, id)) overrides[id] = true;
  const tagsHidden = Object.keys(overrides).length > 0;
  if (!revealed.length && !tagsHidden) return;   // nothing hidden: the view's own frame draws it
  if (!sunOnlyCamera) {
    sunOnlyCamera = new THREE.OrthographicCamera(0, 1e-4, 1e-4, 0, 1, 2);
    sunOnlyCamera.position.set(0, -1e6, 0); sunOnlyCamera.lookAt(0, -2e6, 0); sunOnlyCamera.updateMatrixWorld();
    sunOnlyTarget = new THREE.WebGLRenderTarget(1, 1);
  }
  const showTags = () => {
    if (modelGroup) applyPlanTagVisibility(prop, modelGroup, overrides);
    for (const scan of prop.scans) if (scanObjs[scan.id]) applyModelTagVisibility(prop, scan, scanObjs[scan.id], overrides);
  };
  const viewTags = () => {
    if (modelGroup) applyPlanTagVisibility(prop, modelGroup);
    for (const scan of prop.scans) if (scanObjs[scan.id]) applyModelTagVisibility(prop, scan, scanObjs[scan.id]);
  };
  const splats = hideSplats();
  const helpers = [secMove, secTurn].map(g => g && g.getHelper()).filter(h => h && h.visible);
  helpers.forEach(h => { h.visible = false; });
  const prevTarget = renderer.getRenderTarget();
  batches.endFrame();
  if (tagsHidden) showTags();
  try {
    batches.beginFrame(scanObjs, uncertaintyShown);
    try { renderer.setRenderTarget(sunOnlyTarget); renderer.render(scene, sunOnlyCamera); }
    finally { batches.endFrame(); }
  } finally {
    renderer.setRenderTarget(prevTarget);
    revealed.forEach(g => { g.visible = false; });
    if (tagsHidden) viewTags();
    splats.forEach(o => { o.visible = true; });
    helpers.forEach(h => { h.visible = true; });
    // Back to what the view shows. The map is drawn: what this pass reports changed is only
    // what was put back.
    batches.beginFrame(scanObjs, uncertaintyShown);
    renderer.shadowMap.needsUpdate = false;
  }
}

function resize() {
  if (!wrapEl || !renderer || !composer || exportingStill) return;
  const w = wrapEl.clientWidth, h = wrapEl.clientHeight;
  if (!w || !h) return;
  const pr = dpr();
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  camera.aspect = w / h;
  if (lensPick && !match) camera.fov = vfovForLens(lensById(lensPick), camera.aspect);
  camera.updateProjectionMatrix();
  if (match) applyMatchFrame();
  placeLensFrame();
  lineResolution(w * pr, h * pr);
  requestRender(2);
}
// Fat lines (measures, markup ink) are drawn in pixels of the picture they go into.
function lineResolution(w, h) {
  for (const m of measures) m.line.material.resolution.set(w, h);
  if (markupRoot) markupRoot.traverse(o => { if (o.material && o.material.isLineMaterial) o.material.resolution.set(w, h); });
}

// ---------- still render ----------
export function openStillDialog() {
  if (exportDialog || exportRequest) return;
  const dialog = document.createElement('dialog');
  exportDialog = dialog;
  dialog.className = 'v-export-dialog';
  dialog.innerHTML = `<form method="dialog">
    <h2>Export image</h2>
    <p>Save the current camera view as a PNG. Image size is independent of your window.</p>
    <label>Long edge <select data-export-size><option value="1920">1920 px</option><option value="3840" selected>3840 px (4K)</option><option value="5760">5760 px (6K)</option><option value="7680">7680 px (wide views)</option></select></label>
    <label>Render quality <select data-export-quality><option value="high">High</option><option value="ultra">Ultra (32 AO samples)</option></select></label>
    <label class="v-export-check"><input type="checkbox" data-export-annotations> Include measurements, photo pins and notes</label>
    <p class="v-export-size" data-export-dimensions></p>
    <p class="v-export-note">Surface detail follows ENVIRONMENT quality. Ultra uses sharper material textures. Up to 24 megapixels, subject to GPU limits.</p>
    <p role="status" data-export-status></p>
    <div class="v-export-actions"><button value="cancel" class="btn">CLOSE</button><button type="button" class="btn" data-export-save>SAVE PNG</button></div>
  </form>`;
  document.body.appendChild(dialog);
  dialog.addEventListener('close', () => { dialog.remove(); if (exportDialog === dialog) exportDialog = null; });
  const size = dialog.querySelector('[data-export-size]');
  const status = dialog.querySelector('[data-export-status]');
  const save = dialog.querySelector('[data-export-save]');
  const dimensions = () => stillDimensions(wrapEl.clientWidth, wrapEl.clientHeight, Number(size.value), renderer.capabilities.maxTextureSize);
  const refresh = () => {
    try { const d = dimensions(); dialog.querySelector('[data-export-dimensions]').textContent = d.width + ' × ' + d.height + ' pixels'; status.textContent = ''; save.disabled = exportRequest; }
    catch (e) { status.textContent = e.message; save.disabled = true; }
  };
  size.onchange = refresh;
  save.onclick = async () => {
    save.disabled = true;
    status.textContent = 'Preparing textures and scans…';
    try {
      await renderStill({ ...dimensions(), quality: dialog.querySelector('[data-export-quality]').value, annotations: dialog.querySelector('[data-export-annotations]').checked, dialog, status });
      if (dialog.isConnected) { status.textContent = 'PNG saved.'; save.disabled = false; }
    } catch (e) { if (dialog.isConnected) { status.textContent = e.message; save.disabled = false; } }
  };
  refresh();
  dialog.showModal();
}

async function renderStill(options) {
  if (exportRequest) throw new Error('An image is already being rendered.');
  exportRequest = true;
  try { await renderStillPrepared(options); }
  finally { exportRequest = false; }
}

async function renderStillPrepared(options) {
  const token = mountId;
  const live = () => token === mountId && options.dialog.open;
  const blob = await renderStillBlob({ ...options, live, status: t => { options.status.textContent = t; } });
  if (!live()) throw new Error('Export cancelled.');
  const { width, height } = options;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = String(prop.name || 'property').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'property';
  a.href = url; a.download = 'tiksi-' + slug + '-' + width + 'x' + height + '-' + isoToday() + '.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// A PNG of the model at width x height: the current view, or `view` (a stored camera with its
// lens and roll, for numbered photo positions). `live()` says whether to carry on.
// Nothing can be drawn into a lost graphics context, and what a snapshot of it holds is blank:
// stop with a plain reason so no empty picture is saved or downloaded.
function graphicsGone() { return contextLost || !renderer || renderer.getContext().isContextLost(); }
const GRAPHICS_GONE = 'The 3D view has lost its graphics memory, so no image was made. Wait for the view to come back, then render again.';
async function renderStillBlob(options) {
  const token = mountId;
  const live = options.live || (() => token === mountId);
  if (graphicsGone()) throw new Error(GRAPHICS_GONE);
  const deadline = performance.now() + 60000;
  // Do not save a transient flat-tinted first frame. Photo decoding is counted too.
  while (pendingTextureJobs() || Object.values(scanState).some(s => s === 'loading') || splatBusy()) {
    if (!live()) throw new Error('Export cancelled.');
    if (performance.now() > deadline) throw new Error('Assets are still loading. Wait for the model to finish, then export again.');
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!live()) throw new Error('Export cancelled.');
  const { width, height } = options;
  const c = composer, r = renderer;
  const savedPasses = [passes.outline, passes.hover].map(p => [p, p.enabled]);
  const handles = new Set(sectionOverlays());   // never in the image
  const roots = [pinRoot, noteRoot, cameraRoot, positionRoot, measureRoot, dimRoot, markupRoot, annotRoot, ...handles].map(o => [o, o && o.visible]);
  const oldAspect = camera.aspect, oldFov = camera.fov;
  const oldPos = camera.position.clone(), oldQuat = camera.quaternion.clone();
  // A still from a camera of its own (a numbered position, a photo) is a perspective picture.
  const oldParallel = parallel;
  if (options.view) parallel = false;
  const matchEl = match && match.el;
  exportingStill = true;
  if (options.status) options.status('Rendering ' + width + ' × ' + height + '…');
  // Let the status paint before GPU work.
  await new Promise(resolve => requestAnimationFrame(resolve));
  try {
    if (!live()) throw new Error('Export cancelled.');
    if (graphicsGone()) throw new Error(GRAPHICS_GONE);
    // High-resolution stills use SMAA at output size; avoid multiplying their HDR memory by MSAA.
    configureRenderQuality(options.quality, true);
    for (const [p] of savedPasses) p.enabled = false;
    // Photo pins and notes hidden with their toggles stay out of the image too.
    for (const [o, visible] of roots) if (o) o.visible = options.annotations && visible && !handles.has(o);
    // A markup's picture asks for its own ink on the surfaces, without the other annotations.
    if (markupRoot && options.markupInk !== undefined) markupRoot.visible = !!options.markupInk;
    if (matchEl) matchEl.style.visibility = 'hidden';
    r.setPixelRatio(1); c.setPixelRatio(1);
    r.setSize(width, height, false); c.setSize(width, height);
    camera.aspect = width / height;
    if (options.view) {
      const v = options.view;
      camera.position.set(...v.position);
      camera.up.set(0, 1, 0);
      camera.lookAt(new THREE.Vector3(...v.target));
      if (v.roll) camera.rotateZ(v.roll * Math.PI / 180);
      camera.fov = 2 * Math.atan(Math.tan(v.fov * Math.PI / 360) / camera.aspect) * 180 / Math.PI;
      camera.updateMatrixWorld();
    }
    camera.updateProjectionMatrix();
    lineResolution(width, height);
    invalidateShadows();
    renderFrame(true);
    // A large still is itself a way to lose the context: what was just drawn is then gone.
    if (graphicsGone()) throw new Error(GRAPHICS_GONE);
    // Snapshot synchronously before WebGL's non-preserved default framebuffer is cleared.
    const snapshot = document.createElement('canvas');
    snapshot.width = width; snapshot.height = height;
    snapshot.getContext('2d').drawImage(r.domElement, 0, 0);
    if (options.asCanvas) return snapshot;   // a markup's picture gets its ink drawn on top
    const blob = await new Promise(resolve => snapshot.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG encoding failed. Choose a smaller size.');
    return blob;
  } finally {
    exportingStill = false;
    // Navigation can dispose this mount while PNG encoding is running.
    if (token === mountId && composer === c) {
      for (const [p, enabled] of savedPasses) p.enabled = enabled;
      for (const [o, visible] of roots) if (o) o.visible = visible;
      if (matchEl) matchEl.style.visibility = '';
      camera.position.copy(oldPos); camera.quaternion.copy(oldQuat);
      camera.aspect = oldAspect; camera.fov = oldFov; camera.updateProjectionMatrix();
      parallel = oldParallel;
      if (controls) controls.update();
      configureRenderQuality(quality());
      resize();
      requestRender(2);
    }
  }
}

// ---------- picking ----------
function isVisibleChain(o) {
  for (let p = o; p; p = p.parent) if (p.visible === false) return false;
  return true;
}
function ndcFromEvent(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  return new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
}
function pick(e, opts) {
  opts = opts || {};
  // Objects added since the last drawn frame (a note just pinned, a moved pin) have no world
  // position until the renderer updates it; on a slow GPU the next click can come first.
  scene.updateMatrixWorld();
  camera.updateMatrixWorld();
  raycaster.setFromCamera(ndcFromEvent(e), viewCamera());
  const targets = [];
  if (modelGroup) targets.push(modelGroup);
  if (opts.pins !== false && pinRoot) targets.push(pinRoot);
  if (opts.notes !== false && noteRoot) targets.push(noteRoot);
  if (opts.pins !== false && cameraRoot) targets.push(cameraRoot);
  if (opts.pins !== false && positionRoot) targets.push(positionRoot);
  if (opts.scans !== false && scanRoot) targets.push(scanRoot);
  if (opts.ground && groundGroup) targets.push(groundGroup);
  const hits = raycaster.intersectObjects(targets, true);
  for (const h of hits) {
    if (!isVisibleChain(h.object)) continue;
    const ud = h.object.userData || {};
    // A scan's invisible pick box and selection-box helper are proxies, never surfaces: the
    // points / mesh underneath are what a click, a measurement or a pin should land on.
    if (ud.pickBox || ud.helper) continue;
    if (clippedAway(h)) continue;
    let o = h.object;
    while (o && (!o.userData || !o.userData.kind)) o = o.parent;
    if (!o) continue;
    if (o.userData.kind === 'grid') continue;
    if (opts.surfaceOnly && ['pin', 'note', 'camera', 'position'].includes(o.userData.kind)) continue;
    const n = h.face ? h.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(h.object.matrixWorld)) : new THREE.Vector3(0, 1, 0);
    if (opts.trace && o.userData.kind === 'scan' && serviceTrace?.ignore(o.userData.id)) continue;
    const part = o.userData.kind === 'scan' ? partKeyForObject(o, h.object) : null;
    return { kind: o.userData.kind, id: o.userData.id, point: h.point, normal: n, object: o, wallId: o.userData.wallId, faceId: o.userData.faceId, cap: !!o.userData.cap, part, mesh: h.object, materialIndex: h.face?.materialIndex || 0, face: h.faceIndex };
  }
  return null;
}

// Named selections are separate from project assignment. A group may contain
// several boards of one section, nested scan nodes and plan elements together.
let grouping = null;
let groupBoardCount = 0;

function importedPart(hit, chain) {
  const scan = pieceRecord(prop, 'scan', hit.id);
  return chain.findLast(o => o.kind === 'component' ||
    scan?.partProducts?.[o.key] || scan?.objectEvidence?.[o.key]?.product) || chain.at(-1);
}
function selectionMember(sel, name) {
  if (!sel) return null;
  const r = pieceRecord(prop, sel.kind === 'ceiling' ? 'room' : sel.kind, sel.id);
  if (!r && sel.kind !== 'face') return null;
  let label = name || r?.name;
  if (sel.baseSide) label = 'Baseboard · ' + (label || 'Wall');
  if (sel.kind === 'trim') {
    const part = sel.board && boardPart(designNow().layout(r), sel.board);
    label = part ? boardName(r, part) + ' · ' + trimLabel(r) : trimLabel(r);
  }
  if (sel.kind === 'fixture') label = fixtureLabel(r);
  if (sel.kind === 'opening') label ||= r.mark || r.type;
  if (sel.kind === 'room' || sel.kind === 'ceiling') {
    const ceiling = sel.kind === 'ceiling' || sel.tagKey === planKey('ceiling', sel.id);
    label = (ceiling ? 'Ceiling' : 'Floor') + (label ? ' · ' + label : '');
  }
  return groupMember(sel, label || sel.kind[0].toUpperCase() + sel.kind.slice(1), r);
}
function memberAt(e) {
  retryPickIndex();
  const hit = pick(e, { trace: true });
  if (!hit) return null;
  const { kind, id } = hit;
  if (kind === 'scan') {
    const o = importedPart(hit, objectChain(modelObjectTree(hit.object), hit.mesh));
    return selectionMember({ kind, id, objectKey: o?.key }, o?.name);
  }
  if (kind === 'wall' && hit.faceId && !fieldLayout() && !hit.mesh.userData.baseSide)
    return selectionMember({ kind: 'face', id: hit.faceId }, faceById(hit.faceId)?.label);
  return selectionMember({ kind, id, board: boardOfHit(hit), baseSide: hit.mesh.userData.baseSide });
}
function frameInspection() {
  const meshes = passes.outline.selectedObjects;
  if (!meshes.length) return frameThings(picked);
  const box = new THREE.Box3();
  for (const mesh of meshes) box.expandByObject(mesh);
  frameBox(box);
}
function showComponentGroup(members, original = null, editing = !original) {
  if (clientMode || besideMode || !prop) return;
  if (serviceTrace?.open) serviceTrace.close();
  if (tool !== 'select') setTool('select');
  setSelection(null);
  grouping = { members: uniqueMembers(members), original, editing, unavailable: new Set() };
  drawComponentGroup();
}
function openComponentGroup(id) {
  const group = prop.componentGroups?.find(g => g.id === id);
  if (group) showComponentGroup(group.members, structuredClone(group));
}
function changeComponentGroup(next) {
  const { original } = grouping;
  const result = groupChange(prop.componentGroups || [], original, next);
  if (result.error) return result.error;
  beginGeometryEdit(prop, next ? original ? 'edit component group' : 'group components' : 'ungroup components');
  prop.componentGroups = result.groups;
  touch();
  if (next) openComponentGroup(next.id);
  else dismissInspection();
}
function toggleGroupMember(m) {
  if (!grouping?.editing || grouping.naming || !m) return;
  grouping.members = toggleMember(grouping.members, m);
  drawComponentGroup();
}
function drawComponentGroup() {
  inspection?.remove();
  updateOutlineTargets();
  requestRender(2);
  inspection = groupInspector(wrapEl, grouping, {
    close: dismissInspection, frame: frameInspection, toggle: toggleGroupMember,
    edit() { grouping.editing = true; drawComponentGroup(); },
    back() { grouping.naming = false; drawComponentGroup(); },
    save(name, demolition) {
      return changeComponentGroup({ id: grouping.original?.id || uid('group'), name, demolition, members: grouping.members });
    },
    ungroup: () => changeComponentGroup(null),
  });
}
function clearGroupBoards() {
  while (groupBoardCount) boardMark('group' + --groupBoardCount, null, null);
}
function groupOutlines() {
  const meshes = new Set(), walls = new Map();
  grouping.unavailable.clear();
  const collect = (m, o) => {
    if (!o || !isVisibleChain(o) || o.userData.glass || o.userData.helper && !o.userData.boardKey) return;
    meshes.add(o);
    grouping.unavailable.delete(m);
  };
  let boards = 0;
  for (const m of grouping.members) {
    grouping.unavailable.add(m);
    const id = m.recordId;
    if (m.kind === 'wall') {
      if (!walls.has(id)) walls.set(id, []);
      walls.get(id).push(m);
    } else if (m.kind === 'trim' && m.board) {
      collect(m, boardMark('group' + boards++, id, m.board));
    } else if (m.kind === 'scan' && m.objectKey) {
      const wrapper = scanObjs[id];
      if (!wrapper || scanVersion(pieceRecord(prop, 'scan', id)) !== m.asset) continue;
      const o = modelObjectTree(wrapper).byKey.get(m.objectKey);
      for (const mesh of o?.meshes || []) collect(m, mesh);
    } else {
      const object = m.kind === 'scan' ? scanObjs[id] : objectForKey(planKey(m.kind, id));
      object?.traverse(o => { if (o.isMesh || o.isPoints) collect(m, o); });
    }
  }
  // Room finishes are separate from the wall cap, and openings belong to
  // their own selection even though their meshes are children of the wall.
  if (walls.size) modelGroup?.traverse(o => {
    if (!o.isMesh || o.userData.kind !== 'wall') return;
    for (const m of walls.get(o.userData.id) || []) {
      if (m.baseSide === o.userData.baseSide) collect(m, o);
    }
  });
  while (groupBoardCount > boards) boardMark('group' + --groupBoardCount, null, null);
  groupBoardCount = boards;
  return [...meshes];
}

function canInspect() {
  return fieldLayout() && !clientMode && !besideMode && tool === 'select' && !match && !walkLocked &&
    !markup?.isOn() && !secMove.dragging && !secTurn.dragging;
}
function cancelHold() {
  if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0; }
}
function cancelFieldPress() {
  if (holdTimer) { cancelHold(); pressed = dragLook = null; }
}
function dismissInspection() {
  cancelFieldPress();
  if (inspection) setSelection(null);
}

function hitMaterial(hit, record) {
  const { mesh, materialIndex: i } = hit;
  const drawn = Array.isArray(mesh.material) ? mesh.material[i] : mesh.material;
  if (hit.kind !== 'scan') {
    const fallback = hit.kind === 'ceiling' ? record.ceilingMaterial : hit.kind === 'fixture' ? mesh.userData.finish :
      mesh.userData.baseSide ? 'mat-trim' : record.material;
    const id = drawn?.userData?.materialId || fallback;
    return materialById(id) || null;
  }
  const root = hit.object.userData.inner, source = mesh.userData.sourceMaterials?.[i] || drawn;
  const slot = root?.userData.modelMaterials && slotForMaterial(root, source);
  const bound = slot && materialById(record.materialBindings?.[slot.key]);
  return bound || { name: source?.name, ...(slot && record.materialIdentities?.[slot.key]) };
}

// Only a single board's own axes are useful for guessing stock. Rotating a board
// enlarges its world bounds, and a cabinet or a wall can contain many boards.
function boardSection(object, mesh) {
  if (object.meshes.length !== 1 || !/\b(board|batten|stud|joist|plank|rail|stile|lumber)\b/i.test(object.name.replace(/_/g, ' '))) return;
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const axes = mesh.geometry.boundingBox.getSize(new THREE.Vector3());
  const [t, w, length] = axes.multiply(new THREE.Vector3().setFromMatrixScale(mesh.matrixWorld)).toArray().sort((a, b) => a - b);
  if (length > w) return [t, w];
}

function inspectAt(e) {
  retryPickIndex();
  inspectHit(pick(e, { trace: true }));
}
function inspectHit(hit, chosen) {
  const list = { wall: 'walls', fixture: 'fixtures', trim: 'trims', room: 'rooms', ceiling: 'rooms', opening: 'openings', scan: 'scans' };
  const record = hit && prop[list[hit.kind]]?.find(x => x.id === hit.id);
  if (!record) { dismissInspection(); return; }
  if (serviceTrace?.open) serviceTrace.close();
  const { kind, id } = hit;
  const key = hit.part || planKey(kind, id);
  const item = { key, kind, record, material: hitMaterial(hit, record) };
  const board = boardOfHit(hit);
  const { baseSide, baseDetail, role } = hit.mesh.userData;
  if (kind === 'fixture') item.role = role;
  if (kind === 'scan') {
    const chain = objectChain(modelObjectTree(hit.object), hit.mesh);
    // Start at the closest identified part or component. The picker can also
    // reach its individual meshes and enclosing groups without a second raycast.
    const o = chosen || importedPart(hit, chain);
    if (o) {
      if (chain.length > 1) item.parts = { chain, current: o, select: part => inspectHit(hit, part) };
      pickThing(objectThing(id, o), false);
      item.name = o.name;
      item.box = objectBox(o).getSize(new THREE.Vector3());
      item.section = boardSection(o, hit.mesh);
      const linked = record.partProducts?.[o.key];
      const component = o.kind === 'component' && record.componentProducts?.[componentKeyOf(o.nodes[0])];
      item.identity = { ...(component || {}), ...record.objectEvidence?.[o.key] };
      if (linked) item.identity.product = { productId: linked };
    } else {
      pickThing(thingForHit(hit, false), false);
      item.identity = record;
    }
  } else if (board) {
    selectBoard(id, board);
    item.board = selectedBoard()?.part;
  } else if (kind === 'wall' && baseSide) {
    item.base = baseDetail;
    item.identity = record[baseSide > 0 ? 'baseboardPos' : 'baseboardNeg'] || {};
    setSelection({ kind, id, baseSide });
  } else if (kind === 'wall') setSelection({ kind, id });
  else pickThing(thingForHit(hit, false), false);
  const runs = serviceTrace?.choicesFor(key) || [];
  // Service photos can be at the far end of a run. Keep those in the trace panel.
  const photoIds = (item.identity || record).photoIds;
  const ids = new Set(Array.isArray(photoIds) ? photoIds : []);
  item.photos = prop.photos.filter(ph => ids.has(ph.id) || (kind !== 'scan' && !baseSide && ph.elementIds?.includes(id)));
  const member = selectionMember(selection, item.name);
  item.member = member;
  const groups = (prop.componentGroups || []).filter(g => member && g.members.some(m => memberKey(m) === memberKey(member)));
  inspection = fieldInspector(wrapEl, prop, item, {
    close: dismissInspection, photo: openLightbox, frame: frameInspection,
    add: member && (() => showComponentGroup([member])),
    groups: groups.map(g => ({ label: groupLabel(g), open: () => openComponentGroup(g.id) })),
    trace: runs.length ? () => { dismissInspection(); serviceTrace.hit(key); } : null,
  });
}

function onPointerDown(e) {
  cancelFieldPress();
  if (fieldLayout() && e.isPrimary === false) { pressed = dragLook = null; return; }
  closeContextMenu();
  // A right-click (Ctrl-click on a Mac) that does not drag opens the menu on release; a drag pans.
  rightPress = (e.button === 2 || (e.button === 0 && e.ctrlKey)) && mode !== 'walk' ? { x: e.clientX, y: e.clientY } : null;
  if (e.button !== 0 || rightPress) { pressed = null; return; }
  pressed = { x: e.clientX, y: e.clientY };
  if (canInspect() && (e.pointerType === 'touch' || e.pointerType === 'pen')) {
    const start = pressed;
    holdTimer = setTimeout(() => {
      holdTimer = 0;
      if (pressed !== start || !canInspect()) return;
      pressed = dragLook = walkClick = null;
      const at = { clientX: start.x, clientY: start.y };
      if (grouping?.editing) toggleGroupMember(memberAt(at));
      else inspectAt(at);
    }, 500);
  }
  // FIELD OF VIEW: the press starts a drag that widens or narrows the view (lens.js).
  if (tool === 'fov' && !match && e.isPrimary !== false) {
    fovDrag = { y: e.clientY, vfov: camera.fov, parallel };
    try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) { /* the drag still follows the canvas */ }
    return;
  }
  if (mode === 'walk' && !walkLocked) dragLook = { x: e.clientX, y: e.clientY };
}
function onPointerUp(e) {
  cancelHold();
  const rp = rightPress; rightPress = null;
  if (rp) { if (Math.hypot(e.clientX - rp.x, e.clientY - rp.y) <= 5) openContextMenu(e); return; }
  const p = pressed; pressed = null; dragLook = null;
  if (fovDrag) { fovDrag = null; return; }
  // A press on a section handle moved or turned a plane; it is not a click on the model.
  if (!p || e.button !== 0 || secMove.dragging || secTurn.dragging || performance.now() - secDragAt < 80) return;
  if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) return;      // it was a drag, not a click
  if (grouping?.editing) {
    if (!grouping.naming) toggleGroupMember(memberAt(e));
    return;
  }
  dismissInspection();
  // While marking up, a tap or click on the view is the markup's (or nobody's), never a selection.
  if (markup && markup.takesClicks()) return;
  if (mode === 'walk') {
    if (serviceTrace?.open && !clientMode && !walkLocked) {
      const hit = pick(e, { trace: true });
      if (hit && serviceTrace.hit(hit.part || planKey(hit.kind, hit.id))) return;
    }
    walkClicked(e);
    return;
  }
  // A client looks; a click selects nothing.
  if (clientMode) return;
  if (tool === 'measure') return addMeasurePoint(e);
  if (tool === 'paint') return paintTool.click(e);
  if (tool === 'pin') return placePin(e);
  if (tool === 'note') return placeNote(e);
  if (match && match.points && match.points.mode === 'model') return addMatchModelPoint(e);
  retryPickIndex();
  // On a phone a mapped fixture can be traced directly. Keep the normal desktop
  // selection behaviour until Trace services is open. A wall still blocks picking
  // a pin or note behind it. Only explicit illustration layers are skipped.
  const tracing = serviceTrace && !match && (fieldLayout() || serviceTrace.open);
  const hit = pick(e, { trace: tracing });
  if (!hit || hit.kind === 'ground') { setSelection(null); return; }
  if (tracing && hit.kind !== 'pin' && hit.kind !== 'note') {
    const key = hit.part || (hit.kind === 'fixture' ? planKey('fixture', hit.id) : null);
    if (serviceTrace.hit(key)) return;
  }
  if (fieldLayout() && hit.kind === 'note') { setSelection(null); openNoteEditor({ note: noteById(hit.id), at: { x: e.clientX, y: e.clientY } }); return; }
  if (fieldLayout() && hit.kind !== 'pin') {
    // Keep mapped taps for tracing. An ordinary tap selects the same part as a hold.
    if (canInspect() && !serviceTrace?.open) inspectHit(hit);
    else setSelection(null);
    return;
  }
  if (hit.kind === 'pin') { setSelection({ kind: 'pin', id: hit.id }); const ph = photoById(prop, hit.id); if (ph && ph.kind === 'document') flyToSheet(hit.id); else openLightbox(hit.id); return; }
  if (hit.kind === 'camera') { startMatch(hit.id); return; }
  if (hit.kind === 'position') { setSelection({ kind: 'position', id: hit.id }); return; }
  if (hit.kind === 'note') { setSelection({ kind: 'note', id: hit.id }); return; }
  // One click picks one whole object (model-objects.js); a second click straight after goes
  // one object further in; Shift-click adds an object to the selection or takes it out.
  const now = performance.now();
  const again = !!lastClick && now - lastClick.t < 450 && Math.hypot(e.clientX - lastClick.x, e.clientY - lastClick.y) < 6;
  lastClick = { t: now, x: e.clientX, y: e.clientY };
  // A wall's top, ends and reveals belong to no room face: a click there selects nothing.
  if (hit.cap) { if (!e.shiftKey) setSelection(null); return; }
  if (hit.kind === 'wall') wallFaceClicked = wallSideOfHit(hit);
  const thing = thingForHit(hit, again && !e.shiftKey);
  // A piece grouped in a subproject (project-pieces.js) brings the rest of its group with it;
  // a double-click goes one level in (drillPiece); Alt-click picks the one piece.
  if (thing.sel?.kind === 'trim' && lastClickedPiece?.id !== thing.sel.id) openMouldingChoices(trimById(thing.sel.id)?.style);
  lastClickedPiece = thing.sel && PIECE_KINDS[thing.sel.kind] && thing.sel.kind !== 'scan' ? { kind: thing.sel.kind, id: thing.sel.id, board: boardOfHit(hit) } : null;
  if (lastClickedPiece && !e.shiftKey && drillPiece(hit, again, e.altKey)) return;
  pickThing(thing, e.shiftKey);
}
let lastClickedPiece = null;    // { kind, id } of the last piece clicked, for SELECT ONLY THE PIECE I CLICKED
// The way in, as SketchUp's Select tool has it: a click picks the outermost thing in what is
// open, and a double-click goes one level in. The levels here are a group (a room of a project,
// project-pieces.js), one piece of it, and for trim one board of the piece (trims.js keys). A
// click inside what is open stays at its level: on another board of the same section it picks
// that board, on another piece of the same group that piece. A click anywhere else starts again
// from the outside. Alt-click picks the piece itself. False: the click picks the piece as usual.
function drillPiece(hit, again, alt) {
  const { kind, id } = lastClickedPiece;
  const group = clickGroupIds(prop, ws.data.projects, kind, id);
  const board = kind === 'trim' ? boardOfHit(hit) : null;
  const levels = [...(group.length > 1 ? ['group'] : []), 'piece', ...(board ? ['board'] : [])];
  let level = 'piece';
  if (!alt) {
    const now = openLevel(kind, id, group);
    let i = levels.indexOf(now === 'board' && !board ? 'piece' : now);
    if (again) i = i < 0 ? 0 : Math.min(levels.length - 1, i + 1);
    else if (i < 0) i = 0;
    level = levels[i];
  }
  if (level === 'group') { selectPieces(kind, group); return true; }
  if (level === 'board') { selectBoard(id, board); return true; }
  return false;
}
// The level open now for a click on piece `id`: 'group' when its group is selected, 'piece' when
// it or another piece of its group is, 'board' when a board of it is; null when none of them is.
function openLevel(kind, id, group) {
  if (!selection || selection.kind !== kind) return null;
  const ids = picked.length ? picked.map(t => t.sel && t.sel.kind === kind ? t.sel.id : null) : [selection.id];
  if (ids.some(x => x == null)) return null;
  const inGroup = x => x === id || (group.length > 1 && group.includes(x));
  if (selection.board && ids.length === 1) return ids[0] === id ? 'board' : inGroup(ids[0]) ? 'piece' : null;
  if (group.length > 1 && ids.length === group.length && group.every(g => ids.includes(g))) return 'group';
  if (ids.length === 1 && inGroup(ids[0])) return 'piece';
  return null;
}
// The board of a trim section a hit landed on: the key of its part (trims.js), from the triangle hit.
function boardOfHit(hit) {
  if (!hit || hit.kind !== 'trim' || !hit.mesh || hit.face == null) return null;
  const r = (hit.mesh.userData.ranges || []).find(r => hit.face >= r.start && hit.face < r.start + r.count);
  return r ? r.key : null;
}
function selectBoard(id, key) {
  const k = planKey('trim', id), sel = { kind: 'trim', id, board: key };
  setSelection(sel, [k], [{ key: k + '#' + key, keys: [k], scanId: null, name: '', sel }]);
}
// The selected board (selection.board) and the one under the pointer while a board is open are
// drawn by meshes of their own triangles, copied from the section's mesh, so the outline goes
// round that one board. The selected one is tinted too.
const boardMarks = { sel: null, hover: null };
let boardMarkMats = null;
function boardMark(slot, id, key) {
  const m = boardMarks[slot];
  const group = id && key ? findGroupFor('trim', id) : null;
  if (m && group && m.parent === group && m.userData.boardKey === key) return m;
  if (m) { if (m.parent) m.parent.remove(m); m.geometry.dispose(); boardMarks[slot] = null; }
  if (!group) return null;
  const P = [];
  for (const o of group.children) {
    if (!o.isMesh || !o.userData.ranges) continue;
    const pos = o.geometry.attributes.position.array;
    for (const r of o.userData.ranges) if (r.key === key) for (let i = r.start * 9; i < (r.start + r.count) * 9; i++) P.push(pos[i]);
  }
  if (!P.length) return null;
  if (!boardMarkMats) boardMarkMats = {
    sel: new THREE.MeshBasicMaterial({ color: SELECT_EDGE, transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    hover: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  const mesh = new THREE.Mesh(g, boardMarkMats[slot]);
  mesh.userData = { helper: true, boardKey: key };
  mesh.raycast = () => {};
  mesh.renderOrder = 2;
  group.add(mesh);
  return boardMarks[slot] = mesh;
}
// Select these pieces of one kind together (a group, a wall's trim).
function selectPieces(kind, ids) {
  if (kind === 'trim') return selectTrims(ids);
  const things = ids.map(id => ({ key: planKey(kind, id), keys: [planKey(kind, id)], scanId: null, name: '', sel: { kind, id } }));
  if (!things.length) { setSelection(null); return; }
  setSelection(things[things.length - 1].sel, things.map(t => t.key), things);
}
// What a click on the model picked, as a thing (see `picked`).
function thingForHit(hit, deeper) {
  // A wall's surface picks the room face it belongs to (room-faces.js), never the whole wall.
  if (hit.faceId) return faceThing(hit.faceId);
  if (hit.kind === 'scan') {
    const tree = modelObjectTree(hit.object);
    const scan = prop.scans.find(s => s.id === hit.id);
    if (tree.whole || !hit.mesh) return { key: 'model:' + hit.id, keys: hit.part ? [hit.part] : [], scanId: hit.id, name: scan ? scan.name : '', whole: true, sel: { kind: 'scan', id: hit.id, tagKey: hit.part || undefined } };
    const last = picked.length && picked[picked.length - 1].scanId === hit.id ? picked[picked.length - 1].key : null;
    const o = deeper ? objectBelow(tree, hit.mesh, last) : objectForClick(tree, hit.mesh, last);
    if (o) return objectThing(hit.id, o);
    return { key: 'model:' + hit.id, keys: [], scanId: hit.id, name: scan ? scan.name : '', whole: true, sel: { kind: 'scan', id: hit.id } };
  }
  const key = planKeyOf(hit.mesh);
  const sel = hit.kind === 'ceiling' ? { kind: 'room', id: hit.id } : { kind: hit.kind, id: hit.id };
  if (key) sel.tagKey = key;
  return { key: key || hit.kind + ':' + hit.id, keys: key ? [key] : [], scanId: null, name: '', sel };
}
function pickThing(thing, add) {
  let next = [thing];
  if (add && picked.length) {
    next = picked.some(t => t.key === thing.key) ? picked.filter(t => t.key !== thing.key) : picked.concat(thing);
    if (!next.length) { setSelection(null); return; }
  }
  const last = next.includes(thing) ? thing : next[next.length - 1];
  setSelection(last.sel, [...new Set(next.flatMap(t => t.keys))], next);
}
// Select these objects of one model together (every instance of a component, say).
function pickObjects(scanId, objects) {
  const things = objects.map(o => objectThing(scanId, o));
  if (!things.length) return;
  setSelection(things[0].sel, [...new Set(things.flatMap(t => t.keys))], things);
}
// The selected object of an imported model, when exactly that is selected.
function selectedModelObject() {
  if (!selection || selection.kind !== 'scan' || !selection.objectKey || picked.length !== 1) return null;
  const w = scanObjs[selection.id];
  return (w && modelObjectTree(w).byKey.get(selection.objectKey)) || null;
}
let hoverPending = false;
function onPointerMove(e) {
  if (holdTimer && pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 7) {
    cancelHold();
    pressed = null;
  }
  if (fovDrag) {
    const h = wrapEl ? wrapEl.clientHeight : 0, dy = e.clientY - fovDrag.y;
    // From PARALLEL, a drag down brings the sides back at the angle the camera has.
    if (fovDrag.parallel) {
      if (dy <= 0) return;
      setParallel(false); setViewFov(dragFov(fovDrag.vfov, dy, h), null);
      return;
    }
    // Past the narrowest angle by PARALLEL_SNAP pixels: PARALLEL; back down: the narrowest angle.
    const tan = x => Math.tan(x * Math.PI / 360);
    const narrowest = h / 2 * Math.log(tan(VFOV_MIN) / tan(fovDrag.vfov));
    if (h > 0 && dy < narrowest - PARALLEL_SNAP) { setViewFov(VFOV_MIN, null); setParallel(true); return; }
    if (parallel) setParallel(false);
    setViewFov(dragFov(fovDrag.vfov, dy, h), null);
    return;
  }
  if (mode === 'walk' && dragLook) {
    const dx = e.clientX - dragLook.x, dy = e.clientY - dragLook.y;
    dragLook = { x: e.clientX, y: e.clientY };
    walkEuler.setFromQuaternion(camera.quaternion);
    walkEuler.y -= dx * 0.0035; walkEuler.x -= dy * 0.0035;
    walkEuler.x = THREE.MathUtils.clamp(walkEuler.x, -1.4, 1.4);
    camera.quaternion.setFromEuler(walkEuler);
    requestRender(2);
    return;
  }
  if (pressed || hoverPending || mode === 'walk' || clientMode) return;
  hoverPending = true;
  requestAnimationFrame(() => {
    hoverPending = false;
    if (!scene) return;
    if (tool === 'paint') { renderer.domElement.style.cursor = paintTool.move(e) ? 'crosshair' : 'default'; return; }
    const hit = pick(e, { scans: false, ground: false });
    // Inside an open section (a board of it selected), the board under the pointer.
    const inBoard = hit && selection && selection.board && hit.kind === 'trim' && hit.id === selection.id ? boardOfHit(hit) : null;
    const next = inBoard ? (inBoard === selection.board ? null : boardMark('hover', hit.id, inBoard))
      : hit && hit.faceId ? findGroupFor('face', hit.faceId) : hit && !hit.cap && ['wall', 'room', 'opening', 'ceiling', 'trim'].includes(hit.kind) ? hit.object : null;
    // Editing one board: the board itself shows it can be dragged; the section's own grips are off.
    if (trimEdit && selection && selection.board) {
      const b = hit && hit.kind === 'trim' && hit.id === selection.id && boardOfHit(hit) === selection.board ? selectedBoard() : null;
      if (b) {
        const at = trimFacePoint(e, b.t), box = boardBox(b.part), v = b.part.kind === 'board' && b.part.dir === 'v';
        const len = v ? box.y1 - box.y0 : box.x1 - box.x0, grip = Math.min(.025, len / 5);
        const end = at && b.part.kind !== 'frame' && (v ? at.y - box.y0 < grip || box.y1 - at.y < grip : at.x - box.x0 < grip || box.x1 - at.x < grip);
        renderer.domElement.style.cursor = end ? (v ? 'ns-resize' : 'ew-resize') : 'move';
        if (hoverTarget) { hoverTarget = null; updateOutlineTargets(); requestRender(2); }
        return;
      }
    }
    const under = trimEdit && hit && !(selection && selection.board) ? trimUnder(e, hit) : null;
    if (trimEdit && under && under.id !== dimFocus) { dimFocus = under.id; refreshTrimDims(); requestRender(2); }
    if (under) {
      // What a press here would drag: the cursor, a line saying so, and an outline round every section it would change.
      const g = trimGrab(e, under);
      const sideways = g && (g.mode === 'aim' || g.mode === 'divider' || (g.mode === 'gap' && g.axis === 'x') || (g.mode === 'margin' && g.side === 'sides'));
      renderer.domElement.style.cursor = sideways ? 'ew-resize' : 'ns-resize';
      if (g) {
        const reach = trimGrabReach(g, designNow()).map(t => t.id);
        setHint('EDIT TRIM: ' + trimGrabWords(g, reach.length));
        if (reach.join() !== trimReach.join()) { trimReach = reach; updateOutlineTargets(); requestRender(2); }
      }
      return;
    }
    if (trimEdit && trimReach.length) { trimReach = []; setHint(TRIM_EDIT_HINT); updateOutlineTargets(); requestRender(2); }
    if (tool === 'fov') renderer.domElement.style.cursor = 'ns-resize';
    else if (tool === 'measure' || tool === 'pin' || tool === 'note') renderer.domElement.style.cursor = hit ? 'crosshair' : 'default';
    else renderer.domElement.style.cursor = (hit && hit.kind !== 'ground') ? 'pointer' : 'default';
    if (next !== hoverTarget) { hoverTarget = next; updateOutlineTargets(); requestRender(2); }
  });
}

// ---------- selection ----------
function findGroupFor(kind, id) {
  let found = null;
  modelGroup && modelGroup.traverse(o => {
    if (!found && o.userData && o.userData.kind === kind && o.userData.id === id && o.type === 'Group') found = o;
  });
  return found;
}
// The scene object a tag key names: a plan element's group, or one mesh of a model.
function objectForKey(key) {
  const m = /^node:([^#]+)#/.exec(key);
  if (m) { const w = scanObjs[m[1]]; const part = w && partOfModel(w, key); return part ? part.object : null; }
  const k = /^(wall|room|ceiling|opening|fixture|trim|face):(.+)$/.exec(key);
  if (!k || !modelGroup) return null;
  if (k[1] !== 'ceiling') return findGroupFor(k[1], k[2]);
  let found = null;
  modelGroup.traverse(o => { if (!found && o.userData && o.userData.kind === 'ceiling' && o.userData.id === k[2]) found = o; });
  return found;
}
// A loaded model's parts by tag key, listed once per model. partByKey lists every part of the
// model again for each key it is asked for: with many parts selected, every hover did that
// once per selected part.
const partLookups = new WeakMap();   // model wrapper -> Map(key -> part)
function partOfModel(wrapper, key) {
  let byKey = partLookups.get(wrapper);
  if (!byKey) {
    byKey = new Map();
    for (const part of modelParts(wrapper)) byKey.set(partKey(wrapper.userData.id, part), part);
    partLookups.set(wrapper, byKey);
  }
  return byKey.get(key) || null;
}
function selectedObject() {
  if (!selection) return null;
  if (selection.kind === 'scan') return scanObjs[selection.id] || null;
  if (selection.kind === 'pin') return pinObjs[selection.id] ? pinObjs[selection.id].sprite : null;
  if (selection.kind === 'note') return noteObjs[selection.id] ? noteObjs[selection.id].sprite : null;
  return findGroupFor(selection.kind, selection.id);
}
function updateOutlineTargets() {
  const sel = selectedObject();
  const selMeshes = [];
  const board = boardMark('sel', selection && selection.kind === 'trim' ? selection.id : null, selection && selection.board);
  if (board) selMeshes.push(board);
  else if (fieldLayout() && selection?.kind === 'wall') {
    modelGroup.traverse(o => {
      if (o.isMesh && o.userData.kind === 'wall' && o.userData.id === selection.id &&
          (!selection.baseSide || o.userData.baseSide === selection.baseSide)) selMeshes.push(o);
    });
  } else if (sel && selection.kind !== 'scan' && !(fieldLayout() && selection.tagKey?.startsWith('ceiling:'))) sel.traverse(o => { if (o.isMesh && !(o.userData && o.userData.glass) && !(o.userData && o.userData.boardKey)) selMeshes.push(o); });
  for (const key of tagPicks) {
    const o = objectForKey(key);
    if (o && o !== sel) o.traverse(m => { if (m.isMesh && !(m.userData && m.userData.glass)) selMeshes.push(m); });
  }
  passes.outline.selectedObjects = grouping ? groupOutlines() : selMeshes;
  const hov = hoverTarget && hoverTarget !== sel ? hoverTarget : null;
  const hovMeshes = tool === 'paint' ? paintHover.slice() : [];
  if (hov && tool !== 'paint') hov.traverse(o => { if (o.isMesh && !(o.userData && o.userData.glass)) hovMeshes.push(o); });
  // While trim is edited by dragging, every section the drag under the pointer reaches is outlined.
  if (trimEdit && trimReach.length && modelGroup) {
    const reach = new Set(trimReach);
    modelGroup.traverse(o => { if (o.isMesh && o.userData && o.userData.kind === 'trim' && reach.has(o.userData.id)) hovMeshes.push(o); });
  }
  passes.hover.selectedObjects = hovMeshes;
  passes.hover.enabled = hovMeshes.length > 0;
  refreshTrimDims();
  for (const id of Object.keys(scanObjs)) {
    const box = scanObjs[id].userData.box;
    // The box around a whole model shows when the whole model is selected, not one object of it.
    if (box) box.visible = !!(selection && selection.kind === 'scan' && selection.id === id && picked.every(t => t.whole));
  }
}
function setSelection(sel, picks, things) {
  inspection?.remove(); inspection = null; grouping = null; clearGroupBoards();
  selectionVersion++;
  trimDesignMemo = null;
  const was = selection;
  selection = sel;
  tagPicks = picks || (sel && sel.tagKey ? [sel.tagKey] : sel && ['wall', 'opening', 'fixture', 'room', 'trim'].includes(sel.kind) ? [planKey(sel.kind, sel.id)] : []);
  picked = things || (sel && sel.kind !== 'scan' && tagPicks.length ? [{ key: tagPicks[0], keys: tagPicks.slice(), scanId: null, name: '', sel }] : []);
  if (trimEdit && !trimIds().length) { trimEdit = false; trimReach = []; setHint(''); }
  const shownObject = selectedModelObject();
  if (shownObject) revealInList(shownObject);
  listReveal = true;
  // A selected note card is drawn with an accent border.
  for (const s of [was, sel]) if (s && s.kind === 'note') redrawNoteCard(s.id);
  // A selected numbered position is drawn in the accent colour.
  for (const s of [was, sel]) if (s && s.kind === 'position') { const pos = (prop.photoPositions || []).find(x => x.id === s.id); if (pos) buildPositionMarker(pos); }
  updateOutlineTargets();
  renderInspector();
  refreshPane();
  requestRender(2);
}

// ---------- paint ----------
// PAINT (B): paint-tool.js decides what a click paints and draws the panel; this is what it
// works with. A click through furniture or a scan paints the surface behind it, and the outline
// under the pointer shows which.
const paintTool = createPaintTool({
  prop: () => prop,
  root: () => modelGroup,
  levels: () => (modelGroup && modelGroup.userData.levels) || [],
  pick: e => pick(e, { pins: false, notes: false, scans: false }),
  picked: () => picked,
  panel: () => inspEl,
  rebuild: () => rebuildModel(),
  repaintPanel: () => renderInspector(),
  toast: (msg, kind) => toast(msg, kind),
  setHover(meshes) {
    if (meshes.length === paintHover.length && meshes.every((m, i) => m === paintHover[i])) return;
    paintHover = meshes; updateOutlineTargets(); requestRender(2);
  },
});
// For the browser checks: the finish each drawn piece of each wall face wears.
export function regionFinishes() {
  const out = [];
  if (modelGroup) modelGroup.traverse(o => { if (o.isMesh && o.userData.faceId) out.push({ faceId: o.userData.faceId, region: o.userData.region || null, material: (o.material.userData && o.material.userData.materialId) || '' }); });
  return out;
}
// What a PAINT click at this point of the window would paint, without painting it.
export function paintUnder(clientX, clientY, keys) {
  if (!scene || !prop) return null;
  const hit = pick({ clientX, clientY }, { pins: false, notes: false, scans: false });
  const d = paintTool.describeHit(hit, keys || {});
  return d ? { hit: hit.kind, ...d } : { hit: hit ? hit.kind : null, cap: !!(hit && hit.cap) };
}
export function paintState() { return { tool, material: paintTool.state.material, scope: paintTool.state.scope, under: paintTool.state.under, hover: paintHover.length }; }

// ---------- wall trim ----------
// Trim sections (trims.js) are picked like any plan element; Shift-click adds more. A change
// to selected trim reaches as far as CHANGES REACH says (trim-design.js): the sections
// selected, their group, the whole room or the whole project. EDIT BY DRAGGING (E) turns a
// press on a selected section into a drag in the plane of its wall: a rail or the inside of a
// box moves that height line; a field's top or bottom edge moves that line; a box's side
// resizes every box (each wall refits its count); the space between two boxes is the gap, and
// the space round them the margins. One geometry edit per drag, so UNDO takes it back.
let trimEdit = false;
let trimScope = 'room';        // how far a change reaches: 'selected' | 'group' | 'room' | 'project'
let trimReach = [];            // ids of the sections the drag under the pointer would change, outlined
// Every number a drag or the panel's layout fields can change on a record.
const TRIM_KEYS = ['y', 'h', 'cols', 'colsAt', 'widths', 'heights', 'rows', 'gap', 'inset', 'insetTop', 'insetBottom', 'spacing', 'target', 'minBox'];
// The design rules over this property as it is now (trim-design.js); one per gesture or render.
let trimDesignMemo = null;     // kept until the model is rebuilt or the selection changes
function designNow() {
  if (trimDesignMemo && trimDesignMemo.prop === prop && trimDesignMemo.projects === ws.data.projects) return trimDesignMemo.design;
  const design = buildTrimDesign();
  trimDesignMemo = { prop, projects: ws.data.projects, design };
  return design;
}
function buildTrimDesign() {
  const memo = new Map();
  const once = (k, f) => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k); };
  return trimDesign({ prop, projects: ws.data.projects || [], levelOf: w => levelOfWall(prop, w).id,
    wallsOn: l => once('w' + l, () => wallsOn(prop, l)), roomsOn: l => once('r' + l, () => roomsOn(prop, l)),
    openingsOn: l => once('o' + l, () => openingsOn(prop, l)), heightOf: w => wallHeightOf(prop, w) });
}
function setTrimScope(id) {
  if (!SCOPE_LABELS[id]) return;
  trimScope = id; trimReach = [];
  updateOutlineTargets(); requestRender(2);
  renderInspector();
}
let trimDrag = null;           // { mode, start: {x, y}, base: Map(id -> record copy), ... } while dragging
let wallFaceClicked = 1;       // the face of the last wall clicked, for ADD TRIM TO THIS FACE
function trimIds() {
  const ids = [];
  for (const t of picked) if (t.sel && t.sel.kind === 'trim') ids.push(t.sel.id); else return [];
  if (!ids.length && selection && selection.kind === 'trim') ids.push(selection.id);
  return ids;
}
function trimById(id) { return (prop.trims || []).find(t => t.id === id) || null; }
function trimWall(t) { return prop.walls.find(w => w.id === t.wallId) || null; }
function trimWallHeight(t) { const w = trimWall(t); return w ? wallHeightOf(prop, w) : 2.44; }
function selectTrims(ids) {
  const things = ids.map(id => ({ key: planKey('trim', id), keys: [planKey('trim', id)], scanId: null, name: '', sel: { kind: 'trim', id } }));
  if (!things.length) { setSelection(null); return; }
  setSelection(things[things.length - 1].sel, things.map(t => t.key), things);
}
function wallSideOfHit(hit) {
  const w = prop.walls.find(x => x.id === hit.id);
  if (!w || !hit.point) return 1;
  const L = Math.hypot(w.bx - w.ax, w.by - w.ay) || 1;
  const nx = -(w.by - w.ay) / L, ny = (w.bx - w.ax) / L;
  return (hit.point.x - w.ax) * nx + (hit.point.z - w.ay) * ny >= 0 ? 1 : -1;
}
function wallTrimFaces(w) {
  const names = wallFaceLabels(w, roomsOn(prop, levelOfWall(prop, w).id));
  return [{ label: names.pos, side: 1 }, { label: names.neg, side: -1 }];
}
function roomTrimFaces(r) {
  const lvl = levelOfRoom(prop, r).id, rooms = roomsOn(prop, lvl);
  return roomFaces(wallsOn(prop, lvl), r, w => wallSides(w, rooms));
}
function roomTrimIds(r) {
  const faces = roomTrimFaces(r);
  return (prop.trims || []).filter(t => faces.some(f => f.wall.id === t.wallId && f.side === t.side)).map(t => t.id);
}
function trimCountHtml(w) {
  const n = (prop.trims || []).filter(t => t.wallId === w.id).length;
  return n ? `<button class="btn" data-wall-trims>SELECT THIS WALL'S TRIM (${n})</button>` : '';
}
function roomTrimCountHtml(r) {
  const n = roomTrimIds(r).length;
  return n ? `<button class="btn" data-room-trims>SELECT THIS ROOM'S TRIM (${n})</button>` : '';
}
// New sections of one catalog entry on these faces, then selected so the catalog can swap them.
function addTrims(productId, faces, frameLayout) {
  const p = catalogItem(productId);
  if (!p || !faces.length) { if (!faces.length) toast('No wall faces look into this room.', 'warn'); return; }
  beginGeometryEdit(prop, 'add wall trim');
  const tag = ensureCanonTag(prop, 'trim');
  prop.tagDefaults = prop.tagDefaults || {};
  if (!prop.tagDefaults.trim || prop.tagDefaults.trim === UNTAGGED) prop.tagDefaults.trim = tag.id;
  if (!tagShown(prop, tag.id)) setTagShown(prop, tag.id, true);
  prop.trims = prop.trims || [];
  const ids = [];
  for (const { wall, side } of faces) {
    const t = trimTemplate(p.style, p.id, wall, side, { wallHeight: wallHeightOf(prop, wall) });
    setFrameLayout(t, frameLayout);
    t.id = uid('trim');
    // A field starts above the baseboard already on that face.
    if (trimStyle(t).fullHeight) fitFullHeightPanel(t);
    else if (isField(t)) {
      const base = prop.trims.filter(x => x.wallId === wall.id && x.side === side && trimStyle(x) && trimStyle(x).group === 'Base')
        .reduce((m, x) => Math.max(m, trimExtent(x, wallHeightOf(prop, wall)).y1), 0);
      if (base > t.y) { t.h = Math.max(.1, t.h - (base - t.y)); t.y = base; }
    }
    prop.trims.push(t); ids.push(t.id);
  }
  touch(); rebuildModel(); refreshPane();
  selectTrims(ids);
  toast('Added ' + p.short + ' to ' + ids.length + (ids.length === 1 ? ' wall face.' : ' wall faces.'), 'ok');
}
function fitFullHeightPanel(t) {
  const H = trimWallHeight(t);
  let bottom = 0, top = H;
  for (const x of prop.trims) {
    if (x.wallId !== t.wallId || x.side !== t.side || x.f0 > t.f0 + .001 || x.f1 < t.f1 - .001) continue;
    const style = trimStyle(x);
    if (style?.group === 'Base') bottom = Math.max(bottom, trimExtent(x, H).y1);
    if (style?.kind === 'crown') top = Math.min(top, trimExtent(x, H).y0);
  }
  t.y = bottom;
  t.h = Math.max(.08, top - bottom);
}
function deleteTrims(ids) {
  const finals = ids.map(trimById).filter(t => t && t.final);
  if (finals.length) {
    ids = ids.filter(id => !finals.some(t => t.id === id));
    if (!ids.length) return finalRefused(finals);
    toast(finalWords(finals.length) + ' kept: marked final.', 'warn');
  }
  if (!ids.length) return;
  beginGeometryEdit(prop, ids.length === 1 ? 'delete trim' : 'delete trim sections');
  const gone = new Set(ids);
  prop.trims = (prop.trims || []).filter(t => !gone.has(t.id));
  trimEdit = false;
  setSelection(null); touch(); rebuildModel();
}
// Change every selected section with fn(t), as one undoable edit. `reach`: the change goes to
// every section of the same kind that CHANGES REACH covers ('style' narrows that to one kind);
// reach 'all' takes every section it covers, of any kind, and `style` may then be a test.
// A section marked final is never changed: a change that reaches only final sections is refused
// with a note saying how to unmark them, and one that reaches others too leaves them as they are.
function editTrims(fn, label, reach, style) {
  const ids = trimIds();
  // A change that starts from a selection that is all final goes nowhere, not even to the rest of its reach.
  const sel = ids.map(trimById).filter(Boolean);
  if (!Array.isArray(reach) && sel.length && sel.every(t => t.final)) { finalsSkipped = sel.length; return finalRefused(sel); }
  let list = Array.isArray(reach) ? reach : reach === 'all' ? designNow().pool(ids, trimScope) : reach ? designNow().members(ids, trimScope) : ids.map(trimById).filter(Boolean);
  if (typeof style === 'function') list = list.filter(style);
  else if (style) list = list.filter(t => t.style === style);
  // The final sections this change would have reached: those listed, or those the reach leaves out.
  const finals = list.filter(t => t.final);
  if (!Array.isArray(reach) && reach) {
    let out = designNow().finalsIn(ids, trimScope);
    if (reach !== 'all') { const styles = new Set(ids.map(trimById).filter(Boolean).map(t => t.style)); out = out.filter(t => styles.has(t.style)); }
    if (typeof style === 'function') out = out.filter(style); else if (style) out = out.filter(t => t.style === style);
    for (const t of out) if (!finals.includes(t)) finals.push(t);
  }
  list = list.filter(t => !t.final);
  finalsSkipped = finals.length;
  if (!list.length) { if (finals.length) finalRefused(finals); return 0; }
  beginGeometryEdit(prop, label || 'edit trim');
  for (const t of list) fn(t);
  touch(); rebuildModel(); renderInspector();
  if (finals.length) toast(finalWords(finals.length) + ' left as ' + (finals.length === 1 ? 'it is' : 'they are') + ': marked final.', 'warn');
  return list.length;
}
let finalsSkipped = 0;           // how many final sections the last editTrims left alone
const finalsNote = () => finalsSkipped ? ' ' + finalWords(finalsSkipped) + ' marked final left as ' + (finalsSkipped === 1 ? 'it is.' : 'they are.') : '';
// ---------- final ----------
// MARK AS FINAL (right-click) keeps a section from being changed by accident: dragging, the
// panel, the catalog, deleting and every change made at a wider reach pass it by until UNMARK
// FINAL. The outlets and radiators on its wall still shape it.
function finalWords(n) { return n === 1 ? '1 section' : n + ' sections'; }
function finalRefused(list) {
  toast((list.length === 1 ? 'This section is' : 'These ' + list.length + ' sections are') + ' marked final. Right-click and choose UNMARK FINAL to change ' + (list.length === 1 ? 'it' : 'them') + '.', 'warn');
  return 0;
}
// True when `t` may be changed; otherwise says why and returns false.
function trimChangeable(t) {
  if (!t || !t.final) return !!t;
  finalRefused([t]);
  return false;
}
function setTrimFinal(ids, on) {
  const list = ids.map(trimById).filter(t => t && !!t.final !== on);
  if (!list.length) return;
  beginGeometryEdit(prop, on ? 'mark trim final' : 'unmark trim final');
  for (const t of list) { if (on) t.final = true; else delete t.final; }
  if (on && trimEdit) { trimEdit = false; trimReach = []; setHint(''); refreshTrimDims(); }
  touch(); renderInspector(); requestRender(2);
  toast(finalWords(list.length) + (on ? ' marked final. Right-click and choose UNMARK FINAL to change ' + (list.length === 1 ? 'it' : 'them') + '.' : ' no longer final.'), 'ok');
}
// SELECT THE GROUP'S, ROOM'S or PROJECT'S TRIM: the sections marked final are left out, and a
// pop-up says so (OK selects the rest; Cancel keeps the selection as it is).
function selectTrimReach(ids, scope) {
  const design = designNow(), pool = design.pool(ids, scope), finals = design.finalsIn(ids, scope);
  if (finals.length) {
    const what = SCOPE_LABELS[scope].toLowerCase();
    const msg = 'Selecting the ' + what + '\'s trim: ' + finalWords(pool.length) + '.\n\n'
      + finalWords(finals.length) + ' marked final ' + (finals.length === 1 ? 'is' : 'are') + ' left out. Changes made to this selection will not reach '
      + (finals.length === 1 ? 'it' : 'them') + ' until ' + (finals.length === 1 ? 'it is' : 'they are') + ' unmarked (right-click, UNMARK FINAL).';
    if (!confirm(msg)) return;
  }
  if (!pool.length) { toast('Every section of the ' + SCOPE_LABELS[scope].toLowerCase() + '\'s trim is marked final.', 'warn'); return; }
  selectTrims(pool.map(t => t.id));
}
// Move the height line a section is on by `dy`, with everything CHANGES REACH carries along.
function moveTrimLine(t, edge, dy, label) {
  if (!trimChangeable(t)) return;
  const design = designNow();
  const pool = design.pool(trimIds().includes(t.id) ? trimIds() : [t.id], trimScope);
  const plan = design.planLine(pool.map(x => JSON.parse(JSON.stringify(x))), t.id, edge, dy, { scope: trimScope });
  if (!plan.moved) return;
  beginGeometryEdit(prop, label || 'move trim');
  for (const [id, patch] of plan.patches) { const x = trimById(id); if (x) Object.assign(x, patch); }
  touch(); rebuildModel(); renderInspector();
  if (Math.abs(plan.dy - dy) > 5e-4) toast('Moved ' + fmtLen(Math.abs(plan.dy)) + ', not ' + fmtLen(Math.abs(dy)) + ': a section met the floor, the ceiling or its least height.', 'warn');
}
const TRIM_EDIT_HINT = 'EDIT TRIM: drag a rail or the inside of a box to move that height; a box\'s side to resize every box; the space between boxes for the gap; the space round them for the margins. Heights hold on round numbers. Esc or E when done.';
const BOARD_EDIT_HINT = 'EDIT TRIM BOARD: drag the selected board to move it, or one of its ends to make it longer or shorter; Shift moves it any way. Esc or E when done.';
function editHint() { return selection && selection.board ? BOARD_EDIT_HINT : TRIM_EDIT_HINT; }
function toggleTrimEdit() {
  const sel = trimIds().map(trimById).filter(Boolean);
  if (!trimEdit && sel.length && sel.every(t => t.final)) { finalRefused(sel); return; }
  trimEdit = !trimEdit && trimIds().length > 0;
  if (!trimEdit) { trimReach = []; updateOutlineTargets(); requestRender(2); }
  setHint(trimEdit ? editHint() : '');
  refreshTrimDims(); requestRender(2);
  renderInspector();
}
// One more or one fewer box in the stretch of wall under x, on that section alone.
function stepTrimCols(t, x, delta) {
  if (!trimChangeable(t)) return;
  beginGeometryEdit(prop, delta > 0 ? 'add trim panel' : 'remove trim panel');
  const r = designNow().stepCols(t, x, delta);
  if (!r) return;
  touch(); rebuildModel(); renderInspector();
  toast((r.count ? r.count + (r.count === 1 ? ' panel' : ' panels') : 'No panel') + ' in this stretch now (was ' + r.was + ').', 'ok');
}
function renderTrimPanel() {
  const list = trimIds().map(trimById).filter(Boolean);
  if (!list.length) { selection = null; tagPicks = []; picked = []; return renderInspectorBody(); }
  const clicked = list.find(t => t.id === lastClickedPiece?.id);
  const anchor = clicked || list.find(t => t.id === selection?.id) || list[0];
  rememberComparisonPick(prop.id, anchor.id, selection?.board || (clicked && lastClickedPiece.board));
  if (selection && selection.board && list.length === 1 && renderBoardPanel(list[0], selection.board)) return;
  const design = designNow(), ids = list.map(t => t.id);
  const reach = design.members(ids, trimScope), pool = design.pool(ids, trimScope);
  const ctx = {
    trims: list, editing: trimEdit,
    scope: trimScope, scopes: design.scopes(ids), setScope: setTrimScope, reach, pool, poolCount: pool.length,
    values: designValues, summary: design.summary(reach), notes: design.notes(reach, fmtLen),
    // A layout number for every section of this kind the scope reaches.
    design: (key, value, label) => editTrims(t => setDesignParam(t, key, value), label || 'trim layout', true),
    line: (t, edge, dy, label) => moveTrimLine(t, edge, dy, label),
    // A moulding goes to its kind across the reach, and to the rails and caps on its line (trim-design.js).
    swapStyle: (style, productId) => editTrims(t => swapTrimProduct(t, productId, trimWallHeight(t)), 'swap trim', design.mouldingReach(ids, trimScope, style)),
    mouldingReach: style => design.mouldingReach(ids, trimScope, style),
    // A style chosen here goes to every section of its kind the reach covers, whatever style
    // each is now: every field becomes this wainscoting, every crown this crown.
    preset: (kind, id) => {
      if (kind === 'frame') return editTrims(t => setFrameLayout(t, id), 'picture-frame layout', 'all', 'picture-frame');
      if (kind === 'crown') return editTrims(t => swapTrimProduct(t, id, trimWallHeight(t)), 'crown style', 'all', 'crown');
      const target = catalogItem(id)?.style;
      editTrims(t => {
        if (t.style === target) { if (t.product !== id) swapTrimProduct(t, id, trimWallHeight(t)); return; }
        if (swapWainscot(t, id, trimWallHeight(t)) && trimStyle(t).fullHeight) fitFullHeightPanel(t);
      }, 'wainscoting style', 'all', isField);
    },
    stretches: t => { const lay = design.layout(t); return lay.rects.map((r, k) => r.full ? { x: (r.x0 + r.x1) / 2, w: r.x1 - r.x0, n: lay.boxes.filter(b => b.rect === k && b.row === 0).length } : null).filter(Boolean); },
    setStretch: (t, i, n) => editTrims(x => {
      if (x !== t) return;
      const now = ctx.stretches(t).map(s => s.n);
      const at = (t.colsAt || []).slice(0, now.length); while (at.length < now.length) at.push(null);
      at[i] = n; x.colsAt = at.some(v => v != null) ? at : null; x.cols = null; x.widths = null;
    }, 'trim panels'),
    selectReach: scope => selectTrimReach(ids, scope),
    finals: list.filter(t => t.final).length, setFinal: on => setTrimFinal(ids, on),
    finalsOut: design.finalsIn(ids, trimScope).filter(t => !ids.includes(t.id)).length,
    wallHeight: trimWallHeight,
    wallLength: t => { const w = trimWall(t); return w ? Math.hypot(w.bx - w.ax, w.by - w.ay) : 1; },
    layoutOf: t => design.layout(t),
    faceName: t => { const w = trimWall(t); if (!w) return ''; const n = wallFaceLabels(w, roomsOn(prop, levelOfWall(prop, w).id)); return t.side === -1 ? n.neg : n.pos; },
    setY: (t, v) => setTrimY(t, v, trimWallHeight(t)),
    raise: d => editTrims(t => { if (trimStyle(t) && trimStyle(t).kind !== 'crown') setTrimY(t, t.y + d, trimWallHeight(t)); }, d >= 0 ? 'raise trim' : 'lower trim'),
    set: (fn, label, reach) => editTrims(fn, label, reach),
    swap: productId => editTrims(t => swapTrimProduct(t, productId, trimWallHeight(t)), 'swap trim', true),
    toggleEdit: toggleTrimEdit, remove: () => deleteTrims(list.map(t => t.id)),
    boardChanges, restoreBoards: t => editBoards(t, x => restoreAllBoards(x), 'put trim boards back'),
    selectWall: () => setSelection({ kind: 'wall', id: list[0].wallId }), rerender: renderInspector,
  };
  inspEl.innerHTML = trimPanelHtml(ctx);
  bindTrimPanel(inspEl, ctx);
}
// ---------- one board ----------
// A board double-clicked into (selection.board, a trims.js key) is changed on its own: the
// change is kept in its section's t.boards and overrides the automatic layout for that board.
function editBoards(t, fn, label) {
  if (!trimChangeable(t)) return;
  beginGeometryEdit(prop, label);
  fn(t);
  touch(); rebuildModel(); renderInspector();
}
function selectedBoard() {
  if (!selection || selection.kind !== 'trim' || !selection.board) return null;
  const t = trimById(selection.id);
  const lay = t && designNow().layout(t), part = boardPart(lay, selection.board);
  return part ? { t, lay, part, key: selection.board } : null;
}
function renderBoardPanel(t, key) {
  const lay = designNow().layout(t), part = boardPart(lay, key);
  if (!part) { selection = { kind: 'trim', id: t.id }; picked = []; return false; }
  const ctx = {
    t, part, name: boardName(t, part), place: boardPlace(lay, part), box: boardBox(part), editing: trimEdit, changes: boardChanges(t),
    faceName: (() => { const w = trimWall(t); if (!w) return ''; const n = wallFaceLabels(w, roomsOn(prop, levelOfWall(prop, w).id)); return t.side === -1 ? n.neg : n.pos; })(),
    set: box => editBoards(t, x => placeBoard(x, lay, key, box), 'move trim board'),
    copy: () => copyBoardBeside(),
    remove: () => deleteBoard(),
    restore: () => editBoards(t, x => restoreBoard(x, key), 'put trim board back'),
    restoreAll: () => { editBoards(t, x => restoreAllBoards(x), 'put trim boards back'); },
    up: () => selectTrims([t.id]),
    toggleEdit: toggleTrimEdit, rerender: renderInspector,
  };
  inspEl.innerHTML = boardPanelHtml(ctx);
  bindBoardPanel(inspEl, ctx);
  return true;
}
function deleteBoard() {
  const b = selectedBoard();
  if (!b) return;
  editBoards(b.t, x => removeBoard(x, b.key), 'delete trim board');
  selectTrims([b.t.id]);
  toast(boardName(b.t, b.part) + ' deleted. PUT EVERY BOARD BACK in the section brings it back.', 'ok');
}
// A copy beside the selected board: a board's width over for a batten or stile, up for a rail,
// the other way when that would leave the section. The copy is selected, ready to drag.
function copyBoardBeside(at) {
  const b = selectedBoard();
  if (!b) return;
  const box = boardBox(b.part), w = box.x1 - box.x0, h = box.y1 - box.y0;
  const sideways = b.part.kind === 'frame' || (b.part.kind === 'board' && b.part.dir === 'v');
  let next;
  if (at) next = sideways ? { ...box, x0: at.x - w / 2, x1: at.x + w / 2 } : { ...box, y0: at.y - h / 2, y1: at.y + h / 2 };
  else if (sideways) {
    const step = b.part.kind === 'frame' ? w + 3 * 0.0254 : 2 * w;
    next = box.x1 + step <= (b.lay.end ?? Infinity) ? { ...box, x0: box.x0 + step, x1: box.x1 + step } : { ...box, x0: box.x0 - step, x1: box.x1 - step };
  } else next = box.y1 + 2 * h <= b.lay.H ? { ...box, y0: box.y0 + 2 * h, y1: box.y1 + 2 * h } : { ...box, y0: box.y0 - 2 * h, y1: box.y1 - 2 * h };
  const step = boardSnapStep(), snap = v => Math.round(v / step) * step;
  const dx = snap(next.x0) - next.x0, dy = snap(next.y0) - next.y0;
  next = { x0: next.x0 + dx, x1: next.x1 + dx, y0: next.y0 + dy, y1: next.y1 + dy };
  let key = null;
  editBoards(b.t, x => { key = copyBoard(x, b.lay, b.key, next, uid('b')); }, 'add trim board');
  if (key) selectBoard(b.t.id, key);
}
function boardSnapStep() { return units() === 'metric' ? .001 : .0254 / 16; }
// ---------- dimensions while editing ----------
// While EDIT BY DRAGGING is on, the trim being edited carries its dimensions on the wall face
// (trim-dims.js): one board's clear space either side and its height, or a section's spaces
// between boards and its heights. They follow every drag. Drawn over the model, never in a picture.
let dimFocus = null;              // the section under the pointer in EDIT BY DRAGGING
let dimLabels = [];               // { el, at: Vector3 }
let dimSig = '';
let dimMat = null;
function dimsNow() {
  if (!trimEdit || !prop) return [];
  if (selection && selection.board) { const b = selectedBoard(); return b ? [{ t: b.t, dims: boardDims(b.lay, b.key) }] : []; }
  const id = trimDrag ? trimDrag.t.id : dimFocus || (trimIds().length === 1 ? trimIds()[0] : null);
  const t = id && trimById(id);
  return t ? [{ t, dims: sectionDims(designNow().layout(t)) }] : [];
}
function refreshTrimDims() {
  if (!dimRoot) return;
  const specs = dimsNow();
  const sig = JSON.stringify(specs.map(s => [s.t.id, s.t.wallId, s.dims.map(d => [d.a, d.b])]));
  if (sig === dimSig) return;
  dimSig = sig;
  for (const c of dimRoot.children.slice()) { dimRoot.remove(c); c.geometry.dispose(); }
  for (const d of dimLabels) d.el.remove();
  dimLabels = [];
  if (!specs.length || !wrapEl) return;
  if (!dimMat) dimMat = new LineMaterial({ color: 0xe8973a, linewidth: 1.5, depthTest: false, transparent: true });
  dimMat.resolution.set(wrapEl.clientWidth * renderer.getPixelRatio(), wrapEl.clientHeight * renderer.getPixelRatio());
  for (const { t, dims } of specs) {
    const w = trimWall(t);
    if (!w) continue;
    const L = Math.hypot(w.bx - w.ax, w.by - w.ay) || 1, ux = (w.bx - w.ax) / L, uy = (w.by - w.ay) / L;
    const p = trimProduct(t), off = t.side * ((w.thickness || 0.114) / 2 + (p ? p.T : .02) + .01);
    const elev = levelOfWall(prop, w).elevation || 0;
    const at = (x, y) => new THREE.Vector3(w.ax + ux * x - uy * off, elev + y, w.ay + uy * x + ux * off);
    for (const d of dims) {
      const a = at(...d.a), b = at(...d.b);
      // The line, and a short tick across each end.
      const along = b.clone().sub(a).normalize(), across = d.a[1] === d.b[1] ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(ux, 0, uy);
      const tick = Math.min(.03, a.distanceTo(b) / 3);
      if (!Number.isFinite(along.x)) continue;
      const pts = [a, b];
      for (const e of [a, b]) pts.push(e.clone().addScaledVector(across, -tick), e.clone().addScaledVector(across, tick));
      for (const [p0, p1] of [[pts[0], pts[1]], [pts[2], pts[3]], [pts[4], pts[5]]]) {
        const g = new LineGeometry(); g.setPositions([p0.x, p0.y, p0.z, p1.x, p1.y, p1.z]);
        const line = new Line2(g, dimMat); line.renderOrder = 998; dimRoot.add(line);
      }
      const el = document.createElement('div');
      el.className = 'v-mlabel v-dimlabel';
      el.textContent = fmtLen(d.v) + (d.note === 'top' ? ' top' : d.note === 'bottom' ? ' bottom' : '');
      wrapEl.appendChild(el);
      dimLabels.push({ el, at: a.clone().add(b).multiplyScalar(.5) });
    }
  }
  updateDimLabels();
}
function updateDimLabels() {
  if (!dimLabels.length || !wrapEl) return;
  const w = wrapEl.clientWidth, h = wrapEl.clientHeight;
  for (const d of dimLabels) {
    _v.copy(d.at).project(viewCamera());
    const vis = _v.z < 1;
    d.el.style.display = vis ? 'block' : 'none';
    if (vis) d.el.style.transform = `translate(${((_v.x + 1) / 2 * w).toFixed(0)}px, ${((1 - _v.y) / 2 * h).toFixed(0)}px) translate(-50%, -50%)`;
  }
}
// EDIT BY DRAGGING with a board selected: a press on that board moves it, a press near one of
// its ends stretches that end. A batten or stile moves sideways, a rail or moulding up and down,
// a box any way; Shift frees the move.
let boardDrag = null;
function startBoardDrag(e, hit) {
  const b = selectedBoard();
  if (!b || boardOfHit(hit) !== b.key) return false;
  if (!trimChangeable(b.t)) { e.stopImmediatePropagation(); e.preventDefault(); return true; }
  const at = trimFacePoint(e, b.t);
  if (!at) return false;
  const box = boardBox(b.part), v = b.part.kind === 'board' && b.part.dir === 'v', frame = b.part.kind === 'frame';
  const len = v ? box.y1 - box.y0 : box.x1 - box.x0, grip = Math.min(.025, len / 5);
  let mode = 'move';
  if (!frame && v) { if (at.y - box.y0 < grip) mode = 'y0'; else if (box.y1 - at.y < grip) mode = 'y1'; }
  else if (!frame) { if (at.x - box.x0 < grip) mode = 'x0'; else if (box.x1 - at.x < grip) mode = 'x1'; }
  e.stopImmediatePropagation(); e.preventDefault();
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) { /* moves still reach the window */ }
  boardDrag = { ...b, at, box, mode, v, frame, x: e.clientX, y: e.clientY, moved: false, before: b.t.boards ? JSON.parse(JSON.stringify(b.t.boards)) : undefined };
  window.addEventListener('pointermove', onBoardDragMove);
  window.addEventListener('pointerup', onBoardDragEnd);
  window.addEventListener('pointercancel', onBoardDragEnd);
  return true;
}
function onBoardDragMove(e) {
  const d = boardDrag;
  if (!d) return;
  if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return;
  if (!d.moved) { d.moved = true; beginGeometryEdit(prop, d.mode === 'move' ? 'move trim board' : 'resize trim board', { hold: true }); }
  const t = trimById(d.t.id), at = trimFacePoint(e, d.t);
  if (!t || !at) return;
  const step = boardSnapStep(), snap = v => Math.round(v / step) * step;
  let dx = at.x - d.at.x, dy = at.y - d.at.y;
  const box = { ...d.box };
  // A little stickiness at round numbers (trim-dims.js): sideways, the clear space to either
  // neighbour, or the same space both sides; up and down, the edges' heights above the floor.
  const metric = units() === 'metric';
  if (d.mode === 'move') {
    if (!e.shiftKey && !d.frame) { if (d.v) dy = 0; else dx = 0; }
    let nx = snap(box.x0 + dx) - box.x0, ny = Math.max(0, snap(box.y0 + dy)) - box.y0;
    if (nx) {
      const n = besideOf(d.lay, d.key, { ...box, x0: box.x0 + nx, x1: box.x1 + nx });
      const x0 = box.x0 + nx, x1 = box.x1 + nx, centre = (n.left + n.right - (x1 - x0)) / 2 - x0;
      nx += Number.isFinite(centre) && Math.abs(centre) <= (metric ? .004 : .0254 / 4) ? centre
        : nearestHold([{ v: x0 - n.left, sign: 1 }, { v: n.right - x1, sign: -1 }], metric);
    }
    if (ny) ny += nearestHold([{ v: box.y0 + ny, sign: 1 }, { v: box.y1 + ny, sign: 1 }], metric);
    box.x0 += nx; box.x1 += nx; box.y0 += ny; box.y1 += ny;
  } else if (d.mode === 'y0') box.y0 = Math.max(0, Math.min(box.y1 - .01, roundStick(snap(box.y0 + dy), metric)));
  else if (d.mode === 'y1') box.y1 = Math.max(box.y0 + .01, roundStick(snap(box.y1 + dy), metric));
  else if (d.mode === 'x0') box.x0 = Math.min(box.x1 - .01, box.x1 - roundStick(box.x1 - snap(box.x0 + dx), metric));
  else if (d.mode === 'x1') box.x1 = Math.max(box.x0 + .01, box.x0 + roundStick(snap(box.x1 + dx) - box.x0, metric));
  if (d.before === undefined) delete t.boards; else t.boards = JSON.parse(JSON.stringify(d.before));
  placeBoard(t, d.lay, d.key, box);
  d.last = box;
  const v = d.v || d.frame;
  setHint('EDIT TRIM: ' + boardName(t, d.part) + (d.mode === 'move'
    ? (v ? ' from ' + fmtLen(box.x0) + ' to ' + fmtLen(box.x1) + ' along the wall' : ' at ' + fmtLen(box.y0) + ' to ' + fmtLen(box.y1) + ' above the floor') + (e.shiftKey || d.frame ? '' : '. Shift moves it any way')
    : ' ' + fmtLen(d.v ? box.y1 - box.y0 : box.x1 - box.x0) + ' long'));
  rebuildModel();
}
function onBoardDragEnd(e) {
  const d = boardDrag;
  boardDrag = null;
  window.removeEventListener('pointermove', onBoardDragMove);
  window.removeEventListener('pointerup', onBoardDragEnd);
  window.removeEventListener('pointercancel', onBoardDragEnd);
  if (!d || !d.moved) return;
  setHint(editHint());
  const t = trimById(d.t.id);
  if (e.type === 'pointercancel') {
    if (!revertGeometryEdit(prop, { trims: [{ id: d.t.id, boards: t ? t.boards : undefined }] })) toast('Trim changed on another device; cancellation kept the current values.', 'warn');
    touch(); rebuildModel(); renderInspector(); return;
  }
  endGeometryHold(prop);
  touch(); rebuildModel(); renderInspector();
}

// Where the pointer meets the plane of a section's wall face: x along the wall, y above its level's floor.
const _plane = new THREE.Plane(), _hitV = new THREE.Vector3();
function trimFacePoint(e, t) {
  const w = trimWall(t);
  if (!w) return null;
  const L = Math.hypot(w.bx - w.ax, w.by - w.ay) || 1, ux = (w.bx - w.ax) / L, uy = (w.by - w.ay) / L, nx = -uy, ny = ux;
  const off = t.side * ((w.thickness || 0.114) / 2);
  const elev = levelOfWall(prop, w).elevation || 0;
  _plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(nx, 0, ny), new THREE.Vector3(w.ax + nx * off, 0, w.ay + ny * off));
  raycaster.setFromCamera(ndcFromEvent(e), viewCamera());
  if (!raycaster.ray.intersectPlane(_plane, _hitV)) return null;
  return { x: (_hitV.x - w.ax) * ux + (_hitV.z - w.ay) * uy, y: _hitV.y - elev };
}
// A trim catalog card dropped on the model (product-drag.js, from PRODUCTS > TRIM CATALOG).
// On trim it swaps that trim: the whole selection, as far as CHANGES REACH goes, when the trim
// is selected; that section alone when not. On a wall face it swaps the face's trim of the same
// kind (base, crown, wainscoting...) when there is some, and otherwise adds the trim to the face.
// The view's own lists and panels over the model are not the model.
const overModel = e => !(e.target && e.target.closest && e.target.closest('.v-env, .v-objects, .v-views, .v-sections, .v-ctx'));
function onTrimDragOver(e) {
  if (!carriesTrim(e) || clientMode || !prop || mode === 'walk' || !overModel(e)) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
}
function onTrimDrop(e) {
  const id = droppedTrim(e);
  if (!id || !overModel(e)) return;
  e.preventDefault(); e.stopPropagation(); endTrimDrag();
  if (clientMode || !prop || mode === 'walk') return;
  const p = catalogItem(id);
  if (!p) return;
  const swapOn = (ids, reach) => editTrims(t => swapTrimProduct(t, id, trimWallHeight(t)), 'swap trim', reach || ids.map(trimById).filter(Boolean)) > 0;
  const hit = pick(e, { pins: false, notes: false, scans: false });
  if (hit && hit.kind === 'trim' && trimById(hit.id)) {
    const done = trimIds().includes(hit.id) ? swapOn(trimIds(), true) : (selectTrims([hit.id]), swapOn([hit.id]));
    if (done) toast('Trim swapped to ' + (p.short || p.title) + '.' + finalsNote(), finalsSkipped ? 'warn' : 'ok');
    return;
  }
  const wall = hit && !hit.cap && hit.kind === 'wall' ? prop.walls.find(w => w.id === hit.id) : null;
  if (!wall) { toast('Drop trim on a wall face to add it there, or on trim to swap it.', 'warn'); return; }
  const side = wallSideOfHit(hit), group = s => (TRIM_STYLES[s] || {}).group;
  const kin = (prop.trims || []).filter(t => t.wallId === wall.id && t.side === side && group(t.style) === group(p.style));
  if (kin.length) {
    selectTrims(kin.map(t => t.id));
    if (swapOn(kin.map(t => t.id))) toast((kin.length === 1 ? 'This face\'s ' + (TRIM_STYLES[kin[0].style] || {}).label : kin.length + ' sections on this face') + ' swapped to ' + (p.short || p.title) + '.' + finalsNote(), finalsSkipped ? 'warn' : 'ok');
    return;
  }
  addTrims(id, [{ wall, side }]);
}
// USE ON THE SELECTED TRIM in the floating trim catalog: the same as a drop on the panel.
function onUseTrim(e) {
  const id = e.detail && e.detail.id, p = catalogItem(id);
  if (!p || clientMode) return;
  if (!trimIds().length) { toast('Select trim in the model first, then use ' + (p.short || p.title) + ' on it.', 'warn'); return; }
  editTrims(t => swapTrimProduct(t, id, trimWallHeight(t)), 'swap trim', true);
}
// The selected section under the pointer: one hit itself, or the wall face a selected section
// covers, inside its area (a box field is mostly wall between thin mouldings) give or take 4 cm.
function trimUnder(e, hit, among) {
  const ids = among || trimIds();
  if (hit.kind === 'trim' && ids.includes(hit.id)) return hit;
  const wallId = hit.kind === 'wall' ? hit.id : hit.kind === 'trim' ? (trimById(hit.id) || {}).wallId : null;
  if (!wallId) return null;
  for (const id of ids) {
    const t = trimById(id);
    if (!t || t.wallId !== wallId) continue;
    const at = trimFacePoint(e, t), w = trimWall(t);
    if (!at || !w) continue;
    // The click must land on this face, not the wall's other side.
    if (hit.kind === 'wall' && wallSideOfHit(hit) !== t.side) continue;
    const L = Math.hypot(w.bx - w.ax, w.by - w.ay), ext = trimExtent(t, trimWallHeight(t)), tol = .04;
    if (at.x >= t.f0 * L - tol && at.x <= t.f1 * L + tol && at.y >= ext.y0 - tol && at.y <= ext.y1 + tol) return { ...hit, kind: 'trim', id };
  }
  return null;
}
// What a press on selected trim would drag (see the note at the top of this section):
//   move, top, bottom   a height line (trim-design.js planLine)
//   aim                 the width every box aims for; gap; margin (sides, top or bottom)
//   divider             with Alt on a gap: that one divider, the two boxes beside it only
function trimGrab(e, hit) {
  const t = trimById(hit.id);
  if (!t) return null;
  const at = trimFacePoint(e, t);
  if (!at) return null;
  const v = designValues(t);
  if (!v) return { mode: 'move', t, at };
  const p = trimProduct(t), W = p ? p.W : .03;
  const lay = designNow().layout(t);
  const line = Math.max(.012, Math.min(.03, t.h / 8));
  if (v.preset) {
    if (Math.abs(at.y - (t.y + t.h)) < line) return { mode: 'top', t, at };
    if (Math.abs(at.y - t.y) < line) return { mode: 'bottom', t, at };
    return { mode: 'move', t, at };
  }
  if (!v.frame) {
    // Framed panels, battens and planks: the field's edges are its rails.
    const tol = Math.max(.02, Math.min(.06, t.h / 6));
    if (Math.abs(at.y - (t.y + t.h)) < tol) return { mode: 'top', t, at };
    if (Math.abs(at.y - t.y) < tol) return { mode: 'bottom', t, at };
    if (v.boxes || v.bays) {
      // A stile or batten: the panel beside it is the width in hand (for battens, their spacing, so the count holds as the drag begins).
      const rects = lay.rects.map((r, k) => ({ r, row: lay.boxes.filter(b => b.rect === k && b.row === 0).sort((a, b) => a.x0 - b.x0) })).filter(x => x.r.full && x.row.length);
      for (const { r, row } of rects) {
        if (at.x < r.x0 - .01 || at.x > r.x1 + .01) continue;
        for (let i = 0; i <= row.length; i++) {
          const x0 = i === 0 ? r.x0 : row[i - 1].x1, x1 = i === row.length ? r.x1 : row[i].x0;
          if (at.x > x0 - .012 && at.x < x1 + .012) { const b = row[Math.max(0, i - 1)]; return { mode: 'aim', t, at, dir: i === 0 ? -1 : 1, v0: v.bays ? (r.x1 - r.x0) / row.length : b.x1 - b.x0 }; }
        }
      }
    }
    return { mode: 'move', t, at };
  }
  // Picture-frame boxes. The field's own edges first: a thin band on each line.
  if (Math.abs(at.y - (t.y + t.h)) < line) return { mode: 'top', t, at };
  if (Math.abs(at.y - t.y) < line) return { mode: 'bottom', t, at };
  const grip = Math.max(.014, W * .75);                       // half the band a moulding is grabbed in
  for (const [k, r] of lay.rects.entries()) {
    if (at.x < r.x0 || at.x > r.x1 || at.y < r.y0 || at.y > r.y1) continue;
    const boxes = lay.boxes.filter(b => b.rect === k);
    if (!boxes.length) break;
    const bx0 = Math.min(...boxes.map(b => b.x0)), bx1 = Math.max(...boxes.map(b => b.x1));
    const by0 = Math.min(...boxes.map(b => b.y0)), by1 = Math.max(...boxes.map(b => b.y1));
    for (const b of boxes) {
      const inY = at.y > b.y0 - grip && at.y < b.y1 + grip, inX = at.x > b.x0 - grip && at.x < b.x1 + grip;
      // A side moulding is the box's width; a top or bottom moulding is its margin (or the gap to the next row).
      if (inY && Math.abs(at.x - (b.x0 + W / 2)) < grip) return { mode: 'aim', t, at, dir: -1, v0: b.x1 - b.x0 };
      if (inY && Math.abs(at.x - (b.x1 - W / 2)) < grip) return { mode: 'aim', t, at, dir: 1, v0: b.x1 - b.x0 };
      if (inX && Math.abs(at.y - (b.y1 - W / 2)) < grip) return b.y1 > by1 - 1e-6 ? { mode: 'margin', side: 'top', t, at, sign: -1, v0: v.top } : { mode: 'gap', axis: 'y', t, at, sign: 1, v0: v.gap };
      if (inX && Math.abs(at.y - (b.y0 + W / 2)) < grip) return b.y0 < by0 + 1e-6 ? { mode: 'margin', side: 'bottom', t, at, sign: 1, v0: v.bottom } : { mode: 'gap', axis: 'y', t, at, sign: -1, v0: v.gap };
      if (at.x > b.x0 && at.x < b.x1 && at.y > b.y0 && at.y < b.y1) return { mode: 'move', t, at };
    }
    // Outside every box: the margins round them, or a gap between two.
    if (at.y > by1) return { mode: 'margin', side: 'top', t, at, sign: -1, v0: v.top };
    if (at.y < by0) return { mode: 'margin', side: 'bottom', t, at, sign: 1, v0: v.bottom };
    if (at.x < bx0) return { mode: 'margin', side: 'sides', t, at, sign: 1, v0: v.sides };
    if (at.x > bx1) return { mode: 'margin', side: 'sides', t, at, sign: -1, v0: v.sides };
    const row = boxes.filter(b => b.row === 0).sort((a, b) => a.x0 - b.x0);
    for (let i = 0; i + 1 < row.length; i++) {
      if (at.x >= row[i].x1 && at.x <= row[i + 1].x0) {
        // The nearer side of the gap follows the pointer, and the gap opens about its middle.
        const g = { mode: 'gap', axis: 'x', t, at, sign: at.x < (row[i].x1 + row[i + 1].x0) / 2 ? -1 : 1, v0: v.gap };
        return e.altKey && r.full ? { mode: 'divider', t, at, i, widths: row.map(b => b.x1 - b.x0) } : g;
      }
    }
    // Between two rows.
    return { mode: 'gap', axis: 'y', t, at, sign: 1, v0: v.gap };
  }
  return { mode: 'move', t, at };
}
// The sections a grab would change, and what to call it.
function trimGrabReach(grab, design) {
  const ids = trimIds();
  if (grab.mode === 'divider') return [grab.t];
  const pool = design.pool(ids, trimScope);
  if (['move', 'top', 'bottom'].includes(grab.mode)) {
    const plan = design.planLine(pool, grab.t.id, grab.mode, 0, { scope: trimScope });
    return [...plan.patches.keys()].map(trimById).filter(Boolean);
  }
  return pool.filter(t => t.style === grab.t.style);
}
function trimGrabWords(grab, n) {
  const where = n > 1 ? ' on ' + n + ' sections (' + SCOPE_LABELS[trimScope].toLowerCase() + ')' : '';
  const bays = designValues(grab.t) && designValues(grab.t).bays;
  switch (grab.mode) {
    case 'aim': return (bays ? 'Batten spacing' : 'Box width') + ': drag sideways' + where + '; each wall refits its count';
    case 'gap': return 'Gap between boxes: drag' + where + '. Shift keeps the margins equal to it; Alt moves this one divider';
    case 'margin': return (grab.side === 'sides' ? 'Margin at the ends' : grab.side === 'top' ? 'Margin above the boxes' : 'Margin below the boxes') + ': drag' + where + '. Shift keeps gap and margins equal';
    case 'divider': return 'This divider only: drag sideways';
    case 'top': return 'Top line of the field: drag up or down' + where;
    case 'bottom': return 'Bottom line of the field: drag up or down' + where;
    default: return 'Height: drag up or down' + where;
  }
}
function onTrimPointerDown(e) {
  if (!trimEdit || e.button !== 0 || e.ctrlKey || mode === 'walk' || tool !== 'select' || !scene) return;
  const hit = pick(e, { pins: false, notes: false, scans: false });
  // With one board selected, a press on it drags that board; anywhere else the press orbits or clicks.
  if (selection && selection.board) { if (hit) startBoardDrag(e, hit); return; }
  const ids = trimIds();
  const under = hit && trimUnder(e, hit);
  if (!under) return;
  const grab = trimGrab(e, under);
  if (!grab) return;
  // The press is ours: the camera does not orbit, and the click is not a selection.
  e.stopImmediatePropagation(); e.preventDefault();
  if (!trimChangeable(grab.t)) return;
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) { /* moves still reach the window */ }
  const design = designNow();
  // Everything the scope covers is copied as it stands: each move starts again from these.
  const pool = grab.mode === 'divider' ? [grab.t] : design.pool(ids, trimScope);
  trimDrag = { ...grab, ids, design, x: e.clientX, y: e.clientY, shift: e.shiftKey, hit: under, moved: false, last: null,
    stops: ['move', 'top', 'bottom'].includes(grab.mode) ? design.lineStops(grab.t) : [],
    base: new Map(pool.map(t => [t.id, JSON.parse(JSON.stringify(t))])), localAfter: new Map() };
  window.addEventListener('pointermove', onTrimDragMove);
  window.addEventListener('pointerup', onTrimDragEnd);
  window.addEventListener('pointercancel', onTrimDragEnd);
}
// Heights snap to 1/8 in (or 5 mm in metric) as a tape is read; box widths to 1/4 in.
function snapStep() { return units() === 'metric' ? .005 : .0254 / 8; }
function snapHeight(v) { const step = snapStep(); return Math.round(v / step) * step; }
function onTrimDragMove(e) {
  const d = trimDrag;
  if (!d) return;
  if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return;
  if (!d.moved) { d.moved = true; beginGeometryEdit(prop, ['move', 'top', 'bottom'].includes(d.mode) ? 'move trim' : 'resize trim', { hold: true }); }
  const at = trimFacePoint(e, d.t);
  if (!at) return;
  const dy = at.y - d.at.y, dx = at.x - d.at.x;
  // Start again from how things stood at the press, so a drag back undoes itself.
  for (const [id, b] of d.base) {
    const t = trimById(id);
    if (t) for (const k of TRIM_KEYS) { if (b[k] === undefined) delete t[k]; else t[k] = b[k] == null ? b[k] : JSON.parse(JSON.stringify(b[k])); }
  }
  const same = [...d.base.keys()].map(trimById).filter(t => t && t.style === d.t.style);
  const seed = trimById(d.t.id), b0 = d.base.get(d.t.id);
  let note = '', n = same.length;
  if (d.mode === 'move' || d.mode === 'top' || d.mode === 'bottom') {
    let move = snapHeight(dy);
    // A window stool in this room is a line worth stopping on: the edge in hand, within 1/2 in.
    const p = trimProduct(b0), fieldLike = isField(b0);
    const lines = d.mode === 'bottom' ? [b0.y] : d.mode === 'top' ? [b0.y + b0.h] : fieldLike ? [b0.y + b0.h, b0.y] : [b0.y + (p ? p.W : 0), b0.y];
    let onStool = false;
    for (const v of lines) { const stop = d.stops.find(s => Math.abs(v + dy - s) < .0127); if (stop != null) { move = stop - v; onStool = true; break; } }
    // Otherwise a line holds on a round height above the floor (42", 3'-0"; trim-dims.js).
    if (!onStool) move += nearestHold(lines.map(v => ({ v: v + move, sign: 1 })), units() === 'metric');
    const plan = d.design.planLine([...d.base.values()], d.t.id, d.mode, move, { scope: trimScope });
    for (const [id, patch] of plan.patches) { const t = trimById(id); if (t) Object.assign(t, patch); }
    n = plan.moved;
    const ext = trimExtent(seed, trimWallHeight(seed));
    note = (fieldLike ? 'Field ' + fmtLen(ext.y0) + ' to ' + fmtLen(ext.y1) + ' (' + fmtLen(ext.y1 - ext.y0) + ' tall)' : 'Bottom ' + fmtLen(ext.y0) + ', top ' + fmtLen(ext.y1))
      + (onStool && Math.abs(plan.dy - move) < 1e-6 ? ', on the window stool' : '') + (Math.abs(plan.dy - move) > 5e-4 ? ', held: a section is at its limit' : '');
  } else if (d.mode === 'aim') {
    const v = d.last = stickySnap(Math.max(.1, roundStick(d.v0 + d.dir * dx, units() === 'metric')), d.last, snapStep() * 2);
    for (const t of same) setDesignParam(t, 'aim', v);
    const row = d.design.layout(seed).boxes.filter(x => x.row === 0);
    const sum = d.design.summary(same);
    note = 'Aim ' + fmtLen(v) + ': this wall ' + row.length + (row.length === 1 ? ' box' : ' boxes') + (row.length ? ' at ' + fmtLen(row[0].x1 - row[0].x0) : '')
      + (n > 1 ? '; ' + sum.boxes + ' boxes in all, ' + fmtLen(sum.min) + ' to ' + fmtLen(sum.max) : '');
  } else if (d.mode === 'gap' || d.mode === 'margin') {
    const delta = d.sign * (d.mode === 'gap' ? (d.axis === 'x' ? dx : dy) * 2 : d.side === 'sides' ? dx : dy);
    const v = d.last = stickySnap(Math.max(0, roundStick(d.v0 + delta, units() === 'metric')), d.last, snapStep());
    const key = e.shiftKey ? 'reveal' : d.mode === 'gap' ? 'gap' : d.side;
    for (const t of same) setDesignParam(t, key, v);
    const now = designValues(seed), row = d.design.layout(seed).boxes.filter(x => x.row === 0);
    note = (key === 'reveal' ? 'Gap and margins ' + fmtLen(now.gap) : d.mode === 'gap' ? 'Gap ' + fmtLen(now.gap) : 'Margins: ends ' + fmtLen(now.sides) + ', top ' + fmtLen(now.top) + ', bottom ' + fmtLen(now.bottom))
      + (row.length ? '; boxes here ' + fmtLen(row[0].x1 - row[0].x0) + ' x ' + fmtLen(row[0].y1 - row[0].y0) : '');
  } else if (d.mode === 'divider') {
    const w = d.widths.slice(), min = .05;
    const move = Math.max(min - w[d.i], Math.min(w[d.i + 1] - min, snapHeight(dx)));
    w[d.i] += move; w[d.i + 1] -= move;
    seed.widths = w.map(v => Math.round(v * 10000) / 10000); seed.cols = w.length; seed.colsAt = null;
    note = 'Boxes ' + fmtLen(w[d.i]) + ' and ' + fmtLen(w[d.i + 1]);
    n = 1;
  }
  // What this drag has written, field by field, for a cancel that leaves other devices' edits alone.
  d.localAfter.clear();
  for (const [id, b] of d.base) {
    const t = trimById(id);
    if (!t) continue;
    const patch = { id };
    for (const k of TRIM_KEYS) if (JSON.stringify(t[k]) !== JSON.stringify(b[k])) patch[k] = t[k];
    if (Object.keys(patch).length > 1) d.localAfter.set(id, patch);
  }
  trimReach = [...d.localAfter.keys()];
  setHint('EDIT TRIM: ' + note + (n > 1 ? ' · ' + n + ' sections (' + SCOPE_LABELS[trimScope].toLowerCase() + ')' : ''));
  rebuildModel();
  updateOutlineTargets();
}
function onTrimDragEnd(e) {
  const d = trimDrag;
  trimDrag = null;
  window.removeEventListener('pointermove', onTrimDragMove);
  window.removeEventListener('pointerup', onTrimDragEnd);
  window.removeEventListener('pointercancel', onTrimDragEnd);
  if (!d) return;
  if (!d.moved) {
    // A press that never moved is a click: Shift-click still adds or takes out a section.
    if (e.type === 'pointerup') { const key = planKey('trim', d.hit.id); pickThing({ key, keys: [key], scanId: null, name: '', sel: { kind: 'trim', id: d.hit.id } }, d.shift); }
    return;
  }
  trimReach = [];
  if (e.type === 'pointercancel') {
    if (!revertGeometryEdit(prop, { trims: [...d.localAfter.values()] })) toast('Trim changed on another device; cancellation kept the current values.', 'warn');
    touch(); rebuildModel(); renderInspector(); return;
  }
  endGeometryHold(prop);
  touch();
  rebuildModel();      // the wall regions follow the trim once the drag is over (and the outline with them)
  renderInspector();
}

// The trim section under a right-click: the moulding itself, or a field the click is inside.
function trimAtPointer(e, hit) {
  if (!hit) return null;
  if (hit.kind === 'trim') { const t = trimById(hit.id); const at = t && trimFacePoint(e, t); return t && at ? { t, at, board: boardOfHit(hit) } : null; }
  if (hit.kind !== 'wall' || hit.cap) return null;
  const side = wallSideOfHit(hit);
  // The smallest field under the pointer, a selected one first.
  const sel = new Set(trimIds());
  let best = null;
  for (const t of prop.trims || []) {
    if (t.wallId !== hit.id || t.side !== side || !isField(t)) continue;
    const at = trimFacePoint(e, t), w = trimWall(t);
    if (!at || !w) continue;
    const L = Math.hypot(w.bx - w.ax, w.by - w.ay);
    if (at.x < t.f0 * L || at.x > t.f1 * L || at.y < t.y || at.y > t.y + t.h) continue;
    const rank = (sel.has(t.id) ? 0 : 1e6) + t.h * (t.f1 - t.f0) * L;
    if (!best || rank < best.rank) best = { t, at, rank };
  }
  return best;
}
// The right-click menu's entries for one trim section.
function trimMenuItems(found) {
  const { t, at } = found, v = designValues(t), items = [];
  const design = designNow();
  const ids = trimIds().includes(t.id) ? trimIds() : [t.id];
  const pick = () => { if (!trimIds().includes(t.id)) selectTrims([t.id]); };
  const info = design.info(t);
  items.push(['trim-info', trimLabel(t) + (info ? ', ' + info.roomName : '') + (t.final ? ' (FINAL)' : ''), null]);
  if (v && !v.preset && (v.boxes || v.bays)) {
    const word = v.bays ? 'BAY' : 'PANEL';
    items.push(['trim-add', 'ADD A ' + word + ' HERE', () => { pick(); stepTrimCols(t, at.x, 1); }]);
    items.push(['trim-less', 'REMOVE A ' + word + ' HERE', () => { pick(); stepTrimCols(t, at.x, -1); }]);
    if (v.pinned) items.push(['trim-fit', 'FIT THE ' + word + 'S AGAIN', () => { pick(); editTrims(x => { if (x === t) setDesignParam(x, 'fit'); }, 'fit trim panels'); }]);
    if (v.boxes || t.style === 'grid') {
      items.push(['trim-row', 'ADD A ROW', () => { pick(); editTrims(x => setDesignParam(x, 'rows', (x.rows || 1) + 1), 'add trim row', true); }]);
      if ((t.rows || 1) > 1) items.push(['trim-row-less', 'REMOVE A ROW', () => { pick(); editTrims(x => setDesignParam(x, 'rows', (x.rows || 1) - 1), 'remove trim row', true); }]);
    }
  }
  if (v?.frame) items.push(['trim-reveal', 'ONE REVEAL ALL ROUND (' + fmtLen(v.gap) + ')', () => { pick(); editTrims(x => setDesignParam(x, 'reveal', v.gap), 'even trim reveal', true); }]);
  items.push(null);
  for (const s of design.scopes(ids)) {
    if (s.id === 'selected') continue;
    const n = design.pool(ids, s.id).length;
    items.push(['trim-select-' + s.id, 'SELECT THE ' + s.label + '\'S TRIM (' + n + ')', () => selectTrimReach(ids, s.id)]);
  }
  items.push(null);
  for (const s of design.scopes(ids)) items.push(['trim-reach-' + s.id, (s.id === trimScope ? '✓ ' : '') + 'CHANGES REACH: ' + s.label + ' (' + s.count + ')', () => { pick(); setTrimScope(s.id); }]);
  items.push(null);
  // One board: the one under the pointer, and a copy of the selected board put here.
  const sb = selectedBoard();
  if (found.board && !(sb && sb.t.id === t.id && sb.key === found.board)) items.push(['trim-board', 'SELECT THIS BOARD ON ITS OWN', () => selectBoard(t.id, found.board)]);
  if (found.board) items.push(['trim-board-del', 'DELETE THIS BOARD', () => { selectBoard(t.id, found.board); deleteBoard(); }]);
  if (sb && sb.t.id === t.id) items.push(['trim-board-copy', 'ADD A COPY OF THE SELECTED BOARD HERE', () => copyBoardBeside(at)]);
  if (boardChanges(t).total) items.push(['trim-boards-back', 'PUT EVERY BOARD BACK (' + boardChanges(t).total + ')', () => { if (!trimIds().includes(t.id)) selectTrims([t.id]); editBoards(t, x => restoreAllBoards(x), 'put trim boards back'); }]);
  items.push(null);
  items.push(['trim-edit', trimEdit ? 'DONE EDITING' : 'EDIT BY DRAGGING', () => { pick(); toggleTrimEdit(); }]);
  // MARK AS FINAL goes to the selection when the section is in it, else to this section alone.
  const all = ids.map(trimById).filter(Boolean), allFinal = all.every(x => x.final);
  const many = all.length > 1 ? ' (' + all.length + ')' : '';
  items.push(['trim-final', allFinal ? 'UNMARK FINAL' + many : 'MARK AS FINAL' + many, () => { pick(); setTrimFinal(ids, !allFinal); }]);
  items.push(['trim-delete', 'DELETE THIS SECTION', () => deleteTrims([t.id])]);
  return items;
}

// Put an object an earlier version moved back where the model file has it (PUT IT BACK).
function moveObjectTo(scan, wrapper, object, offset) {
  setObjectOffset(scan, object, offset.map(v => Math.round(v * 1000) / 1000));
  const meshes = applyPartOffsets(scan, wrapper);
  if (batches && meshes.length) batches.partsMoved(meshes);
  applyScanTransform(scan, wrapper);
  fitShadow(); applyEnvironment(); invalidateShadows();
  touch();
  requestRender(3);
  renderInspector();
}

function restoreHistory(direction) {
  if (!prop || !restoreGeometryEdit(prop, direction)) return;
  setSelection(null); rebuildModel(); renderInspector();
}
// While marking up, UNDO and REDO (the buttons and Cmd/Ctrl+Z) step through the marks.
export function undo() { if (markup && markup.isOn()) markup.undo(); else restoreHistory('undo'); }
export function redo() { if (markup && markup.isOn()) markup.redo(); else restoreHistory('redo'); }
// Another device changed these fields of the open property (main.js sharedChange; the record
// itself is the same object). The drawn building is rebuilt from them where that is all it
// takes: the camera, the mode and the loaded scans stay. False when the page must be rebuilt.
const REDRAWN_FIELDS = new Set(['walls', 'openings', 'rooms', 'fixtures', 'trims', 'levels', 'activeLevelId']);
const UNDRAWN_FIELDS = new Set(['componentGroups', 'componentInstructions', 'name', 'address', 'notes', 'onePager', 'researchSession', 'documents', 'docSets']);
// Markups are drawn by their own layer, which only has to be told to look again.
const LAYER_FIELDS = new Set(['markups']);
export function sharedChange(keys) {
  if (!scene || !prop || keys.some(key => !REDRAWN_FIELDS.has(key) && !UNDRAWN_FIELDS.has(key) && !LAYER_FIELDS.has(key))) return false;
  if (keys.some(key => REDRAWN_FIELDS.has(key))) { setSelection(null); rebuildModel(); }
  if (keys.includes('markups')) { if (markup) markup.refresh(true); else if (hasMarkups()) needMarkup(); }
  renderInspector();
  return true;
}

// ---------- measure ----------
function addMeasurePoint(e) {
  const hit = pick(e, { ground: true, surfaceOnly: true, scans: true });
  if (!hit) return;
  if (!measureDraft) {
    measureDraft = hit.point.clone();
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 12), new THREE.MeshBasicMaterial({ color: 0xe8973a, depthTest: false }));
    dot.position.copy(measureDraft); dot.renderOrder = 999; dot.userData.draft = true;
    measureRoot.add(dot);
    setHint('MEASURE: click the second point. Esc cancels.');
    requestRender(2);
    return;
  }
  const a = measureDraft, b = hit.point.clone();
  measureDraft = null;
  measureRoot.children.filter(c => c.userData.draft).forEach(c => { measureRoot.remove(c); c.geometry.dispose(); c.material.dispose(); });
  const geo = new LineGeometry();
  geo.setPositions([a.x, a.y, a.z, b.x, b.y, b.z]);
  const mat = new LineMaterial({ color: 0xe8973a, linewidth: 3, depthTest: false, transparent: true });
  const w = wrapEl.clientWidth, h = wrapEl.clientHeight, pr = renderer.getPixelRatio();
  mat.resolution.set(w * pr, h * pr);
  const line = new Line2(geo, mat);
  line.renderOrder = 998;
  measureRoot.add(line);
  const ends = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 10), new THREE.MeshBasicMaterial({ color: 0xe8973a, depthTest: false }));
  const ends2 = ends.clone();
  ends.position.copy(a); ends2.position.copy(b); ends.renderOrder = ends2.renderOrder = 999;
  measureRoot.add(ends, ends2);
  const label = document.createElement('div');
  label.className = 'v-mlabel';
  label.textContent = fmtLen(a.distanceTo(b));
  wrapEl.appendChild(label);
  measures.push({ a, b, line, label, dots: [ends, ends2] });
  setHint('MEASURE: ' + fmtLen(a.distanceTo(b)) + '. Click two more points for another, CLEAR to remove all.');
  refreshPane();
  requestRender(2);
}
function clearMeasures() {
  if (!measureRoot) return;
  for (const m of measures) {
    measureRoot.remove(m.line); m.line.geometry.dispose(); m.line.material.dispose();
    for (const d of m.dots) { measureRoot.remove(d); d.geometry.dispose(); d.material.dispose(); }
    m.label.remove();
  }
  measures.length = 0;
  measureDraft = null;
  measureRoot.children.slice().forEach(c => { measureRoot.remove(c); if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); });
  requestRender(2);
}
function updateMeasureLabels() {
  if (!measures.length) return;
  const w = wrapEl.clientWidth, h = wrapEl.clientHeight;
  for (const m of measures) {
    _v.addVectors(m.a, m.b).multiplyScalar(0.5).project(viewCamera());
    const vis = _v.z < 1;
    m.label.style.display = vis ? 'block' : 'none';
    if (vis) m.label.style.transform = `translate(${((_v.x + 1) / 2 * w).toFixed(0)}px, ${((1 - _v.y) / 2 * h).toFixed(0)}px) translate(-50%, -50%)`;
  }
}

// ---------- photo pins ----------
// A pinned photo or document lies flat on the surface it was pinned to, like a print put up by
// hand (pins.js has the maths). A pin on a wall face keeps its place on that wall, so it moves
// with the wall. Photos whose camera has been found also show that camera as a small pyramid
// pointing at what the photo shows; clicking it opens the photo over the model.
const PRINT_BORDER = 0.035;   // white border, as a share of the print's long side
function printCanvas(img, aspect, isDoc) {
  const long = PIN_CARD;
  const W = aspect >= 1 ? long : Math.round(long * aspect), H = aspect >= 1 ? Math.round(long / aspect) : long;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  const b = isDoc ? 0 : Math.round(long * PRINT_BORDER);
  if (img) ctx.drawImage(img, b, b, W - 2 * b, H - 2 * b);
  else { ctx.fillStyle = '#c9c4b8'; ctx.fillRect(b, b, W - 2 * b, H - 2 * b); }
  ctx.strokeStyle = isDoc ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.18)'; ctx.lineWidth = isDoc ? 3 : 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);
  return c;
}
function sheetTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  return t;
}
// A flat sheet mesh: a unit plane scaled and turned onto `place` (pins.js sheetPlacement).
function sheetMesh(canvas, kind, id) {
  const mat = new THREE.MeshBasicMaterial({ map: sheetTexture(canvas), color: new THREE.Color(1.08, 1.08, 1.08), toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  mat.userData.noClip = true;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.userData = { kind, id };
  return mesh;
}
function placeSheet(mesh, place) {
  const r = place.right, u = place.up, n = place.normal;
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(r.x, r.y, r.z), new THREE.Vector3(u.x, u.y, u.z), new THREE.Vector3(n.x, n.y, n.z));
  mesh.quaternion.setFromRotationMatrix(m);
  mesh.position.set(place.centre.x, place.centre.y, place.centre.z);
  mesh.scale.set(place.w, place.h, 1);
}
function buildPin(photo) {
  removePin(photo.id);
  if (!photo.pin) return;
  const place = sheetPlacement(photo, prop.walls);
  if (!place) return;
  const isDoc = photo.kind === 'document';
  const aspect = photoAspect(photo);
  const group = new THREE.Group();
  group.userData = { kind: 'pin', id: photo.id };
  const sheet = sheetMesh(printCanvas(null, aspect, isDoc), 'pin', photo.id);
  placeSheet(sheet, place);
  group.add(sheet);
  pinRoot.add(group);
  const rec = { group, sprite: sheet, aspect, place,
    anchor: new THREE.Vector3(place.centre.x, place.centre.y, place.centre.z), normal: new THREE.Vector3(place.normal.x, place.normal.y, place.normal.z) };
  pinObjs[photo.id] = rec;
  const token = mountId;
  const swap = canvas => {
    if (pinObjs[photo.id] !== rec || token !== mountId || !canvas) return;
    sheet.material.map.dispose();
    sheet.material.map = sheetTexture(printCanvas(canvas, aspect, isDoc)); sheet.material.needsUpdate = true;
    requestRender(2);
  };
  // The thumbnail first, then a sharper image: the page for a document, the full photo otherwise.
  const thumb = new Image();
  thumb.onload = () => swap(thumb);
  if (photo.thumb) thumb.src = photo.thumb;
  if (isDoc) documentCanvas(photo, 2048).then(swap).catch(e => console.warn('document page', e));
  else queuePinPicture(() => pinPicture(photo, () => pinObjs[photo.id] === rec && token === mountId).then(picture => {
    swap(picture);   // drawn onto the card at once
    if (picture && typeof picture.close === 'function') picture.close();
  }));
  buildCameraGlyph(photo);
}
// The sharper picture for a pin's card, a few pins at a time (every pin used to ask for its
// camera original at once). A computer decodes the original, as before. A touch device decodes
// it straight to the card's size (the card is PIN_CARD pixels on its long side), so no
// full-size picture is held; the original is opened whole only in the full-screen view.
const PIN_CARD = 1024, PIN_LOADS = 2;
const pinQueue = [];
let pinLoading = 0;
function queuePinPicture(job) {
  pinQueue.push(job);
  nextPinPicture();
}
function nextPinPicture() {
  while (pinLoading < PIN_LOADS && pinQueue.length) {
    pinLoading++;
    Promise.resolve().then(pinQueue.shift()).catch(() => {}).then(() => { pinLoading--; nextPinPicture(); });
  }
}
async function pinPicture(photo, wanted) {
  if (!wanted()) return null;
  if (ownQuality() && typeof createImageBitmap === 'function') {
    const landscape = photoAspect(photo) >= 1;
    // 'from-image': a phone photo is stored on its side with a note to turn it. The card is
    // shaped from the turned picture, so the decode must turn it too (never left to a default).
    const size = landscape ? { resizeWidth: PIN_CARD } : { resizeHeight: PIN_CARD };
    const decode = (bytes, mime) => createImageBitmap(new Blob([bytes], { type: mime || 'image/jpeg' }), { ...size, resizeQuality: 'high', imageOrientation: 'from-image' });
    // First the Mac's own reduced copy of the picture (about a fifth of a camera original to
    // download), when the project files can supply one. Anything that goes wrong there, an
    // older Mac, a file that is not a picture, a copy that will not decode, falls back to the
    // original, as before: a card is never left broken for want of the smaller copy.
    const reduced = await reducedPicture(photo.id, PIN_CARD);
    if (!wanted()) return null;
    if (reduced) { try { return await decode(reduced.buffer, reduced.mime); } catch (e) { /* the original, below */ } }
    const bytes = await photoBytes(photo.id);
    if (!bytes || !wanted()) return null;
    try { return await decode(bytes, photo.mime); }
    catch (e) { /* a browser without resize options: fall through to the plain decode */ }
  }
  const url = await photoUrl(photo.id);
  if (!url || !wanted()) return null;
  return new Promise(resolve => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = url; });
}
// The Mac's reduced copy of a stored picture, at most `longest` pixels on its longest side:
// { buffer, mime }, or null when there is none to be had. Asked of the project files
// (disk-workspace.js), which hold the address, the token and the cache rules; a page whose
// project files cannot supply one (not connected to a Mac, or a version without it) gets null.
async function reducedPicture(id, longest) {
  const files = diskWorkspace;
  if (!files || typeof files.smallerPicture !== 'function') return null;
  try {
    const got = await files.smallerPicture(id, longest);
    return got && got.buffer && got.buffer.byteLength ? got : null;
  } catch (e) { return null; }
}
function removePin(id) {
  const rec = pinObjs[id];
  if (rec) {
    pinRoot.remove(rec.group);
    rec.sprite.material.map.dispose(); rec.sprite.material.dispose(); rec.sprite.geometry.dispose();
    delete pinObjs[id];
  }
  removeCameraGlyph(id);
}
function updatePins() { /* flat sheets sit still; nothing to do per frame */ }
function buildAllPins() {
  for (const id of Object.keys(pinObjs)) removePin(id);
  for (const id of Object.keys(cameraObjs)) removeCameraGlyph(id);
  for (const ph of prop.photos) { if (ph.pin) buildPin(ph); else buildCameraGlyph(ph); }
  buildAllPositions();
}

// A camera pyramid: apex at the camera, base a frame of the photo's shape `depth` metres ahead.
function frustumLines(pose, hfov, aspect, depth, color, opacity) {
  const t = Math.tan(hfov * Math.PI / 360) * depth, s = t / aspect;
  const R = pose.R, C = new THREE.Vector3(...pose.C);
  const at = (x, y, z) => new THREE.Vector3(R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z, R[6] * x + R[7] * y + R[8] * z).add(C);
  const corners = [[-t, s], [t, s], [t, -s], [-t, -s]].map(([x, y]) => at(x, y, -depth));
  const pts = [];
  for (const c of corners) pts.push(C, c);
  for (let i = 0; i < 4; i++) pts.push(corners[i], corners[(i + 1) % 4]);
  pts.push(corners[0].clone().lerp(corners[1], 0.35), at(0, s * 1.35, -depth), at(0, s * 1.35, -depth), corners[0].clone().lerp(corners[1], 0.65));   // a small roof marks the top
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: true }));
  lines.raycast = () => {};
  // A pick-able, nearly invisible face across the base so a click on the pyramid opens the photo.
  const face = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([corners[0], corners[1], corners[2], corners[0], corners[2], corners[3]]),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
  return { lines, face, corners };
}
function buildCameraGlyph(photo) {
  removeCameraGlyph(photo.id);
  const v = photo.kind === 'photo' && photo.view;
  if (!v || !FOUND_SOURCES.includes(v.from) || !cameraRoot) return;
  const pose = poseFromView(v);
  if (!pose) return;
  const weak = v.fit && v.fit.rmsPx > 12;
  const { lines, face } = frustumLines(pose, v.fov, photoAspect(photo), 0.32, weak ? 0x9aa3ad : 0xe8973a, weak ? 0.55 : 0.95);
  face.userData = { kind: 'camera', id: photo.id };
  const group = new THREE.Group();
  group.userData = { kind: 'camera', id: photo.id };
  group.add(lines, face);
  cameraRoot.add(group);
  cameraObjs[photo.id] = group;
}
function removeCameraGlyph(id) {
  const g = cameraObjs[id];
  if (!g) return;
  cameraRoot && cameraRoot.remove(g);
  g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  delete cameraObjs[id];
}
// Unpinned photos in gallery order, after `afterId` and wrapping round.
function nextUnpinned(afterId) {
  const list = prop.photos;
  const i = list.findIndex(ph => ph.id === afterId);
  for (let k = 1; k <= list.length; k++) {
    const ph = list[(i + k + list.length) % list.length];
    if (ph && !ph.pin && ph.id !== afterId) return ph;
  }
  return null;
}
function pinHint() {
  const ph = pinPhotoId && photoById(prop, pinPhotoId);
  if (!ph) return 'PIN: add or choose a photo or document in the inspector, then click the surface to hang it on.';
  const left = prop.photos.filter(p => !p.pin).length;
  return 'PIN: click the wall or surface to hang "' + ph.name + '" on' + (pinBatch && left > 1 ? ' (' + left + ' to place; the next one follows)' : '') + '. Esc stops.';
}
// one: place just this photo and stop (a photo just taken on a phone), not the next unpinned one.
function startPinMode(photoId, one = false) {
  endMatch();
  showMarkers('pins');
  tool = 'pin';
  const first = nextUnpinned(null);
  pinPhotoId = photoId || (first && first.id) || pinPhotoId || (prop.photos[0] && prop.photos[0].id) || null;
  const ph = pinPhotoId && photoById(prop, pinPhotoId);
  // Placing a new photo chains on to the next unpinned one; MOVE PIN re-places just the one.
  pinBatch = !one && !!(ph && !ph.pin);
  refreshPane(); renderInspector();
  setHint(pinHint());
}
// What a pin lands on says where the photo belongs: the room in front of the surface (on the
// level at that height) and, on a vertical surface, the wall it sits on. This holds for a
// click on the scan as much as on the model, so photos placed on a Polycam mesh link too.
function levelAtHeight(y) {
  const sorted = prop.levels.slice().sort((a, b) => a.elevation - b.elevation);
  let found = sorted[0];
  for (const l of sorted) if (y >= l.elevation - 0.1) found = l;
  return found;
}
function linkPinToPlan(ph, hit) {
  ph.elementIds = ph.elementIds || [];
  const add = id => { if (id && !ph.elementIds.includes(id)) ph.elementIds.push(id); };
  if (hit.kind === 'wall') add(hit.id);
  else if (hit.kind === 'opening') add(hit.wallId);
  else if (hit.kind === 'room') add(hit.id);
  const p = hit.point, n = hit.normal;
  const qx = p.x + n.x * 0.15, qz = p.z + n.z * 0.15;
  const lvl = levelAtHeight(p.y);
  if (!lvl) return;
  const room = hit.kind === 'room' ? prop.rooms.find(r => r.id === hit.id)
    : roomsOn(prop, lvl.id).find(r => r.pts && r.pts.length > 2 && pointInPolygon(qx, qz, r.pts));
  if (room) ph.roomId = room.id;
  if (hit.kind === 'wall' || hit.kind === 'opening' || Math.abs(n.y) > 0.5) return;
  let best = null, bestD = Infinity;
  for (const w of wallsOn(prop, lvl.id)) {
    const dx = w.bx - w.ax, dy = w.by - w.ay, L2 = dx * dx + dy * dy;
    if (L2 < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((p.x - w.ax) * dx + (p.z - w.ay) * dy) / L2));
    const d = Math.hypot(p.x - (w.ax + t * dx), p.z - (w.ay + t * dy));
    if (d < (w.thickness || 0.114) / 2 + 0.2 && d < bestD) { bestD = d; best = w; }
  }
  if (best) add(best.id);
}
function placePin(e) {
  if (!pinPhotoId) { toast('Choose a photo first (or ADD PHOTO).', 'warn'); return; }
  const hit = pick(e, { ground: true, surfaceOnly: true, scans: true });
  if (!hit) return;
  const ph = photoById(prop, pinPhotoId);
  if (!ph) { pinPhotoId = null; renderInspector(); return; }
  // Prints keep their chosen size when moved; older pins (card sizes) start at 11 x 14 in.
  const keep = ph.pin && ph.pin.size && (ph.kind === 'document' || PRINT_SIZES.some(x => Math.abs(x.long - ph.pin.size) < 1e-3));
  ph.pin = surfacePin(hit, keep ? ph.pin.size : (ph.kind === 'document' ? 1 : DEFAULT_PRINT));
  ph.roomId = ''; ph.elementIds = (ph.elementIds || []).filter(id => !prop.walls.some(w => w.id === id) && !prop.rooms.some(r => r.id === id));
  linkPinToPlan(ph, hit);
  touch();
  buildPin(ph);
  const where = ph.roomId ? ' in ' + ((prop.rooms.find(r => r.id === ph.roomId) || {}).name || 'the room') : '';
  const next = pinBatch ? nextUnpinned(ph.id) : null;
  if (next) {
    pinPhotoId = next.id;
    renderInspector();
    setHint(pinHint());
    toast('Pinned "' + ph.name + '"' + where + '. Next: "' + next.name + '".', 'ok');
    requestRender(2);
    return;
  }
  pinBatch = false;
  tool = 'select';
  setSelection({ kind: 'pin', id: ph.id });
  toast('Photo pinned' + where + '. Click it to open, MOVE PIN to re-place.', 'ok');
  setHint('');
}
// Where a click lands, as a pin: the point and normal, its place on a wall face when it is on one
// (so it follows the wall), and on a floor or ceiling the turn that keeps its top away from you.
function surfacePin(hit, size) {
  const pin = { x: hit.point.x, y: hit.point.y, z: hit.point.z, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z, size };
  const n = hit.normal;
  if (Math.abs(n.y) < 0.5) {
    const ids = [hit.kind === 'wall' ? hit.id : null, hit.wallId, ...prop.walls.map(w => w.id)].filter(Boolean);
    for (const id of ids) {
      const w = prop.walls.find(x => x.id === id);
      const a = w && wallAnchor(w, { x: hit.point.x, y: hit.point.y, z: hit.point.z }, { x: n.x, y: n.y, z: n.z });
      if (a) { pin.wall = a; break; }
    }
  } else {
    const f = new THREE.Vector3(); camera.getWorldDirection(f);
    pin.turn = Math.round(Math.atan2(-f.x, -f.z) * 180 / Math.PI / 90) * 90 % 360;
  }
  return pin;
}
function flyToPin(id) {
  showMarkers('pins');
  flyToMarker(pinObjs[id]);
}
function flyToMarker(r) {
  if (!r) return;
  const dir = r.normal.clone();
  if (Math.abs(dir.y) > 0.8) dir.add(new THREE.Vector3(0.4, 0, 0.6)).normalize();
  const pos = r.anchor.clone().addScaledVector(dir, 3.2).add(new THREE.Vector3(0, 0.9, 0));
  if (mode === 'walk') setMode('orbit');
  flyTo(pos, r.anchor.clone(), 700);
}

// ---------- photo mode (match photo) ----------
// Stand where a photo was taken and lay the photo over the render, so several photos from
// different angles line up with the same walls. The camera takes the photo's own lens (read from
// the file), starts from the best camera known (a saved or fitted one, else the scan frame taken
// nearest in time), and can be fitted exactly by clicking four or more matching points in the
// photo and the model. A crooked photo (roll) is turned upright on screen. photo-match.js has the
// record, camera-solve.js the maths.
function cameraHfov() { return hfovOf(camera.fov, camera.aspect || 1); }
function currentView(fov, from) {
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  const target = mode === 'walk' || camera.position.distanceTo(controls.target) < 0.3
    ? camera.position.clone().addScaledVector(dir, 2) : controls.target;
  return normalizeView({ position: camera.position.toArray(), target: target.toArray(), fov, from });
}
function photoAspect(ph) { return ph.w > 0 && ph.h > 0 ? ph.w / ph.h : 4 / 3; }
function cameraFound(ph) { return !!(ph && ph.view && FOUND_SOURCES.includes(ph.view.from)); }
const SOURCE_LABELS = { saved: 'lined up by eye', points: 'fitted to points', keyframe: 'from a scan frame', auto: 'placed automatically', position: 'from a numbered position', pin: 'not found yet', exif: 'lens only' };
function cameraLabel(ph) {
  const v = ph.view;
  if (!v || !FOUND_SOURCES.includes(v.from)) return ph.lens ? 'not found yet · lens ' + Math.round(ph.lens.hfov) + '°' : 'not found yet';
  return SOURCE_LABELS[v.from] + (v.fit ? ' · ' + v.fit.rmsPx.toFixed(1) + ' px' : '');
}
// The lens of a photo in its own pixels: from the file, else from a horizontal field of view.
function photoLens(ph, hfov) {
  if (ph.lens && Math.abs(ph.lens.w - ph.w) < 2 && Math.abs(ph.lens.h - ph.h) < 2) return ph.lens;
  return lensFromHfov(hfov || (ph.lens && ph.lens.hfov) || defaultHfov(photoAspect(ph)), ph.w || 4032, ph.h || 3024);
}
// The scan frame taken closest in time to a photo, as a view with the photo's lens.
function nearestFrameView(ph, hfov) {
  const ms = takenAtMs(ph.takenAt);
  for (const set of prop.cameraSets || []) {
    const near = nearestKeyframe(set, ms);
    if (!near) continue;
    const pose = keyframeModelPose(set, near.row);
    if (pose) return { view: viewFromPose(pose, hfov), gapMs: near.gapMs, set };
  }
  return null;
}
// `resume` (a remount's {hfov, position, target}) puts the camera straight back where it was;
// `opts.view` starts from a given camera (a numbered position).
async function startMatch(id, resume, opts = {}) {
  const ph = photoById(prop, id);
  if (!ph || !wrapEl) return;
  if (ph.kind === 'pano') { toast('A 360 panorama has no single viewpoint to match. Use it as the sky instead.', 'warn'); return; }
  if (ph.kind === 'document') { flyToSheet(id); return; }
  if (markup && markup.isOn()) markup.setOn(false);
  const token = mountId;
  try { if (await ensureCameraFacts(ph)) touch(); } catch (e) { /* no original bytes: the lens stays assumed */ }
  if (token !== mountId) return;
  endMatch();
  if (tool !== 'select') setTool('select');
  if (mode !== 'orbit') setMode('orbit');
  const aspect = photoAspect(ph);
  const lensHfov = ph.lens ? ph.lens.hfov : defaultHfov(aspect);
  let view = (resume && normalizeView({ ...resume, fov: resume.hfov })) || normalizeView(opts.view) || (cameraFound(ph) && normalizeView(ph.view)) || null;
  let start = view ? '' : 'pin';
  if (!view) { const near = nearestFrameView(ph, lensHfov); if (near) { view = near.view; start = 'frame ' + Math.round(near.gapMs / 60000); } }
  if (!view) view = normalizeView(ph.view && { ...ph.view, fov: lensHfov }) || (ph.pin && viewForPin(ph.pin, lensHfov)) || currentView(lensHfov);
  const box = document.createElement('div');
  box.className = 'v-match';
  box.innerHTML = '<div class="v-match-frame"><img alt=""><div class="v-match-dots"></div></div><div class="v-match-pip"><img alt=""><span></span></div><div class="v-match-model-dots"></div>';
  box.querySelector('.v-match-pip span').textContent = ph.name || '';
  for (const img of box.querySelectorAll('img')) img.src = ph.thumb || '';
  wrapEl.appendChild(box);
  // The view's own lens, given back when PHOTO MODE ends (carried across a remount by `resume`).
  const prevFov = resume && Number.isFinite(resume.prevFov) ? resume.prevFov : camera.fov, prevLens = resume ? resume.prevLens || null : lensPick;
  match = { prevFov, prevLens, id, aspect, hfov: resume ? resume.hfov : view.fov, roll: resume ? (resume.roll || 0) : (view.roll || 0), el: box, start, points: null, positionId: opts.positionId || null };
  photoUrl(id).then(url => { if (url && match && match.id === id && token === mountId) for (const img of box.querySelectorAll('img')) img.src = url; });
  box.querySelector('.v-match-frame').addEventListener('click', onMatchPhotoClick);
  controls.maxPolarAngle = MATCH_POLAR;
  applyMarkerVisibility();
  applyMatchFrame();
  flyTo(new THREE.Vector3(...view.position), new THREE.Vector3(...view.target), resume ? 0 : 700);
  renderInspector();
  setHint('PHOTO MODE: orbit, pan and zoom until the model lines up with the photo, or FIT WITH POINTS, then SAVE. Esc ends.');
}
function applyMatchFrame() {
  if (!match || !wrapEl || !camera) return;
  const W = wrapEl.clientWidth, H = wrapEl.clientHeight;
  if (!W || !H) return;
  const f = viewFrame(W, H, match.aspect, match.hfov);
  camera.fov = f.vfov; camera.updateProjectionMatrix();
  const frame = match.el.querySelector('.v-match-frame'), pip = match.el.querySelector('.v-match-pip');
  Object.assign(frame.style, { left: f.x + 'px', top: f.y + 'px', width: f.w + 'px', height: f.h + 'px' });
  const img = frame.querySelector('img');
  img.style.opacity = matchBeside ? 0 : matchOpacity;
  // A crooked photo is turned upright, so its edges line up with the level render.
  img.style.transform = match.roll ? `rotate(${-match.roll}deg)` : '';
  match.el.classList.toggle('beside', matchBeside);
  const picking = !!(match.points && match.points.mode === 'photo');
  frame.style.pointerEvents = picking ? 'auto' : 'none';
  frame.style.cursor = picking ? 'crosshair' : '';
  // Side by side: the photo in a card beside the frame it should match, at its own aspect.
  const pw = Math.min(W * 0.42, H * 0.5 * match.aspect);
  Object.assign(pip.style, { width: pw + 'px', height: pw / match.aspect + 'px' });
  drawMatchPhotoDots();
  requestRender(2);
}
// Screen offset in the frame (from its centre, y down) <-> photo pixel, through the roll.
function framePixel(dx, dy, rect, ph) {
  const a = (match.roll || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const px = dx * c - dy * s, py = dx * s + dy * c;
  return [(px / rect.width + 0.5) * ph.w, (py / rect.height + 0.5) * ph.h];
}
function pixelFrame(u, v, rect, ph) {
  const px = (u / ph.w - 0.5) * rect.width, py = (v / ph.h - 0.5) * rect.height;
  const a = -(match.roll || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return [px * c - py * s + rect.width / 2, px * s + py * c + rect.height / 2];
}
function onMatchPhotoClick(e) {
  if (!match || !match.points || match.points.mode !== 'photo') return;
  const ph = photoById(prop, match.id);
  const frame = match.el.querySelector('.v-match-frame'), rect = frame.getBoundingClientRect();
  const [u, v] = framePixel(e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2, rect, ph);
  if (u < 0 || v < 0 || u > ph.w || v > ph.h) return;
  match.points.pending = [u, v];
  match.points.mode = 'model';
  applyMatchFrame(); renderMatchPanel();
  setHint('PHOTO MODE: now click the same spot in the model.');
}
function addMatchModelPoint(e) {
  const hit = pick(e, { surfaceOnly: true, scans: true, ground: true, pins: false, notes: false });
  if (!hit) { toast('Click a surface of the model or the scan.', 'warn'); return; }
  const pts = match.points;
  pts.pairs.push({ img: pts.pending.map(x => Math.round(x * 10) / 10), world: hit.point.toArray().map(x => Math.round(x * 1e4) / 1e4) });
  pts.pending = null; pts.mode = 'photo';
  if (pts.pairs.length >= 4) solveMatchPoints();
  applyMatchFrame(); renderMatchPanel();
  setHint(pts.pairs.length >= 4 ? 'PHOTO MODE: fitted to ' + pts.pairs.length + ' points. Add more to check it, or SAVE.' : 'PHOTO MODE: pair ' + pts.pairs.length + ' of 4 placed. Click the next spot in the photo.');
}
function solveMatchPoints() {
  const ph = photoById(prop, match.id), pts = match.points;
  const lens = photoLens(ph, match.hfov);
  const init = lookAtPose(camera.position.toArray(), (controls.target).toArray(), match.roll || 0);
  const fit = solvePose(pts.pairs, lens, init, { solveFocal: !ph.lens && pts.pairs.length >= 6 });
  if (!fit) { pts.fit = null; toast('Those points do not fit one camera. Check each pair, or line the view up roughly by eye first.', 'warn'); return; }
  const v = viewFromPose(fit.pose, hfovOfLens({ ...fit.lens, w: lens.w }), Math.max(1, camera.position.distanceTo(controls.target)));
  pts.fit = { rmsPx: Math.round(fit.rmsPx * 10) / 10, n: pts.pairs.length, errors: fit.errors };
  match.hfov = v.fov; match.roll = v.roll || 0;
  flyTo(new THREE.Vector3(...v.position), new THREE.Vector3(...v.target), 0);
}
function drawMatchPhotoDots() {
  if (!match) return;
  const box = match.el.querySelector('.v-match-dots'), ph = photoById(prop, match.id);
  if (!box || !ph) return;
  const pts = match.points;
  if (!pts) { box.innerHTML = ''; return; }
  const frame = match.el.querySelector('.v-match-frame');
  const rect = { width: frame.clientWidth, height: frame.clientHeight };
  const list = pts.pairs.map((p, i) => [p.img, i + 1, pts.fit && pts.fit.errors ? pts.fit.errors[i] : null]);
  if (pts.pending) list.push([pts.pending, pts.pairs.length + 1, null]);
  box.innerHTML = list.map(([[u, v], n, err]) => { const [x, y] = pixelFrame(u, v, rect, ph);
    return `<i class="v-match-dot photo" style="left:${x}px;top:${y}px" title="${err != null ? err.toFixed(1) + ' px off' : ''}">${n}</i>`; }).join('');
}
function updateMatchMarkers() {
  if (!match || !match.points) return;
  const box = match.el.querySelector('.v-match-model-dots');
  const W = wrapEl.clientWidth, H = wrapEl.clientHeight;
  box.innerHTML = match.points.pairs.map((p, i) => {
    const q = new THREE.Vector3(...p.world).project(viewCamera());
    if (q.z > 1) return '';
    return `<i class="v-match-dot model" style="left:${((q.x + 1) / 2 * W).toFixed(0)}px;top:${((1 - q.y) / 2 * H).toFixed(0)}px">${i + 1}</i>`;
  }).join('');
}
function endMatch() {
  if (!match) return;
  match.el.remove();
  const before = match;
  match = null;
  // The view gets back the lens it had before PHOTO MODE took the photo's.
  if (camera) {
    lensPick = before.prevLens || null;
    camera.fov = lensPick ? vfovForLens(lensById(lensPick), camera.aspect || 1) : Number.isFinite(before.prevFov) ? before.prevFov : BASE_FOV;
    camera.updateProjectionMatrix();
  }
  placeLensFrame();
  if (controls) { controls.maxPolarAngle = mode === 'walk' ? controls.maxPolarAngle : ORBIT_POLAR; controls.update(); }
  applyMarkerVisibility();
  setHint('');
  renderInspector();
}
function saveMatchView() {
  const ph = match && photoById(prop, match.id);
  if (!ph) return endMatch();
  const pts = match.points;
  const fitted = pts && pts.fit && pts.pairs.length >= 4;
  const v = currentView(match.hfov, fitted ? 'points' : 'saved');
  if (match.roll) v.roll = match.roll;
  if (fitted) { v.fit = { rmsPx: pts.fit.rmsPx, n: pts.pairs.length }; v.pairs = pts.pairs; }
  ph.view = normalizeView(v);
  touch();
  buildCameraGlyph(ph);
  toast('Camera saved for "' + ph.name + '"' + (fitted ? ' (' + pts.fit.rmsPx + ' px average error over ' + pts.pairs.length + ' points)' : '') + '.', 'ok');
  renderInspector();
}
function viewLabel(ph) { return cameraLabel(ph); }
function renderMatchPanel() {
  const ph = photoById(prop, match.id);
  if (!ph) { endMatch(); return; }
  const pct = Math.round(matchOpacity * 100);
  const pts = match.points;
  const near = (prop.cameraSets || []).some(s => Object.keys(s.sessions || {}).length) && ph.takenAt ? nearestFrameView(ph, match.hfov) : null;
  const pos = ph.positionId && (prop.photoPositions || []).find(x => x.id === ph.positionId);
  const pairsHtml = pts ? `<div class="field"><label>Point pairs <b>${pts.pairs.length}${pts.pending ? ' + 1' : ''}</b></label>
      <div class="empty" style="margin:2px 0 6px">${pts.mode === 'photo' ? 'Click a sharp corner in the photo' : 'Now click the same spot in the model'}. Four pairs fit the camera; spread them out and use six or more to check it.</div>
      ${pts.fit ? `<div class="stat-line"><span>Average error</span><b>${pts.fit.rmsPx} px</b></div>` : ''}
      <div class="seg fill"><button class="seg-btn" data-pt-undo ${pts.pairs.length || pts.pending ? '' : 'disabled'}>UNDO POINT</button><button class="seg-btn" data-pt-clear ${pts.pairs.length ? '' : 'disabled'}>CLEAR</button></div></div>` : '';
  inspEl.innerHTML = `<h3>PHOTO MODE</h3>
    <div class="v-thumb big active"><img src="${escapeHtml(ph.thumb)}" alt=""></div>
    <div class="stat-line"><span>${escapeHtml(ph.name)}</span><b>${escapeHtml(cameraLabel(ph))}</b></div>
    ${ph.takenAt ? `<div class="stat-line"><span>Taken</span><b>${escapeHtml(ph.takenAt.replace('T', ' ').slice(0, 16))}</b></div>` : ''}
    ${ph.lens ? `<div class="stat-line"><span>Lens (from the photo file)</span><b>${ph.lens.f35 ? ph.lens.f35 + ' mm equiv. · ' : ''}${Math.round(ph.lens.hfov)}&deg;</b></div>` : ''}
    ${match.start && match.start.startsWith('frame') ? `<div class="empty" style="margin:4px 0">Started at the scan frame taken ${match.start.slice(6)} min from this photo.</div>` : ''}
    <div class="empty" style="margin:6px 0 12px">The photo sits in the frame its lens covers. Orbit, pan and zoom until walls, openings and fixtures line up, or fit the camera to points. Where they cannot line up, the model differs from the site.</div>
    <div class="field"><label>Show the photo</label><div class="seg fill">
      <button class="seg-btn ${matchBeside ? '' : 'active'}" data-match-layout="over">OVER</button>
      <button class="seg-btn ${matchBeside ? 'active' : ''}" data-match-layout="beside">SIDE BY SIDE</button></div></div>
    <div class="field" ${matchBeside ? 'hidden' : ''}><label>Photo opacity <b data-match-opv>${pct}%</b></label>
      <input type="range" min="0" max="1" step="0.05" value="${matchOpacity}" data-match-op></div>
    <div class="field"><label>Lens (horizontal field of view) <b data-match-fovv>${Math.round(match.hfov)}&deg;</b></label>
      <input type="range" min="${FOV_MIN}" max="${FOV_MAX}" step="1" value="${Math.round(match.hfov)}" data-match-fov ${ph.lens ? 'title="Set from the photo file"' : ''}></div>
    ${pairsHtml}
    <button class="btn ${pts ? '' : 'primary'}" data-match-points>${pts ? 'STOP PLACING POINTS' : 'FIT WITH POINTS'}</button>
    ${near ? '<button class="btn" data-match-frame>START AT NEAREST SCAN FRAME</button>' : ''}
    <button class="btn" data-match-auto title="Match the photo against the scan frames on this Mac">PLACE AUTOMATICALLY</button>
    <button class="btn primary" data-match-save>SAVE CAMERA FOR THIS PHOTO</button>
    ${cameraFound(ph) ? '<button class="btn" data-match-back>BACK TO SAVED CAMERA</button>' : ''}
    ${pos ? `<div class="stat-line"><span>Numbered position</span><b>${escapeHtml(positionLabel(pos))}</b></div>` : '<button class="btn" data-match-pos title="Keep this camera as a numbered position for before, rendering and after pictures">MAKE NUMBERED POSITION</button>'}
    <button class="btn" data-match-open>OPEN FULL SIZE</button>
    <button class="btn" data-match-done>DONE</button>`;
  inspEl.querySelectorAll('[data-match-layout]').forEach(b => b.onclick = () => { matchBeside = b.dataset.matchLayout === 'beside'; applyMatchFrame(); renderMatchPanel(); });
  const op = inspEl.querySelector('[data-match-op]');
  op.oninput = () => { matchOpacity = parseFloat(op.value); inspEl.querySelector('[data-match-opv]').textContent = Math.round(matchOpacity * 100) + '%'; applyMatchFrame(); };
  const fov = inspEl.querySelector('[data-match-fov]');
  fov.oninput = () => { match.hfov = parseFloat(fov.value); inspEl.querySelector('[data-match-fovv]').innerHTML = Math.round(match.hfov) + '&deg;'; applyMatchFrame(); };
  inspEl.querySelector('[data-match-points]').onclick = () => {
    match.points = match.points ? null : { pairs: ph.view && ph.view.from === 'points' && ph.view.pairs ? ph.view.pairs.map(p => ({ img: p.img.slice(), world: p.world.slice() })) : [], pending: null, mode: 'photo', fit: null };
    if (match.points && match.points.pairs.length >= 4) solveMatchPoints();
    if (match.points && matchOpacity < 0.35) matchOpacity = 0.6;
    if (match.points) matchBeside = false;
    applyMatchFrame(); renderMatchPanel(); updateMatchMarkers();
    if (!match.points) match.el.querySelector('.v-match-model-dots').innerHTML = '';
    setHint(match.points ? 'PHOTO MODE: click a sharp corner in the photo, then the same spot in the model.' : 'PHOTO MODE: orbit, pan and zoom until the model lines up with the photo, then SAVE.');
  };
  const undo = inspEl.querySelector('[data-pt-undo]'), clear = inspEl.querySelector('[data-pt-clear]');
  if (undo) undo.onclick = () => { if (pts.pending) { pts.pending = null; pts.mode = 'photo'; } else { pts.pairs.pop(); pts.fit = null; if (pts.pairs.length >= 4) solveMatchPoints(); } applyMatchFrame(); renderMatchPanel(); };
  if (clear) clear.onclick = () => { pts.pairs = []; pts.pending = null; pts.mode = 'photo'; pts.fit = null; applyMatchFrame(); renderMatchPanel(); };
  const nf = inspEl.querySelector('[data-match-frame]');
  if (nf) nf.onclick = () => { const n = nearestFrameView(ph, match.hfov); if (!n) return; match.roll = n.view.roll || 0; applyMatchFrame(); flyTo(new THREE.Vector3(...n.view.position), new THREE.Vector3(...n.view.target), 500); };
  inspEl.querySelector('[data-match-auto]').onclick = () => openAutoPlacement([ph.id]);
  inspEl.querySelector('[data-match-save]').onclick = saveMatchView;
  const back = inspEl.querySelector('[data-match-back]');
  if (back) back.onclick = () => {
    const v = normalizeView(ph.view);
    if (!v) return;
    match.hfov = v.fov; match.roll = v.roll || 0; applyMatchFrame();
    flyTo(new THREE.Vector3(...v.position), new THREE.Vector3(...v.target), 500);
    renderMatchPanel();
  };
  const mp = inspEl.querySelector('[data-match-pos]');
  if (mp) mp.onclick = () => { if (!cameraFound(ph)) saveMatchView(); makePositionFrom(ph.id); };
  inspEl.querySelector('[data-match-open]').onclick = () => openLightbox(ph.id);
  inspEl.querySelector('[data-match-done]').onclick = endMatch;
}

// ---------- pinned sheets: reading and opening ----------
function flyToSheet(id) {
  const r = pinObjs[id];
  if (!r) return;
  showMarkers('pins');
  const v = viewForSheet(r.place, BASE_FOV, camera.aspect || 1.6, 0.85);
  if (mode === 'walk') setMode('orbit');
  flyTo(new THREE.Vector3(...v.position), new THREE.Vector3(...v.target), 700);
}
async function openPinned(ph) {
  if (ph.kind !== 'document' || !isPdfDocument(ph)) return openLightbox(ph.id);
  const buf = await photoBytes(ph.id);
  if (!buf) { toast('The PDF file is missing from this browser.', 'error'); return; }
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }));
  const w = window.open(url, '_blank', 'noopener');
  if (!w) toast('The browser blocked the new tab. Allow pop-ups for Tiksi to open PDFs.', 'warn');
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}

// ---------- numbered photo positions ----------
// A camera fixed in the model and numbered like a section mark on a drawing. Each one collects
// the before photo, renderings of the current design from exactly that camera (RENDER ALL
// POSITIONS), and the after photo (positions.js).
function positionCanvas(pos, selected) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.beginPath(); ctx.arc(64, 64, 54, 0, Math.PI * 2);
  ctx.fillStyle = selected ? '#e8973a' : '#1f6fd1'; ctx.fill();
  ctx.lineWidth = 8; ctx.strokeStyle = '#ffffff'; ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = '700 ' + (pos.number > 99 ? 44 : 60) + 'px -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(pos.number), 64, 68);
  return c;
}
function buildPositionMarker(pos) {
  removePositionMarker(pos.id);
  const pose = poseFromView(pos.view);
  if (!pose || !positionRoot) return;
  const selected = !!(selection && selection.kind === 'position' && selection.id === pos.id);
  const before = picturesOf(prop, pos.id).before[0];
  const { lines, face } = frustumLines(pose, pos.view.fov, before ? photoAspect(before) : 4 / 3, 0.45, selected ? 0xe8973a : 0x1f6fd1, 0.95);
  face.userData = { kind: 'position', id: pos.id };
  const tex = sheetTexture(positionCanvas(pos, selected));
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: false, toneMapped: false }));
  tag.scale.set(0.045, 0.045, 1); tag.renderOrder = 995;
  tag.position.set(...pose.C);
  tag.userData = { kind: 'position', id: pos.id };
  const group = new THREE.Group();
  group.userData = { kind: 'position', id: pos.id };
  group.add(lines, face, tag);
  positionRoot.add(group);
  positionObjs[pos.id] = group;
  requestRender(2);
}
function removePositionMarker(id) {
  const g = positionObjs[id];
  if (!g) return;
  positionRoot && positionRoot.remove(g);
  g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  delete positionObjs[id];
}
function buildAllPositions() {
  for (const id of Object.keys(positionObjs)) removePositionMarker(id);
  for (const pos of prop.photoPositions || []) buildPositionMarker(pos);
}
function makePositionFrom(photoId) {
  const ph = photoById(prop, photoId);
  if (!ph || !cameraFound(ph)) { toast('Find the camera first: PHOTO MODE, then line it up or FIT WITH POINTS and SAVE.', 'warn'); return; }
  if (ph.positionId) { setSelection({ kind: 'position', id: ph.positionId }); return; }
  const room = ph.roomId && prop.rooms.find(r => r.id === ph.roomId);
  const pos = addPosition(prop, { id: uid('pos'), view: { ...ph.view, from: 'position' }, name: room ? room.name || '' : '', roomId: ph.roomId || '', fromPhoto: ph });
  touch();
  buildPositionMarker(pos);
  if (match) endMatch();
  setSelection({ kind: 'position', id: pos.id });
  toast('Numbered position ' + pos.number + ' made from "' + ph.name + '". RENDER ALL POSITIONS makes the design from here.', 'ok');
}
function viewFromPosition(id) {
  const pos = (prop.photoPositions || []).find(x => x.id === id);
  if (!pos) return;
  const pics = picturesOf(prop, id);
  const show = pics.after[pics.after.length - 1] || pics.before[0];
  if (show) { startMatch(show.id, null, { view: pos.view, positionId: id }); return; }
  if (mode === 'walk') setMode('orbit');
  flyTo(new THREE.Vector3(...pos.view.position), new THREE.Vector3(...pos.view.target), 700);
}
let renderingPositions = false;
// Render the current design at each position, from exactly its camera, and file the stills on it.
async function renderPositions(ids) {
  if (renderingPositions) return;
  const list = (prop.photoPositions || []).filter(p => !ids || ids.includes(p.id));
  if (!list.length) { toast('No numbered positions yet. Make one from a photo whose camera is found.', 'warn'); return; }
  renderingPositions = true;
  const token = mountId, made = [];
  try {
    for (const [i, pos] of list.entries()) {
      if (token !== mountId) return;
      setHint('Rendering position ' + pos.number + ' (' + (i + 1) + ' of ' + list.length + ')…');
      const { width, height } = renderSize(prop, pos, 2400);
      const blob = await renderStillBlob({ width, height, quality: quality(), annotations: false, view: pos.view });
      if (token !== mountId) return;
      const now = new Date();
      const file = new File([blob], renderingName(pos, now) + '.png', { type: 'image/png' });
      const rec = await addPhotoFromFile(prop, file, { source: 'rendering', positionId: pos.id, role: 'rendering', renderedAt: now.toISOString(), view: { ...pos.view, from: 'position' } });
      rec.roomId = pos.roomId || '';
      made.push(rec);
    }
    touch();
    toast('Rendered ' + made.length + ' position' + (made.length === 1 ? '' : 's') + '. The renderings are in PHOTOS and on each position.', 'ok');
  } catch (e) {
    // What was rendered before the stop is kept; say which positions still have no rendering.
    if (made.length) touch();
    const left = list.slice(made.length).map(p => p.number);
    toast('Rendering stopped: ' + e.message + (made.length ? ' Rendered: ' + made.length + '.' : '') + ' Not rendered: position' + (left.length === 1 ? ' ' : 's ') + left.join(', ') + '.', 'error', 12000);
  } finally {
    renderingPositions = false;
    if (token === mountId) { setHint(''); renderInspector(); }
  }
}
function positionsListHtml() {
  const list = prop.photoPositions || [];
  if (!list.length) return '';
  return `<h3 style="margin-top:14px">PHOTO POSITIONS</h3>` + list.map(pos => {
    const pics = picturesOf(prop, pos.id), thumb = (pics.after[0] || pics.rendering[pics.rendering.length - 1] || pics.before[0] || {}).thumb || '';
    return `<div class="v-pin-row">
      ${thumb ? `<img src="${escapeHtml(thumb)}" alt="">` : '<i class="v-pos-chip"></i>'}
      <span class="v-pin-name"><b class="v-pos-num">${pos.number}</b> ${escapeHtml(pos.name || '')} <span class="muted">${pics.before.length}/${pics.rendering.length}/${pics.after.length}</span></span>
      <button class="btn small" data-pos-open="${escapeHtml(pos.id)}" title="Show this position's pictures">OPEN</button>
      <button class="btn small" data-pos-view="${escapeHtml(pos.id)}" title="Stand at this position">VIEW</button>
    </div>`; }).join('') + `<div class="empty" style="margin:4px 0 6px">Counts are before / renderings / after.</div>
    <button class="btn" data-pos-render-all>RENDER ALL POSITIONS</button>`;
}
function bindPositionsList(root) {
  root.querySelectorAll('[data-pos-open]').forEach(b => b.onclick = () => setSelection({ kind: 'position', id: b.dataset.posOpen }));
  root.querySelectorAll('[data-pos-view]').forEach(b => b.onclick = () => viewFromPosition(b.dataset.posView));
  const all = root.querySelector('[data-pos-render-all]');
  if (all) all.onclick = () => renderPositions(null);
}

// ---------- scan cameras (Polycam raw export) ----------
// IMPORT POLYCAM CAMERAS reads every keyframe's camera from a Polycam "raw data" export folder
// (cameras/*.json). Each tracking session is then lined up with the model once, from the
// keyframes' depth maps (LINE UP WITH THE MODEL), after which photos start at the scan frame taken
// nearest in time, sharp frames can be added as ready-placed photos, and the automatic
// placement helper on this Mac can match photos against them.
function pickFolder() {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file'; input.webkitdirectory = true; input.multiple = true;
    input.onchange = () => resolve(Array.from(input.files || []));
    input.click();
  });
}
function polycamIndex(files) {
  const map = new Map();
  let root = '';
  for (const f of files) {
    const rel = f.webkitRelativePath || f.name, parts = rel.split('/');
    const dir = parts[parts.length - 2], stem = parts[parts.length - 1].replace(/\.[^.]+$/, '');
    if (!['cameras', 'images', 'depth', 'confidence', 'corrected_cameras', 'corrected_images'].includes(dir)) continue;
    root = root || parts.slice(0, -2).join('/');
    const rec = map.get(stem) || {}; map.set(stem, rec);
    const key = { cameras: 'camera', corrected_cameras: 'corrected', images: 'image', corrected_images: 'correctedImage', depth: 'depth', confidence: 'confidence' }[dir];
    if (key) rec[key] = f;
  }
  return { name: root || 'Polycam export', files: map };
}
async function importPolycamCameras() {
  const files = await pickFolder();
  if (!files.length) return;
  const idx = polycamIndex(files);
  const stems = [...idx.files.keys()].filter(k => idx.files.get(k).camera || idx.files.get(k).corrected).sort();
  if (!stems.length) { toast('No cameras/ folder in that folder. Choose the folder of a Polycam raw data export (it holds cameras, images and depth).', 'warn'); return; }
  setHint('Reading ' + stems.length + ' scan cameras…');
  const rows = [];
  for (let i = 0; i < stems.length; i += 200) {
    const part = await Promise.all(stems.slice(i, i + 200).map(async stem => {
      const f = idx.files.get(stem);
      // Polycam's own globally corrected cameras, when it wrote them, are better than the raw ones.
      try { return keyframeRow(JSON.parse(await (f.corrected || f.camera).text()), stem); } catch (e) { return null; }
    }));
    rows.push(...part.filter(Boolean));
  }
  setHint('');
  if (!rows.length) { toast('None of those camera files could be read.', 'error'); return; }
  const set = { id: uid('cams'), name: idx.name.split('/').pop() || 'Polycam cameras', source: 'polycam', importedAt: new Date().toISOString(), folder: idx.name, exportPath: '', sessions: {}, keyframes: rows };
  prop.cameraSets = prop.cameraSets || [];
  prop.cameraSets.push(set);
  polycamFolder = idx;
  touch(); renderInspector();
  const segs = segmentsOf(set);
  toast('Read ' + rows.length + ' scan cameras in ' + segs.length + ' tracking session' + (segs.length === 1 ? '' : 's') + '. Next: LINE UP WITH THE MODEL.', 'ok');
}
async function ensureFolderFor(set) {
  if (polycamFolder && polycamFolder.name === set.folder) return polycamFolder;
  toast('Choose the Polycam export folder "' + set.folder + '" again: the browser does not keep folder access between visits.', 'info');
  const files = await pickFolder();
  if (!files.length) return null;
  const idx = polycamIndex(files);
  if (!idx.files.size) { toast('That folder is not a Polycam raw data export.', 'warn'); return null; }
  polycamFolder = idx;
  return idx;
}
// Points on the model's surfaces, in model coordinates: from the scans when any are loaded (their
// vertices are dense), else area-weighted samples of the plan's walls and floors.
function sampleModelPoints(limit = 160000) {
  const out = [], v = new THREE.Vector3();
  const take = (obj, every) => {
    const pos = obj.geometry && obj.geometry.getAttribute('position');
    if (!pos) return;
    obj.updateWorldMatrix(true, false);
    for (let i = 0; i < pos.count; i += every) { v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld); out.push([v.x, v.y, v.z]); }
  };
  const scans = [];
  if (scanRoot) scanRoot.traverse(o => { if ((o.isMesh || o.isPoints) && !o.userData.pickBox && !o.userData.helper && o.geometry) scans.push(o); });
  const total = scans.reduce((n, o) => n + (o.geometry.getAttribute('position')?.count || 0), 0);
  if (total > 5000) { for (const o of scans) take(o, Math.max(1, Math.ceil(total / limit))); return { points: out, from: 'scan' }; }
  const tris = [];
  if (modelGroup) modelGroup.traverse(o => { if (o.isMesh && o.visible !== false && o.geometry) tris.push(o); });
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let area = 0;
  const all = [];
  for (const o of tris) {
    o.updateWorldMatrix(true, false);
    const g = o.geometry, pos = g.getAttribute('position'), index = g.index;
    const n = index ? index.count / 3 : pos.count / 3;
    for (let t = 0; t < n; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3, i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1, i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(o.matrixWorld); b.fromBufferAttribute(pos, i1).applyMatrix4(o.matrixWorld); c.fromBufferAttribute(pos, i2).applyMatrix4(o.matrixWorld);
      const ar = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).length() / 2;
      if (ar > 1e-6) { all.push([a.toArray(), b.toArray(), c.toArray(), ar]); area += ar; }
    }
  }
  const density = Math.min(400, limit / (area || 1));
  for (const [p0, p1, p2, ar] of all) {
    const k = Math.max(0, Math.round(ar * density));
    for (let i = 0; i < k; i++) {
      let r1 = Math.random(), r2 = Math.random();
      if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
      out.push([0, 1, 2].map(j => p0[j] + r1 * (p1[j] - p0[j]) + r2 * (p2[j] - p0[j])));
    }
  }
  return { points: out, from: 'plan' };
}
// The first scan's placement in the model (row-major), as a starting guess: a Polycam mesh export
// shares its frame with the keyframe cameras of its first session.
function scanPlacementMatrix() {
  for (const s of prop.scans) {
    const o = scanObjs[s.id];
    if (!o) continue;
    o.updateWorldMatrix(true, false);
    const e = o.matrixWorld.elements;
    return [e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14], 0, 0, 0, 1];
  }
  return null;
}
// What the scan sessions are lined up against, and the first guess at their placement. The
// result is saved and places the photo cameras, so it is computed from every scan of the
// property, hidden ones too, exactly as when opening MODEL loaded them all: the scans that are
// not loaded yet are loaded first (and stay hidden).
async function lineUpModel() {
  const token = mountId;
  if (prop.scans.some(s => !scanObjs[s.id] && (!scanState[s.id] || scanState[s.id] === 'hidden' || scanState[s.id] === 'loading'))) {
    setHint('Loading the scans to line up against…');
    await loadScans(true);
    if (token !== mountId) return null;
    setHint('');
  }
  // A device that loads a scan reduced, or not at all, would compute (and save) a different
  // answer from the same data: the line-up is left to a device that loads everything.
  const reduced = prop.scans.filter(s => scanState[s.id] === 'too-large' || (scanObjs[s.id] && scanStats(scanObjs[s.id]).reducedForDevice));
  if (reduced.length) {
    toast('Line the sessions up on a computer. This device loads ' + reduced.map(s => s.name).join(', ') + ' reduced or not at all, and the result would differ.', 'warn', 9000);
    return null;
  }
  return { ...sampleModelPoints(), init: scanPlacementMatrix() };
}
// For the browser checks: what a line-up would be computed against right now.
export async function lineUpSource() {
  if (!scene || !prop) return null;
  const model = await lineUpModel();
  return model && { from: model.from, points: model.points.length, placed: !!model.init };
}
async function lineUpSessions(setId) {
  const set = (prop.cameraSets || []).find(s => s.id === setId);
  if (!set) return;
  const folder = await ensureFolderFor(set);
  if (!folder) return;
  const token = mountId;
  const model = await lineUpModel();
  if (token !== mountId || !model) return;
  if (model.points.length < 500) { toast('The model has too little surface to line the scan up against. Load the scan or draw the plan first.', 'warn'); return; }
  const report = [];
  const inits = [model.init].filter(Boolean);
  // Larger sessions first: once one is lined up, its placement is a starting guess for the rest.
  const segs = segmentsOf(set).sort((a, b) => set.keyframes.filter(r => r[KF.seg] === b).length - set.keyframes.filter(r => r[KF.seg] === a).length);
  for (const seg of segs) {
    const rows = set.keyframes.filter(r => r[KF.seg] === seg && folder.files.get(r[KF.stem]) && folder.files.get(r[KF.stem]).depth);
    if (rows.length < 3) { report.push('session ' + seg + ': no depth maps'); continue; }
    setHint('Lining up scan session ' + seg + ' (' + rows.length + ' frames)…');
    await new Promise(r => setTimeout(r, 30));
    const pick = Array.from({ length: Math.min(36, rows.length) }, (_, i) => rows[Math.floor(i * rows.length / Math.min(36, rows.length))]);
    const pts = [];
    for (const row of pick) {
      const f = folder.files.get(row[KF.stem]);
      try {
        const depth = await decodePng16(new Uint8Array(await f.depth.arrayBuffer()));
        const conf = f.confidence ? await decodePng16(new Uint8Array(await f.confidence.arrayBuffer())) : null;
        pts.push(...depthPoints(row, depth, conf, 6));
      } catch (e) { /* a damaged depth map is skipped */ }
    }
    if (token !== mountId) return;
    const r = alignSession(pts, model.points, inits.length ? inits : null);
    if (r && r.inliers >= 0.6) inits.push(r.matrix);
    if (!r || r.inliers < 0.35) { report.push('session ' + seg + ': could not line up' + (r ? ' (' + Math.round(r.inliers * 100) + '% of points on the model)' : '')); continue; }
    set.sessions[String(seg)] = { matrix: r.matrix, method: r.method, inliers: r.inliers, fitM: r.fitM };
    report.push('session ' + seg + ': ' + Math.round(r.inliers * 100) + '% of points within 5 cm, ' + (r.fitM * 100).toFixed(1) + ' cm average');
  }
  setHint('');
  touch(); renderInspector();
  toast('Scan sessions lined up against the ' + model.from + ': ' + report.join('; ') + '.', report.some(x => x.includes('could not')) ? 'warn' : 'ok', 12000);
}
async function addSharpFrames(setId, max = 40) {
  const set = (prop.cameraSets || []).find(s => s.id === setId);
  if (!set) return;
  const folder = await ensureFolderFor(set);
  if (!folder) return;
  const lined = { ...set, keyframes: set.keyframes.filter(r => set.sessions[String(r[KF.seg])] && folder.files.get(r[KF.stem]) && folder.files.get(r[KF.stem]).image) };
  if (!lined.keyframes.length) { toast('Line the scan sessions up with the model first.', 'warn'); return; }
  const every = Math.max(1, Math.ceil(lined.keyframes.length / max));
  const rows = sharpKeyframes(lined, every).slice(0, max);
  const have = new Set(prop.photos.filter(p => p.source === 'polycam-keyframe').map(p => p.name));
  let added = 0;
  for (const row of rows) {
    const name = 'Scan frame ' + row[KF.stem];
    if (have.has(name)) continue;
    const f = folder.files.get(row[KF.stem]);
    const pose = keyframeModelPose(set, row), lens = keyframeLens(row);
    const hfov = hfovOfLens(lens);
    try {
      const rec = await addPhotoFromFile(prop, new File([f.image], name + '.jpg', { type: 'image/jpeg' }),
        { source: 'polycam-keyframe', view: { ...viewFromPose(pose, hfov), from: 'keyframe', fit: { rmsPx: 0, n: 0 } } });
      rec.lens = { ...lens, hfov, vfov: 2 * Math.atan(lens.h / (2 * lens.fy)) * 180 / Math.PI, source: 'polycam' };
      if (row[KF.t]) rec.takenAt = new Date(row[KF.t]).toISOString();
      buildCameraGlyph(rec);
      added++;
    } catch (e) { console.warn('scan frame', e); }
  }
  touch(); renderInspector();
  toast('Added ' + added + ' sharp scan frames as photos, each with its camera. They show as orange pyramids in the model.', 'ok');
}
function camerasPanelHtml() {
  const sets = prop.cameraSets || [];
  const rows = sets.map(set => {
    const segs = segmentsOf(set), lined = segs.filter(s => set.sessions[String(s)]);
    return `<div class="v-cams" data-set="${escapeHtml(set.id)}">
      <div class="stat-line"><span>${escapeHtml(set.name)}</span><b>${set.keyframes.length} frames</b></div>
      <div class="stat-line"><span>Sessions lined up</span><b>${lined.length} of ${segs.length}</b></div>
      ${segs.map(s => { const x = set.sessions[String(s)]; return `<div class="stat-line small"><span>Session ${s}</span><b>${x ? Math.round(x.inliers * 100) + '% · ' + fmtLen(x.fitM) : 'not yet'}</b></div>`; }).join('')}
      <div class="field"><label>Folder on this Mac (for automatic placement)</label><input type="text" data-cams-path placeholder="/Users/…/Source media/keyframes" value="${escapeHtml(set.exportPath || '')}"></div>
      <button class="btn" data-cams-align>LINE UP WITH THE MODEL</button>
      <button class="btn" data-cams-frames ${lined.length ? '' : 'disabled'}>ADD SHARP FRAMES AS PHOTOS</button>
      <button class="btn danger small" data-cams-del>REMOVE THESE CAMERAS</button>
    </div>`;
  }).join('');
  const unplaced = prop.photos.filter(p => p.kind === 'photo' && p.source !== 'rendering' && p.source !== 'polycam-keyframe' && !cameraFound(p)).length;
  return `<h3 style="margin-top:14px">SCAN CAMERAS</h3>
    <div class="empty" style="margin-bottom:6px">A Polycam raw data export records the camera of every scan frame. Lined up with the model, it places photos taken during the scan.</div>
    ${rows}
    <button class="btn" data-cams-import>IMPORT POLYCAM CAMERAS</button>
    ${sets.length ? `<button class="btn" data-auto-all ${unplaced ? '' : 'disabled'}>PLACE ${unplaced} PHOTO${unplaced === 1 ? '' : 'S'} AUTOMATICALLY</button>` : ''}`;
}
function bindCamerasPanel(root) {
  const imp = root.querySelector('[data-cams-import]');
  if (imp) imp.onclick = () => importPolycamCameras();
  root.querySelectorAll('[data-set]').forEach(box => {
    const id = box.dataset.set, set = prop.cameraSets.find(s => s.id === id);
    box.querySelector('[data-cams-align]').onclick = () => lineUpSessions(id);
    box.querySelector('[data-cams-frames]').onclick = () => addSharpFrames(id);
    box.querySelector('[data-cams-path]').onchange = e => { set.exportPath = e.target.value.trim(); touch(); };
    box.querySelector('[data-cams-del]').onclick = () => { prop.cameraSets = prop.cameraSets.filter(s => s.id !== id); touch(); renderInspector(); };
  });
  const all = root.querySelector('[data-auto-all]');
  if (all) all.onclick = () => openAutoPlacement(prop.photos.filter(p => p.kind === 'photo' && p.source !== 'rendering' && p.source !== 'polycam-keyframe' && !cameraFound(p)).map(p => p.id));
}

// ---------- automatic placement (local helper) ----------
// Sends photos to the photo placement helper on this Mac (server/photo_placement.py), which
// matches them against the scan frames and solves each camera. Results are applied at once and
// can be checked in PHOTO MODE or undone.
let autoUndo = [];
async function placementApi(path, options = {}) {
  const cap = await fetch('/api/photo-placement/capabilities', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
  if (!cap) throw new Error('Automatic placement runs in the Tiksi app on this Mac (the local server). It is not available here.');
  if (!cap.available) throw new Error((cap.reason || 'The placement helper is not installed.') + (cap.install ? ' Install it with: ' + cap.install : ''));
  const headers = { 'Content-Type': 'application/json', ...(cap.token ? { 'X-Tiksi-Token': cap.token } : {}) };
  const res = await fetch('/api/photo-placement' + path, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || ('the helper answered ' + res.status));
  return body;
}
async function photoForHelper(ph) {
  const buf = await photoBytes(ph.id);
  if (!buf) throw new Error('its original file is missing');
  const bmp = await createImageBitmap(new Blob([buf], { type: ph.mime || 'image/jpeg' }), { imageOrientation: 'from-image' });
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close && bmp.close();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const lens = photoLens(ph), k = c.width / (ph.w || c.width);
  return { id: ph.id, name: ph.name, jpeg: btoa(bin), w: c.width, h: c.height, fx: lens.fx * k, fy: lens.fy * k, cx: lens.cx * k, cy: lens.cy * k, takenAt: ph.takenAt || null };
}
async function openAutoPlacement(ids) {
  const set = (prop.cameraSets || []).find(s => Object.keys(s.sessions || {}).length);
  if (!set) { toast('Import the Polycam cameras and LINE UP WITH THE MODEL first (SCAN CAMERAS, with nothing selected).', 'warn'); if (match) endMatch(); setSelection(null); return; }
  if (!set.exportPath) { toast('Fill in the Polycam folder on this Mac under SCAN CAMERAS, so the helper can read the scan frames.', 'warn'); if (match) endMatch(); setSelection(null); return; }
  const photos = ids.map(id => photoById(prop, id)).filter(p => p && p.kind === 'photo').slice(0, 50);
  if (!photos.length) return;
  const token = mountId;
  try {
    setHint('Preparing ' + photos.length + ' photo' + (photos.length === 1 ? '' : 's') + ' for automatic placement…');
    const payload = [];
    for (const ph of photos) { try { await ensureCameraFacts(ph); payload.push(await photoForHelper(ph)); } catch (e) { toast('Skipped "' + ph.name + '": ' + e.message, 'warn'); } }
    const sessions = Object.fromEntries(Object.entries(set.sessions).map(([k, v]) => [k, v.matrix]));
    const job = await placementApi('/jobs', { method: 'POST', body: JSON.stringify({ exportDir: set.exportPath, sessions, photos: payload, options: { stride: 4 } }) });
    let state = job;
    while (!['done', 'failed', 'cancelled'].includes(state.status)) {
      await new Promise(r => setTimeout(r, 2000));
      if (token !== mountId) return;
      state = await placementApi('/jobs/' + encodeURIComponent(job.id));
      const p = state.progress || {};
      setHint('Automatic placement: ' + (p.stage || state.status) + (p.total ? ' (' + (p.done || 0) + ' of ' + p.total + ')' : '') + '…');
    }
    setHint('');
    if (state.status !== 'done') throw new Error(state.error || 'the helper stopped');
    autoUndo = [];
    let ok = 0;
    const failed = [];
    for (const r of state.results || []) {
      const ph = photoById(prop, r.id);
      if (!ph) continue;
      if (!r.ok) { failed.push(ph.name + ' (' + (r.reason || 'no match') + ')'); continue; }
      const pose = poseFromMatrix(r.pose);
      if (!pose) { failed.push(ph.name); continue; }
      autoUndo.push({ id: ph.id, view: ph.view ? JSON.parse(JSON.stringify(ph.view)) : null });
      ph.view = normalizeView({ ...viewFromPose(pose, hfovOfLens({ fx: r.fx, w: r.w })), from: 'auto', fit: { rmsPx: r.rmsPx, n: r.inliers } });
      buildCameraGlyph(ph);
      ok++;
    }
    touch(); renderInspector();
    toast('Placed ' + ok + ' of ' + photos.length + ' photo' + (photos.length === 1 ? '' : 's') + ' automatically. Check each in PHOTO MODE.' + (failed.length ? ' Not placed: ' + failed.join('; ') + '.' : ''), ok ? 'ok' : 'warn', 15000);
  } catch (e) {
    setHint('');
    toast('Automatic placement: ' + e.message, 'error', 12000);
  }
}
function undoAutoPlacement() {
  for (const u of autoUndo) { const ph = photoById(prop, u.id); if (!ph) continue; if (u.view) ph.view = u.view; else delete ph.view; buildCameraGlyph(ph); }
  autoUndo = [];
  touch(); renderInspector();
}

// ---------- notes ----------
// A note is text pinned to a point in the model: right-click a surface and ADD NOTE HERE, or
// use the NOTE tool. It draws like a photo pin (anchor dot, leader, a card that stays
// legible from any distance), as a sticky note carrying its text. Notes live on the property
// (`notePins`) and link to the room and wall they sit on, as pinned photos do.
const NOTE_FONT = '500 30px -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const NOTE_W = 300, NOTE_LINE = 38, NOTE_INSET = 20, NOTE_PAD = 24, NOTE_MAX_LINES = 6;
function noteById(id) { return prop.notePins.find(n => n.id === id) || null; }
function noteLines(ctx, text, width) {
  const lines = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (let word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? line + ' ' + word : word;
      if (ctx.measureText(next).width <= width) { line = next; continue; }
      if (line) lines.push(line);
      // A word wider than the card is cut where it overflows.
      while (word.length > 1 && ctx.measureText(word).width > width) {
        let k = word.length - 1;
        while (k > 1 && ctx.measureText(word.slice(0, k)).width > width) k--;
        lines.push(word.slice(0, k));
        word = word.slice(k);
      }
      line = word;
    }
    lines.push(line);
  }
  while (lines.length > 1 && !lines[lines.length - 1]) lines.pop();
  if (lines.length > NOTE_MAX_LINES) {
    lines.length = NOTE_MAX_LINES;
    let last = lines[NOTE_MAX_LINES - 1];
    while (last && ctx.measureText(last + '…').width > width) last = last.slice(0, -1);
    lines[NOTE_MAX_LINES - 1] = last + '…';
  }
  return lines;
}
function noteCanvas(note, selected) {
  const c = document.createElement('canvas');
  let ctx = c.getContext('2d');
  ctx.font = NOTE_FONT;
  const inner = NOTE_W - NOTE_INSET * 2;
  const empty = !String(note.text || '').trim();
  const lines = empty ? ['(empty note)'] : noteLines(ctx, note.text, inner);
  const H = NOTE_INSET * 2 + lines.length * NOTE_LINE;
  c.width = NOTE_W + NOTE_PAD * 2; c.height = H + NOTE_PAD * 2;
  ctx = c.getContext('2d');   // resizing reset the context state
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 7;
  ctx.fillStyle = '#ffd23c';
  ctx.beginPath();
  // A sticky note with its bottom right corner folded up.
  const x0 = NOTE_PAD, y0 = NOTE_PAD, x1 = NOTE_PAD + NOTE_W, y1 = NOTE_PAD + H, fold = 26;
  ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y1 - fold); ctx.lineTo(x1 - fold, y1); ctx.lineTo(x0, y1); ctx.closePath();
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#d9a922';
  ctx.beginPath(); ctx.moveTo(x1, y1 - fold); ctx.lineTo(x1 - fold, y1 - fold); ctx.lineTo(x1 - fold, y1); ctx.closePath(); ctx.fill();
  if (selected) {
    ctx.strokeStyle = '#e8973a'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y1 - fold); ctx.lineTo(x1 - fold, y1); ctx.lineTo(x0, y1); ctx.closePath(); ctx.stroke();
  }
  ctx.font = NOTE_FONT;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = empty ? 'rgba(42,36,16,0.45)' : '#2a2410';
  lines.forEach((line, i) => ctx.fillText(line, x0 + NOTE_INSET, y0 + NOTE_INSET + NOTE_LINE * (i + 0.5)));
  return c;
}
// A note is a sticky note stuck flat on its surface, `size` metres wide (0.3 m unless set).
function notePlacement(note, aspect) {
  const width = note.size > 0 ? note.size : 0.3;
  const long = aspect >= 1 ? width : width / aspect;
  return sheetPlacement({ kind: 'note', w: aspect, h: 1, pin: { x: note.x, y: note.y, z: note.z, nx: note.nx, ny: note.ny, nz: note.nz, size: long, turn: note.turn, wall: note.wall } }, prop.walls);
}
function buildNote(note) {
  removeNote(note.id);
  const canvas = noteCanvas(note, !!(selection && selection.kind === 'note' && selection.id === note.id));
  const aspect = canvas.width / canvas.height;
  const place = notePlacement(note, aspect);
  if (!place) return;
  const group = new THREE.Group();
  group.userData = { kind: 'note', id: note.id };
  const sheet = sheetMesh(canvas, 'note', note.id);
  sheet.material.transparent = true;   // the folded corner and the shadow are see-through
  placeSheet(sheet, place);
  group.add(sheet);
  noteRoot.add(group);
  noteObjs[note.id] = { group, sprite: sheet, aspect, place,
    anchor: new THREE.Vector3(place.centre.x, place.centre.y, place.centre.z), normal: new THREE.Vector3(place.normal.x, place.normal.y, place.normal.z) };
  requestRender(2);
}
function redrawNoteCard(id) {
  const note = noteRoot && noteById(id), rec = noteObjs[id];
  if (!note || !rec) return;
  buildNote(note);
}
function removeNote(id) {
  const rec = noteObjs[id];
  if (!rec) return;
  noteRoot.remove(rec.group);
  rec.sprite.material.map.dispose(); rec.sprite.material.dispose(); rec.sprite.geometry.dispose();
  delete noteObjs[id];
}
function updateNotes() { /* flat notes sit still */ }
function buildAllNotes() {
  for (const id of Object.keys(noteObjs)) removeNote(id);
  for (const n of prop.notePins) buildNote(n);
}
function noteWhere(note) {
  const room = note.roomId && prop.rooms.find(r => r.id === note.roomId);
  return room ? (room.name || 'the room') : '';
}
// The NOTE tool: a click on a surface opens the note editor there (or moves the note being moved).
function startNoteMode(moveId) {
  showMarkers('notes');
  movingNoteId = moveId || null;
  setTool('note');
}
function noteHint() {
  const n = movingNoteId && noteById(movingNoteId);
  return n ? 'MOVE NOTE: click where the note belongs. Esc stops.' : 'NOTE: click a surface to pin a note there (or right-click anywhere). Esc stops.';
}
function placeNote(e) {
  const hit = pick(e, { ground: true, surfaceOnly: true, scans: true });
  if (!hit) { toast('Click a surface: a wall, floor, scan or the ground.', 'warn'); return; }
  const moving = movingNoteId && noteById(movingNoteId);
  if (moving) {
    delete moving.wall; delete moving.turn;
    Object.assign(moving, anchorOf(hit));
    moving.roomId = ''; moving.elementIds = [];
    linkPinToPlan(moving, hit);
    touch();
    buildNote(moving);
    movingNoteId = null;
    setTool('select');
    setSelection({ kind: 'note', id: moving.id });
    toast('Note moved' + (noteWhere(moving) ? ' to ' + noteWhere(moving) : '') + '.', 'ok');
    return;
  }
  openNoteEditor({ hit, at: { x: e.clientX, y: e.clientY } });
}
function anchorOf(hit) {
  const pin = surfacePin(hit, 0);
  const out = { x: pin.x, y: pin.y, z: pin.z, nx: pin.nx, ny: pin.ny, nz: pin.nz, wall: pin.wall, turn: pin.turn };
  if (!out.wall) delete out.wall;
  if (out.turn === undefined) delete out.turn;
  return out;
}
function addNote(hit, text) {
  const note = Object.assign({ id: uid('note'), text, roomId: '', elementIds: [], createdAt: new Date().toISOString() }, anchorOf(hit));
  // Where a note lands says where it belongs, as for a photo pin: the room and wall there.
  linkPinToPlan(note, hit);
  prop.notePins.push(note);
  showMarkers('notes');
  touch();
  buildNote(note);
  if (tool === 'note') setTool('select');
  setSelection({ kind: 'note', id: note.id });
  toast('Note pinned' + (noteWhere(note) ? ' in ' + noteWhere(note) : '') + (fieldLayout() ? '. Tap it to edit or delete it.' : '. Right-click it to edit, move or delete.'), 'ok');
  return note;
}
function deleteNote(id) {
  const note = noteById(id);
  if (!note) return;
  prop.notePins = prop.notePins.filter(n => n.id !== id);
  removeNote(id);
  touch();
  if (selection && selection.kind === 'note' && selection.id === id) setSelection(null);
  else { renderInspector(); requestRender(2); }
  toast('Note deleted.', 'ok');
}
function flyToNote(id) {
  showMarkers('notes');
  flyToMarker(noteObjs[id]);
}

// The note editor floats where the note goes. Enter saves, Shift+Enter starts a new line.
function openNoteEditor(opts) {
  closeNoteEditor();
  closeContextMenu();
  const note = opts.note || null;
  const box = document.createElement('div');
  box.className = 'v-note-edit';
  box.innerHTML = `<label>${note ? 'EDIT NOTE' : 'NEW NOTE'}</label>
    <textarea rows="3" maxlength="2000" placeholder="Type the note. Enter saves; Shift+Enter adds a line."></textarea>
    <div class="v-note-actions">${note && fieldLayout() ? '<button class="btn small danger" data-delete>DELETE</button>' : ''}<button class="btn small" data-cancel>CANCEL</button><button class="btn small primary" data-save>${note ? 'SAVE' : 'PIN NOTE'}</button></div>`;
  wrapEl.appendChild(box);
  const rect = wrapEl.getBoundingClientRect();
  const x = THREE.MathUtils.clamp(opts.at.x - rect.left + 12, 8, Math.max(8, rect.width - box.offsetWidth - 8));
  const y = THREE.MathUtils.clamp(opts.at.y - rect.top + 12, 8, Math.max(8, rect.height - box.offsetHeight - 8));
  box.style.left = x + 'px'; box.style.top = y + 'px';
  const ta = box.querySelector('textarea');
  ta.value = note ? note.text || '' : '';
  noteEditor = box;
  const save = () => {
    const text = ta.value.trim();
    closeNoteEditor();
    if (note) {
      if (text === (note.text || '')) return;
      if (!text) { toast('A note needs text; DELETE NOTE removes it.', 'warn'); return; }
      note.text = text; note.updatedAt = new Date().toISOString();
      touch(); redrawNoteCard(note.id); renderInspector();
      return;
    }
    if (text) addNote(opts.hit, text);
  };
  ta.onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeNoteEditor(); }
  };
  box.querySelector('[data-save]').onclick = save;
  box.querySelector('[data-cancel]').onclick = closeNoteEditor;
  // The phone layout has no right-click menu and no inspector: deleting is here.
  const del = box.querySelector('[data-delete]');
  // One tap beside CANCEL must not lose a note: it asks first.
  if (del) del.onclick = () => { if (!confirm('Delete this note? This cannot be undone.')) return; closeNoteEditor(); deleteNote(note.id); };
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
}
function closeNoteEditor() {
  if (noteEditor) { noteEditor.remove(); noteEditor = null; }
}

// ---------- right-click menu ----------
function openContextMenu(e) {
  if (clientMode) return;
  closeContextMenu();
  closeNoteEditor();
  const hit = pick(e, { ground: true, scans: true });
  const at = { x: e.clientX, y: e.clientY };
  const items = [];
  if (hit && hit.kind === 'note') {
    items.push(['edit', 'EDIT NOTE', () => openNoteEditor({ note: noteById(hit.id), at })]);
    items.push(['move', 'MOVE NOTE', () => { setSelection({ kind: 'note', id: hit.id }); startNoteMode(hit.id); }]);
    items.push(['delete', 'DELETE NOTE', () => deleteNote(hit.id)]);
  } else if (hit && hit.kind === 'pin') {
    items.push(['photo', 'OPEN PHOTO', () => { setSelection({ kind: 'pin', id: hit.id }); openLightbox(hit.id); }]);
  } else if (hit) {
    const thing = hit.kind !== 'ground' && !fieldLayout() ? thingForHit(hit, false) : null;
    // The note stays the first entry (it is what Enter runs); hiding the object under the
    // pointer comes after it.
    items.push(['add-note', 'ADD NOTE HERE', () => openNoteEditor({ hit, at })]);
    // Wall trim under the pointer: its panels, its reach and its selection (trim-design.js).
    const trimHere = !fieldLayout() ? trimAtPointer(e, hit) : null;
    if (trimHere) items.push(null, ...trimMenuItems(trimHere));
    // ESTIMATE open beside the model: add what is under the pointer, measured, to the room it has
    // open (or the project). With no page offering a target, nothing is offered.
    const scope = currentScopeTarget() && !fieldLayout() ? scopeMenuItems(hit, thing, currentScopeTarget()) : [];
    if (scope.length) items.push(null, ...scope, null);
    if (thing && (thing.keys.length || thing.whole)) items.push(['hide', 'HIDE ' + (thing.name ? thing.name.toUpperCase().slice(0, 40) : 'THIS OBJECT'), () => hideThings([thing], true)]);
    // A door that hangs a leaf opens or closes here; windows and cased or plain openings have none.
    const door = hit.kind === 'opening' && !fieldLayout() ? hungDoor(prop.openings.find(o => o.id === hit.id)) : null;
    if (door) {
      const open = doorShownOpen(door.o, door.interior);
      items.push(['door-state', open ? 'CLOSE DOOR' : 'OPEN DOOR', () => setDoorOpen(door.o.id, !open)]);
    }
  } else {
    items.push(['none', 'Right-click a surface to pin a note', null]);
  }
  const nNotes = prop.notePins.length, nPins = prop.photos.filter(ph => ph.pin).length;
  items.push(null);
  if (hiddenKeys(prop).length) items.push(['show-hidden', 'SHOW ALL HIDDEN OBJECTS', showHidden]);
  if (interiorDoors().length) items.push(['toggle-doors', allInteriorDoorsClosed() ? 'OPEN ALL DOORS' : 'CLOSE ALL DOORS', toggleAllDoors]);
  items.push(['toggle-notes', (markersShown('notes') ? 'HIDE NOTES' : 'SHOW NOTES') + ' (' + nNotes + ')', () => toggleMarkers('notes')]);
  items.push(['toggle-pins', (markersShown('pins') ? 'HIDE PHOTO PINS' : 'SHOW PHOTO PINS') + ' (' + nPins + ')', () => toggleMarkers('pins')]);
  popupMenu(at, items);
}
// ---------- adding to the job ESTIMATE has open (scope-takeoff.js) ----------
// What a right-click can add as a scope item of the room or project ESTIMATE offers (its target,
// set through model-focus.js): the selection when the pointer is
// on it, the wall face, its room, the door or window, the fixture, or an imported model's
// object (and every other copy of it). Each entry measures the thing and hands it over.
function scopeMenuItems(hit, thing, target) {
  const to = ' TO ' + (target.name ? target.name.toUpperCase().slice(0, 32) : 'THE PROJECT');
  const out = [], add = (id, label, measure) => out.push([id, label + to, () => {
    const m = measure();
    if (!m) { toast('Nothing there to measure.', 'warn'); return; }
    target.add(m);
  }]);
  const short = s => String(s || '').toUpperCase().slice(0, 36);
  // Several things selected and the pointer on one of them: all of them, as one item.
  if (thing && picked.length > 1 && picked.some(t => t.key === thing.key)) {
    const things = picked.slice();
    add('scope-sel', 'ADD THE ' + things.length + ' SELECTED', () => measureThingsForScope(things));
  }
  const room = hit.kind === 'room' || hit.kind === 'ceiling' ? prop.rooms.find(r => r.id === hit.id) : null;
  if (hit.faceId) {
    const f = faceById(hit.faceId);
    if (f) {
      add('scope-face', 'ADD ' + short(f.label), () => measureFace(f));
      const r = f.roomId && prop.rooms.find(x => x.id === f.roomId);
      if (r) add('scope-room', 'ADD ALL OF ' + short(r.name || 'the room'), () => measureRoom(r, allFaces(), prop.fixtures || []));
    }
  } else if (room) {
    add('scope-room', 'ADD ' + short(room.name || 'this room'), () => measureRoom(room, allFaces(), prop.fixtures || []));
  } else if (hit.kind === 'opening') {
    const o = prop.openings.find(x => x.id === hit.id);
    if (o) add('scope-opening', 'ADD THIS ' + (o.type === 'window' ? 'WINDOW' : 'DOOR'), () => measureOpening(o, openingScopeLabel(o)));
  } else if (hit.kind === 'fixture') {
    const fx = (prop.fixtures || []).find(x => x.id === hit.id);
    if (fx) add('scope-fixture', 'ADD THIS ' + short(fixtureLabel(fx)), () => measureFixture(fx, fixtureRoomLabel(fx)));
  } else if (hit.kind === 'scan' && thing) {
    const tree = scanObjs[hit.id] ? modelObjectTree(scanObjs[hit.id]) : null;
    const o = tree && thing.sel.objectKey ? tree.byKey.get(thing.sel.objectKey) : null;
    if (o) {
      add('scope-object', 'ADD ' + short(o.name || 'this object'), () => measureModelObjects(hit.id, [o], o.name));
      const copies = copiesOf(tree, o);
      if (copies.length > 1) add('scope-copies', 'ADD ALL ' + copies.length + ' × ' + short(stemOf(o.name)), () => measureModelObjects(hit.id, copies, copies.length + ' × ' + stemOf(o.name)));
    } else {
      const scan = prop.scans.find(x => x.id === hit.id);
      if (scan) add('scope-model', 'ADD ' + short(scan.name || 'this model'), () => ({ label: scan.name || 'Model', elementIds: [scan.id], measures: { count: 1 } }));
    }
  }
  return out;
}
// A model fixture named with its room where it stands in one: "Bath toilet".
function fixtureRoomLabel(fx) {
  const at = Number.isFinite(fx.x) ? [fx.x, fx.y] : (fx.pts && fx.pts[0]) || null;
  const room = at && prop.rooms.find(r => r.pts && r.pts.length > 2 && (!fx.level || !r.level || r.level === fx.level) && pointInRoom(at, r.pts));
  return (room ? (room.name || 'Room') + ' ' : '') + fixtureLabel(fx).toLowerCase();
}
function pointInRoom([x, y], pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function openingScopeLabel(o) {
  const f = allFaces().find(x => x.kind === 'room' && x.openings.some(h => h.id === o.id));
  const where = f ? ((prop.rooms.find(r => r.id === f.roomId) || {}).name || 'Room') + ' ' : '';
  return where + (o.type === 'window' ? 'window' : 'door') + ', ' + fmtLen(o.width) + ' × ' + fmtLen(o.height);
}
// The other copies of an imported object: every instance of the same component, else the
// objects beside it whose names differ only by a number (Upper Door.001, Upper Door.002).
const stemOf = name => String(name || 'object').replace(/([._ -]?\d+)+$/, '').trim() || String(name || 'object');
function copiesOf(tree, o) {
  const same = sameComponent(tree, o);
  if (same.length > 1) return same;
  const stem = stemOf(o.name);
  return [...tree.byKey.values()].filter(x => x.kind === o.kind && x.parent === o.parent && stemOf(x.name) === stem);
}
function measureModelObjects(scanId, objects, label) {
  const sizes = objects.map(o => { const b = objectBox(o); const v = new THREE.Vector3(); b.getSize(v); return [v.x, v.y, v.z]; })
    .filter(s => s.every(Number.isFinite));
  if (!sizes.length) return null;
  return measureObjects(scanId, objects.map(o => o.key), sizes, label || 'Object');
}
// Several picked things of any kinds, measured as one.
function measureThingsForScope(things) {
  const list = [];
  for (const t of things) {
    const sel = t.sel || {};
    if (sel.kind === 'face') { const f = faceById(sel.id); if (f) list.push(measureFace(f)); }
    else if (sel.kind === 'room') { const r = prop.rooms.find(x => x.id === sel.id); if (r) list.push(measureRoom(r, allFaces(), prop.fixtures || [])); }
    else if (sel.kind === 'opening') { const o = prop.openings.find(x => x.id === sel.id); if (o) list.push(measureOpening(o, openingScopeLabel(o))); }
    else if (sel.kind === 'fixture') { const fx = (prop.fixtures || []).find(x => x.id === sel.id); if (fx) list.push(measureFixture(fx, fixtureRoomLabel(fx))); }
    else if (sel.kind === 'scan' && sel.objectKey && scanObjs[sel.id]) {
      const o = modelObjectTree(scanObjs[sel.id]).byKey.get(sel.objectKey);
      const m = o && measureModelObjects(sel.id, [o], o.name);
      if (m) list.push(m);
    }
  }
  if (!list.length) return null;
  const names = [...new Set(list.map(m => m.label))];
  return combineMeasured(list, names.length <= 2 ? names.join(' + ') : list.length + ' selected (' + names.slice(0, 2).join(', ') + ' …)');
}
// ---------- doors open and closed ----------
// A door that hangs a leaf, with whether it is an interior one (a room on both sides of its
// wall); null for a window, a cased or plain opening, or an opening whose wall is gone.
function hungDoor(o) {
  if (!o || o.type !== 'door') return null;
  const w = prop.walls.find(x => x.id === o.wallId);
  if (!w) return null;
  const sides = wallSides(w, roomsOn(prop, levelOfWall(prop, w).id));
  const interior = !!(sides.pos && sides.neg);
  return doorLeaves(o, o.width, interior) > 0 ? { o, interior } : null;
}
function interiorDoors() { return prop.openings.map(hungDoor).filter(d => d && d.interior); }
function allInteriorDoorsClosed() {
  const doors = interiorDoors();
  return doors.length > 0 && doors.every(d => !doorShownOpen(d.o, true));
}
// One door shown open or closed (o.doorState), as one undo step.
function setDoorOpen(id, open) {
  const door = hungDoor(prop.openings.find(o => o.id === id));
  if (!door || doorShownOpen(door.o, door.interior) === !!open) return;
  beginGeometryEdit(prop, open ? 'open door' : 'close door');
  setDoorShownOpen(door.o, door.interior, open);
  touch(); rebuildModel(); renderInspector();
}
// CLOSE ALL DOORS shuts every interior door while any stands open; OPEN ALL DOORS, once they
// are all shut, stands them ajar again (each back to the default). Exterior doors keep theirs.
// One undo step either way.
function toggleAllDoors() {
  const doors = interiorDoors();
  if (!doors.length) return;
  const open = allInteriorDoorsClosed();
  beginGeometryEdit(prop, open ? 'open all doors' : 'close all doors');
  for (const d of doors) setDoorShownOpen(d.o, true, open);
  touch(); rebuildModel(); renderInspector();
}

// A small menu at a screen point: items are [id, label, run] (no run: a line of text), or null for a rule.
function popupMenu(at, items) {
  closeContextMenu();
  const menu = document.createElement('div');
  menu.className = 'v-ctx';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = items.map(it => !it ? '<div class="v-ctx-sep"></div>'
    : it[2] ? `<button role="menuitem" data-ctx="${it[0]}">${escapeHtml(it[1])}</button>`
    : `<div class="v-ctx-info">${escapeHtml(it[1])}</div>`).join('');
  wrapEl.appendChild(menu);
  const rect = wrapEl.getBoundingClientRect();
  menu.style.left = THREE.MathUtils.clamp(at.x - rect.left, 4, Math.max(4, rect.width - menu.offsetWidth - 4)) + 'px';
  menu.style.top = THREE.MathUtils.clamp(at.y - rect.top, 4, Math.max(4, rect.height - menu.offsetHeight - 4)) + 'px';
  for (const it of items) {
    if (!it || !it[2]) continue;
    menu.querySelector(`[data-ctx="${it[0]}"]`).onclick = () => { closeContextMenu(); it[2](); };
  }
  menu.addEventListener('contextmenu', ev => ev.preventDefault());
  ctxMenu = menu;
  // Any press elsewhere, a scroll or Esc closes it.
  setTimeout(() => { if (ctxMenu === menu) window.addEventListener('pointerdown', onOutsideMenu, true); }, 0);
  const first = menu.querySelector('button');
  if (first) first.focus({ preventScroll: true });
}
function onOutsideMenu(e) { if (ctxMenu && !ctxMenu.contains(e.target)) closeContextMenu(); }
function closeContextMenu() {
  window.removeEventListener('pointerdown', onOutsideMenu, true);
  if (ctxMenu) { ctxMenu.remove(); ctxMenu = null; }
}

// ---------- photo pins and notes on and off ----------
// Both are kept per property in the environment, so a property opens the way it was left.
function markersShown(kind) { return prop.env[kind === 'notes' ? 'showNotes' : 'showPins'] !== false; }
function applyMarkerVisibility() {
  // The photo being matched must not be covered by its own pin card (or its neighbours').
  if (pinRoot) pinRoot.visible = markersShown('pins') && !match;
  if (cameraRoot) cameraRoot.visible = markersShown('pins') && !match;
  if (positionRoot) positionRoot.visible = markersShown('pins') && !match;
  if (noteRoot) noteRoot.visible = markersShown('notes');
  const sel = selection && (selection.kind === 'pin' || selection.kind === 'note') ? selectedObject() : null;
  if (sel && !isVisibleChain(sel)) setSelection(null);
  requestRender(2);
}
function toggleMarkers(kind, on) {
  const key = kind === 'notes' ? 'showNotes' : 'showPins';
  const next = on == null ? !markersShown(kind) : !!on;
  if (next === markersShown(kind)) return;
  prop.env[key] = next;
  applyMarkerVisibility();
  touch();
  renderHud();
  renderInspector();
  keepSoon();
}
// Placing, moving or locating a pin or note shows that kind first.
function showMarkers(kind) { toggleMarkers(kind, true); }

// ---------- lightbox ----------
async function openLightbox(photoId) {
  const ph = photoById(prop, photoId);
  if (!ph) return;
  const url = await photoUrl(photoId);
  const box = document.createElement('div');
  box.className = 'v-lightbox';
  box.innerHTML = `<img alt="" src="${escapeHtml(url || ph.thumb)}"><div class="v-lb-cap">${escapeHtml(ph.name || '')}${ph.notes ? ' - ' + escapeHtml(ph.notes) : ''}</div><button class="v-lb-close">CLOSE</button>`;
  const close = () => { box.remove(); window.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  box.onclick = close;
  window.addEventListener('keydown', onKey);
  document.body.appendChild(box);
}

// ---------- scans ----------
const hooks = {
  progress(label, frac) { showProgress(label, frac); },
  toast(msg, kind) { toast(msg, kind); },
  get renderer() { return renderer; },
  get scene() { return scene; },
  // The longest side a texture inside an imported model may have on this device.
  get textureLimit() { return memoryLimits().importedTextureSize; },
  // The most points of a cloud this device draws, and the largest scan file it loads (0: no limit).
  get pointBudget() { return memoryLimits().pointBudget; },
  get scanBytes() { return memoryLimits().scanBytes; },
  scanSize(scan, bytes) { rememberScanSize(scan.id, bytes); },
  requestRender() { requestRender(3); },
};
const errMsg = e => String(e && e.message || e);
// Whether a loaded scan has a mesh or point cloud of PICK_INDEX_MIN items or more (the size from
// which pick-index.js gives it a tree; smaller ones keep three's own test and need no file).
const PICK_INDEX_MIN = 20000;
let pickIndex = null, pickIndexLoading = 0;
// Fetch the picking files (once) and give this scan its indexed test. A fetch that fails, a
// dropped connection, is remembered and tried again on the next tap or click (retryPickIndex);
// until then the scan is tested three's own way, which is slower and no less right.
const pickIndexMissed = new Set();   // scan ids whose index is still owed
function loadPickIndex(scanId, again = false) {
  pickIndexLoading++;
  // A second try asks for the same file at a slightly different address: a browser may
  // remember the failed import of the first and answer with that failure again.
  const retry = new URL('./pick-index.js', import.meta.url);
  retry.search = '?again';
  (again ? import(retry.href) : import('./pick-index.js')).then(m => {
    pickIndex = m;
    const obj = scanObjs[scanId];
    if (obj && m.indexForPicking(obj) && !ownQuality()) m.buildPickIndexes(obj);
  }).catch(e => { console.error('pick index', e); pickIndexMissed.add(scanId); }).then(() => { pickIndexLoading--; });
}
function retryPickIndex() {
  if (!pickIndexMissed.size || pickIndexLoading) return;
  const ids = [...pickIndexMissed];
  pickIndexMissed.clear();
  for (const id of ids) if (scanObjs[id]) loadPickIndex(id, true);
}
function needsPickIndex(obj) {
  let large = false;
  obj.traverse(o => {
    const g = o.geometry, pos = g && g.getAttribute && g.getAttribute('position');
    if (!pos || large) return;
    if (o.isPoints) large = pos.count >= PICK_INDEX_MIN;
    else if (o.isMesh) large = (g.index ? g.index.count : pos.count) / 3 >= PICK_INDEX_MIN;
  });
  return large;
}
// How big each scan's file is, as far as this device has seen: new scans carry their size, and
// for older ones it is remembered here (this browser only) the first time their bytes arrive.
// With it, a scan over this device's limit is not downloaded again on every open just to be
// turned away.
const SCAN_SIZES_KEY = 'tiksi.device.scanBytes';
let scanSizes = null;
const forcedScans = new Set();   // scans the person chose to load anyway, for this page's life
function sizeMemo() {
  if (!scanSizes) { try { scanSizes = JSON.parse(browserStorage().getItem(SCAN_SIZES_KEY)) || {}; } catch (e) { scanSizes = {}; } }
  return scanSizes;
}
const recordedSize = scan => (Number.isFinite(scan.bytes) && scan.bytes > 0 ? scan.bytes : 0);
function knownScanSize(scan) { return recordedSize(scan) || sizeMemo()[scan.id] || 0; }
function rememberScanSize(id, bytes) {
  const scan = prop && prop.scans.find(s => s.id === id);
  const memo = sizeMemo();
  if (!scan || recordedSize(scan) || memo[id] === bytes) return;
  memo[id] = bytes;
  const ids = Object.keys(memo);
  for (const old of ids.slice(0, Math.max(0, ids.length - 300))) delete memo[old];
  try { browserStorage().setItem(SCAN_SIZES_KEY, JSON.stringify(memo)); } catch (e) { /* this visit only */ }
}
function tooLargeHere(scan) { return !forcedScans.has(scan.id) && scanTooLarge(knownScanSize(scan), memoryLimits().scanBytes); }
function tooLargeText(scan) { return 'too large for this device (' + megabytes(knownScanSize(scan)) + '; it loads scans up to ' + megabytes(memoryLimits().scanBytes) + ')'; }
function loadScanAnyway(id) {
  const scan = prop.scans.find(s => s.id === id);
  if (!scan || scanState[id] !== 'too-large') return;
  forcedScans.add(id);
  delete scanState[id];
  loadShownScans();
}
function scanSelected(id) { return selection && selection.kind === 'scan' && selection.id === id; }
function setScanState(id, state) {
  scanState[id] = state;
  // The inspector captured the object (or its absence) when it rendered: refresh it.
  if (scanSelected(id)) renderInspector();
}
// Load a scan record into the scene. Resolves null when the bytes are missing, the record was
// deleted while parsing, or the view was unmounted (the parsed object is disposed, not leaked).
async function addScanToScene(scan) {
  const token = mountId;
  setScanState(scan.id, 'loading');
  let obj = null;
  // Still wanted? Asked once the bytes are here, before the costly parse: a visit that has ended
  // (another property, a remount after a save) stops there.
  try { obj = await loadScanObject(scan, hooks, () => token === mountId && !!scene, forcedScans.has(scan.id)); }
  catch (e) { if (token === mountId) setScanState(scan.id, e && e.tooLarge ? 'too-large' : 'failed'); throw e; }
  if (token !== mountId || !scene) { disposeScanObject(obj); return null; }
  if (!prop.scans.some(s => s.id === scan.id)) { disposeScanObject(obj); delete scanState[scan.id]; return null; }
  if (!obj) { setScanState(scan.id, 'missing'); return null; }
  if (scanObjs[scan.id]) { scanRoot.remove(scanObjs[scan.id]); disposeScanObject(scanObjs[scan.id]); }
  scanObjs[scan.id] = obj;
  applyScanTransform(scan, obj);
  // A model's parts get their tags the first time it loads (tags-scene.js); they are stored.
  const tagged = detectModelTags(prop, scan, obj);
  applyModelTagVisibility(prop, scan, obj);
  findScanFixtures(scan, obj);
  findTrimObstacles(scan, obj);
  scanRoot.add(obj);
  // Large meshes and point clouds are tested through a tree of boxes (pick-index.js), built in
  // a background helper. Its files are fetched the first time a scan is large enough to need
  // them, never at start-up. A computer then asks for the tree at once, ahead of the first
  // click; a touch device when a tap or a pinch first reaches the scan, so it costs no memory
  // until then.
  if (needsPickIndex(obj)) loadPickIndex(scan.id);
  setModelXray(obj, xray ? prop.env.xrayOpacity : null);
  fitShadow();
  applyEnvironment();
  applySection();
  updateOutlineTargets();
  setScanState(scan.id, 'ready');
  // A SketchUp model's scenes become saved views on its first load, once its parts have tags.
  let views = null;
  if (scan.scenesPending) { delete scan.scenesPending; views = bringInScenes(prop, scan); renderViews(); }
  // New tags and counts show in the lists straight away.
  if (tagged || views) { touch(); refreshPane(); if (!selection) renderInspector(); }
  if (views && views.added) toast(scan.name + ': ' + views.added + ' SketchUp scene' + (views.added === 1 ? ' is' : 's are') + ' now saved views, in the tabs over the model.' + (views.skipped ? ' ' + views.skipped + ' did not fit: a property keeps 100 views.' : ''), 'ok');
  // Trim on the walls this model's outlets and radiators stand on is laid out round them.
  if (refreshTrimObstacles()) rebuildModel();
  renderObjects();
  requestRender(scan.kind === 'splat' ? 8 : 3);
  return obj;
}
// A scan is loaded the first time it is shown, never just because the page opened: a hidden
// scan (the other side of a before/after pair, say) costs no download, parse or memory until
// someone switches it on. One at a time, in list order. Call this after anything that can show
// a scan; scans already loaded, loading, missing or failed are left alone.
//
// `every` loads hidden scans too (they stay hidden): for work whose saved result is computed
// from every scan of the property, so that hiding one cannot change the answer.
//
// The queue belongs to one visit (mount resets it): a load left behind by the visit before, a
// download or parse that may never finish, must not hold up this one.
let scanQueue = Promise.resolve();
function loadShownScans() { return loadScans(false); }
function loadScans(every) {
  const token = mountId;
  for (const scan of prop.scans) if (scan.visible === false && !scanObjs[scan.id] && !scanState[scan.id]) scanState[scan.id] = 'hidden';
  // A scan known to be over this device's size limit is not fetched at all: it says so, once
  // per visit, and waits for LOAD ANYWAY.
  for (const scan of prop.scans) {
    if (!(every || scan.visible !== false) || scanObjs[scan.id] || (scanState[scan.id] && scanState[scan.id] !== 'hidden') || !tooLargeHere(scan)) continue;
    setScanState(scan.id, 'too-large');
    toast(scan.name + ' is ' + tooLargeText(scan) + '. It was not loaded.', 'warn', 7000);
  }
  const wanted = prop.scans.filter(scan => (every || scan.visible !== false) && !scanObjs[scan.id] && (!scanState[scan.id] || scanState[scan.id] === 'hidden'));
  // Marked now, so a second call before the queue reaches them does not queue them twice.
  for (const scan of wanted) setScanState(scan.id, 'loading');
  if (wanted.length) refreshPane();
  scanQueue = scanQueue.then(async () => {
    for (const scan of wanted) {
      if (token !== mountId || !scene) return;
      // Deleted, or hidden again, while it waited its turn.
      if (!prop.scans.some(s => s.id === scan.id)) { delete scanState[scan.id]; continue; }
      if (!every && scan.visible === false) { setScanState(scan.id, 'hidden'); continue; }
      try { await addScanToScene(scan); }
      catch (e) {
        if (e && e.tooLarge) { if (token === mountId) toast(errMsg(e) + ' It was not loaded.', 'warn', 7000); continue; }
        console.error(e); if (token === mountId) toast('Could not load scan ' + scan.name + ': ' + errMsg(e), 'error');
      }
    }
    if (token === mountId && scene && wanted.length) refreshPane();
  }).catch(e => console.error(e));
  return scanQueue;
}
// Scan to plan on a mesh scan that is already here. Without a plan the proposal becomes the
// plan. A scan the plan already came from is proposed again over the floor it matches (after
// asking). Any other scan is fitted against the plan and the person says what it is: the
// next floor, a rescan of a floor, a separate building, or reference only. Then the scan
// moves onto its place and the model rebuilds.
let planning = false;
async function proposePlanFromScan(s) {
  if (planning) return;
  const again = !!s.planned && prop.walls.length > 0;
  if (again && !confirm('Propose the plan from "' + s.name + '" again? The floor it matches is rebuilt from the scan; other floors, the scan and photos stay, and scope links to the rebuilt walls are dropped.')) return;
  const token = mountId;
  planning = true;
  try {
    const rec = await getFile(s.id);
    if (!rec || !rec.buffer) throw new Error('the scan bytes are not in this browser');
    const choose = again ? () => 'replace' : fit => chooseScanPlacement(fit, s.name);
    const { result, applied, mode } = await placeScanBytes(prop, s, rec.buffer, hooks, choose);
    if (token !== mountId) return;
    if (mode === 'reference') { toast('Kept ' + s.name + ' as reference; the plan is unchanged.', 'info'); return; }
    for (const id of (applied && applied.superseded) || []) {
      const old = scanObjs[id];
      if (old) { scanRoot.remove(old); disposeScanObject(old); delete scanObjs[id]; }
      delete scanState[id];
    }
    const obj = scanObjs[s.id];
    if (obj) applyScanTransform(s, obj);
    rebuildModel(); rebuildGround(); buildAllPins();
    presetView('frame');
    refreshPane(); renderInspector();
    // The rooms are drawn; what stands in them is the next, optional step (never a modal
    // in the way of the plan the person is about to check).
    toast('Proposed: ' + proposalSummary(result, applied) + '.' + (applied && obj ? ' Next, optional: PROPOSE FIXTURES FROM SCAN in this scan\'s inspector.' : ''), applied && !result.review?.required ? 'ok' : 'warn', 8000);
  } catch (e) {
    console.error(e);
    if (token === mountId) toast('Could not propose a plan: ' + errMsg(e), 'error', 6000);
  } finally {
    planning = false;
    if (token === mountId) showProgress(null);
  }
}

// Counter runs, cabinets, appliances and furniture read from a mesh scan already in the
// scene, reviewed one by one before any is added.
let readingFixtures = false;
async function proposeFixturesFromScan(s) {
  const obj = scanObjs[s.id];
  if (readingFixtures || !obj) return;
  const token = mountId;
  readingFixtures = true;
  try {
    const proposals = await proposeFixtures(prop, s, hooks, obj);
    if (token !== mountId) return;
    showProgress(null);
    const added = await openFixtureReview(prop, proposals, { scanName: s.name });
    if (token !== mountId) return;
    rebuildModel(); renderInspector();
    if (added.length) toast('Added ' + added.length + ' fixture' + (added.length === 1 ? '' : 's') + ' from ' + s.name + '. Click one to edit it.', 'ok', 5000);
  } catch (e) {
    console.error(e);
    if (token === mountId) toast('Could not read fixtures: ' + errMsg(e), 'error', 6000);
  } finally {
    readingFixtures = false;
    if (token === mountId) showProgress(null);
  }
}

// ---------- HUD ----------
function toast(msg, kind, ms) {
  const t = hud.toast;
  if (!t) return;
  t.textContent = msg;
  t.className = 'v-toast show ' + (kind || 'info');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'v-toast'; }, ms || 3500);
}
function setHint(text) {
  if (!hud.hint) return;
  hud.hint.textContent = text || defaultHint();
}
// The phone layout hides the hint line, the tool column and the inspector, and a phone has no
// Esc key. While a tool or PHOTO MODE is on, this is what a tap does, in a phone's words; the
// phone panel shows it in its banner over the view, with DONE (and CLEAR for measurements).
function taskText() {
  if (match) return 'PHOTO MODE: the photo is laid over the model from where it was taken.';
  if (tool === 'measure') {
    if (measureDraft) return 'Tap the second point.';
    const last = measures[measures.length - 1];
    return last ? fmtLen(last.a.distanceTo(last.b)) + '. Tap two more points for another.' : 'Tap two points to measure between them.';
  }
  if (tool === 'note') return 'Tap where the note belongs.';
  if (tool === 'pin') return pinPhotoId && photoById(prop, pinPhotoId) ? 'Tap where this photo was taken.' : 'Choose a photo on the PHOTOS page first.';
  if (tool === 'fov') return 'Drag up to narrow the view, down to widen it.';
  if (tool === 'paint') return paintTool.task();
  return '';
}
function defaultHint() {
  if (clientMode) return mode === 'walk' ? 'WALK: double-click a spot to go there; drag to look around. WASD and the arrow keys move too.' : 'Drag to orbit, hold Shift to pan, scroll or pinch to zoom. W walks through.';
  if (mode === 'walk') return walkLocked ? 'WALK: WASD / arrows move, Shift runs, mouse looks. Double-click goes to the middle of the view. Esc releases the mouse.' : 'WALK: WASD / arrows move, Shift runs. Drag to look or click to capture the mouse. Double-click a spot to go there. Esc exits.';
  if (tool === 'measure') return 'MEASURE: click two points on any surface.';
  if (tool === 'paint') return paintTool.hint();
  if (tool === 'fov') return 'FIELD OF VIEW: drag up to narrow the view, down to widen it. The panel has the iPhone 0.5×, 1× and 2× lenses. Esc ends.';
  if (tool === 'pin') return 'PIN: choose a photo or document, then click the surface to hang it on.';
  if (tool === 'note') return noteHint();
  if (section.on && !section.done) return fieldLayout() || !sectionSheets ? 'SECTION: slide the cut to look inside.' : 'SECTION: drag the arrow to slide the cut, a ring to turn it. SNAP holds it to ' + TURN_SNAP_DEG + '° turns and ' + (units() === 'metric' ? '50 mm' : '1"') + ' steps.';
  return 'Drag or middle-drag to orbit, hold Shift to pan, scroll or pinch to zoom. Click elements to inspect; right-click to pin a note.';
}
function showProgress(label, frac) {
  const p = hud.progress;
  if (!p) return;
  if (label == null) { p.classList.remove('show'); return; }
  p.classList.add('show');
  p.querySelector('.v-prog-label').textContent = label;
  p.querySelector('.v-prog-fill').style.width = Math.round((frac == null ? 0.5 : frac) * 100) + '%';
}
function updateCompass() {
  if (!hud.compass) return;
  camera.getWorldDirection(_v);
  const N = northVector(), E = eastVector();
  const hv = Math.atan2(_v.dot(E), _v.dot(N));
  hud.compass.style.transform = 'rotate(' + (-hv * 180 / Math.PI).toFixed(1) + 'deg)';
}
// Redraw what sits over the model besides the view: the section strip, the uncertainty legend,
// the hint and the left pane (every view control is in the pane).
function renderHud() {
  if (hud.legend) {
    hud.legend.hidden = !uncertaintyShown;
    hud.legend.innerHTML = uncertaintyShown ? `${Object.entries(EVIDENCE_COLORS).map(([k, c]) => `<span style="border-bottom:3px solid ${c};margin-right:8px">${k}</span>`).join('')} · geometry evidence; identity is separate` : '';
  }
  renderSectionBar();
  setHint('');
  refreshPane();
}
// The strip of section controls, over the bottom of the view whenever the cut is on: the planes, the four ways to add one, and the active plane's
// position, direction, snapping and removal.
function sliderSpan(s) {
  const r = sectionRange(s), step = sectionSnap ? moveSnapStep(units()) : 0.01;
  // A range input steps from its minimum: start on a whole step so snapped stops are whole too.
  return { min: Math.floor(r.min / step) * step, max: Math.ceil(r.max / step) * step, step };
}
function renderSectionBar() {
  const bar = hud.sections;
  if (!bar) return;
  bar.hidden = !section.on;
  bar.classList.toggle('v-sec-done', !!(section.on && section.done));
  if (!section.on) { bar.innerHTML = ''; return; }
  if (section.done) {
    bar.innerHTML = `<button class="v-pill" data-cut-edit title="Bring back the section planes, their handles and these controls">EDIT CUTS</button>`;
    bar.querySelector('[data-cut-edit]').onclick = () => setSectionDone(false);
    return;
  }
  const short = { level: 'UP/DOWN', side: 'SIDE', front: 'FRONT', custom: 'CUSTOM' };
  const s = activeSection();
  const chips = section.planes.map((x, i) => `<button class="v-pill ${x.id === section.active ? 'active' : ''}" data-cut="${escapeHtml(x.id)}" aria-pressed="${x.id === section.active}" title="Section cut ${i + 1}: show its handles">${i + 1} ${short[x.kind]}</button>`).join('');
  const adds = SECTION_KINDS.map(k => `<button class="v-pill" data-cut-add="${k}" title="${escapeHtml({ level: 'Add a flat cut that slides up and down', side: 'Add an upright cut that slides side to side', front: 'Add an upright cut that slides front to back', custom: 'Add an upright cut facing you; turn it to any angle with the rings' }[k])}">+ ${SECTION_LABELS[k]}</button>`).join('');
  let row = '';
  if (s) {
    const sp = sliderSpan(s), r = sectionReadout(s);
    row = `<div class="v-sec-row">
      <input type="range" class="v-section-range" min="${sp.min}" max="${sp.max}" step="${sp.step}" value="${r.d}" aria-label="Position of the cut" title="${r.flat ? 'Cut height (world elevation)' : 'Position of the cut, measured in from the face of the model'}">
      <span class="v-section-val">${escapeHtml(r.label)}</span>
      <span class="v-section-ang">${escapeHtml(r.angle)}</span>
      <span class="v-pill-sep"></span>
      <button class="v-pill" data-cut-flip title="Cut away the other side">FLIP</button>
      <button class="v-pill ${sectionSnap ? 'active' : ''}" data-cut-snap aria-pressed="${sectionSnap}" title="Snap: turns in ${TURN_SNAP_DEG}° steps, slides in ${units() === 'metric' ? '50 mm' : '1 inch'} steps">SNAP</button>
      <button class="v-pill ${sectionSheets ? 'active' : ''}" data-cut-sheets aria-pressed="${sectionSheets}" title="Show the floating planes and their handles">PLANES</button>
      <button class="v-pill" data-cut-remove title="Remove this cut">REMOVE</button>
    </div>`;
  }
  bar.innerHTML = `<div class="v-sec-row">${chips}<span class="v-pill-sep"></span>${adds}<span class="v-pill-sep"></span><button class="v-pill v-sec-done-btn" data-cut-done title="Done placing the cuts: put away the planes, their handles and these controls, and leave a clean section">DONE</button></div>${row}`;
  bar.querySelector('[data-cut-done]').onclick = () => setSectionDone(true);
  bar.querySelectorAll('[data-cut]').forEach(b => b.onclick = () => selectSection(b.dataset.cut));
  bar.querySelectorAll('[data-cut-add]').forEach(b => b.onclick = () => addSection(b.dataset.cutAdd));
  const on = (sel, fn) => { const b = bar.querySelector(sel); if (b) b.onclick = fn; };
  on('[data-cut-flip]', flipSection);
  on('[data-cut-snap]', () => setSectionSnap(!sectionSnap));
  on('[data-cut-sheets]', () => setSectionSheets(!sectionSheets));
  on('[data-cut-remove]', () => removeSection(section.active));
  const range = bar.querySelector('.v-section-range');
  if (range) range.oninput = () => { slideSection(parseFloat(range.value)); updateSectionReadout(true); };
}
// While a plane is dragged or slid only its numbers change; the bar is not rebuilt under the pointer.
function updateSectionReadout(fromSlider) {
  const bar = hud.sections, s = activeSection();
  if (!bar || !s) return;
  const r = sectionReadout(s);
  const val = bar.querySelector('.v-section-val'), ang = bar.querySelector('.v-section-ang'), range = bar.querySelector('.v-section-range');
  if (val) val.textContent = r.label;
  if (ang) ang.textContent = r.angle;
  if (range && !fromSlider) {
    const sp = sliderSpan(s);
    range.min = sp.min; range.max = sp.max; range.value = r.d;
  }
}
function toggleSection() {
  section.on = !section.on;
  if (section.on) section.done = false;
  if (section.on && !section.planes.length) {
    const s = newSection('level');
    section.planes.push(s); section.active = s.id;
  }
  if (section.on && !activeSection()) section.active = section.planes[0].id;
  applySection();
  renderHud();
}
// Show or hide one storey: the level group flips, its lamps and section caps follow, and a
// selection that just vanished is dropped (picking already skips invisible groups).
function toggleLevel(id) {
  const hidden = hiddenLevels();
  if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
  const levels = modelGroup && modelGroup.userData.levels;
  if (levels) for (const l of levels) l.group.visible = !hidden.has(l.id);
  rebuildNightLights();
  applySection();
  buildAnnotations();
  const sel = selectedObject();
  keepSoon();
  if (sel && !isVisibleChain(sel)) { setSelection(null); return; }
  updateOutlineTargets();
  refreshPane();
  requestRender(3);
}
function applyXray() {
  const opacity = xray ? prop.env.xrayOpacity : null;
  setModelXray(modelGroup, opacity);
  for (const obj of Object.values(scanObjs)) setModelXray(obj, opacity);
  invalidateShadows();
  applySection();
  requestRender(3);
}
function toggleXray() { xray = !xray; applyXray(); renderHud(); refreshPane(); keepSoon(); }
// TAGS: hiding a tag hides every object on it, in the plan model and in imported models.
function applyTagVisibility() {
  if (modelGroup) applyPlanTagVisibility(prop, modelGroup);
  for (const s of prop.scans) if (scanObjs[s.id]) applyModelTagVisibility(prop, s, scanObjs[s.id]);
  invalidateShadows();
  fitShadow(); applyEnvironment(); updateOutlineTargets();
  requestRender(3);
}
function tagsChanged() { applyTagVisibility(); refreshPane(); renderInspector(); touch(); keepSoon(); }
function toggleTag(id) {
  if (id && !tagById(prop, id)) return;
  const program = programForTag(prop, id);
  if (program) {
    setProgramGroup(propertyProjects(), program.id, !program.checked);
    touch();
    return;
  }
  setTagShown(prop, id, !tagShown(prop, id));
  tagsChanged();
}
// One half (existing 'e' or proposed 'p') of a tag, or of every tag (id '').
function togglePhase(id, ph) {
  if (id && !tagById(prop, id)) return;
  setPhaseShown(prop, id, ph, !phaseShown(prop, id, ph));
  tagsChanged();
}
// Hide or show objects one by one (the eye in the component list, HIDE in the panel, H): only
// these objects change; their tags and everything else on those tags stay as they are.
function hideThings(things, on) {
  // A model that is one object hides by its own switch (the eye beside its name in the list).
  const whole = things.filter(t => t.whole);
  for (const t of whole) setModelVisible(t.scanId, !on);
  if (whole.length && on) toast((whole[0].name || 'The model') + ' is hidden. The eye beside its name in the component list shows it again.', 'ok', 6000);
  things = things.filter(t => !t.whole);
  const keys = [...new Set(things.flatMap(t => t.keys))];
  if (!setHidden(prop, keys, on)) return;
  tagsChanged();
  if (on) toast((things.length === 1 ? (things[0].name || 'The object') + ' is' : things.length + ' objects are') + ' hidden. SHOW ALL HIDDEN in the component list (or Shift+H) brings back everything hidden this way.', 'ok', 6000);
}
function hideSelection() {
  if (picked.length && picked.every(t => t.keys.length || t.whole)) hideThings(picked, picked.some(t => t.whole || hiddenState(prop, t.keys) !== 'hidden'));
}
function showHidden() {
  const keys = showAllHidden(prop);
  if (!keys.length) { toast('Nothing is hidden on its own. A hidden tag is switched back on in the TAGS list.', 'ok'); return; }
  tagsChanged();
  toast('Everything hidden on its own is shown again.', 'ok');
}
function moveToTag(keys, tagId, count) {
  if (!keys.length) return;
  if (tagId === '__new') {
    const name = prompt('Name of the new tag');
    if (!name || !name.trim()) { renderInspector(); return; }
    tagId = addTag(prop, name).id;
  }
  assignTag(prop, keys, tagId);
  tagsChanged();
  const n = count || keys.length;
  toast(n + (n === 1 ? ' object is' : ' objects are') + ' now on ' + (tagId ? tagById(prop, tagId).name : UNTAGGED_LABEL) + '.', 'ok');
}

// ---------- environment panel ----------
// The LIGHTING controls (lighting.js): ready-made presets, then each value on its own.
const pct = v => Math.round(v * 100) + '%';
const LIGHT_FORMAT = { exposure: pct, contrast: pct, detailLight: pct, sunStrength: pct, fill: pct, shading: pct, cameraLight: pct, lampBrightness: pct, lampKelvin: v => Math.round(v) + ' K' };
const LIGHT_STEPS = { exposure: 0.05, contrast: 0.05, detailLight: 0.05, sunStrength: 0.05, fill: 0.05, shading: 0.05, cameraLight: 0.05, lampBrightness: 0.05, lampKelvin: 100 };
function lightRow(label, key, value, help, disabled = false) {
  return `<label class="v-row v-light-row" title="${escapeHtml(help)}"><span>${label}</span><input type="range" min="${LIGHTING_RANGES[key][0]}" max="${LIGHTING_RANGES[key][1]}" step="${LIGHT_STEPS[key]}" value="${value}" data-env="${key}" aria-label="${label}" aria-valuetext="${LIGHT_FORMAT[key](value)}" ${disabled ? 'disabled' : ''}><em aria-hidden="true">${LIGHT_FORMAT[key](value)}</em></label>`;
}
function lightSection(key, label, open, body) {
  return `<details class="v-light-section" data-light-section="${key}" ${open.has(key) ? 'open' : ''}><summary>${label}</summary><div>${body}</div></details>`;
}
function lightingHtml(env, open, listOpen) {
  const lit = lightingSettings(env), chosen = matchingPreset(env);
  const sources = fixtureSummary(lampSources);
  const total = lampSources.reduce((n, s) => n + s.lumens, 0);
  const lights = sources.length
    ? `<details class="v-light-list" ${listOpen ? 'open' : ''}><summary>${lampSources.length} light fixture${lampSources.length === 1 ? '' : 's'} &middot; ${total.toLocaleString()} lm estimated</summary><ul>${sources.map(e => `<li><span>${e.count} &times; ${escapeHtml(e.label)}</span><em>${e.lumens.toLocaleString()} lm${e.count > 1 ? ' each' : ''}</em></li>`).join('')}</ul><p>Output is estimated unless the fixture name gives lumens. Color in a fixture name overrides the lamp color control. A traced room without fixtures gets an estimated ceiling light based on its area.</p></details>`
    : '<p class="v-env-help">No modeled fixtures found. Use Fill light or Angled light to see inside.</p>';
  return `
      <div class="v-light-heading"><span>Lighting presets</span><span data-light-choice aria-live="polite">${chosen ? PRESET_LABELS[chosen][0] : 'Custom'}</span></div>
      <div class="v-light-presets" role="group" aria-label="Lighting presets">${Object.keys(LIGHTING_PRESETS).map(k => `<button type="button" class="v-light-preset ${chosen === k ? 'active' : ''}" data-light-preset="${k}" aria-pressed="${chosen === k}"><strong>${PRESET_LABELS[k][0]}</strong><small>${PRESET_LABELS[k][1]}</small></button>`).join('')}</div>
      <div class="v-light-picture" role="group" aria-label="Picture adjustments">
        ${lightRow('Brightness', 'exposure', lit.exposure, 'Raises or lowers the whole picture')}
        ${lightRow('Contrast', 'contrast', lit.contrast, 'Separates light and dark tones')}
        <p class="v-env-help">Brightness lifts the picture. Contrast separates light and dark tones.</p>
      </div>
      ${lightSection('tune', 'Fine tune lights', open, `
        <p class="v-env-help">Raise Fill light to open shadows, or Angled light to bring out profiles.</p>
        ${lightRow('Fill light', 'fill', lit.fill, 'Lifts shadows. Higher fill can make trim and corners look flatter.')}
        ${lightRow('Angled light', 'detailLight', lit.detailLight, 'Lights the model from above and to the left of the view to bring out profiles')}
        ${lightRow('Contact shadows', 'shading', lit.shading, 'Darkens joins and corners on High and Ultra when the view is still')}
        ${lightRow('Sun strength', 'sunStrength', lit.sunStrength, 'Strength of direct sun by day, moon at night')}
        ${lightRow('Camera light', 'cameraLight', lit.cameraLight, 'A soft lamp that moves with you')}
        <label class="v-row v-row-sel v-light-row"><span>Room lights</span>
          <select data-env="lamps"><option value="auto" ${lit.lamps === 'auto' ? 'selected' : ''}>On after dark</option><option value="on" ${lit.lamps === 'on' ? 'selected' : ''}>Always on</option><option value="off" ${lit.lamps === 'off' ? 'selected' : ''}>Off</option></select>
        </label>
        ${lightRow('Lamp level', 'lampBrightness', lit.lampBrightness, '100% is the estimated output of each fixture', lit.lamps === 'off')}
        ${lightRow('Lamp color', 'lampKelvin', lit.lampKelvin, 'Lower is warmer; higher is closer to daylight', lit.lamps === 'off')}
        ${lights}
        <p class="v-env-help">Lighting is illustrative. Use it to review the model.</p>`)}`;
}
// Keep the sliders, preset state and keyboard focus in place while trying different looks.
function syncLightingControls(p, env) {
  const lit = lightingSettings(env), chosen = matchingPreset(env);
  p.querySelectorAll('[data-light-preset]').forEach(b => {
    const on = b.dataset.lightPreset === chosen;
    b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on));
  });
  const label = chosen ? PRESET_LABELS[chosen][0] : 'Custom';
  const choice = p.querySelector('[data-light-choice]');
  if (choice.textContent !== label) choice.textContent = label;
  for (const r of p.querySelectorAll('.v-light-row [data-env]')) {
    const key = r.dataset.env;
    r.value = lit[key];
    if (r.type !== 'range') continue;
    const value = LIGHT_FORMAT[key](lit[key]);
    r.setAttribute('aria-valuetext', value);
    r.nextElementSibling.textContent = value;
    if (key === 'lampBrightness' || key === 'lampKelvin') r.disabled = lit.lamps === 'off';
  }
}
function sunLabel(el) { return el >= 0 ? 'SUN ' + Math.round(el) + '&deg;' : (el > -6 ? 'TWILIGHT' : 'NIGHT'); }
function renderEnvPanel(p = hud.env) {
  if (!p) return;
  const env = prop.env;
  const sections = new Set([...p.querySelectorAll('[data-light-section][open]')].map(d => d.dataset.lightSection));
  const listOpen = !!p.querySelector('.v-light-list[open]');
  const focused = p.contains(document.activeElement) ? document.activeElement.dataset.env : null;
  const { elevation: el } = currentSun();
  const panos = prop.photos.filter(ph => ph.kind === 'pano');
  const minutes = Math.round(env.time * 60);
  const timeLabel = String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
  const year = Number(env.date.slice(0, 4));
  p.innerHTML = `
    <button class="v-env-head" data-toggle aria-expanded="${p.classList.contains('open')}"><span>LIGHTING</span><span class="v-env-sun">${sunLabel(el)} &middot; ${timeLabel}</span><span class="v-env-caret">${p.classList.contains('open') ? '&#9662;' : '&#9656;'}</span></button>
    <div class="v-env-body">
      ${lightingHtml(env, sections, listOpen)}
      ${lightSection('sun', 'Sun and sky', sections, `
      <label class="v-row v-row-sel"><span>SUN PATH</span><select data-env="sunMode"><option value="manual" ${env.sunMode !== 'location' ? 'selected' : ''}>Manual lighting</option><option value="location" ${env.sunMode === 'location' ? 'selected' : ''}>Location + date</option></select></label>
      ${env.sunMode === 'location' ? `
        <label class="v-row v-row-sel"><span>LATITUDE</span><input type="number" min="-90" max="90" step="any" data-env="latitude" value="${env.latitude == null ? '' : finiteNum(env.latitude, 0)}" placeholder="Degrees, north +" required></label>
        <label class="v-row v-row-sel"><span>LONGITUDE</span><input type="number" min="-180" max="180" step="any" data-env="longitude" value="${env.longitude == null ? '' : finiteNum(env.longitude, 0)}" placeholder="Degrees, east +" required></label>
        <label class="v-row v-row-sel"><span>TIME ZONE</span><input data-env="timeZone" value="${escapeHtml(env.timeZone)}" placeholder="America/New_York" required></label>
        <label class="v-row v-row-sel"><span>DATE</span><input type="date" data-env="date" value="${escapeHtml(env.date)}" min="1900-01-01" max="2100-12-31" required></label>
        <label class="v-row"><span>DAY OF YEAR</span><input type="range" min="1" max="${daysInYear(year)}" step="1" value="${dayOfYear(env.date)}" data-env="dayOfYear"><em>${dayOfYear(env.date)}</em></label>
        <p class="v-env-help">Site coordinates; time zone adjusts for daylight saving. Set NORTH to match the model.</p>
      ` : ''}
      <p class="v-env-help" data-sun-status role="status"></p>
      <label class="v-row"><span>TIME</span><input type="range" min="0" max="24" step="0.1" value="${finiteNum(env.time, 14.5)}" data-env="time"><em data-time-readout>${timeLabel}</em></label>
      ${env.sunMode !== 'location' ? `<label class="v-row"><span>SUN AZIMUTH</span><input type="range" min="0" max="360" step="1" value="${finiteNum(env.azimuth, 200)}" data-env="azimuth"><em>${Math.round(finiteNum(env.azimuth, 200))}&deg;</em></label>` : ''}
      <label class="v-row"><span>NORTH</span><input type="range" min="0" max="360" step="1" value="${finiteNum(env.north, 0)}" data-env="north"><em>${Math.round(finiteNum(env.north, 0))}&deg;</em></label>
      <div class="v-row v-row-sel"><span>SKY</span>
        <select data-env="sky"><option value="dynamic" ${env.sky === 'dynamic' ? 'selected' : ''}>Dynamic sun</option><option value="studio" ${env.sky === 'studio' ? 'selected' : ''}>Studio</option><option value="pano" ${env.sky === 'pano' ? 'selected' : ''}>Panorama</option></select>
        ${env.sky === 'pano' ? `<select data-env="panoPhotoId"><option value="">(choose pano)</option>${panos.map(ph => `<option value="${escapeHtml(ph.id)}" ${ph.id === env.panoPhotoId ? 'selected' : ''}>${escapeHtml(ph.name)}</option>`).join('')}</select>` : ''}
      </div>
      `)}
      <div class="v-light-section v-light-view">
      <div class="v-row v-row-sel"><span>${ownQuality() ? 'QUALITY ON THIS DEVICE' : 'QUALITY'}</span>
        <select data-env="quality"><option value="ultra" ${quality() === 'ultra' ? 'selected' : ''}>Ultra (detail + 32-sample AO)</option><option value="high" ${quality() === 'high' ? 'selected' : ''}>High (AO + bloom)</option><option value="medium" ${quality() === 'medium' ? 'selected' : ''}>Medium</option><option value="low" ${quality() === 'low' ? 'selected' : ''}>Low</option></select>
      </div>
      ${ownQuality() ? '<p class="v-env-help">Kept on this device only. Computers keep the quality saved with the property.</p>' : ''}
      <label class="v-row"><span>X-RAY SEE-THROUGH</span><input type="range" class="v-xray-range" min="0" max="100" step="1" value="${Math.round((1 - finiteNum(env.xrayOpacity, 0.35)) * 100)}" aria-label="X-ray see-through"><em data-xray-readout>${Math.round((1 - finiteNum(env.xrayOpacity, 0.35)) * 100)}%</em></label>
      <div class="v-checks">
        <label><input type="checkbox" data-env="showCeilings" ${env.showCeilings !== false ? 'checked' : ''}> CEILINGS</label>
        <label><input type="checkbox" data-env="showGround" ${env.showGround !== false ? 'checked' : ''}> GROUND</label>
        <label><input type="checkbox" data-env="showGrid" ${env.showGrid ? 'checked' : ''}> GRID</label>
      </div>
      </div>
    </div>`;
  const toggle = p.querySelector('[data-toggle]');
  toggle.onclick = () => {
    const opened = p.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(opened));
    toggle.querySelector('.v-env-caret').textContent = opened ? '▾' : '▸';
  };
  if (focused) p.querySelector(`[data-env="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  let touchTimer = 0;
  const commit = () => { clearTimeout(touchTimer); touchTimer = setTimeout(() => touch(), 400); };
  const updateSun = () => {
    const status = p.querySelector('[data-sun-status]');
    try {
      const sun = environmentSun(env);
      const minutes = Math.round(env.time * 60);
      const clock = String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
      p.querySelector('[data-time-readout]').textContent = clock;
      p.querySelector('.v-env-sun').innerHTML = sunLabel(sun.elevation) + ' &middot; ' + clock;
      status.textContent = env.sunMode === 'location' ? 'Sun azimuth ' + Math.round(sun.azimuth) + '° · elevation ' + Math.round(sun.elevation) + '°' : '';
    } catch (e) { status.textContent = e.message + ' Manual lighting shown.'; }
  };
  updateSun();
  // How see-through X-ray draws the model (the X-ray switch is in the Display group).
  const xr = p.querySelector('.v-xray-range');
  if (xr) {
    xr.oninput = () => { env.xrayOpacity = 1 - Number(xr.value) / 100; p.querySelector('[data-xray-readout]').textContent = xr.value + '%'; applyXray(); };
    xr.onchange = () => { touch(); keepSoon(); };
  }
  p.querySelectorAll('input[type=range][data-env]').forEach(r => {
    r.oninput = () => {
      const key = r.dataset.env;
      if (key === 'dayOfYear') {
        env.date = dateForDay(year, Number(r.value));
        p.querySelector('[data-env=date]').value = env.date;
      } else env[key] = Number(r.value);
      if (LIGHT_FORMAT[key]) syncLightingControls(p, env);
      else {
        const em = r.parentElement.querySelector('em');
        if (key !== 'time' && em) em.textContent = Math.round(r.value) + (key === 'dayOfYear' ? '' : '°');
        updateSun();
      }
      applyEnvironment(); commit();
    };
  });
  p.querySelectorAll('input:not([type=range]):not([type=checkbox])').forEach(input => {
    input.onchange = () => {
      input.setCustomValidity('');
      if (input.dataset.env === 'timeZone' && !validTimeZone(input.value.trim())) input.setCustomValidity('Enter an IANA time zone, such as America/New_York.');
      if (!input.reportValidity()) return;
      env[input.dataset.env] = input.type === 'number' ? input.valueAsNumber : input.value.trim();
      applyEnvironment(); touch(); renderEnvPanel(p);
    };
  });
  p.querySelectorAll('select').forEach(s => {
    s.onchange = () => {
      // A touch device's quality is its own: kept in this browser, never saved with the property.
      const onPhone = s.dataset.env === 'quality' && ownQuality();
      if (onPhone) setDeviceQuality(s.value);
      else env[s.dataset.env] = s.value || null;
      if (s.dataset.env === 'quality') { applyTextureLimits(); rebuildModel(); applyQuality(); }
      if (s.dataset.env === 'sky') rebuildGround();
      if (s.dataset.env === 'panoPhotoId') panoMissing = null;   // a fresh choice gets a fresh try
      applyEnvironment();
      if (!onPhone) touch();
      if (s.dataset.env === 'lamps') syncLightingControls(p, env); else renderEnvPanel(p);
    };
  });
  p.querySelectorAll('[data-light-preset]').forEach(b => {
    b.onclick = () => { applyPreset(env, b.dataset.lightPreset); syncLightingControls(p, env); applyEnvironment(); touch(); };
  });
  p.querySelectorAll('input[type=checkbox]').forEach(c => {
    c.onchange = () => {
      env[c.dataset.env] = c.checked;
      if (c.dataset.env === 'showGrid') rebuildGround();
      if (c.dataset.env === 'showGround') groundGroup.visible = c.checked;
      applyEnvironment();
      touch();
    };
  });
}

function setDeviceQuality(name) {
  if (!QUALITY_NAMES.includes(name)) return;
  unsavedDeviceQuality = chooseDeviceQuality(browserStorage(), name) ? null : name;
}

export function mountEnvironmentSettings(host) {
  // MODEL with no property yet has nothing to set (and FILE must still open to add one).
  if (!prop || !scene) { host.innerHTML = '<p class="muted">Add a property to set its model environment.</p>'; return; }
  host.className='v-env open file-env';
  renderEnvPanel(host);
}

// ---------- inspector ----------
// Numbers from saved data go into attributes: anything that is not a finite number becomes the fallback.
function finiteNum(v, fallback) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function linkedProductsHtml(elementId) {
  const linked = [];
  for (const pr of propertyProjects()) for (const it of pr.items) {
    if ((it.elementIds || []).includes(elementId)) {
      for (const prod of ws.data.products) if ((prod.itemIds || []).includes(it.id)) linked.push(prod);
    }
  }
  if (!linked.length) return '';
  return `<div class="field"><label>Products on its scope items</label>` +
    linked.map(p => `<div class="stat-line"><span>${escapeHtml(p.name)}</span><b>${p.price ? '$' + Math.round(p.price).toLocaleString() : ''}</b></div><button class="btn small" data-research-product="${escapeHtml(p.id)}" data-research-element="${escapeHtml(elementId)}">RESEARCH PRODUCT</button>`).join('') + `</div>`;
}

function researchButtonHtml(elementId, role, label) {
  return `<button class="btn" data-research-role="${role}" data-research-element="${escapeHtml(elementId)}">${label}</button>`;
}
function bindResearchActions(root) {
  root.querySelectorAll('[data-research-role], [data-research-product]').forEach(button => {
    button.onclick = async () => {
      const elementId = button.dataset.researchElement;
      const role = button.dataset.researchRole;
      const wall = prop.walls.find(w => w.id === elementId);
      const room = prop.rooms.find(r => r.id === elementId);
      const opening = prop.openings.find(o => o.id === elementId);
      const elementKind = wall ? 'wall' : room ? 'room' : 'opening';
      let context;
      if (button.dataset.researchProduct) {
        const product = ws.data.products.find(p => p.id === button.dataset.researchProduct);
        if (!product) return;
        context = { kind: 'product', id: product.id, name: product.name, itemIds: product.itemIds || [], category: product.category || '', propertyId: prop.id, elementId, elementKind };
      } else if (role === 'fixture' && opening) {
        const name = opening.type === 'window' ? 'Window' : opening.width > 1.25 ? 'Cased opening' : 'Door';
        context = { kind: 'fixture', id: opening.id, name, category: opening.type, dimensions: opening.width + ' m wide × ' + opening.height + ' m high', propertyId: prop.id, elementId, elementKind };
      } else {
        const materialId = role === 'interior' ? wallInteriorMaterialId(wall, roomsOn(prop, levelOfWall(prop, wall).id)) : role === 'ceiling' ? room?.ceilingMaterial || 'mat-ceiling' : wall?.material || room?.material;
        const material = materialById(materialId);
        if (!material) { toast('Choose a material first.', 'warn'); return; }
        context = { kind: 'material', id: material.id, materialId: material.id, name: material.name, category: material.kind, finish: material.pattern, propertyId: prop.id, elementId, elementKind };
      }
      // Only the clicked element's description and local linking IDs enter the research view.
      try { const { openResearch } = await import('./research.js'); openResearch(context); }
      catch (e) { toast('Could not open research: ' + e.message, 'error'); }
    };
  });
}
function photoLinksHtml(elementId) {
  const linked = prop.photos.filter(ph => (ph.elementIds || []).includes(elementId) || ph.roomId === elementId);
  if (!linked.length) return '';
  return `<div class="field"><label>Photos</label><div class="v-thumbs small">${linked.map(ph =>
    `<button class="v-thumb" data-open-photo="${escapeHtml(ph.id)}" title="${escapeHtml(ph.name)}"><img src="${escapeHtml(ph.thumb)}" alt=""></button>`).join('')}</div></div>`;
}
function bindPhotoLinks(root) {
  root.querySelectorAll('[data-open-photo]').forEach(b => b.onclick = () => openLightbox(b.dataset.openPhoto));
}

function pinsListHtml() {
  const pinned = prop.photos.filter(ph => ph.pin);
  if (!pinned.length) return '';
  return `<h3 style="margin-top:14px">PINNED PHOTOS AND DOCUMENTS</h3>` + pinned.map(ph => `
    <div class="v-pin-row">
      <img src="${escapeHtml(ph.thumb)}" alt="">
      <span class="v-pin-name">${escapeHtml(ph.name)}</span>
      <button class="btn small" data-locate="${escapeHtml(ph.id)}" title="Fly to pin">LOCATE</button>
      ${ph.kind === 'pano' || ph.kind === 'document' ? '' : `<button class="btn small" data-match="${escapeHtml(ph.id)}" title="Stand where the photo was taken, with the photo over the model">PHOTO</button>`}
      <button class="btn small danger" data-unpin="${escapeHtml(ph.id)}" title="Remove pin">&times;</button>
    </div>`).join('');
}
function bindPinsList(root) {
  root.querySelectorAll('[data-locate]').forEach(b => b.onclick = () => { setSelection({ kind: 'pin', id: b.dataset.locate }); flyToPin(b.dataset.locate); });
  root.querySelectorAll('[data-unpin]').forEach(b => b.onclick = () => unpin(b.dataset.unpin));
  root.querySelectorAll('[data-match]').forEach(b => b.onclick = () => startMatch(b.dataset.match));
}
function notesListHtml() {
  if (!prop.notePins.length) return '';
  const hidden = markersShown('notes') ? '' : ' <span class="muted">(hidden)</span>';
  return `<h3 style="margin-top:14px">NOTES${hidden}</h3>` + prop.notePins.map(n => `
    <div class="v-pin-row v-note-row">
      <i class="v-note-chip" aria-hidden="true"></i>
      <span class="v-pin-name" title="${escapeHtml(n.text)}">${escapeHtml(n.text || '(empty note)')}</span>
      <button class="btn small" data-locate-note="${escapeHtml(n.id)}" title="Fly to note">LOCATE</button>
      <button class="btn small danger" data-delete-note="${escapeHtml(n.id)}" title="Delete note">&times;</button>
    </div>`).join('');
}
function bindNotesList(root) {
  root.querySelectorAll('[data-locate-note]').forEach(b => b.onclick = () => { flyToNote(b.dataset.locateNote); setSelection({ kind: 'note', id: b.dataset.locateNote }); });
  root.querySelectorAll('[data-delete-note]').forEach(b => b.onclick = () => deleteNote(b.dataset.deleteNote));
}
function unpin(id) {
  const ph = photoById(prop, id);
  if (!ph) return;
  ph.pin = null;
  removePin(id);
  touch();
  if (selection && selection.kind === 'pin' && selection.id === id) setSelection(null);
  else { renderInspector(); requestRender(2); }
}

function renderPinPanel() {
  const total = prop.photos.length, placed = prop.photos.filter(ph => ph.pin).length;
  const cur = pinPhotoId && photoById(prop, pinPhotoId);
  inspEl.innerHTML = `<h3>PIN A PHOTO OR DOCUMENT</h3>
    ${cur ? `<div class="v-thumb big active"><img src="${escapeHtml(cur.thumb)}" alt=""></div>
      <div class="stat-line"><span>Placing</span><b>${escapeHtml(cur.name)}</b></div>` : ''}
    ${total ? `<div class="stat-line"><span>Pinned</span><b>${placed} of ${total}</b></div>` : ''}
    <div class="empty">Click the wall, floor or scan surface to hang it on. It lies flat there like a print you put up, links to the room and wall, and moves with the wall${pinBatch ? '; then the next unpinned one comes up' : ''}. Where a photo was taken from is set separately, in PHOTO MODE. Pick another below to place it instead.</div>
    <div class="v-thumbs">${prop.photos.map(ph => `<button class="v-thumb ${ph.id === pinPhotoId ? 'active' : ''}" data-pick="${escapeHtml(ph.id)}" title="${escapeHtml(ph.name)}"><img src="${escapeHtml(ph.thumb)}" alt="">${ph.pin ? '<i class="v-pinned">PINNED</i>' : ''}</button>`).join('')}</div>
    ${total ? '' : '<div class="empty" style="margin-top:8px">No photos on this property yet.</div>'}
    <button class="btn primary" data-add>ADD PHOTOS</button>
    <input type="file" class="hidden-file" accept="image/*" multiple data-photo-file>
    <button class="btn" data-add-doc title="Shop drawings, spec sheets, schedules: PDFs or images of sheets">ADD DOCUMENTS</button>
    <input type="file" class="hidden-file" accept="application/pdf,.pdf,image/*" multiple data-doc-file>
    <button class="btn" data-cancel>${placed ? 'DONE' : 'CANCEL'}</button>`;
  inspEl.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
    pinPhotoId = b.dataset.pick;
    const ph = photoById(prop, pinPhotoId);
    pinBatch = !!(ph && !ph.pin);
    renderPinPanel(); setHint(pinHint());
  });
  const file = inspEl.querySelector('[data-photo-file]'), docFile = inspEl.querySelector('[data-doc-file]');
  inspEl.querySelector('[data-add]').onclick = () => file.click();
  inspEl.querySelector('[data-add-doc]').onclick = () => docFile.click();
  docFile.onchange = async () => {
    const files = Array.from(docFile.files || []);
    docFile.value = '';
    let first = null;
    for (const f of files) {
      try { setHint('Reading ' + f.name + '…'); const rec = await addDocumentFromFile(prop, f); first = first || rec; }
      catch (e) { toast('Could not add ' + f.name + ': ' + e.message, 'error'); }
    }
    if (first) { pinPhotoId = first.id; pinBatch = true; }
    if (tool === 'pin') { renderPinPanel(); setHint(pinHint()); }
  };
  file.onchange = async () => {
    const files = Array.from(file.files || []);
    file.value = '';
    let first = null;
    for (const f of files) {
      try { const rec = await addPhotoFromFile(prop, f); first = first || rec; }
      catch (e) { toast('Could not add ' + f.name + ': ' + e.message, 'error'); }
    }
    // New photos are placed in the order they were chosen, starting with the first.
    if (first) { pinPhotoId = first.id; pinBatch = true; }
    if (tool === 'pin') { renderPinPanel(); setHint(pinHint()); }
    renderEnvPanel();
  };
  inspEl.querySelector('[data-cancel]').onclick = () => { tool = 'select'; pinBatch = false; refreshPane(); renderInspector(); setHint(''); };
}

function modelObjectEvidence(scan, object) {
  const saved = scan.objectEvidence?.[object.key] || {};
  return { ...saved, position: objectOffset(scan, object), scale: scan.scale, rotation: scan.rot, sourceVersion:[scan.originalFileId,scan.bytes,scan.convertedAgainAt,scan.assetRevision] };
}
function uncertaintyRecord(mesh) {
  for (let o = mesh; o; o = o.parent) {
    const u = o.userData || {};
    if (u.inferredThreshold) return { evidence: { geometry: { status: 'inferred' } } };
    if (u.kind === 'scan') {
      const scan = prop.scans.find(s => s.id === u.id);
      if (scan?.kind !== 'mesh') return scan;
      const object = modelObjectTree(o).ofMesh.get(mesh);
      return object && scan ? modelObjectEvidence(scan, object) : scan;
    }
    const collection = { wall: 'walls', opening: 'openings', fixture: 'fixtures', room: 'rooms', ceiling: 'rooms', trim: 'trims' }[u.kind];
    if (collection) { const record=prop[collection]?.find(r => r.id === u.id); if(record) return elementEvidenceRecord(prop, u.kind, record); }
  }
  return null;
}
function renderEvidenceInspector() {
  if (!inspEl || !selection || picked.length > 1 || tool === 'pin' || match || selection.kind === 'face') return;
  const object = selectedModelObject();
  const scan = selection.kind === 'scan' && prop.scans.find(s => s.id === selection.id);
  const collection = { wall:'walls', opening:'openings', fixture:'fixtures', room:'rooms', ceiling:'rooms', trim:'trims' }[selection.kind];
  const native = prop[collection]?.find(r => r.id === selection.id);
  const record = object ? modelObjectEvidence(scan, object) : scan || elementEvidenceRecord(prop, selection.kind, native);
  if (!record) return;
  const e = record.evidence?.geometry || {}, section = document.createElement('section');
  section.innerHTML = `<h3>GEOMETRY EVIDENCE</h3><p class="empty">${escapeHtml(evidenceState(record))}. Brand identity does not determine appearance.</p>
    <div class="field"><label>Status</label><select data-evidence-status>${EVIDENCE_STATES.map(k => `<option value="${k}" ${e.status === k ? 'selected' : !e.status && k === 'unknown' ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
    <div class="field"><label>Photo, document or measurement reference</label><input type="text" data-evidence-source value="${escapeHtml(e.source || '')}"></div>
    <div class="field"><label>Notes</label><input type="text" data-evidence-note value="${escapeHtml(e.note || '')}"></div>
    <button class="btn" data-evidence-save>REVIEW EVIDENCE</button><p data-evidence-error role="status"></p>`;
  if (selection.kind === 'opening') {
    const issues = openingProblems(prop, record), dimensions=openingDimensions(prop,record);
    const profile = document.createElement('section');
    // What the opening is built with, as the model holds it (measured details first, then the
    // flat profile, as the build reads them). Sizes and details change in SketchUp.
    const sizes=record.type==='window'?['frameWidth','sashWidth','muntinWidth','casingWidth','casingDepth']:['jambWidth','leafThickness','casingWidth','casingDepth','handleHeight','handleBackset'];
    const label=k=>k.replace(/[A-Z]/g,c=>' '+c.toLowerCase()).replace(/^./,c=>c.toUpperCase());
    const rows=[...sizes.map(k=>[k,openingProfileValue(record,k)]).filter(([,v])=>Number.isFinite(v)).map(([k,v])=>[label(k),fmtLen(v)]),
      ...(record.type==='window'?openingGridFields(record).map(k=>[label('observedGrid'+k[0].toUpperCase()+k.slice(1)),openingProfileValue(record,k)]):[['Hardware',openingProfileValue(record,'hardware')],['Door face',openingProfileValue(record,'panels')==='six'?'Six panel':openingProfileValue(record,'panels')?'Flat':undefined]])
        .filter(([,v])=>v!=null&&v!=='')];
    profile.innerHTML=`<h3>OPENING CONFIGURATION</h3><p class="empty">Width and height are the hole in the wall. Profiles and hardware stay provisional until documented; change them in SketchUp.</p>${issues.length?`<p role="alert">${issues.map(escapeHtml).join('; ')}</p>`:''}
      ${record.type!=='window' && dimensions.leaves ?`<div class="stat-line"><span>Slab width per leaf</span><b>${escapeHtml(fmtLen(dimensions.slabWidth))}</b></div>`:''}
      ${rows.map(([k,v])=>`<div class="stat-line"><span>${escapeHtml(k)}</span><b>${escapeHtml(String(v))}</b></div>`).join('')}`;
    inspEl.append(profile);
  }
  inspEl.append(section);
  section.querySelector('[data-evidence-save]').onclick = () => {
    try {
      setEvidence(record, 'geometry', section.querySelector('[data-evidence-status]').value, section.querySelector('[data-evidence-source]').value, section.querySelector('[data-evidence-note]').value);
      if (native) native.evidence = record.evidence;
      if (object) { scan.objectEvidence ||= {}; scan.objectEvidence[object.key] = { ...scan.objectEvidence[object.key], evidence: record.evidence }; }
      touch(); renderInspector(); requestRender(2);
    } catch (e) { section.querySelector('[data-evidence-error]').textContent = e.message; }
  };
}

function renderInspector() {
  refreshPane();
  renderInspectorBody();
  renderEvidenceInspector();
  renderObjects();
  if (!inspEl || tool === 'pin' || tool === 'paint' || match) return;
  if (!fieldLayout() && !clientMode && !besideMode && tool === 'select' && selection) {
    const members = (picked.length ? picked : [{ sel: selection }]).map(t => selectionMember(t.sel, t.name)).filter(Boolean);
    if (members.length) {
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'btn small'; add.textContent = 'Add';
      add.title = 'Select more components for a named group';
      add.onclick = () => showComponentGroup(members);
      inspEl.prepend(add);
    }
  }
  addProjectBlock();
  if (picked.length <= 1 && (selection?.kind === 'scan' || selection?.kind === 'trim')) {
    const projectId = selection.kind === 'scan'
      ? prop.scans.find(s => s.id === selection.id)?.projectId : trimById(selection.id)?.projectId;
    const projects = propertyProjects();
    const choices = panelChoices(projects, projectId);
    if (choices && !clientMode) {
      inspEl.insertAdjacentHTML('afterbegin', panelChoicesHtml(choices, ws.data.products));
      const picker = inspEl.querySelector('.model-panel-options');
      for (const button of picker.querySelectorAll('[data-panel-option]')) button.onclick = () => {
        const target = choosePanel(projects, projectId, button.dataset.panelOption, picker.querySelector('select').value === 'room');
        if (!target) return toast('This panel option has no matching room setup.', 'warn');
        touch();
        const scan = prop.scans.find(s => s.projectId === target.id);
        const trim = prop.trims?.find(t => t.projectId === target.id);
        setSelection(scan ? { kind: 'scan', id: scan.id } : trim ? { kind: 'trim', id: trim.id } : null);
      };
    }
  }
  // One object of a model, and several objects, draw their own tag line (object-panel.js).
  if (!selection || picked.length > 1 || selectedModelObject() || selection.kind === 'face' || selection.board) return;
  const sec = document.createElement('div');
  sec.className = 'v-tags';
  if (selection.kind === 'scan') { sec.innerHTML = tagPickHtml(); bindTagPick(sec); }
  else if (tagPicks.length) { const ctx = thingsCtx(picked); sec.innerHTML = planTagHtml(ctx); bindPlanTag(sec, ctx); }
  else return;
  const h = inspEl.querySelector('h3');
  if (h) h.after(sec); else inspEl.prepend(sec);
}
// The PROJECT block (project-pieces-ui.js) for the selected pieces: trim sections, plan
// elements, or one whole model.
let projectGroupOpen = false;
function selectedPieces() {
  const tids = trimIds();
  if (tids.length) return { refs: tids.map(id => ({ kind: 'trim', id })), label: 'trim section' };
  if (!selection) return null;
  if (selection.kind === 'scan') return !selectedModelObject() && picked.length < 2 ? { refs: [{ kind: 'scan', id: selection.id }], label: 'model' } : null;
  const refs = (picked.length ? picked.map(t => t.sel) : [selection]).filter(Boolean).map(s => ({ kind: s.kind === 'ceiling' ? 'room' : s.kind, id: s.id }));
  if (!refs.length || !refs.every(r => PIECE_KINDS[r.kind] && r.kind !== 'scan')) return null;
  const kinds = new Set(refs.map(r => r.kind));
  return { refs, label: kinds.size === 1 ? refs[0].kind : 'piece' };
}
function addProjectBlock() {
  // One board belongs to its section's project; its panel is about the board.
  if (selection && selection.board) return;
  const sel = selectedPieces();
  if (!sel) return;
  const records = sel.refs.map(r => pieceRecord(prop, r.kind, r.id)).filter(Boolean);
  if (!records.length) return;
  const ctx = {
    projects: ws.data.projects, propId: prop.id, records, kindLabel: sel.label, openGroup: projectGroupOpen,
    assign: id => { beginGeometryEdit(prop, 'project of ' + sel.label + 's'); assignProject(prop, sel.refs, id); touch(); renderInspector(); },
    group: ({ name, parentId, newParentName }) => {
      let parent = parentId ? ws.data.projects.find(p => p.id === parentId) : null;
      if (!parent) { parent = newProjectRecord(prop.id, newParentName || 'Model groups'); ws.data.projects.push(parent); }
      const sub = newProjectRecord(prop.id, name, { parentId: parent.id, category: parent.category || 'interior' });
      ws.data.projects.push(sub);
      beginGeometryEdit(prop, 'group ' + sel.label + 's');
      assignProject(prop, sel.refs, sub.id);
      projectGroupOpen = false;
      touch(); renderInspector();
      toast('Grouped ' + sel.refs.length + ' ' + sel.label + (sel.refs.length === 1 ? '' : 's') + ' as ' + parent.name + ' / ' + name + '.', 'ok');
    },
    selectOne: lastClickedPiece && sel.refs.some(r => r.kind === lastClickedPiece.kind && r.id === lastClickedPiece.id) ? () => selectPieces(lastClickedPiece.kind, [lastClickedPiece.id]) : null,
  };
  const box = document.createElement('div');
  box.className = 'v-project';
  box.innerHTML = projectBlockHtml(ctx);
  bindProjectBlock(box, ctx);
  const details = box.querySelector('details');
  if (details) details.ontoggle = () => { projectGroupOpen = details.open; };
  const h = inspEl.querySelector('h3');
  if (h) h.after(box); else inspEl.prepend(box);
}
// What the tag line and the HIDE button of the selected objects need (object-panel.js).
function thingsCtx(things) {
  const keys = [...new Set(things.flatMap(t => t.keys))];
  const ids = keys.map(k => tagIdOf(prop, k) || UNTAGGED);
  const mixed = new Set(ids).size > 1;
  const tag = !mixed && ids[0] ? tagById(prop, ids[0]) : null;
  return {
    prop, tagOptions: tagOptions(ids[0], { mixed }), hidden: hiddenState(prop, keys),
    tagOff: !mixed && keys.length && !tagShown(prop, ids[0]) ? (tag ? tag.name : UNTAGGED_LABEL) : '',
    setTag: value => moveToTag(keys, value, things.length), hide: on => hideThings(things, on), frame: () => frameThings(things),
  };
}
function frameThings(things) {
  const box = new THREE.Box3(), one = new THREE.Box3();
  for (const t of things) {
    const tree = t.scanId && scanObjs[t.scanId] ? modelObjectTree(scanObjs[t.scanId]) : null;
    const o = tree && tree.byKey.get(t.key);
    if (o) { box.union(objectBox(o, one)); continue; }
    if (t.whole && scanObjs[t.scanId]) { box.union(one.setFromObject(scanObjs[t.scanId])); continue; }
    for (const k of t.keys) { const obj = objectForKey(k); if (obj) box.union(one.setFromObject(obj)); }
  }
  frameBox(box);
}
// The component list over the left of the view (object-list.js).
let listReveal = false;
// The list is on the screen when the Tiksi menu has it there, except while the whole view
// takes clicks for something else: PHOTO MODE lays a photo over it, and PIN hangs a photo
// where the next click lands.
function placeObjectList() {
  if (!hud.objects) return;
  hud.objects.hidden = !onScreen('model.objects', true) || !!match || tool === 'pin' || fieldLayout() || besideMode;
  // The bars in the middle of the view move over to make room for the list (viewer.css).
  wrapEl && wrapEl.classList.toggle('v-list-on', !hud.objects.hidden);
}
function renderObjects() {
  placeObjectList();
  if (!hud.objects || hud.objects.hidden || !prop) return;
  const ctx = () => ({
    prop, models: prop.scans.map(s => ({ scan: s, tree: scanObjs[s.id] ? modelObjectTree(scanObjs[s.id]) : null, state: scanState[s.id] })),
    selected: new Set(picked.map(t => t.key)), wholeModel: selection && selection.kind === 'scan' && !selectedModelObject() && picked.length < 2 ? selection.id : null,
    get tagsHtml() { return tagManagerHtml(); }, bindTags: bindTagManager,   // built only when the TAGS tab shows
    select: (thing, add) => pickThing(thing, add), selectModel: id => setSelection({ kind: 'scan', id }), frame: thing => frameThings([thing]),
    hide: hideThings, showAll: showHidden, setModelVisible,
    close: () => setOnScreen('model.objects', false), refresh: ctx, reveal: listReveal,
  });
  renderObjectList(hud.objects, ctx());
  listReveal = false;
}
// After a rebuild of the plan model (a slider can ask for one per frame): once things settle.
let listTimer = 0;
function renderObjectsSoon() {
  clearTimeout(listTimer);
  const token = mountId;
  listTimer = setTimeout(() => { if (token === mountId && scene) renderObjects(); }, 200);
}
function openList(tab) {
  showListTab(tab);
  if (!onScreen('model.objects', true)) setOnScreen('model.objects', true); else renderObjects();
}
function setModelVisible(id, on) {
  const s = prop.scans.find(x => x.id === id);
  if (!s) return;
  s.visible = !!on;
  applyScanTransform(s, scanObjs[id]);
  fitShadow(); applyEnvironment(); touch(); requestRender(3);
  loadShownScans(); refreshPane(); renderInspector(); keepSoon();
}
function modelPanelCtx(s, obj) {
  return { prop, scan: s, obj, picks: tagPicks, models: prop.scans.map(x => ({ scan: x, root: scanObjs[x.id] && scanObjs[x.id].userData.inner })).filter(x => x.root),
    reload: () => addScanToScene(s), rerender: renderInspector, toast, viewsChanged: () => { renderViews(); touch(); },
    select: keys => setSelection({ kind: 'scan', id: s.id, tagKey: keys[0] }, keys),
    selectComponent: c => { const tree = obj && modelObjectTree(obj); const objects = tree ? c.instances.map(n => tree.ofNode.get(n)).filter(Boolean) : []; if (objects.length) pickObjects(s.id, objects); } };
}
// The panel for one object of an imported model: that object and nothing else.
function renderObjectPanel(o) {
  const s = prop.scans.find(x => x.id === selection.id), w = scanObjs[s.id], tree = modelObjectTree(w);
  const things = picked;
  let owner = o;
  while (owner && owner.kind !== 'component') owner = owner.parent;
  const linked = ws.data.products.find(p => p.id === s.partProducts?.[o.key]);
  const ctx = {
    ...thingsCtx(things), scan: s, tree, object: o, offset: objectOffset(s, o),
    productHtml: linked || !owner ? productReference(linked) : componentCardHtml(modelPanelCtx(s, w), componentKeyOf(owner.nodes[0])),
    selectObjects: objects => pickObjects(s.id, objects), selectModel: () => setSelection({ kind: 'scan', id: s.id }),
    moveTo: offset => moveObjectTo(s, w, o, offset),
  };
  inspEl.innerHTML = objectPanelHtml(ctx);
  bindObjectPanel(inspEl, ctx);
  bindModelPanel(inspEl, modelPanelCtx(s, w));
}
// ---------- floor review ----------
// What PROPOSE PLAN FROM SCAN found level in the scan (scan-surfaces.js floorDetectionReport):
// each horizontal surface, which ones it took as a floor or ceiling, their heights, areas and
// where they lie in plan. Kept with the scan; read-only.
function floorReviewHtml(scan) {
  const r = scan.floorDetection;
  if (!r || !Array.isArray(r.surfaces)) return '';
  const role = sf => r.levels.some(l => l.datum && l.datum.surfaceId === sf.id) ? ' · floor datum' : r.levels.some(l => l.datum && l.datum.ceilingSurfaceId === sf.id) ? ' · ceiling' : '';
  const L = v => fmtLen(v, { short: true });
  const row = sf => `<tr><td>${escapeHtml(sf.id)}${role(sf)}</td><td>${escapeHtml(L(sf.elevation))}</td><td>${escapeHtml(L(sf.minElevation) + ' to ' + L(sf.maxElevation))}</td><td>${escapeHtml(fmtArea(sf.area))}</td><td>${escapeHtml(sf.facing)}</td>
    <td>${escapeHtml(L(sf.bounds.x1 - sf.bounds.x0) + ' × ' + L(sf.bounds.z1 - sf.bounds.z0))}</td><td>${escapeHtml(L(sf.bounds.x0) + ', ' + L(sf.bounds.z0))}</td></tr>`;
  return `<details data-floor-review ${r.required ? 'open' : ''}><summary>${escapeHtml(floorReviewText(r, v => fmtLen(v)))}</summary>
    <p>Level surfaces the scan shows, kept apart from the model's levels. Heights are from the project's floor datum; positions are plan east and south of the plan's origin.</p>
    <table><thead><tr><th>Surface</th><th>Height</th><th>Range</th><th>Area</th><th>Facing</th><th>Size</th><th>Corner at</th></tr></thead><tbody>${r.surfaces.map(row).join('')}</tbody></table>
    <p>The underlay keeps lower supported surfaces within each storey's height range. Site evidence is not an indoor area measurement.</p></details>`;
}

// ---------- room faces ----------
// Walls are picked by room face (room-faces.js): the surface one room sees, inside corner to
// inside corner. The faces come from the model as built, per level (buildPropertyGroup).
const SMALL_FACE = 0.0762;   // m (3"): faces shorter than this share one line in the face list
function allFaces() {
  const out = [];
  for (const l of (modelGroup && modelGroup.userData.levels) || []) for (const f of l.group.userData.faces || []) out.push({ ...f, levelId: l.id });
  return out;
}
function faceById(id) { return allFaces().find(f => f.id === id) || null; }
function faceThing(id) {
  const f = faceById(id);
  return { key: 'face:' + id, keys: ['face:' + id], scanId: null, name: f ? f.label : 'Wall face', sel: { kind: 'face', id } };
}
function selectFaces(ids) {
  const things = ids.map(faceThing);
  if (!things.length) { setSelection(null); return; }
  setSelection(things[things.length - 1].sel, things.map(t => t.key), things);
}
// The finish a face wears, as drawn (wall-solids.js wallFaceMaterialIds: the side's own finish,
// else the automatic one), or null when the walls it is made of differ.
function faceFinish(f) {
  const rooms = roomsOn(prop, f.levelId);
  const ids = new Set(f.parts.map(p => wallPartFinish(p, prop.walls, rooms) || ''));
  return ids.size === 1 ? [...ids][0] : null;
}
// A face its trim divides (wall-regions.js): each piece with its area and the finish it wears.
function facePiecesHtml(f) {
  const lvl = ((modelGroup && modelGroup.userData.levels) || []).find(l => l.id === f.levelId);
  const res = lvl && lvl.group.userData.regions && lvl.group.userData.regions.get(f.id);
  if (!res || res.regions.length < 2) return '';
  const trims = (prop.trims || []).filter(t => f.parts.some(p => p.wallId === t.wallId));
  const own = faceFinish(f);
  const rows = res.regions.map(r => {
    const label = regionLabel(r, trims, res.regions.length), m = materialById(r.finish || own);
    return `<div class="stat-line" data-face-piece="${escapeHtml(r.key)}"><span>${escapeHtml(label.charAt(0).toUpperCase() + label.slice(1))} &middot; ${escapeHtml(fmtArea(r.area))}</span><b>${escapeHtml(m ? m.name : 'Automatic')}</b></div>`;
  }).join('');
  return `<h3>PIECES</h3><div class="v-face-rows">${rows}</div><p class="empty">Trim and casings divide this wall. PAINT (B) paints one piece per click.</p>`;
}
function renderFacePanel() {
  const faces = picked.map(t => faceById(t.sel.id)).filter(Boolean);
  if (!faces.length) { setSelection(null); return; }
  const t = faceTotals(faces), one = faces.length === 1 ? faces[0] : null;
  const finishes = new Set(faces.map(faceFinish));
  const finish = finishes.size === 1 ? [...finishes][0] : null;
  const levelName = id => (prop.levels.find(l => l.id === id) || {}).name || '';
  const line = (k, v, title) => `<div class="stat-line"${title ? ` title="${escapeHtml(title)}"` : ''}><span>${escapeHtml(k)}</span><b>${escapeHtml(v)}</b></div>`;
  const walls = one ? [...new Set(one.parts.map(p => p.wallId))] : [];
  const roomIds = [...new Set(faces.map(f => f.roomId).filter(Boolean))];
  inspEl.innerHTML = `<h3>${one ? 'WALL FACE' : faces.length + ' WALL FACES'}</h3>
    ${one ? elementReference(null, materialById(finish)) : ''}
    ${one ? `<div class="op-name">${escapeHtml(one.label)}</div>${prop.levels.length > 1 ? line('Level', levelName(one.levelId)) : ''}${line('Height', fmtLen(one.height))}`
      : (() => {
        // Faces under 3" (a wall end showing past a wall that butts into it) are real surface
        // and count in the totals, but share one line here.
        const small = faces.filter(f => f.length < SMALL_FACE), rows = faces.filter(f => f.length >= SMALL_FACE);
        return `<div class="v-face-rows">${rows.map(f => `<div class="stat-line" title="${escapeHtml(fmtArea(f.gross))} gross, ${f.openings.length} opening${f.openings.length === 1 ? '' : 's'}"><span>${escapeHtml(f.label)} &middot; ${escapeHtml(fmtLen(f.length))}</span><b>${escapeHtml(fmtArea(f.net))}</b></div>`).join('')}
          ${small.length ? `<div class="stat-line" title="Wall ends showing past a wall that butts into them"><span>${small.length} small return${small.length === 1 ? '' : 's'} under ${escapeHtml(fmtLen(SMALL_FACE))}</span><b>${escapeHtml(fmtArea(small.reduce((n, f) => n + f.net, 0)))}</b></div>` : ''}</div>`;
      })()}
    <h3>${one ? 'TAKEOFF' : 'TOTAL'}</h3>
    ${line('Area, gross', fmtArea(t.gross), 'Area of the visible wall run with its doors and windows filled in')}
    ${line('Openings subtracted', t.openings + (t.openings ? ' (' + fmtArea(t.gross - t.net) + ')' : ''), 'Doors and windows in these faces, each counted once per face')}
    ${line('Area, net', fmtArea(t.net), 'Gross area less the doors and windows')}
    ${line('Face length', fmtLen(t.length), 'Along the floor, inside corner to inside corner')}
    ${line('Baseboard length', fmtLen(t.baseboard), 'Finished wall length at the floor, between door openings')}
    ${one ? facePiecesHtml(one) : ''}
    <div class="field" style="margin-top:10px"><label>Finish, floor to ceiling${faces.length > 1 ? ' (all ' + faces.length + ')' : ''}</label>${materialSelectHtml('wall', finish || '', 'data-face-mat').replace('(none)', finishes.size > 1 ? '(several finishes)' : 'Automatic (the wall\'s own)')}</div>
    ${roomIds.length === 1 ? `<button class="btn" data-face-room title="Select every wall face of this room">SELECT ALL WALLS OF ${escapeHtml((prop.rooms.find(r => r.id === roomIds[0]) || {}).name || 'THIS ROOM').toUpperCase()}</button>` : ''}
    ${one ? walls.map(id => `<button class="btn" data-face-wall="${escapeHtml(id)}" title="The wall behind this face: its research, scope, products, photos and trim">THE WALL BEHIND${walls.length > 1 ? ' (' + (walls.indexOf(id) + 1) + ' of ' + walls.length + ')' : ''}</button>`).join('') : ''}
    <p class="empty">Click a wall to select its finished surface to the corners, including its returns. Shift-click adds or removes faces. Walls change in SketchUp.</p>`;
  inspEl.querySelector('[data-face-mat]').onchange = e => {
    const id = e.target.value;
    if (!id && finishes.size > 1) return;
    beginGeometryEdit(prop, faces.length > 1 ? 'change wall finishes' : 'change wall finish');
    // The whole face, floor to ceiling: the paint on its regions goes too (wall-regions.js).
    for (const f of faces) paintFace(f, wallsOn(prop, f.levelId), id);
    touch(); rebuildModel(); renderInspector();
  };
  const fr = inspEl.querySelector('[data-face-room]');
  if (fr) fr.onclick = () => selectFaces(allFaces().filter(f => f.roomId === roomIds[0]).map(f => f.id));
  inspEl.querySelectorAll('[data-face-wall]').forEach(b => b.onclick = () => setSelection({ kind: 'wall', id: b.dataset.faceWall }));
}
function renderMultiPanel() {
  const ctx = { ...thingsCtx(picked), count: picked.length, names: picked.map(t => t.name || (t.sel && t.sel.kind) || 'object') };
  inspEl.innerHTML = multiPanelHtml(ctx);
  bindMultiPanel(inspEl, ctx);
}
function tagOptions(current, { mixed = false, extra = '' } = {}) {
  return (mixed ? '<option value="__mixed" selected>(several tags)</option>' : '') + extra +
    `<option value="" ${!mixed && !current ? 'selected' : ''}>${UNTAGGED_LABEL}</option>` +
    prop.tags.map(t => `<option value="${escapeHtml(t.id)}" ${!mixed && current === t.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('') +
    '<option value="__new">New tag...</option>';
}
// The selected objects' tag: one select moves them all.
function tagPickHtml() {
  const s = selection.kind === 'scan' ? prop.scans.find(x => x.id === selection.id) : null;
  const ids = tagPicks.map(k => tagIdOf(prop, k) || UNTAGGED);
  const mixed = new Set(ids).size > 1;
  const one = tagPicks.length === 1 ? tagPicks[0] : null;
  const part = one && s && scanObjs[s.id] ? partByKey(scanObjs[s.id], one) : null;
  const comp = part ? partComponentName(scanObjs[s.id], part.object) : '';
  const what = tagPicks.length > 1 ? tagPicks.length + ' objects selected' : part ? 'Part: ' + partName(part) + (comp && comp !== partName(part) ? ' (component ' + comp + ')' : '') : '';
  return `${what ? `<div class="stat-line"><span>${escapeHtml(what)}</span><b></b></div>` : ''}
    ${tagPicks.length ? `<div class="field"><label>Tag${tagPicks.length > 1 ? ' (moves all ' + tagPicks.length + ')' : ''}</label><select data-tag-pick title="Shift-click more objects to move several at once">${tagOptions(ids[0], { mixed })}</select></div>` : ''}
    ${tagPicks.length ? phasePickHtml() : ''}
    ${s && scanObjs[s.id] ? `<button class="btn" data-tag-detect title="Give every part of this model its automatic tag again: the file's own tags, then part names, then shape. Parts you moved to a tag yourself are moved back.">DETECT TAGS AGAIN</button>` : ''}
    ${s && scanObjs[s.id] ? `<div class="field"><label>Tag every part of this model</label><select data-tag-model>${tagOptions('', { extra: '<option value="__keep" selected>(choose a tag)</option>' }).replace(`<option value="" selected>`, '<option value="">')}</select></div>` : ''}
    <div class="empty" style="margin:0 0 8px">Shift-click adds objects to the selection.</div>`;
}
// Existing or proposed: the selected objects' own phase, or following their project.
function phasePickHtml() {
  const own = new Set(tagPicks.map(k => (prop.phaseOf && prop.phaseOf[k]) || ''));
  const now = new Set(tagPicks.map(k => phaseOfKey(prop, k)));
  const cur = own.size === 1 ? [...own][0] : '__mixed';
  const follows = now.size === 1 && own.has('') && own.size === 1 ? ' (' + PHASE_LABEL[[...now][0]].toLowerCase() + ')' : '';
  return `<div class="field"><label>Existing or proposed</label><select data-phase-pick title="Proposed objects are new work: their tag is written to SketchUp as name_p in the Proposed folder">
    ${cur === '__mixed' ? '<option value="__mixed" selected>(several)</option>' : ''}
    <option value="" ${cur === '' ? 'selected' : ''}>As its project says${follows}</option>
    ${PHASES.map(ph => `<option value="${ph}" ${cur === ph ? 'selected' : ''}>${PHASE_LABEL[ph]}</option>`).join('')}
  </select></div>`;
}
function bindTagPick(root) {
  const phase = root.querySelector('[data-phase-pick]');
  if (phase) phase.onchange = () => { if (phase.value === '__mixed') return; if (setPhase(prop, tagPicks.slice(), phase.value || null)) tagsChanged(); };
  const pick = root.querySelector('[data-tag-pick]');
  if (pick) pick.onchange = () => { if (pick.value !== '__mixed') moveToTag(tagPicks.slice(), pick.value); };
  const again = root.querySelector('[data-tag-detect]');
  if (again) again.onclick = () => {
    const s = prop.scans.find(x => x.id === selection.id), obj = s && scanObjs[s.id];
    if (!obj) return;
    const n = detectModelTags(prop, s, obj, { again: true });
    tagsChanged();
    toast(n + (n === 1 ? ' part' : ' parts') + ' of ' + s.name + ' tagged again.', 'ok');
  };
  const all = root.querySelector('[data-tag-model]');
  if (all) all.onchange = () => {
    if (all.value === '__keep') return;
    const keys = Object.keys(prop.tagOf).filter(k => k.startsWith('node:' + selection.id + '#'));
    moveToTag(keys, all.value);
  };
}
// TAGS, with nothing selected: rename, recolour, show or hide, add and delete tags.
let tagLinksOpen = false;
function tagToggleTitle(id, name, shown) {
  const program = programForTag(prop, id);
  return program
    ? (program.checked ? 'Exclude ' : 'Include ') + name + ' in Estimate and Schedule'
    : (shown ? 'Hide ' : 'Show ') + name;
}

function tagManagerHtml() {
  const counts = tagCounts(prop), halves = phaseCounts(prop);
  const row = t => {
    const program = programForTag(prop, t.id), on = tagShown(prop, t.id);
    const pressed = program && on && !program.checked ? 'mixed' : on;
    return `<div class="v-tag-row" data-tag-row="${escapeHtml(t.id)}">
      <button class="v-tag-eye ${on ? 'on' : ''}" data-tag-eye="${escapeHtml(t.id)}" aria-pressed="${pressed}" title="${escapeHtml(tagToggleTitle(t.id, t.name, on))}">${icon(on ? 'eye' : 'eye-off')}</button>
      <input type="color" data-tag-color="${escapeHtml(t.id)}" value="${escapeHtml(t.color)}" title="Colour">
      <input type="text" data-tag-name="${escapeHtml(t.id)}" value="${escapeHtml(t.name)}" aria-label="Tag name" maxlength="80">
      <span class="v-tag-n" title="Objects on this tag">${counts.get(t.id) || 0}</span>
      <span class="v-tag-phases">${program ? '' : PHASES.map(ph => { const on = phaseShown(prop, t.id, ph), n = (halves.get(t.id) || {})[ph] || 0;
        return `<button class="v-tag-phase ${on ? 'on' : ''}" data-tag-phase="${escapeHtml(t.id)}" data-ph="${ph}" aria-pressed="${on}" title="${on ? 'Hide' : 'Show'} ${PHASE_LABEL[ph].toLowerCase()} ${escapeHtml(t.name)} (${n})">${ph.toUpperCase()}</button>`; }).join('')}</span>
      <button class="v-tag-del" data-tag-del="${escapeHtml(t.id)}" title="Delete ${escapeHtml(t.name)}; its objects move to Untagged">${icon('close')}</button>
    </div>`;
  };
  const projects = propertyProjects().filter(p => p.propertyId === prop.id && !p.parentId);
  const links = projects.length ? `<details class="v-tag-links" ${tagLinksOpen ? 'open' : ''}>
    <summary>Link tags to projects</summary>
    <p class="empty">Linked tags follow Estimate and Schedule in every saved view. Their switches also include or exclude the project.</p>
    ${prop.tags.map(t => {
      const linked = programForTag(prop, t.id)?.id;
      return `<label>${escapeHtml(t.name)}<select data-tag-program="${escapeHtml(t.id)}" aria-label="Project linked to ${escapeHtml(t.name)}">
        <option value="">None</option>${projects.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === linked ? 'selected' : ''}>${escapeHtml(p.name || 'Project')}</option>`).join('')}
      </select></label>`;
    }).join('')}
  </details>` : '';
  const un = prop.tagUntaggedVisible !== false;
  return `<h3>TAGS</h3>
    ${prop.tags.map(row).join('')}
    <div class="v-tag-row" data-tag-row="">
      <button class="v-tag-eye ${un ? 'on' : ''}" data-tag-eye="" aria-pressed="${un}" title="${un ? 'Hide' : 'Show'} objects with no tag">${icon(un ? 'eye' : 'eye-off')}</button>
      <span class="v-tag-swatch"></span><span class="v-tag-label">${UNTAGGED_LABEL}</span>
      <span class="v-tag-n">${counts.get(UNTAGGED) || 0}</span><span></span><span></span>
    </div>
    <div class="v-tag-row v-tag-all">${PHASES.map(ph => { const on = phaseShown(prop, '', ph);
      return `<button class="v-tag-phase wide ${on ? 'on' : ''}" data-tag-phase="" data-ph="${ph}" aria-pressed="${on}" title="${on ? 'Hide' : 'Show'} everything ${PHASE_LABEL[ph].toLowerCase()}, on every tag">${on ? 'Showing' : 'Hiding'} all ${PHASE_LABEL[ph].toLowerCase()}</button>`; }).join('')}</div>
    ${links}
    <div class="v-tag-add"><input type="text" data-tag-new placeholder="New tag name" maxlength="80"><button class="btn" data-tag-add>ADD TAG</button></div>
    <div class="empty" style="margin:0 0 10px">Every wall, floor, ceiling, opening, fixture and part of an imported model sits on a tag, and is existing (E) or proposed (P): proposed when it belongs to a project, unless you set it yourself. E and P show or hide each half of a tag. Click an object to see or change its tag; Shift-click to move several at once. In SketchUp each tag is two: "Walls_e" in the Existing folder and "Walls_p" in Proposed.</div>
    <div class="tool-sep"></div>`;
}
function bindTagManager(root) {
  const links = root.querySelector('.v-tag-links');
  if (links) links.ontoggle = () => { if (links.isConnected) tagLinksOpen = links.open; };
  root.querySelectorAll('[data-tag-program]').forEach(select => select.onchange = () => {
    const id = select.dataset.tagProgram;
    if (select.value) prop.programTags = { ...prop.programTags, [id]: select.value };
    else if (prop.programTags) {
      delete prop.programTags[id];
      if (!Object.keys(prop.programTags).length) delete prop.programTags;
    }
    tagLinksOpen = true;
    touch();
  });
  root.querySelectorAll('[data-tag-eye]').forEach(b => b.onclick = () => toggleTag(b.dataset.tagEye));
  root.querySelectorAll('[data-tag-phase]').forEach(b => b.onclick = () => togglePhase(b.dataset.tagPhase, b.dataset.ph));
  root.querySelectorAll('[data-tag-color]').forEach(i => i.onchange = () => { if (setTagColor(prop, i.dataset.tagColor, i.value)) { refreshPane(); touch(); } });
  root.querySelectorAll('[data-tag-name]').forEach(i => i.onchange = () => { renameTag(prop, i.dataset.tagName, i.value); refreshPane(); renderInspector(); touch(); });
  root.querySelectorAll('[data-tag-del]').forEach(b => b.onclick = () => {
    const t = tagById(prop, b.dataset.tagDel); if (!t) return;
    const n = keysOnTag(prop, t.id).length;
    if (n && !confirm('Delete the tag "' + t.name + '"? Its ' + n + (n === 1 ? ' object moves' : ' objects move') + ' to Untagged.')) return;
    deleteTag(prop, t.id);
    tagsChanged();
  });
  const add = () => { const i = root.querySelector('[data-tag-new]'); if (!i.value.trim()) return; addTag(prop, i.value); tagsChanged(); };
  root.querySelector('[data-tag-add]').onclick = add;
  root.querySelector('[data-tag-new]').onkeydown = e => { if (e.key === 'Enter') add(); };
}
function renderInspectorBody() {
  if (!inspEl) return;
  if (!trimIds().length) rememberComparisonPick(prop?.id, null);
  if (tool === 'pin') return renderPinPanel();
  if (tool === 'paint' && !match) return paintTool.renderPanel();
  if (tool === 'fov' && !match) return renderFovPanel();
  if (match) return renderMatchPanel();
  if (trimIds().length) return renderTrimPanel();
  if (selection && picked.length && picked.every(t => t.sel && t.sel.kind === 'face')) return renderFacePanel();
  if (selection && picked.length > 1) return renderMultiPanel();
  const modelObject = selectedModelObject();
  if (modelObject) return renderObjectPanel(modelObject);
  if (!selection) {
    const hidden = hiddenLevels();
    // Each level's name can be changed here; its floor elevation and height come from SketchUp.
    const levelRows = prop.levels.map(l => {
      const nw = wallsOn(prop, l.id).length, nr = roomsOn(prop, l.id).length;
      return `<div class="field"><label>Level name${hidden.has(l.id) ? ' (hidden)' : ''}</label><input type="text" data-lvl-name="${escapeHtml(l.id)}" value="${escapeHtml(l.name)}"></div>
        <div class="stat-line"><span>Floor at ${escapeHtml(fmtLen(l.elevation))}, ${escapeHtml(fmtLen(levelHeight(prop, l.id)))} high</span><b>${nw} wall${nw === 1 ? '' : 's'} &middot; ${nr} room${nr === 1 ? '' : 's'}</b></div>`;
    }).join('');
    inspEl.innerHTML = `<h3>NOTHING SELECTED</h3>
      <div class="empty" style="margin-bottom:12px">Click an object in the model or in the component list. This panel then shows that object and nothing else: its tag and hiding it.</div>
      <h3>PROPERTY</h3>
      <div class="field"><label>Name</label><input type="text" data-prop-name value="${escapeHtml(prop.name || '')}"></div>
      <h3>MODEL</h3>
      ${levelRows}
      <div class="tool-sep"></div>
      <div class="stat-line"><span>Walls</span><b>${prop.walls.length}</b></div>
      <div class="stat-line"><span>Openings</span><b>${prop.openings.length}</b></div>
      <div class="stat-line"><span>Rooms</span><b>${prop.rooms.length}</b></div>
      <div class="stat-line"><span>Fixtures</span><b>${(prop.fixtures || []).length}</b></div>
      <div class="stat-line"><span>Scans</span><b>${prop.scans.length}</b></div>
      <div class="stat-line"><span>Photos</span><b>${prop.photos.length}</b></div>
      <div class="stat-line"><span>Notes</span><b>${prop.notePins.length}</b></div>
      <div class="empty" style="margin-top:12px">
        Click a wall, door, window or floor to inspect it and choose its finishes. Walls, doors and windows change in SketchUp (EDIT IN SKETCHUP). Right-click anywhere on the model to pin a note.</div>
      ${addFixtureHtml()}
      ${pinsListHtml()}
      ${positionsListHtml()}
      ${notesListHtml()}
      ${camerasPanelHtml()}
      ${autoUndo.length ? `<button class="btn" data-auto-undo>UNDO AUTOMATIC PLACEMENT (${autoUndo.length})</button>` : ''}`;
    inspEl.querySelector('[data-prop-name]').onchange = e => {
      const name = e.target.value.trim();
      if (!name) { e.target.value = prop.name || ''; return; }
      prop.name = name; touch();   // the top bar's property list follows every change
    };
    inspEl.querySelectorAll('[data-lvl-name]').forEach(input => input.onchange = () => {
      const l = prop.levels.find(x => x.id === input.dataset.lvlName);
      const name = input.value.trim();
      if (!l || !name) { if (l) input.value = l.name; return; }
      beginGeometryEdit(prop, 'rename level'); l.name = name; touch(); refreshPane();
    });
    bindPinsList(inspEl);
    bindPositionsList(inspEl);
    bindNotesList(inspEl);
    bindCamerasPanel(inspEl);
    const au = inspEl.querySelector('[data-auto-undo]');
    if (au) au.onclick = undoAutoPlacement;
    inspEl.querySelector('[data-fx-add]').onclick = () => {
      const [kind, subtype] = inspEl.querySelector('[data-fx-kind]').value.split(':');
      const t = controls.target, lvl = levelAtHeight(t.y);
      // A new piece is seen: its tag is shown if it was hidden.
      const onTag = prop.tagDefaults[kind === 'furniture' ? 'furniture' : 'fixture'];
      if (onTag && !tagShown(prop, onTag)) { setTagShown(prop, onTag, true); refreshPane(); }
      const f = addFixture(prop, kind, subtype, { level: lvl.id, x: Math.round(t.x * 100) / 100, y: Math.round(t.z * 100) / 100 });
      rebuildModel();
      setSelection({ kind: 'fixture', id: f.id });
    };
    return;
  }
  if (selection.kind === 'fixture') {
    const f = (prop.fixtures || []).find(x => x.id === selection.id);
    if (!f) { selection = null; tagPicks = []; picked = []; return renderInspectorBody(); }
    inspEl.innerHTML = fixtureInspectorHtml(prop, f);
    bindFixtureInspector(inspEl, prop, f, { changed: () => { rebuildModel(); renderInspector(); }, deleted: () => { setSelection(null); rebuildModel(); } });
    return;
  }
  if (selection.kind === 'wall') {
    const w = prop.walls.find(w => w.id === selection.id);
    if (!w) { selection = null; tagPicks = []; picked = []; return renderInspectorBody(); }
    const L = Math.hypot(w.bx - w.ax, w.by - w.ay);
    const lvl = levelOfWall(prop, w);
    const h = wallHeightOf(prop, w);
    const nOpen = prop.openings.filter(o => o.wallId === w.id).length;
    const faces = allFaces(), names = wallFaceLabels(w, roomsOn(prop,lvl.id));
    const takeoff = [1,-1].map(side => {
      const { length, net } = wallSideTotals(faces,w.id,side);
      const name = side > 0 ? names.pos : names.neg;
      return `<div class="stat-line" data-wall-side-takeoff="${side}" title="Exposed length and net area after openings"><span>${escapeHtml(name)}</span><b>${fmtLen(length)} &middot; ${fmtArea(net)}</b></div>`;
    }).join('');
    inspEl.innerHTML = `<h3>WALL</h3>
    ${elementReference(w)}
      <div class="stat-line"><span>Level</span><b>${escapeHtml(lvl.name)}</b></div>
      ${takeoff}
      <div class="stat-line"><span>Layout axis length</span><b>${fmtLen(L)}</b></div>
      <div class="stat-line"><span>Openings</span><b>${nOpen}</b></div>
      <div class="stat-line"><span>Thickness</span><b>${escapeHtml(fmtLen(w.thickness || 0.114))}</b></div>
      <div class="stat-line"><span>Height</span><b>${escapeHtml(fmtLen(h))}</b></div>
      <div class="field"><label>Material</label>${materialSelectHtml('wall', w.material, 'data-mat')}</div>
      <div class="field"><label>Interior face material</label>${materialSelectHtml('wall', w.materialIn, 'data-matin').replace('(none)', 'Automatic')}</div>
      ${['pos', 'neg'].map(f => `<div class="field"><label>${escapeHtml(names[f])}</label>${materialSelectHtml('wall', f === 'pos' ? w.materialPos : w.materialNeg, 'data-matface="' + f + '"').replace('(none)', 'Automatic')}</div>`).join('')}
      ${researchButtonHtml(w.id, 'material', 'RESEARCH WALL MATERIAL')}
      ${researchButtonHtml(w.id, 'interior', 'RESEARCH INTERIOR FINISH')}
      ${linkedProductsHtml(w.id)}
      ${photoLinksHtml(w.id)}
      <div class="empty" style="margin:8px 0">Walls, doors and windows change in SketchUp (EDIT IN SKETCHUP); saves there come back here.</div>
      ${addTrimHtml(wallTrimFaces(w), { face: wallFaceClicked === -1 ? 1 : 0, button: 'ADD TRIM TO THIS FACE' })}
      ${trimCountHtml(w)}`;
    bindAddTrim(inspEl, wallTrimFaces(w), (productId, face, layout) => addTrims(productId, [{ wall: w, side: face.side }], layout));
    const wt = inspEl.querySelector('[data-wall-trims]');
    if (wt) wt.onclick = () => selectTrims((prop.trims || []).filter(t => t.wallId === w.id).map(t => t.id));
    inspEl.querySelector('[data-mat]').onchange = e => { beginGeometryEdit(prop, 'change wall material'); w.material = e.target.value || null; touch(); rebuildModel(); };
    // Room-facing faces only; blank = automatic (drywall on exterior walls, the wall material otherwise).
    inspEl.querySelector('[data-matin]').onchange = e => { beginGeometryEdit(prop, 'change interior finish'); w.materialIn = e.target.value || null; touch(); rebuildModel(); };
    // One long face only; blank = automatic (the interior finish, or the exterior's).
    inspEl.querySelectorAll('[data-matface]').forEach(sel => sel.onchange = e => {
      beginGeometryEdit(prop, 'change face finish'); const k = e.target.dataset.matface === 'pos' ? 'materialPos' : 'materialNeg';
      if (e.target.value) w[k] = e.target.value; else delete w[k];
      touch(); rebuildModel();
    });
    bindPhotoLinks(inspEl); bindResearchActions(inspEl);
    return;
  }
  if (selection.kind === 'opening') {
    const o = prop.openings.find(o => o.id === selection.id);
    if (!o) { selection = null; tagPicks = []; picked = []; return renderInspectorBody(); }
    // A door that hangs no leaf (a wide opening between two rooms) is a cased opening.
    const ow = prop.walls.find(w => w.id === o.wallId), osides = ow ? wallSides(ow, roomsOn(prop, levelOfWall(prop, ow).id)) : {};
    const interior = !!(osides.pos && osides.neg), hung = o.type === 'door' && doorLeaves(o, o.width, interior) > 0;
    inspEl.innerHTML = `<h3>${o.type === 'window' ? 'WINDOW' : (hung ? 'DOOR' : plainOpening(o) ? 'PLAIN OPENING' : 'CASED OPENING')}</h3>
    ${elementReference(o)}
      <div class="stat-line"><span>Wall opening width</span><b>${escapeHtml(fmtLen(o.width))}</b></div>
      <div class="stat-line"><span>Height</span><b>${escapeHtml(fmtLen(o.height))}</b></div>
      ${o.type === 'window' ? `<div class="stat-line"><span>Sill height</span><b>${escapeHtml(fmtLen(o.sill || 0))}</b></div>` : ''}
      ${hung ? `<div class="stat-line"><span>Leaf</span><b>${doorGlass(o) === 'full' ? 'Glass' : doorGlass(o) === 'half' ? 'Half glass' : 'Solid panel'}</b></div>
      <div class="field"><label>Shown</label>
        <select data-door-state><option value="open" ${doorShownOpen(o, interior) ? 'selected' : ''}>Open</option>
        <option value="closed" ${doorShownOpen(o, interior) ? '' : 'selected'}>Closed</option></select></div>` : ''}
      <div class="empty">Sizes, leaves and where an opening sits change in SketchUp (EDIT IN SKETCHUP). Left unset, an interior door wider than 4'-0" is a cased opening. Interior doors stand ajar so you can see through rooms and exterior doors are shut until you set them here or right-click one.</div>
      ${researchButtonHtml(o.id, 'fixture', o.type === 'window' ? 'RESEARCH WINDOW' : 'RESEARCH DOOR / OPENING')}
      ${linkedProductsHtml(o.id)}
      <button class="btn" data-wall>SELECT WALL</button>`;
    const stateSel = inspEl.querySelector('[data-door-state]');
    if (stateSel) stateSel.onchange = e => setDoorOpen(o.id, e.target.value === 'open');
    inspEl.querySelector('[data-wall]').onclick = () => setSelection({ kind: 'wall', id: o.wallId });
    bindResearchActions(inspEl);
    return;
  }
  if (selection.kind === 'room') {
    const r = prop.rooms.find(r => r.id === selection.id);
    if (!r) { selection = null; tagPicks = []; picked = []; return renderInspectorBody(); }
    inspEl.innerHTML = `<h3>ROOM / FLOOR</h3>
    ${elementReference(r, materialById(r.material))}
      <div class="field"><label>Name</label><input type="text" data-name value="${escapeHtml(r.name || '')}"></div>
      <div class="stat-line"><span>Level</span><b>${escapeHtml(levelOfRoom(prop, r).name)}</b></div>
      <div class="stat-line"><span>Area</span><b>${fmtArea(polyArea(r.pts))}</b></div>
      <div class="field"><label>Floor material</label>${materialSelectHtml('floor', r.material, 'data-mat')}</div>
      <div class="field"><label>Ceiling material</label>${materialSelectHtml('ceiling', r.ceilingMaterial, 'data-cmat')}</div>
      ${researchButtonHtml(r.id, 'material', 'RESEARCH FLOOR MATERIAL')}
      ${researchButtonHtml(r.id, 'ceiling', 'RESEARCH CEILING MATERIAL')}
      ${linkedProductsHtml(r.id)}
      ${photoLinksHtml(r.id)}
      ${addTrimHtml([{ label: 'Every wall of this room' }], { button: 'ADD TRIM AROUND THIS ROOM' })}
      ${roomTrimCountHtml(r)}
      <button class="btn" data-room-faces title="Select every wall face of this room, to read their square feet and lengths">SELECT THIS ROOM'S WALLS</button>
      <button class="btn" data-walk>WALK INTO ROOM</button>`;
    inspEl.querySelector('[data-room-faces]').onclick = () => selectFaces(allFaces().filter(f => f.roomId === r.id).map(f => f.id));
    bindAddTrim(inspEl, [{}], (productId, face, layout) => addTrims(productId, roomTrimFaces(r), layout));
    const rt = inspEl.querySelector('[data-room-trims]');
    if (rt) rt.onclick = () => selectTrims(roomTrimIds(r));
    inspEl.querySelector('[data-name]').onchange = e => { beginGeometryEdit(prop, 'rename room'); r.name = e.target.value; touch(); };
    inspEl.querySelector('[data-mat]').onchange = e => { beginGeometryEdit(prop, 'change floor material'); r.material = e.target.value || null; touch(); rebuildModel(); };
    inspEl.querySelector('[data-cmat]').onchange = e => { beginGeometryEdit(prop, 'change ceiling material'); r.ceilingMaterial = e.target.value || null; touch(); rebuildModel(); };
    inspEl.querySelector('[data-walk]').onclick = () => setMode('walk');
    bindPhotoLinks(inspEl); bindResearchActions(inspEl);
    return;
  }
  if (selection.kind === 'pin') {
    const ph = photoById(prop, selection.id);
    if (!ph || !ph.pin) { selection = null; tagPicks = []; picked = []; return renderInspectorBody(); }
    const isDoc = ph.kind === 'document';
    const size = ph.pin.size;
    const printOpts = PRINT_SIZES.map(x => `<option value="${x.long}" ${Math.abs(x.long - (size || DEFAULT_PRINT)) < 1e-3 ? 'selected' : ''}>${escapeHtml(x.label)}</option>`).join('');
    const scaleOpts = [[0.5, 'Half size'], [1, 'True size'], [2, 'Twice true size'], [4, 'Four times true size']].map(([k, l]) => `<option value="${k}" ${Math.abs(k - (size || 1)) < 1e-3 ? 'selected' : ''}>${l}</option>`).join('');
    const sheet = pinObjs[ph.id] && pinObjs[ph.id].place;
    const pos = ph.positionId && (prop.photoPositions || []).find(x => x.id === ph.positionId);
    inspEl.innerHTML = `<h3>${isDoc ? 'PINNED DOCUMENT' : 'PINNED PHOTO'}</h3>
      <button class="v-thumb big" data-open><img src="${escapeHtml(ph.thumb)}" alt=""></button>
      <div class="stat-line"><span>${escapeHtml(ph.name)}</span><b>${isDoc ? (ph.pageCount > 1 ? 'page ' + ph.page + ' of ' + ph.pageCount : '') : finiteNum(ph.w, '?') + ' x ' + finiteNum(ph.h, '?')}</b></div>
      ${sheet ? `<div class="stat-line"><span>On the ${sheet.onWall ? 'wall' : 'surface'}</span><b>${escapeHtml(fmtLen(sheet.w))} x ${escapeHtml(fmtLen(sheet.h))}</b></div>` : ''}
      ${isDoc ? `<div class="field"><label>Size</label><select data-scale>${scaleOpts}</select></div>
        ${ph.pageCount > 1 ? `<div class="seg fill"><button class="seg-btn" data-page="-1" ${ph.page <= 1 ? 'disabled' : ''}>PREVIOUS PAGE</button><button class="seg-btn" data-page="1" ${ph.page >= ph.pageCount ? 'disabled' : ''}>NEXT PAGE</button></div>` : ''}`
        : `<div class="field"><label>Print size</label><select data-print>${printOpts}</select></div>`}
      <div class="field"><label>Notes</label><textarea data-notes>${escapeHtml(ph.notes || '')}</textarea></div>
      ${isDoc || ph.kind === 'pano' ? '' : `<div class="stat-line"><span>Camera</span><b>${escapeHtml(cameraLabel(ph))}</b></div>
        ${pos ? `<div class="stat-line"><span>Numbered position</span><b>${escapeHtml(positionLabel(pos))}</b></div>` : ''}`}
      ${isDoc ? `<button class="btn primary" data-read>READ IT</button><button class="btn" data-open2>OPEN ${isPdfDocument(ph) ? 'THE PDF' : 'FULL SIZE'}</button>`
        : `<button class="btn" data-open2>OPEN FULL SIZE</button>
      ${ph.kind === 'pano' ? '' : `<button class="btn primary" data-match title="Stand where the photo was taken and see the photo over the model">PHOTO MODE</button>
      ${pos ? '' : `<button class="btn" data-makepos title="Keep this camera as a numbered position for before, rendering and after pictures"${cameraFound(ph) ? '' : ' disabled'}>MAKE NUMBERED POSITION</button>`}`}`}
      <button class="btn" data-turn>TURN A QUARTER</button>
      <button class="btn" data-locate>LOCATE</button>
      <button class="btn" data-move>MOVE PIN</button>
      <button class="btn danger" data-unpin>REMOVE PIN</button>`;
    inspEl.querySelector('[data-open]').onclick = () => openPinned(ph);
    inspEl.querySelector('[data-open2]').onclick = () => openPinned(ph);
    inspEl.querySelector('[data-notes]').onchange = e => { ph.notes = e.target.value; touch(); };
    const sel = inspEl.querySelector('[data-print]') || inspEl.querySelector('[data-scale]');
    sel.onchange = () => { ph.pin.size = parseFloat(sel.value); touch(); buildPin(ph); renderInspector(); };
    inspEl.querySelectorAll('[data-page]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { await setDocumentPage(ph, (ph.page || 1) + Number(b.dataset.page)); buildPin(ph); renderInspector(); }
      catch (e) { toast('Could not show that page: ' + e.message, 'error'); }
    });
    inspEl.querySelector('[data-turn]').onclick = () => {
      const floor = Math.abs(ph.pin.ny) > 0.5;
      ph.pin.turn = floor ? ((ph.pin.turn || 0) + 90) % 360 : ((ph.pin.turn || 0) + 1) % 4;
      touch(); buildPin(ph); requestRender(2);
    };
    const rd = inspEl.querySelector('[data-read]');
    if (rd) rd.onclick = () => flyToSheet(ph.id);
    inspEl.querySelector('[data-locate]').onclick = () => flyToPin(ph.id);
    inspEl.querySelector('[data-move]').onclick = () => startPinMode(ph.id);
    const mb = inspEl.querySelector('[data-match]'), mp = inspEl.querySelector('[data-makepos]');
    if (mb) mb.onclick = () => startMatch(ph.id);
    if (mp) mp.onclick = () => makePositionFrom(ph.id);
    inspEl.querySelector('[data-unpin]').onclick = () => unpin(ph.id);
    return;
  }
  if (selection.kind === 'position') {
    const pos = (prop.photoPositions || []).find(x => x.id === selection.id);
    if (!pos) { selection = null; tagPicks = []; picked = []; return renderInspectorBody(); }
    const pics = picturesOf(prop, pos.id);
    const strip = role => pics[role].length ? `<div class="field"><label>${ROLE_LABELS[role]} (${pics[role].length})</label><div class="v-thumbs small">${pics[role].map(ph =>
      `<button class="v-thumb" data-open-photo="${escapeHtml(ph.id)}" title="${escapeHtml(ph.name)}"><img src="${escapeHtml(ph.thumb)}" alt=""></button>`).join('')}</div></div>` : '';
    const room = pos.roomId && prop.rooms.find(r => r.id === pos.roomId);
    inspEl.innerHTML = `<h3>PHOTO POSITION ${pos.number}</h3>
      <div class="field"><label>Name</label><input type="text" data-name value="${escapeHtml(pos.name || '')}" placeholder="e.g. Kitchen from the door"></div>
      ${room ? `<div class="stat-line"><span>Room</span><b>${escapeHtml(room.name || '')}</b></div>` : ''}
      <div class="stat-line"><span>Lens</span><b>${Math.round(pos.view.fov)}&deg; across</b></div>
      ${strip('before')}${strip('rendering')}${strip('after')}
      ${pics.before.length + pics.rendering.length + pics.after.length ? '' : '<div class="empty">No pictures yet.</div>'}
      <button class="btn primary" data-view>VIEW FROM HERE</button>
      <button class="btn" data-render>RENDER THIS POSITION</button>
      <button class="btn" data-after>ADD AFTER PHOTO</button>
      <input type="file" class="hidden-file" accept="image/*" data-after-file>
      <button class="btn danger" data-del>REMOVE POSITION</button>`;
    inspEl.querySelector('[data-name]').onchange = e => { pos.name = e.target.value.trim(); touch(); buildPositionMarker(pos); };
    inspEl.querySelector('[data-view]').onclick = () => viewFromPosition(pos.id);
    inspEl.querySelector('[data-render]').onclick = () => renderPositions([pos.id]);
    const af = inspEl.querySelector('[data-after-file]');
    inspEl.querySelector('[data-after]').onclick = () => af.click();
    af.onchange = async () => {
      const f = af.files && af.files[0]; af.value = '';
      if (!f) return;
      try {
        const rec = await addPhotoFromFile(prop, f, { positionId: pos.id, role: 'after', view: { ...pos.view, from: 'position' } });
        buildCameraGlyph(rec); renderInspector();
        toast('After photo added to position ' + pos.number + '. Use PHOTO MODE on it to check it lines up.', 'ok');
      } catch (e) { toast('Could not add ' + f.name + ': ' + e.message, 'error'); }
    };
    inspEl.querySelector('[data-del]').onclick = () => {
      removePosition(prop, pos.id); removePositionMarker(pos.id); touch(); setSelection(null);
      toast('Position ' + pos.number + ' removed; its pictures stay in the photo library. Its number is not given out again.', 'ok');
    };
    bindPhotoLinks(inspEl);
    return;
  }
  if (selection.kind === 'note') {
    const n = noteById(selection.id);
    if (!n) { selection = null; tagPicks = []; picked = []; return renderInspectorBody(); }
    const where = noteWhere(n), added = new Date(n.createdAt);
    inspEl.innerHTML = `<h3>NOTE</h3>
      <div class="field"><label>Text</label><textarea data-text rows="5" maxlength="2000">${escapeHtml(n.text || '')}</textarea></div>
      ${where ? `<div class="stat-line"><span>Room</span><b>${escapeHtml(where)}</b></div>` : ''}
      ${Number.isFinite(added.getTime()) && added.getTime() > 0 ? `<div class="stat-line"><span>Added</span><b>${escapeHtml(added.toLocaleDateString())}</b></div>` : ''}
      <div class="field"><label>Width <b data-sizev>${escapeHtml(fmtLen(n.size > 0 ? n.size : 0.3))}</b></label><input type="range" min="0.1" max="1.2" step="0.02" value="${n.size > 0 ? n.size : 0.3}" data-size></div>
      <button class="btn" data-locate>LOCATE</button>
      <button class="btn" data-move>MOVE NOTE</button>
      <button class="btn danger" data-del>DELETE NOTE</button>`;
    const text = inspEl.querySelector('[data-text]');
    text.oninput = () => { n.text = text.value; redrawNoteCard(n.id); };
    text.onchange = () => { n.text = text.value.trim(); n.updatedAt = new Date().toISOString(); touch(); redrawNoteCard(n.id); };
    inspEl.querySelector('[data-size]').oninput = e => { n.size = parseFloat(e.target.value); inspEl.querySelector('[data-sizev]').textContent = fmtLen(n.size); buildNote(n); };
    inspEl.querySelector('[data-size]').onchange = () => touch();
    inspEl.querySelector('[data-locate]').onclick = () => flyToNote(n.id);
    inspEl.querySelector('[data-move]').onclick = () => startNoteMode(n.id);
    inspEl.querySelector('[data-del]').onclick = () => deleteNote(n.id);
    return;
  }
  if (selection.kind === 'scan') {
    const s = prop.scans.find(s => s.id === selection.id);
    if (!s) { selection = null; tagPicks = []; picked = []; return renderInspectorBody(); }
    const obj = scanObjs[s.id] || null;
    const state = obj ? 'ready' : (scanState[s.id] || 'loading');
    const st = obj ? scanStats(obj) : { label: { missing: 'missing from storage - re-import it', failed: 'could not be loaded', loading: 'loading', hidden: 'not loaded while hidden', 'too-large': tooLargeText(s) }[state] || 'loading' };
    const rot = s.rot || [0, s.rotY || 0, 0];
    const isPts = s.kind === 'points', isSplat = s.kind === 'splat';
    // Nothing to frame, drop or centre until the object exists; deleting mid-parse would race the loader.
    const dis = obj ? '' : 'disabled', disDel = state === 'loading' ? 'disabled' : '';
    const panelCtx = modelPanelCtx(s, obj);
    inspEl.innerHTML = `<h3>${s.kind === 'mesh' ? 'MODEL' : 'SCAN'}</h3>
      <div class="stat-line"><span>File</span><b title="${escapeHtml(s.name)}">${escapeHtml(s.name.length > 22 ? s.name.slice(0, 20) + '...' : s.name)}</b></div>
      <div class="stat-line"><span>Kind</span><b>${escapeHtml(s.kind || '?')} &middot; ${escapeHtml((s.format || '').toUpperCase())}</b></div>
      <div class="stat-line"><span>${isSplat ? 'Splats' : (isPts ? 'Points' : 'Triangles')}</span><b>${escapeHtml(st.label)}</b></div>
      ${state === 'missing' ? '<div class="empty" style="margin:6px 0">The file bytes are not in this browser\'s storage (they do not travel in a .json export). Import the file again, or delete this record.</div>' : ''}
      ${state === 'too-large' ? '<div class="empty" style="margin:6px 0">This scan was not loaded: it is over the size this device loads, and trying could close the page.</div><button class="btn" data-load-anyway>LOAD ANYWAY</button>' : ''}
      <div class="field-row">
        <div class="field"><label>X</label><input type="number" step="0.1" data-p="0" value="${finiteNum(s.pos[0], 0)}"></div>
        <div class="field"><label>Y (up)</label><input type="number" step="0.1" data-p="1" value="${finiteNum(s.pos[1], 0)}"></div>
        <div class="field"><label>Z</label><input type="number" step="0.1" data-p="2" value="${finiteNum(s.pos[2], 0)}"></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Rot X</label><input type="number" step="5" data-r="0" value="${finiteNum(rot[0], 0)}"></div>
        <div class="field"><label>Rot Y</label><input type="number" step="5" data-r="1" value="${finiteNum(rot[1], 0)}"></div>
        <div class="field"><label>Rot Z</label><input type="number" step="5" data-r="2" value="${finiteNum(rot[2], 0)}"></div>
      </div>
      <div class="field"><label>Scale</label><input type="number" step="0.05" data-scale value="${finiteNum(s.scale, 1) || 1}"></div>
      ${isPts ? `<div class="field"><label>Point size</label><input type="range" min="0.002" max="0.08" step="0.001" value="${finiteNum(s.pointSize, 0.012)}" data-ps></div>
      <div class="field"><label>Colour</label><select data-pc><option value="rgb" ${s.pointColor === 'rgb' ? 'selected' : ''}>Scan colours</option><option value="height" ${s.pointColor === 'height' ? 'selected' : ''}>Height ramp</option><option value="solid" ${s.pointColor === 'solid' ? 'selected' : ''}>Solid amber</option></select></div>` : ''}
      ${isSplat ? `<button class="btn" data-flip ${dis}>FLIP UP AXIS</button>` : ''}
      <label class="tool-check"><input type="checkbox" ${s.visible !== false ? 'checked' : ''} data-vis> VISIBLE</label>
      <button class="btn" data-frame ${dis}>FRAME SCAN</button>
      <button class="btn" data-floor ${dis}>DROP TO FLOOR</button>
      <button class="btn" data-center ${dis}>CENTER ON MODEL</button>
      ${s.kind === 'mesh' ? `<button class="btn" data-plan ${dis} title="Find the floor and ceiling, square the scan up, propose walls, rooms, doors and windows, and render the plan underlay from the scan">${icon('plan')}PROPOSE PLAN FROM SCAN</button>
      <button class="btn" data-fixtures ${dis} title="Read counter runs, wall cabinets, tall appliances and furniture from the scan, for review">${icon('scan')}PROPOSE FIXTURES FROM SCAN</button>` : ''}
      ${s.kind === 'mesh' ? floorReviewHtml(s) : ''}
      ${s.source && s.source.url ? `<a class="btn" href="${escapeHtml(s.source.url)}" target="_blank" rel="noopener" style="display:flex; text-decoration:none; justify-content:center">${icon('link')}OPEN ON POLYCAM</a>` : ''}
      ${s.importWarnings?.length ? `<p class="empty">${s.importWarnings.map(escapeHtml).join('<br>')}</p>` : ''}
      ${s.kind === 'mesh' ? `<button class="btn" data-exchange ${dis}>EDIT / BRING BACK</button>
      ${modelPanelHtml(panelCtx)}` : ''}
      <button class="btn danger" data-del ${disDel} title="${disDel ? 'Wait for the scan to finish loading' : ''}">DELETE SCAN</button>`;
    bindModelPanel(inspEl, panelCtx);
    const exchange = inspEl.querySelector('[data-exchange]');
    if(exchange) exchange.onclick = () => exchangeDialog(s.id);
    const upd = () => { applyScanTransform(s, obj); fitShadow(); applyEnvironment(); touch(); requestRender(3); };
    inspEl.querySelectorAll('[data-p]').forEach(i => i.onchange = () => { s.pos[+i.dataset.p] = parseFloat(i.value) || 0; upd(); });
    inspEl.querySelectorAll('[data-r]').forEach(i => i.onchange = () => {
      s.rot = s.rot || [0, s.rotY || 0, 0];
      s.rot[+i.dataset.r] = parseFloat(i.value) || 0;
      s.rotY = s.rot[1];
      upd();
    });
    inspEl.querySelector('[data-scale]').onchange = e => { s.scale = parseFloat(e.target.value) || 1; upd(); };
    const ps = inspEl.querySelector('[data-ps]');
    if (ps) ps.oninput = e => { s.pointSize = parseFloat(e.target.value); applyScanTransform(s, obj); requestRender(2); };
    if (ps) ps.onchange = () => touch();
    const pc = inspEl.querySelector('[data-pc]');
    if (pc) pc.onchange = e => { s.pointColor = e.target.value; upd(); };
    const flip = inspEl.querySelector('[data-flip]');
    if (flip) flip.onclick = () => { s.flip = !s.flip; upd(); };
    inspEl.querySelector('[data-vis]').onchange = e => { s.visible = e.target.checked; upd(); loadShownScans(); refreshPane(); };
    const anyway = inspEl.querySelector('[data-load-anyway]');
    if (anyway) anyway.onclick = () => loadScanAnyway(s.id);
    inspEl.querySelector('[data-frame]').onclick = () => { if (obj) frameObject(obj); };
    inspEl.querySelector('[data-floor]').onclick = () => { if (obj) { dropScanToFloor(s, obj); upd(); renderInspector(); } };
    inspEl.querySelector('[data-center]').onclick = () => { if (obj) { centerScanOnModel(s, obj, modelBounds(prop)); upd(); renderInspector(); } };
    const planBtn = inspEl.querySelector('[data-plan]');
    if (planBtn) planBtn.onclick = () => proposePlanFromScan(s);
    const fxBtn = inspEl.querySelector('[data-fixtures]');
    if (fxBtn) fxBtn.onclick = () => proposeFixturesFromScan(s);
    inspEl.querySelector('[data-del]').onclick = async () => {
      if (scanState[s.id] === 'loading' && !obj) return;
      prop.scans = prop.scans.filter(x => x.id !== s.id);
      if([prop.designComparison?.beforeId,prop.designComparison?.afterId].includes(s.id))delete prop.designComparison;
      if(prop.modelSourceId === s.id) { delete prop.modelSourceId; rebuildModel(); }
      if (obj) { scanRoot.remove(obj); disposeScanObject(obj); delete scanObjs[s.id]; }
      delete scanState[s.id];
      forgetScanTags(prop, s.id);
      fitShadow(); applyEnvironment();
      setSelection(null);
      touch();
      refreshPane();
      try { await deleteFile(s.id); if(s.originalFileId && s.originalFileId !== s.id) await deleteFile(s.originalFileId); }
      catch (e) { console.error(e); toast('The scan record is gone but its bytes could not be removed from browser storage: ' + errMsg(e), 'warn'); }
    };
    return;
  }
}

// ---------- saved views (tabs over the model, as SketchUp's scene tabs) ----------
let activeViewId = null;       // the saved view last gone to, drawn as the current tab
// What shows is kept in the current tab's view as it changes (saved-views.js keepShowing): a
// moment after a change, and before going to another view. Not while a view is being put on the
// screen, and never on the client page.
let applyingView = false, keepTimer = 0;
function keepInView() {
  clearTimeout(keepTimer); keepTimer = 0;
  if (clientMode || applyingView || !prop || !activeViewId || !camera) return;
  if (keepShowing(prop, activeViewId, viewState())) touch();
}
function keepSoon() { if (clientMode || !activeViewId) return; clearTimeout(keepTimer); keepTimer = setTimeout(keepInView, 400); }
let offScreen = null, offMenu = null, offProgramTags = null;
function viewState() {
  return {
    camera: { position: camera.position.toArray(), target: controls.target.toArray(), fov: camera.fov, parallel },
    mode: mode === 'top' ? 'top' : 'orbit', xray,
    // `height` is the first flat cut, for a version of the app that knows only one cut height.
    section: { on: section.on, height: levelHeightOf(section.planes) ?? 1.2, planes: section.planes.map(s => ({ id: s.id, kind: s.kind, q: [...s.q], pos: [...s.pos] })), active: section.active, done: !!section.done },
    hiddenLevels: [...hiddenLevels()],
    // What else decides what shows: the imported models, BEFORE or AFTER, photo pins and notes,
    // how see-through x-ray is and the evidence colours. Tags and hidden objects come from prop.
    models: modelState(prop),
    ...(prop.designComparison ? { compare: prop.designComparison.view === 'before' ? 'before' : 'after' } : {}),
    markers: { pins: markersShown('pins'), notes: markersShown('notes') },
    xrayOpacity: prop.env.xrayOpacity,
    uncertainty: uncertaintyShown,
  };
}
function addView() {
  const v = addSavedView(prop, '', viewState());
  activeViewId = v.id;
  touch(); renderViews();
  toast('Saved the view "' + v.name + '" with its camera, tags, section cuts and everything hidden.' + (fieldLayout() ? '' : ' Double-click its tab, or use the pencil beside it, to rename it.'), 'ok');
  return v;
}
// The standard view set (standard-views.js), made or refreshed from the rooms as they are now.
function makeStandardViews() {
  const r = refreshStandardViews(prop);
  if (!r.added && !r.updated && !r.removed) { toast('There are no rooms or walls to make the standard views from yet.', 'warn'); return; }
  if (activeViewId && !prop.savedViews.some(v => v.id === activeViewId)) activeViewId = null;
  touch(); renderViews();
  const n = (k, one, many) => k + ' ' + (k === 1 ? one : many);
  toast('Standard views: ' + [r.added && n(r.added, 'new view', 'new views'), r.updated && n(r.updated, 'view refreshed', 'views refreshed'), r.removed && n(r.removed, 'view of a wall that is gone taken away', 'views of walls that are gone taken away')].filter(Boolean).join(', ') + '.'
    + (r.skipped ? ' ' + r.skipped + ' did not fit: a property keeps 100 views.' : ''), r.skipped ? 'warn' : 'ok');
}
function goToView(id) {
  dismissInspection();
  if (serviceTrace?.open) serviceTrace.close();
  const v = (prop.savedViews || []).find(x => x.id === id);
  if (!v) return;
  keepInView();
  activeViewId = id;
  showView(v);
}
// Put the view on the screen as `v` (a saved view, or the view a markup was drawn from) has it:
// camera, mode, tags, section cuts, x-ray, hidden levels, objects hidden one by one, imported
// models, BEFORE or AFTER, photo pins and notes. What a view did not keep (one saved by an
// earlier version) stays as it is. `ms` 0 goes there at once.
function showView(v, ms = 650) {
  applyingView = true;
  try { putViewOnScreen(v, ms); } finally { applyingView = false; clearTimeout(keepTimer); keepTimer = 0; }
}
function putViewOnScreen(v, ms) {
  if (match) endMatch();
  if (v.mode === 'top' && mode !== 'top') setMode('top');
  else if (v.mode !== 'top' && mode !== 'orbit') setMode('orbit');
  let moved = applySavedTags(prop, v) > 0;
  if (applySavedHidden(prop, v) > 0) moved = true;
  const c = prop.designComparison;
  if (v.compare && c && (c.view === 'before' ? 'before' : 'after') !== v.compare) { compareDesignView(v.compare); moved = true; }
  if (v.models) {
    const linkedModels = programTagModels(prop);
    let shown = false;
    for (const sc of prop.scans) {
      if (linkedModels.has(sc.id)) continue;
      const on = v.models[sc.id];
      if (typeof on !== 'boolean' || (sc.visible !== false) === on) continue;
      sc.visible = on; applyScanTransform(sc, scanObjs[sc.id]); shown = true;
    }
    if (shown) { moved = true; loadShownScans(); fitShadow(); applyEnvironment(); }
  }
  if (v.markers) {
    for (const k of ['pins', 'notes']) {
      const key = k === 'notes' ? 'showNotes' : 'showPins';
      if (typeof v.markers[k] === 'boolean' && markersShown(k) !== v.markers[k]) { prop.env[key] = v.markers[k]; moved = true; }
    }
    applyMarkerVisibility();
  }
  if (typeof v.xrayOpacity === 'number' && prop.env.xrayOpacity !== v.xrayOpacity) { prop.env.xrayOpacity = v.xrayOpacity; moved = true; if (xray && v.xray) applyXray(); }
  if (typeof v.uncertainty === 'boolean') uncertaintyShown = v.uncertainty;
  // An uncut view with no planes must not inherit the last tab's cut on the next C.
  section.on = v.section.on;
  section.done = !!v.section.done;
  section.planes = normalizeSections(v.section.planes);
  section.active = v.section.active ?? null;
  if (v.section.on && !v.section.planes) {
    // A view saved when the cut could only move up and down: one flat cut at its height.
    const s = newSection('level');
    s.pos[1] = v.section.height;
    section.planes = [s]; section.active = s.id;
  }
  if (section.on && !activeSection()) { if (section.planes.length) section.active = section.planes[0].id; else section.on = false; }
  if (xray !== v.xray) { xray = v.xray; applyXray(); }
  const hidden = hiddenLevels();
  hidden.clear(); for (const lid of v.hiddenLevels) if (prop.levels.some(l => l.id === lid)) hidden.add(lid);
  const levels = modelGroup && modelGroup.userData.levels;
  if (levels) for (const l of levels) l.group.visible = !hidden.has(l.id);
  rebuildNightLights();
  applyTagVisibility();
  applySection();
  adoptFov(fittedFov(prop, v, camera.aspect));
  setParallel(v.camera.parallel === true, v.mode === 'top' && v.camera.parallel === true);
  // A view from below the model opens the way BOTTOM does: orbiting under the horizon, no ground.
  setLookingUp(v.camera.position[1] < v.camera.target[1] - 0.01);
  flyTo(new THREE.Vector3(...fittedPosition(prop, v, camera.aspect)), new THREE.Vector3(...v.camera.target), ms);
  // The client page lays its own choices over the view (client-view.js): the iteration shown and
  // the furniture switch.
  if (clientMode && clientControls && clientControls.viewApplied && (prop.savedViews || []).includes(v)) clientControls.viewApplied(v);
  const sel = selectedObject();
  if (sel && !isVisibleChain(sel)) setSelection(null);
  renderHud(); refreshPane(); renderInspector(); renderViews();
  if (moved) touch();
}
function stepView(by) {
  const list = prop.savedViews || [];
  if (!list.length) return;
  const i = list.findIndex(v => v.id === activeViewId);
  goToView(list[i < 0 ? (by > 0 ? 0 : list.length - 1) : (i + by + list.length) % list.length].id);
}
// A picture of a saved view as the view shows it (camera, tags, cuts): the view goes on the
// screen at once and stays there. A canvas with `asCanvas`, otherwise a PNG.
async function stillOfView(v, { width, height, asCanvas = false }) {
  activeViewId = v.id;
  showView(v, 0);
  // Two frames: the camera, the tags and the cuts are on the model before it is drawn.
  for (let i = 0; i < 2; i++) await new Promise(resolve => requestAnimationFrame(resolve));
  return renderStillBlob({ width, height, quality: quality(), annotations: false, asCanvas });
}
// For the client page's own pictures (client-view.js): the saved view `id` at width x height.
export async function viewPicture(id, width, height) {
  const v = prop && (prop.savedViews || []).find(x => x.id === id);
  if (!scene || !v) throw new Error('No such saved view');
  return stillOfView(v, { width, height, asCanvas: true });
}
// RENDER THIS VIEW: a still of the saved view, filed in PHOTOS as a rendering of that view, so
// it shows under the view's thumbnail on the client page (view-renderings.js).
let renderingView = false;
async function renderSavedView(id) {
  const v = (prop.savedViews || []).find(x => x.id === id);
  if (!v || renderingView) return;
  renderingView = true;
  const token = mountId;
  try {
    setHint('Rendering the view "' + v.name + '"…');
    const blob = await stillOfView(v, stillDimensions(wrapEl.clientWidth, wrapEl.clientHeight, 2400, renderer.capabilities.maxTextureSize));
    if (token !== mountId) return;
    const now = new Date();
    // The rendering carries its view's label inside it, so it finds its view wherever it goes.
    let bytes = blob;
    try { bytes = await stampBytes(await blob.arrayBuffer(), labelFor(prop, v, { renderedAt: now.toISOString(), by: 'Tiksi RENDER THIS VIEW' })); }
    catch (e) { console.warn('The rendering went without its view label:', e); }
    const file = new File([bytes], viewRenderingName(v, now) + '.png', { type: 'image/png' });
    await addPhotoFromFile(prop, file, { source: 'rendering', savedViewId: v.id, renderedAt: now.toISOString() });
    touch();
    toast('Rendered "' + v.name + '". The rendering is in PHOTOS, on this view; SEND TO THE LAB lists it under the view.', 'ok', 7000);
  } catch (e) {
    toast('Rendering stopped: ' + e.message, 'error', 12000);
  } finally {
    renderingView = false;
    if (token === mountId) setHint('');
  }
}
// A view is renamed in its own tab: the tab becomes a text box, Enter or clicking away keeps
// the name, Esc leaves the old one.
let namingViewId = null;
function renameView(id) {
  if (!(prop.savedViews || []).some(x => x.id === id)) return;
  namingViewId = id;
  renderViews();
}
function viewMenu(id, at) {
  const list = prop.savedViews || [], i = list.findIndex(v => v.id === id);
  if (i < 0) return;
  popupMenu(at, [
    ['view-rename', 'RENAME', () => renameView(id)],
    ['view-update', 'UPDATE TO WHAT SHOWS NOW', () => { updateSavedView(prop, id, viewState(), camera.aspect); activeViewId = id; touch(); renderViews(); toast('View updated.', 'ok'); }],
    ['view-open', prop.openingView?.id === id ? 'CLEAR OPENING VIEW' : 'SET AS OPENING VIEW', () => {
      const clear = prop.openingView?.id === id;
      setOpeningView(prop, clear ? null : id, camera.aspect);
      touch();
      toast(clear ? 'MODEL will open with automatic framing.' : 'MODEL will open on ' + list[i].name + (cutsOffTop(list[i].section) ? ' with full-height walls.' : '.'), 'ok');
    }],
    ['view-render', 'RENDER THIS VIEW', () => renderSavedView(id)],
    i > 0 ? ['view-left', 'MOVE LEFT', () => { moveSavedView(prop, id, -1); touch(); renderViews(); }] : null,
    i < list.length - 1 ? ['view-right', 'MOVE RIGHT', () => { moveSavedView(prop, id, 1); touch(); renderViews(); }] : null,
    null,
    ['view-delete', 'DELETE VIEW', () => { if (!confirm('Delete the saved view "' + list[i].name + '"?')) return; deleteSavedView(prop, id); if (activeViewId === id) activeViewId = null; touch(); renderViews(); }],
  ].filter((it, k, all) => it !== null || (k > 0 && all[k - 1] !== null)));
}
// The pencil beside the current tab opens its menu (rename, update, move, delete), on a touch
// screen as with a mouse.
function placeViewEdit(strip) {
  const edit = strip.querySelector('[data-view-edit]'), tab = activeViewId && strip.querySelector(`[data-view-tab="${CSS.escape(activeViewId)}"]`);
  if (!edit) return;
  edit.hidden = !tab;
  if (tab && tab.nextElementSibling !== edit) tab.after(edit);
}
function renderViews() {
  refreshPane();
  const strip = hud.views;
  if (!strip) return;
  // The client page draws its own thumbnails of the views (client-strip.js).
  if (clientMode && clientControls && clientControls.viewsChanged) clientControls.viewsChanged(activeViewId, !strip.hidden);
  const list = prop.savedViews || [];
  if (namingViewId && !list.some(v => v.id === namingViewId)) namingViewId = null;
  // The same tabs as drawn: mark the current one and leave every tab in place, so choosing a
  // tab does not replace the tab under the pointer (the pencil moves beside the new one).
  const drawn = [...strip.querySelectorAll('[data-view-tab]')];
  if (!namingViewId && strip.querySelector('[data-view-add]') && !strip.querySelector('[data-view-name]') && drawn.length === list.length && drawn.every((b, i) => b.dataset.viewTab === list[i].id && b.textContent === list[i].name)) {
    for (const b of drawn) { const on = b.dataset.viewTab === activeViewId; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); }
    placeViewEdit(strip);
    return;
  }
  const width = name => `width:${Math.max(10, Math.min(44, name.length + 5))}ch`;
  strip.innerHTML = list.map(v => v.id === namingViewId
    ? `<input class="v-view-name" data-view-name="${escapeHtml(v.id)}" value="${escapeHtml(v.name)}" maxlength="60" aria-label="Name of this view" spellcheck="false" autocomplete="off" style="${width(v.name)}">`
    : `<button class="v-view-tab ${v.id === activeViewId ? 'active' : ''}" role="tab" aria-selected="${v.id === activeViewId}" data-view-tab="${escapeHtml(v.id)}" title="${escapeHtml(v.name)}: click to go there (Page Up / Page Down step through views). Double-click to rename; right-click or the pencil to rename, update, move or delete.">${escapeHtml(v.name)}</button>`).join('') +
    `<button class="v-view-edit" data-view-edit hidden title="Rename, update, move or delete this view" aria-label="Rename, update, move or delete this view">${icon('edit')}</button>` +
    `<button class="v-view-add" data-view-add title="Save this camera, with the tags shown now, as a view" aria-label="Add a saved view">${icon('plus')}${list.length ? '' : '<span>SAVE VIEW</span>'}</button>`;
  strip.querySelector('[data-view-add]').onclick = addView;
  strip.querySelector('[data-view-edit]').onclick = e => {
    const r = e.currentTarget.getBoundingClientRect();
    if (activeViewId) viewMenu(activeViewId, { x: r.left, y: r.bottom + 4 });
  };
  placeViewEdit(strip);
  strip.querySelectorAll('[data-view-tab]').forEach(b => {
    const id = b.dataset.viewTab;
    b.onclick = () => goToView(id);
    if (clientMode) { b.oncontextmenu = e => e.preventDefault(); return; }
    b.ondblclick = () => renameView(id);
    b.oncontextmenu = e => { e.preventDefault(); viewMenu(id, { x: e.clientX, y: e.clientY }); };
  });
  // The client page has no view to add, rename or change.
  if (clientMode) for (const b of strip.querySelectorAll('[data-view-add], [data-view-edit]')) b.remove();
  const box = strip.querySelector('[data-view-name]');
  if (box) {
    const id = box.dataset.viewName;
    let finished = false;
    const finish = keep => {
      if (finished) return;
      finished = true; namingViewId = null;
      const v = (prop.savedViews || []).find(x => x.id === id), name = box.value.trim();
      if (keep && v && name && name !== v.name && renameSavedView(prop, id, name)) touch();
      renderViews();
    };
    box.oninput = () => { box.style.cssText = width(box.value); };
    box.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    };
    box.onblur = () => finish(true);
    box.focus({ preventScroll: true });
    box.select();
  }
}

// ---------- what is on the screen, and the left pane ----------
// Every command of the model is in the left pane (tiksi-menu.js), in groups that fold to their
// headers. The compass, the saved-view tabs and the component list sit over the model only
// while their group's eye in the pane has them on.
function applyScreen() {
  if (!hud.views) return;
  if (hud.compassBox) hud.compassBox.hidden = !onScreen('model.compass', true);
  if (hud.views) hud.views.hidden = !onScreen('model.views', true);
  if (clientMode && clientControls && clientControls.viewsChanged && hud.views) clientControls.viewsChanged(activeViewId, !hud.views.hidden);
  placeObjectList();
  wrapEl && wrapEl.classList.toggle('v-views-on', !hud.views.hidden);
  refreshPane();
}
function menuGroups() {
  if (!prop || !scene) return [];
  if (clientMode) return clientMenuGroups();
  const screen = (id, on, label) => ({ id, on: onScreen(id, on), label });
  const counts = tagCounts(prop), hidden = hiddenLevels();
  const orbitTo = name => () => { if (mode !== 'orbit') setMode('orbit'); presetView(name); };
  const cut = section.on && section.planes.length;
  const halves = phaseCounts(prop);
  const phaseChips = (id, name) => PHASES.map(ph => {
    const on = phaseShown(prop, id, ph), n = (halves.get(id || UNTAGGED) || {})[ph] || 0;
    return { label: ph.toUpperCase(), on, title: (on ? 'Hide ' : 'Show ') + PHASE_LABEL[ph].toLowerCase() + ' ' + (id ? name : 'objects') + ' (' + n + ')', run: () => togglePhase(id, ph) };
  });
  const tagItem = (id, name, color, shown) => {
    const program = programForTag(prop, id);
    return { label: name, icon: shown ? 'eye' : 'eye-off', dot: color, key: String(counts.get(id) || 0),
      active: shown, pressed: program && shown && !program.checked ? 'mixed' : shown, data: { tag: id },
      title: tagToggleTitle(id, name, shown), run: () => toggleTag(id), chips: id && !program ? phaseChips(id, name) : null };
  };
  const phaseItem = ph => { const on = phaseShown(prop, '', ph); return { label: 'All ' + PHASE_LABEL[ph].toLowerCase(), icon: on ? 'eye' : 'eye-off', active: on, pressed: on, data: { phase: ph },
    title: (on ? 'Hide ' : 'Show ') + 'everything ' + PHASE_LABEL[ph].toLowerCase() + ', on every tag', run: () => togglePhase('', ph) }; };
  const scanBadge = sc => scanObjs[sc.id] ? (sc.kind || '').toUpperCase().slice(0, 5) : ({ missing: 'GONE', failed: 'ERR', hidden: 'OFF', 'too-large': 'BIG' }[scanState[sc.id]] || '...');
  const c = prop.designComparison;
  return [
    { title: 'Saved views', screen: screen('model.views', true, 'The saved-view tabs over the model'), items: [
      ...(prop.savedViews || []).map(v => ({ label: v.name, icon: 'camera', active: v.id === activeViewId, data: { viewGo: v.id }, title: v.name + ': go to this view', run: () => goToView(v.id) })),
      { label: 'Save this view', key: '+', icon: 'plus', act: 'view-add', title: 'Save this view: the camera, tags, section cuts, x-ray, levels, models and what is hidden', run: addView },
      { label: standardCount(prop) ? 'Refresh the standard views' : 'Make the standard views', icon: 'layers', act: 'views-standard',
        title: 'An overview, a plan from above for each level and a cut-open elevation of each wall of each room, made from the rooms as they are now. A refresh keeps their tabs and the names you gave them; views you saved yourself stay as they are.', run: makeStandardViews },
    ] },
    ...(prop.componentGroups?.length ? [{ title: 'Component groups', items: prop.componentGroups.map(g => ({
      label: groupLabel(g), icon: 'layers', key: String(g.members.length), run: () => openComponentGroup(g.id),
    })) }] : []),
    { title: 'Standard views', items: [
      { label: 'Frame the model', key: 'F', icon: 'frame', act: 'frame', run: orbitTo('frame') },
      ...STANDARD_VIEWS.map(([id, label]) => ({ label, icon: id === 'top' || id === 'bottom' ? 'top' : id === 'iso' ? 'model' : 'target', act: id, title: label + ' view', run: orbitTo(id) })),
    ] },
    { title: 'Camera', items: [
      { label: 'Orbit', key: 'O', icon: 'rotate', act: 'orbit', active: mode === 'orbit', data: { mode: 'orbit' }, run: () => setMode('orbit') },
      { label: 'Walk through', key: 'W', icon: 'walk', act: 'walk', active: mode === 'walk', data: { mode: 'walk' }, run: () => setMode(mode === 'walk' ? 'orbit' : 'walk') },
      { label: 'Plan: top, north up', key: 'T', icon: 'north', act: 'top-mode', active: mode === 'top', data: { mode: 'top' }, title: 'Top, north up, in parallel projection (T)', run: () => setMode('top') },
      { label: 'Parallel projection', key: 'Shift+P', icon: 'frame', act: 'parallel', active: parallel, pressed: parallel, data: { parallel: '1' }, disabled: mode === 'walk', title: 'No perspective, as at the far end of FIELD OF VIEW (Shift+P)', run: () => setParallel(!parallel) },
      ...LENSES.map(l => ({ label: 'iPhone ' + l.label + ' lens (' + Math.round(l.f35) + ' mm)', icon: 'camera', active: !parallel && lensPick === l.id, run: () => applyLens(l.id) })),
      { label: 'Default lens (' + DEFAULT_VFOV + '° tall)', icon: 'camera', active: !parallel && !lensPick && camera && Math.abs(camera.fov - DEFAULT_VFOV) < 0.05, run: () => applyLens(null) },
    ] },
    { title: 'Display', items: [
      { label: 'Section cut', key: 'C', icon: 'section', act: 'section', active: section.on, pressed: section.on, data: { section: '1' }, run: toggleSection },
      ...(cut ? [section.done
        ? { label: 'Edit the section cuts', icon: 'edit', act: 'cut-edit', run: () => setSectionDone(false) }
        : { label: 'Done placing section cuts', icon: 'check', act: 'cut-done', run: () => setSectionDone(true) }] : []),
      ...SECTION_KINDS.map(k => ({ label: 'Add a cut: ' + SECTION_LABELS[k].toLowerCase(), icon: 'plus', data: { paneCut: k }, run: () => addSection(k) })),
      { label: 'Snap section cuts', icon: 'snap', active: sectionSnap, run: () => setSectionSnap(!sectionSnap) },
      { label: 'X-ray', key: 'X', icon: 'xray', act: 'xray', active: xray, pressed: xray, data: { xray: '1' }, title: 'X-ray (X); how see-through it is is under Lighting and sun', run: toggleXray },
      { label: 'Uncertainty', icon: 'eye', act: 'uncertainty', active: uncertaintyShown, pressed: uncertaintyShown, data: { uncertainty: '1' },
        title: 'Shade the model by how well its geometry is known (measured, observed, inferred, unknown)', run: () => { uncertaintyShown = !uncertaintyShown; renderHud(); requestRender(2); keepSoon(); } },
      { label: 'Lighting and sun', icon: 'sun', act: 'light', data: { environment: '1' }, active: !!hud.env && !hud.env.hidden, pressed: !!hud.env && !hud.env.hidden,
        title: 'Lighting, sun, quality and how see-through X-ray is', run: () => { hud.env.hidden = !hud.env.hidden; hud.env.classList.add('open'); renderEnvPanel(); refreshPane(); } },
      { label: 'Photo pins (' + prop.photos.filter(ph => ph.pin).length + ')', icon: 'image', act: 'pins', active: markersShown('pins'), pressed: markersShown('pins'), data: { show: 'pins' }, title: 'Photo pins', run: () => toggleMarkers('pins') },
      { label: 'Notes (' + prop.notePins.length + ')', icon: 'note', act: 'notes', active: markersShown('notes'), pressed: markersShown('notes'), data: { show: 'notes' }, title: 'Notes; right-click the model to pin one', run: () => toggleMarkers('notes') },
      { label: 'Wall dimensions', icon: 'dims', act: 'dims', active: annotShown('dims'), pressed: annotShown('dims'), data: { annot: 'dims' }, title: 'Each wall\'s length, measured on its centre line', run: () => toggleAnnot('dims') },
      { label: 'Room names and areas', icon: 'home', act: 'rooms', active: annotShown('rooms'), pressed: annotShown('rooms'), data: { annot: 'rooms' }, run: () => toggleAnnot('rooms') },
      { label: 'Door and window numbers', icon: 'door', act: 'numbers', active: annotShown('numbers'), pressed: annotShown('numbers'), data: { annot: 'numbers' }, title: 'D1, W1... as on the DOCUMENTS schedule', run: () => toggleAnnot('numbers') },
      { label: 'Compass', icon: 'compass', act: 'compass', active: onScreen('model.compass', true), run: () => setOnScreen('model.compass', !onScreen('model.compass', true)) },
      { label: allInteriorDoorsClosed() ? 'Open all doors' : 'Close all doors', icon: 'door', disabled: !interiorDoors().length, run: toggleAllDoors },
      { label: 'Render a still image', icon: 'image', act: 'render', run: openStillDialog },
    ] },
    { title: 'Tools', items: [
      { label: 'Select', key: 'V', icon: 'select', act: 'select', active: tool === 'select', run: () => setTool('select') },
      { label: 'Measure', key: 'D', icon: 'measure', act: 'measure', active: tool === 'measure', run: () => setTool(tool === 'measure' ? 'select' : 'measure') },
      // PAINT's finishes are in the inspector, which the phone layout does not have.
      ...(fieldLayout() ? [] : [{ label: 'Paint', key: 'B', icon: 'paint', act: 'paint', active: tool === 'paint', title: 'Paint: choose a finish, then click a wall, trim, a door, a window, a floor or a ceiling (B)', run: () => setTool(tool === 'paint' ? 'select' : 'paint') }]),
      { label: 'Field of view', key: 'Z', icon: 'zoom-in', act: 'fov', active: tool === 'fov', title: 'Field of view: drag up or down (Z)', run: () => setTool(tool === 'fov' ? 'select' : 'fov') },
      ...(measures.length ? [{ label: 'Clear measures', icon: 'close', act: 'clearm', run: () => { clearMeasures(); refreshPane(); } }] : []),
      { label: 'Pin a photo', key: 'P', icon: 'pin', act: 'pin', active: tool === 'pin', run: () => { if (tool === 'pin') setTool('select'); else startPinMode(null); } },
      { label: 'Note', key: 'N', icon: 'note', act: 'note', active: tool === 'note', run: () => { if (tool === 'note') setTool('select'); else startNoteMode(null); } },
      { label: 'Mark up', key: 'U', icon: 'edit', act: 'markup', active: !!markup && markup.isOn(), title: 'Mark up: draw and pin numbered notes (U)', run: toggleMarkup },
      { label: 'Edit in SketchUp', icon: 'external', act: 'sketchup', title: 'Open this project\'s SketchUp model (the .skp kept beside the project file) in SketchUp. Saves there come back here.', run: () => document.dispatchEvent(new CustomEvent('tiksi:edit-in-sketchup')) },
    ] },
    { title: 'Components', screen: screen('model.objects', true, 'The component list over the left of the model'), items: [
      { label: 'Component list', icon: 'layers', act: 'component-list', title: 'Every object, with an eye to hide it', run: () => openList('list') },
      { label: 'Rename, recolour, add or delete tags', icon: 'edit', act: 'tag-list', run: () => openList('tags') },
      { label: 'Hide the selected object', key: 'H', icon: 'eye-off', act: 'hide', disabled: !picked.length, run: hideSelection },
      { label: 'Show all hidden objects', key: 'Shift+H', icon: 'eye', act: 'show-hidden', disabled: !hiddenKeys(prop).length, run: showHidden },
    ] },
    { title: 'Tags', items: [
      ...PHASES.map(phaseItem),
      ...prop.tags.map(t => tagItem(t.id, t.name, t.color, tagShown(prop, t.id))),
      ...((counts.get(UNTAGGED) || prop.tagUntaggedVisible === false) ? [tagItem(UNTAGGED, UNTAGGED_LABEL, 'transparent', prop.tagUntaggedVisible !== false)] : []),
    ] },
    { title: 'Levels', items: prop.levels.map(l => ({ label: l.name, icon: hidden.has(l.id) ? 'eye-off' : 'layers', key: fmtLen(l.elevation, { short: true }), active: !hidden.has(l.id), pressed: !hidden.has(l.id), data: { level: l.id }, title: (hidden.has(l.id) ? 'Show ' : 'Hide ') + l.name + ' (floor at ' + fmtLen(l.elevation) + ')', run: () => toggleLevel(l.id) })) },
    { title: 'Models and scans', items: [
      ...(c ? [{ label: 'Before', icon: 'scan', act: 'before', active: c.view === 'before', run: () => compareDesignView('before') }, { label: 'After', icon: 'model', act: 'after', active: c.view === 'after', run: () => compareDesignView('after') }] : []),
      ...prop.scans.map(sc => ({ label: sc.name, icon: sc.kind === 'splat' ? 'splat' : sc.kind === 'mesh' ? 'model' : 'scan', key: scanBadge(sc), active: scanSelected(sc.id), cls: 'v-scan-row', data: { scan: sc.id }, title: sc.name + (scanObjs[sc.id] ? '' : ' (' + (scanState[sc.id] || 'loading') + ')'), run: () => setSelection({ kind: 'scan', id: sc.id }) })),
      { label: 'Import and exchange models', icon: 'import', act: 'exchange', title: 'PLY / PCD / XYZ / LAS point clouds, OBJ / GLB meshes, .splat / .spz / .ply Gaussian splats (FILE)', run: () => exchangeDialog() },
    ] },
  ];
}

function exchangeDialog(selected) { document.dispatchEvent(new CustomEvent('tiksi:files',{detail:{tab:'exchange',selected}})); }

// BEFORE / AFTER, when the property has a design comparison: one side shows, the other hides.
function compareDesignView(view) {
  const c = prop && prop.designComparison; if (!c) return;
  c.view = view;
  const chosen = view === 'before' ? c.beforeId : c.afterId;
  for (const id of [c.beforeId, c.afterId]) {
    const scan = prop.scans.find(s => s.id === id); if (scan) { scan.visible = id === chosen; applyScanTransform(scan, scanObjs[id]); }
  }
  loadShownScans();   // the side now shown, if this is the first time
  if (chosen === 'design') delete prop.modelSourceId; else prop.modelSourceId = chosen;
  // Select the record immediately, including while its scene object is loading.
  // setScanState refreshes this inspector when the chosen object is ready.
  rebuildModel(); setSelection(chosen === 'design' ? null : { kind: 'scan', id: chosen }); refreshPane(); touch();
  keepSoon();
}

// ---------- field of view ----------
// The camera the view is drawn with: the perspective camera, or the parallel one following it.
const _orthoDir = new THREE.Vector3();
function viewCamera() {
  if (!parallel || mode === 'walk' || !camera || !controls) return camera;
  if (!orthoCam) orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, PARALLEL_DEPTH);
  const d = Math.max(0.05, camera.position.distanceTo(controls.target));
  const halfH = d * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), halfW = halfH * (camera.aspect || 1);
  orthoCam.left = -halfW; orthoCam.right = halfW; orthoCam.top = halfH; orthoCam.bottom = -halfH;
  // Standing back keeps what lies behind the eye in the picture, as a parallel view has no eye.
  orthoCam.quaternion.copy(camera.quaternion);
  orthoCam.position.copy(camera.position).addScaledVector(camera.getWorldDirection(_orthoDir), -PARALLEL_BACK);
  orthoCam.layers.mask = camera.layers.mask;
  orthoCam.updateProjectionMatrix(); orthoCam.updateMatrixWorld();
  return orthoCam;
}
// The render passes draw with `cam`. The outline masks and the corner shading read depth one
// way for a perspective camera and another for a parallel one.
function usePassCamera(cam) {
  if (!passes.render || passes.render.camera === cam) return;
  passes.render.camera = cam;
  passes.gtao.camera = cam;
  passes.gtao.gtaoMaterial.defines.PERSPECTIVE_CAMERA = cam.isPerspectiveCamera ? 1 : 0;
  passes.gtao.gtaoMaterial.needsUpdate = true;
  for (const p of [passes.outline, passes.hover]) {
    p.renderCamera = cam;
    const m = p.prepareMaskMaterial;
    m.fragmentShader = cam.isOrthographicCamera ? m.fragmentShader.replace(/perspectiveDepthToViewZ/g, 'orthographicDepthToViewZ') : m.fragmentShader.replace(/orthographicDepthToViewZ/g, 'perspectiveDepthToViewZ');
    m.needsUpdate = true;
  }
}
function setParallel(on, fromTop = false) {
  on = !!on;
  parallelFromTop = on && fromTop;
  if (on === parallel) return;
  parallel = on;
  markMotion(); requestRender(3);
  updateFovReadout();
  renderHud();
}
// SketchUp's Field of View: with the FIELD OF VIEW tool on, press and drag up to narrow the view
// and down to widen it, from where the camera stands. Lens presets frame the view the way the
// iPhone 17 Pro frames its 0.5x, 1x and 2x pictures and the Polycam keyframes (lens.js).
// `pick` is the preset the angle came from (kept so a new window shape fits it again), or null.
function setViewFov(vfov, pick) {
  if (!camera || !Number.isFinite(vfov)) return;
  lensPick = pick || null;
  camera.fov = vfov; camera.updateProjectionMatrix();
  markMotion(); requestRender(2);
  updateFovReadout();
  refreshPane();
}
// A camera angle that came from somewhere else (a saved view, a restored camera): it keeps its
// preset when it is one, so it is refitted when the window changes shape.
function adoptFov(vfov) {
  if (!camera || !Number.isFinite(vfov)) return;
  const d = describeView(vfov, camera.aspect || 1);
  lensPick = d && d.preset ? d.preset.id : null;
  if (camera.fov !== vfov) { camera.fov = vfov; camera.updateProjectionMatrix(); }
}
function applyLens(id) {
  if (!camera) return;
  if (match) endMatch();
  setParallel(false);
  const lens = lensById(id);
  setViewFov(lens ? vfovForLens(lens, camera.aspect || 1) : DEFAULT_VFOV, lens ? lens.id : null);
}
// The phone's 4:3 picture, outlined over the view while the tool is on: what a keyframe or a
// photo from that lens holds. Outside it is what the window shows beyond the picture.
function placeLensFrame() {
  if (!wrapEl) return;
  let box = wrapEl.querySelector('.v-lens-frame');
  const show = tool === 'fov' && !match;
  if (!show) { if (box) box.hidden = true; return; }
  if (!box) { box = document.createElement('div'); box.className = 'v-lens-frame'; box.setAttribute('aria-hidden', 'true'); wrapEl.appendChild(box); }
  const r = lensFrameRect(wrapEl.clientWidth, wrapEl.clientHeight);
  box.hidden = !r;
  if (r) Object.assign(box.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
}
function fovFacts() {
  if (camera && parallel && mode !== 'walk') return { long: '0°', short: '0°', f35: 'none', lens: 'Parallel: no perspective', preset: 'parallel' };
  const d = camera && describeView(camera.fov, camera.aspect || 1);
  return d ? { long: Math.round(d.long) + '°', short: Math.round(d.short) + '°', f35: Math.round(d.f35) + ' mm', lens: d.preset ? 'iPhone 17 Pro ' + d.preset.label : 'Between presets', preset: d.preset ? d.preset.id : null } : null;
}
function updateFovReadout() {
  if (!inspEl || tool !== 'fov') return;
  const f = fovFacts();
  if (!f) return;
  for (const k of ['long', 'short', 'f35', 'lens']) { const b = inspEl.querySelector('[data-fov-' + k + ']'); if (b) b.textContent = f[k]; }
  inspEl.querySelectorAll('[data-lens]').forEach(b => {
    const on = b.dataset.lens === (f.preset || (Math.abs(camera.fov - DEFAULT_VFOV) < 0.05 && !lensPick ? 'default' : ''));
    b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on));
  });
}
function renderFovPanel() {
  const f = fovFacts() || { long: '', short: '', f35: '', lens: '' };
  inspEl.innerHTML = `<h3>FIELD OF VIEW</h3>
    <div class="empty" style="margin-bottom:10px">Press and drag on the model: up narrows the view, down widens it. Keep going up past the narrowest angle for PARALLEL, where the sides no longer converge. The camera stays where it is; scroll still moves it.</div>
    <div class="stat-line"><span>Lens</span><b data-fov-lens>${escapeHtml(f.lens)}</b></div>
    <div class="stat-line"><span>Across the picture's long side</span><b data-fov-long>${escapeHtml(f.long)}</b></div>
    <div class="stat-line"><span>Across its short side</span><b data-fov-short>${escapeHtml(f.short)}</b></div>
    <div class="stat-line"><span>35 mm equivalent</span><b data-fov-f35>${escapeHtml(f.f35)}</b></div>
    <div class="field" style="margin-top:12px"><label>iPhone 17 Pro lenses</label>
      <div class="v-lens-row" role="group" aria-label="Lens presets">
        ${LENSES.map(l => `<button class="btn small" data-lens="${l.id}" title="${escapeHtml(l.name)}: ${Math.round(l.long)}° by ${Math.round(l.short)}°, ${Math.round(l.f35)} mm equivalent">${escapeHtml(l.label)}</button>`).join('')}
        <button class="btn small" data-lens="default" title="Tiksi's usual view: ${DEFAULT_VFOV}° tall">DEFAULT</button>
        <button class="btn small" data-lens="parallel" title="Parallel projection: the far end of narrowing, where the sides no longer converge. TOP starts in it.">PARALLEL</button>
      </div></div>
    <div class="empty" style="margin:8px 0 12px">The outline is the phone's 4:3 picture: at 1× it frames the model as the Polycam keyframes do. 1× is measured from those keyframes, 2× is the middle half of the same picture, and 0.5× is the 14 mm the phone writes into its ultra wide photos. A saved view keeps the lens.</div>
    <button class="btn" data-fov-done>DONE</button>`;
  inspEl.querySelectorAll('[data-lens]').forEach(b => b.onclick = () => b.dataset.lens === 'parallel' ? setParallel(true) : applyLens(b.dataset.lens === 'default' ? null : b.dataset.lens));
  inspEl.querySelector('[data-fov-done]').onclick = () => setTool('select');
  updateFovReadout();
}

function setTool(next) {
  dismissInspection();
  if (next !== 'select' && serviceTrace?.open) serviceTrace.close();
  if (next !== 'select') endMatch();
  if (next !== 'select' && markup && markup.isOn()) markup.setOn(false);
  if (tool === 'measure' && next !== 'measure') { measureDraft = null; measureRoot.children.filter(c => c.userData.draft).forEach(c => { measureRoot.remove(c); c.geometry.dispose(); c.material.dispose(); }); }
  tool = next;
  paintHover = []; paintTool.state.sampling = false; paintTool.state.under = null;
  if (next !== 'pin') pinBatch = false;
  if (next !== 'note') movingNoteId = null;
  fovDrag = null;
  if (nav && nav.refresh) nav.refresh();
  placeLensFrame();
  refreshPane();
  renderInspector();
  setHint('');
  requestRender(2);
}

// ---------- markup mode ----------
// markup-model.js holds this page's side of markup mode and is fetched with the layer; this is
// what it works with.
const hasMarkups = () => !!prop && Array.isArray(prop.markups) && prop.markups.some(m => m && m.on === 'model');
function markupParts() {
  const token = mountId;
  return {
    THREE, wrapEl, canvas: renderer.domElement, camera, viewCamera, controls, nav, markupRoot, prop: () => prop, alive: () => token === mountId && !!scene && !!modelGroup,
    rayAt: e => { camera.updateMatrixWorld(); raycaster.setFromCamera(ndcFromEvent(e), viewCamera()); return { o: raycaster.ray.origin.toArray(), d: raycaster.ray.direction.toArray() }; },
    pick, anchorOf, viewState, showView, renderStillBlob, quality, toast, setHint, requestRender, setMode, setTool, endMatch, setSelection, renderToolCol: refreshPane, syncSectionHandles,
    get mode() { return mode; }, get tool() { return tool; }, get match() { return match; }, get selection() { return selection; },
    get tween() { return tween; }, set tween(v) { tween = v; }, set activeViewId(v) { if (v !== activeViewId) keepInView(); activeViewId = v; },
  };
}
// The layer, fetched and put over the view if it is not there yet. Null when it could not load.
function needMarkup() {
  if (markup) return Promise.resolve(markup);
  if (!markupLoading) {
    const token = mountId;
    const loading = markupLoading = import('./markup-model.js').then(async part => {
      await part.ready;
      if (token !== mountId || !wrapEl || !renderer) return null;   // MODEL was left meanwhile
      if (!markup) { markupUsed = true; markup = part.attachModelMarkup(markupParts()); refreshPane(); }
      return markup;
    }, e => {
      console.error('markup mode could not load', e);
      if (token === mountId) toast('MARK UP could not load (' + errMsg(e) + '). Check the connection to the Mac and try again.', 'error');
      return null;
    }).finally(() => { if (markupLoading === loading) markupLoading = null; });
  }
  return markupLoading;
}
function toggleMarkup() { needMarkup().then(layer => { if (layer) layer.toggle(); }); }
// Markup mode as plain data, with the camera it is being drawn from.
export function markupState() {
  return camera && controls ? { ...(markup ? markup.state() : { on: false, loaded: false }), camera: { position: camera.position.toArray(), target: controls.target.toArray(), fov: camera.fov } } : null;
}

// ---------- keyboard ----------
function onKeyDown(e) {
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
  // Beside another page, the keys belong to that page until the model is clicked.
  if (besideMode && !keysHere) return;
  if (ctxMenu && e.code === 'Escape') { closeContextMenu(); e.preventDefault(); return; }
  if (markup && markup.key(e)) return;
  if (e.code === 'Escape' && inspection && !document.querySelector('.v-lightbox')) { dismissInspection(); return; }
  if (e.code === 'Escape' && serviceTrace?.open && !document.querySelector('.v-lightbox')) { serviceTrace.close(); return; }
  if (mode === 'walk') {
    walkKeys[e.code] = true;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) { e.preventDefault(); requestRender(2); }
    if (e.code === 'Escape' && !walkLocked) setMode('orbit');
    return;
  }
  // The client page answers only the keys for moving: F frames, O orbits, W walks.
  if (clientMode) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'KeyF') presetView('frame');
    else if (e.code === 'KeyO') setMode('orbit');
    else if (e.code === 'KeyW') setMode('walk');
    else if (e.code === 'PageDown' || e.code === 'PageUp') stepView(e.code === 'PageDown' ? 1 : -1);
    return;
  }
  switch (e.code) {
    case 'KeyF': if (mode === 'top') setMode('orbit'); presetView('frame'); break;
    case 'KeyT': setMode('top'); break;
    case 'KeyO': setMode('orbit'); break;
    case 'KeyW': setMode('walk'); break;
    case 'KeyV': setTool('select'); break;
    case 'KeyD': setTool(tool === 'measure' ? 'select' : 'measure'); break;
    case 'KeyB': if (e.metaKey || e.ctrlKey || e.altKey || fieldLayout()) return; setTool(tool === 'paint' ? 'select' : 'paint'); break;
    case 'KeyZ': if (e.metaKey || e.ctrlKey || e.altKey) return; setTool(tool === 'fov' ? 'select' : 'fov'); break;
    case 'KeyP': if (e.shiftKey) { setParallel(!parallel); break; } if (tool === 'pin') setTool('select'); else startPinMode(null); break;
    case 'KeyN': if (tool === 'note') setTool('select'); else startNoteMode(null); break;
    case 'KeyU': toggleMarkup(); break;
    case 'KeyC': toggleSection(); break;
    case 'KeyX': toggleXray(); break;
    case 'PageDown': case 'PageUp': stepView(e.code === 'PageDown' ? 1 : -1); break;
    case 'KeyG': toggleTag(CANON.scan.id); break;
    case 'KeyK': toggleTag(CANON.furniture.id); break;
    case 'KeyH': if (e.shiftKey) showHidden(); else hideSelection(); break;
    case 'KeyE': if (!trimIds().length) return; toggleTrimEdit(); break;
    case 'Escape':
      if (trimEdit) { toggleTrimEdit(); break; }
      // Out of a board, to its whole section (SketchUp's Esc out of what is open).
      if (selection && selection.kind === 'trim' && selection.board) { selectTrims([selection.id]); break; }
      if (match) endMatch();
      else if (tool !== 'select') setTool('select');
      else setSelection(null);
      break;
    case 'Delete': case 'Backspace':
      if (selection && selection.kind === 'wall') inspEl.querySelector('[data-del]') && inspEl.querySelector('[data-del]').click();
      else if (selection && selection.kind === 'opening') inspEl.querySelector('[data-del]') && inspEl.querySelector('[data-del]').click();
      else if (selection && selection.kind === 'pin') unpin(selection.id);
      else if (selection && selection.kind === 'note') deleteNote(selection.id);
      else if (selection && selection.kind === 'trim' && selection.board) deleteBoard();
      else if (trimIds().length) deleteTrims(trimIds());
      break;
    default: return;
  }
  e.preventDefault();
}
function onKeyUp(e) { delete walkKeys[e.code]; if (markup) markup.keyUp(e); }
function onPointerLeave() { if (tool === 'paint') paintTool.leave(); if (hoverTarget) { hoverTarget = null; updateOutlineTargets(); requestRender(2); } }
function onContextMenu(e) { e.preventDefault(); }

// ---------- mount / unmount ----------
// A MODEL page that cannot open says so in its own place, with a way to try again, instead of
// leaving the layout empty. The other pages keep working.
export function mountBeside(root) {
  besideMode = true; keysHere = false;
  mount(root);
  if (el) { el.querySelector('.v-layout')?.classList.add('v-beside'); document.addEventListener('pointerdown', notePress, true); }
}
export function mount(root) {
  try { openModel(root); }
  catch (e) {
    console.error('MODEL could not open', e);
    try { unmount(); } catch (err) { console.error(err); }
    // Whatever the failed open left half-built must not be torn down twice or drawn.
    if (renderer) { renderer.setAnimationLoop(null); renderer.domElement.remove(); }
    scene = null; camera = null; composer = null; passes = {}; controls = null; modelGroup = null; groundGroup = null; batches = null; mirrors = null;
    annotRoot = null; annotLabels = []; orthoCam = null;
    el = null; wrapEl = null; inspEl = null; hud = {};
    const why = e && e.graphics
      ? 'This browser could not start 3D graphics, so MODEL cannot be shown. Close other tabs or apps that use 3D, then reload. The other pages still work.'
      : 'MODEL could not open (' + errMsg(e) + '). Reload to try again. The other pages still work.';
    root.innerHTML = `<div class="view-scroll v-open-failed" role="alert"><div class="kicker">MODEL</div>${noticeHtml(why, true).replace('<p style="margin:0;', '<p class="muted" style="margin:0 0 14px;')}</div>`;
    root.querySelector('[data-reload]').onclick = () => location.reload();
  }
}
function openModel(root) {
  const resumed = matchResume && performance.now() - matchResume.at < 1500 ? matchResume : null;
  matchResume = null;
  prop = activeProperty();
  el = root;
  if (!prop) {
    root.innerHTML = `<div class="view-scroll"><div class="kicker">MODEL</div>
      <p class="muted">No property yet. Create one with NEW PROPERTY under FILE.</p></div>`;
    return;
  }
  ensureDefaults(prop);
  // Only an in-place rebuild should carry a horizontal cut into the opening frame.
  const kept = keepView && lastView && lastView.propId === prop.id ? lastView : null;
  section = sectionsByProp[prop.id];
  if (!section || (!kept && cutsOffTop(section))) section = sectionsByProp[prop.id] = emptySection();
  applyTextureLimits();
  setTextureUse(texturesOnScreen);
  root.innerHTML = `
    <div class="editor-layout v-layout v-no-tools">
      <div class="canvas-wrap v-wrap">
        <div class="v-views" role="tablist" aria-label="Saved views"></div>
        <div class="v-legend" hidden role="note" aria-label="Geometry uncertainty legend" style="position:absolute;left:50%;bottom:14px;transform:translateX(-50%);z-index:5;padding:5px 10px;border-radius:12px;background:rgba(14,17,21,.82);font:11px var(--mono);color:#dfe6ea;pointer-events:none"></div>
        <div class="v-sections" role="group" aria-label="Section cuts" hidden></div>
        <div class="v-compass" title="North"><div class="v-rose"><span class="n">N</span><span class="e">E</span><span class="s">S</span><span class="w">W</span><i></i></div></div>
        <div class="v-env"></div>
        <div class="v-objects" aria-label="Component list" hidden></div>
        <div class="v-progress"><div class="v-prog-label"></div><div class="v-prog-bar"><div class="v-prog-fill"></div></div></div>
        <div class="v-toast"></div>
        <div class="v-hint"></div>
      </div>
      <div class="inspector" data-side-pane="model"></div>
    </div>`;
  wrapEl = root.querySelector('.canvas-wrap');
  inspEl = root.querySelector('.inspector');
  hud = {
    legend: wrapEl.querySelector('.v-legend'), sections: wrapEl.querySelector('.v-sections'), compass: wrapEl.querySelector('.v-rose'), env: wrapEl.querySelector('.v-env'),
    progress: wrapEl.querySelector('.v-progress'), toast: wrapEl.querySelector('.v-toast'), hint: wrapEl.querySelector('.v-hint'),
    views: wrapEl.querySelector('.v-views'), compassBox: wrapEl.querySelector('.v-compass'), objects: wrapEl.querySelector('.v-objects'),
  };
  activeViewId = null; lookingUp = false;
  mode = 'orbit'; parallel = false; parallelFromTop = false; tool = 'select'; selection = null; tagPicks = []; picked = []; lastClick = null; hoverTarget = null; tween = null; measureDraft = null; pinPhotoId = null; match = null;
  movingNoteId = null; rightPress = null; ctxMenu = null; noteEditor = null;
  panoNagged = false; panoPending = null; panoMissing = null;
  for (const k of Object.keys(scanState)) delete scanState[k];
  for (const k of Object.keys(notices)) delete notices[k];
  appliedQuality = null; renderFailed = false;
  scanQueue = Promise.resolve();   // this visit's own queue (see loadScans)
  pinQueue.length = 0;   // pictures the last visit was still waiting to load
  mountId++;

  ensureRenderer();
  wrapEl.insertBefore(renderer.domElement, wrapEl.firstChild);
  setupScene();
  setupComposer();
  if (!clientMode && !besideMode) {
    serviceTrace = mountServiceTrace(wrapEl, prop, {
      objectForKey,
      begin() { setTool('select'); endMatch(); if (mode === 'walk') setMode('orbit'); },
      frame(box) {
        if (mode !== 'orbit') setMode('orbit');
        setLookingUp(false);
        const centre = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
        const dir = size.z > size.x ? new THREE.Vector3(.95, .85, .35) : new THREE.Vector3(.35, .85, .95);
        const distance = fitDistance(Math.max(.65, size.length() * .63));
        flyTo(centre.clone().addScaledVector(dir.normalize(), distance), centre, 600);
      },
      redraw: () => requestRender(2), photo: openLightbox,
    });
  }
  rebuildGround();
  rebuildModel();
  applyQuality();
  applyEnvironment();
  buildAllPins();
  buildAllNotes();
  applyMarkerVisibility();
  presetView('frame', true);
  renderHud();
  renderEnvPanel();
  hud.env.hidden=true;
  refreshPane();
  renderInspector();
  renderViews();
  applyScreen();
  offScreen = onScreenChange(() => { applyScreen(); refreshPane(); renderObjects(); });
  offMenu = besideMode ? null : setMenuProvider(menuGroups);
  if (!clientMode) {
    let current = programTagSelection(prop);
    offProgramTags = onChange(() => {
      const next = programTagSelection(prop);
      if (next === current || !scene || activeProperty() !== prop) return;
      current = next;
      applyTagVisibility();
      renderInspector();
    });
  }
  setHint('');

  const c = renderer.domElement;
  c.addEventListener('pointerdown', onTrimPointerDown, true);
  c.addEventListener('pointerdown', onPointerDown);
  for (const event of ['pointercancel', 'lostpointercapture', 'pointerleave']) c.addEventListener(event, cancelFieldPress);
  window.addEventListener('blur', cancelFieldPress);
  c.addEventListener('pointerup', onPointerUp);
  c.addEventListener('pointermove', onPointerMove);
  c.addEventListener('pointerleave', onPointerLeave);
  c.addEventListener('contextmenu', onContextMenu);
  c.addEventListener('wheel', closeContextMenu, { passive: true });
  // Drops land on whatever is drawn over the canvas (labels, the hint), so the view takes them.
  wrapEl.addEventListener('dragover', onTrimDragOver);
  wrapEl.addEventListener('drop', onTrimDrop);
  window.addEventListener('tiksi:use-trim', onUseTrim);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  if (markupUsed || hasMarkups()) needMarkup();
  resizeObs = new ResizeObserver(resize);
  resizeObs.observe(wrapEl);
  resize();
  // The context went while MODEL was closed and is not back yet.
  if (contextLost) { contextNotice(false); armContextTimer(); }
  programsWarm = false;
  lastT = 0;
  renderer.setAnimationLoop(tick);
  requestRender(4);
  // A rebuild that must not move the picture (keepViewOnNextMount): the camera last shown.
  keepView = false;
  if (kept && controls && controls.target) {
    setLookingUp(kept.position[1] < kept.target[1] - .01);
    camera.position.fromArray(kept.position); controls.target.fromArray(kept.target);
    adoptFov(kept.fov); camera.updateProjectionMatrix(); controls.update();
    parallel = kept.parallel === true;
    if (kept.walk) setMode('walk', kept);
    // PAINT stays in hand through such a rebuild (a save answered from the Mac, another device's
    // change): the finish and the reach are paint-tool.js's own and were never lost.
    if (kept.painting && !fieldLayout()) setTool('paint');
  }

  const focus=pendingScanFocus || prop.modelSourceId,token=mountId,focusVersion=selectionVersion;pendingScanFocus=null;
  // Explicit destinations, a preserved camera and embedded viewers own their framing.
  // Apply the opening layers before the scan queue starts, without flying across the site.
  if (!kept && !focus && !resumed && !clientMode && !besideMode && !/[?&](pin|match|select)=/.test(location.hash)) {
    const first = openingView(prop);
    // Reuse the opening camera and layers without activating a clipped tab.
    // Selecting the tab explicitly still recalls its original section.
    if (cutsOffTop(first?.section)) {
      showView({ ...first, section: emptySection() }, 0);
      // A low camera would leave the ceilings between us and the rooms.
      if (camera.position.y < modelTop()) { setMode('orbit'); presetView('frame', true); }
    } else if (first) { activeViewId = first.id; showView(first, 0); }
  }
  loadShownScans().then(()=>{if(token===mountId && selectionVersion===focusVersion && !match && !kept && focus && scanObjs[focus]){setSelection({kind:'scan',id:focus});frameObject(scanObjs[focus]);}});
  // The address belongs to the page beside the model, not to the model.
  if (besideMode) return;
  // Deep link from the PHOTOS view: #/model?pin=<photoId> enters PIN PHOTO for that photo.
  const m = /[?&]pin=([^&]+)/.exec(location.hash);
  if (m) {
    if (photoById(prop, decodeURIComponent(m[1]))) startPinMode(decodeURIComponent(m[1]), /[?&]one=1\b/.test(location.hash));
    // Consume the query so a reload, Back or a bookmark returns to the plain model view
    // (replaceState does not fire hashchange, so the router is not re-entered).
    history.replaceState(null, '', '#/model');
  }
  // Only straight after a remount (checked on entry): leaving MODEL and coming back starts plain.
  if (resumed && photoById(prop, resumed.id)) startMatch(resumed.id, resumed);
  // #/model?match=<photoId> (PHOTOS > MATCH IN 3D) opens MATCH PHOTO for that photo.
  const mm = /[?&]match=([^&]+)/.exec(location.hash);
  if (mm) {
    if (photoById(prop, decodeURIComponent(mm[1]))) startMatch(decodeURIComponent(mm[1]));
    history.replaceState(null, '', '#/model');
  }
  // #/model?select=<room, wall or opening id> (a link on a scope item in ESTIMATE) selects it and
  // brings it into view, showing its level if that was hidden.
  const ms = /[?&]select=([^&]+)/.exec(location.hash);
  if (ms) {
    history.replaceState(null, '', '#/model');
    selectFromLink(decodeURIComponent(ms[1]));
  }
}
function selectFromLink(id) {
  if (!showElements([id], { frame: 'always' })) toast('That element is no longer in the model.', 'warn');
}
// Select these rooms, walls, openings, fixtures and imported models together and bring them
// into view (ESTIMATE and the other pages beside the model, a #/model?select= link). A level
// that was hidden is shown. `frame`: true moves the camera only when part of them is out of the
// picture or they are too small in it to read, 'always' always, false never. Returns how many were found; none clears the selection.
export function showElements(ids, { frame = true } = {}) {
  if (!scene || !prop) return 0;
  const things = [], objects = [];
  for (const id of new Set(ids || [])) {
    // A room face (a scope item measured from one wall) or one object of an imported model.
    if (typeof id === 'string' && id.startsWith('face:')) {
      const f = faceById(id);
      if (f) { const t = faceThing(id); things.push(t); const g = objectForKey(t.keys[0]); if (g) objects.push(g); }
      continue;
    }
    if (typeof id === 'string' && id.startsWith('node:')) {
      const scanId = id.slice(5, id.indexOf('#'));
      const o = scanObjs[scanId] && modelObjectTree(scanObjs[scanId]).byKey.get(id);
      if (o) { things.push(objectThing(scanId, o)); objects.push(...o.meshes); }
      continue;
    }
    const opening = (prop.openings || []).find(o => o.id === id);
    const wall = prop.walls.find(w => w.id === (opening ? opening.wallId : id));
    const room = !wall && prop.rooms.find(r => r.id === id);
    const fixture = !wall && !room && (prop.fixtures || []).find(f => f.id === id);
    const scan = !wall && !room && !fixture && (prop.scans || []).find(x => x.id === id);
    if (scan) {
      things.push({ key: 'model:' + id, keys: [], scanId: id, name: scan.name || '', whole: true, sel: { kind: 'scan', id } });
      if (scanObjs[id]) objects.push(scanObjs[id]);
      continue;
    }
    const trim = !wall && !room && !fixture && (prop.trims || []).find(t => t.id === id);
    if (!wall && !room && !fixture && !trim) continue;
    const level = wall ? levelOfWall(prop, wall) : room ? levelOfRoom(prop, room) : null;
    if (level && hiddenLevels().has(level.id)) toggleLevel(level.id);
    const kind = opening ? 'opening' : wall ? 'wall' : room ? 'room' : trim ? 'trim' : 'fixture';
    const key = planKey(kind, id);
    things.push({ key, keys: [key], scanId: null, name: '', sel: { kind, id } });
    const g = findGroupFor(kind, id) || (wall && findGroupFor('wall', wall.id));
    if (g) objects.push(g);
  }
  if (!things.length) { if (selection) setSelection(null); return 0; }
  // The plan elements lead, so a mix with an imported model still outlines them.
  things.sort((a, b) => (b.whole ? 1 : 0) - (a.whole ? 1 : 0));
  setSelection(things[things.length - 1].sel, [...new Set(things.flatMap(t => t.keys))], things);
  if (frame && objects.length && (frame === 'always' || mode !== 'walk')) {
    const box = new THREE.Box3();
    for (const o of objects) {
      const b = new THREE.Box3().setFromObject(o);
      if (o.userData && o.userData.bounds) b.copy(o.userData.bounds).applyMatrix4(o.matrixWorld);
      if (!b.isEmpty()) box.union(b);
    }
    if (frame === 'always' || !boxInView(box)) frameBox(box);
  }
  return things.length;
}
// Whether the whole box is inside the picture and big enough in it to read: at least a third
// of the picture's width or height.
function boxInView(box) {
  if (box.isEmpty()) return true;
  const cam = viewCamera();
  cam.updateMatrixWorld();
  const p = new THREE.Vector3(), lo = new THREE.Vector2(Infinity, Infinity), hi = new THREE.Vector2(-Infinity, -Infinity);
  for (let i = 0; i < 8; i++) {
    p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(cam);
    if (p.z < -1 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return false;
    lo.min(p); hi.max(p);
  }
  return Math.max(hi.x - lo.x, hi.y - lo.y) >= 2 / 3;
}

// three keys shader programs by light count, so the first time the room lights switch on
// (walking into a room, or dusk) every lit material would compile a second variant and the
// view would freeze mid-interaction. Compile both variants off the interaction path instead:
// after the first environment bake and again whenever procedural textures have landed.
function warmPrograms() {
  if (!scene || !camera || !lightRoot || !composer) return;
  const was = lightRoot.visible;
  // Scans stay out of it: Spark builds its splat shaders on its own schedule.
  const hadScans = scanRoot.parent === scene;
  if (hadScans) scene.remove(scanRoot);
  // Programs are keyed by the bound target too (tone mapping and output colour space are off
  // when drawing into the composer's buffers), so compile against the buffer the render pass uses.
  const prevTarget = renderer.getRenderTarget();
  renderer.setRenderTarget(composer.writeBuffer);
  for (const lit of [true, false]) {
    lightRoot.visible = lit;
    try { renderer.compile(scene, camera); } catch (e) { console.error(e); }
  }
  renderer.setRenderTarget(prevTarget);
  lightRoot.visible = was;
  if (hadScans) scene.add(scanRoot);
}

// Diagnostics for the browser checks: draw one full-quality frame now and return the renderer's
// counts for the whole frame (every pass) and how the imported models are grouped. `grouped`
// switches grouped drawing off or on first, so a check can compare the two.
export function drawStats({ grouped } = {}) {
  if (!scene || !composer || !batches) return null;
  if (grouped !== undefined) batches.setEnabled(grouped);
  const info = renderer.info, auto = info.autoReset;
  info.autoReset = false; info.reset();
  try { renderFrame(true); } finally { info.autoReset = auto; }
  return { calls: info.render.calls, triangles: Math.round(info.render.triangles), groups: batches.stats(),
    camera: { projection: camera.projectionMatrix.toArray(), inverse: camera.matrixWorldInverse.toArray() } };
}

// Reflection acceptance: actual surface planes and reflected camera positions, without
// exposing or mutating the imported model tree.
export function mirrorStats() { return mirrors ? mirrors.stats() : null; }
// For the browser checks: draw one frame now, as the still view (`fast` false) or as a frame
// drawn while the camera moves (`fast` true), and return its mean brightness, 0 to 1, read
// straight off the canvas before the browser shows it.
// `view` ({ position, target }, metres, x/y/z) first puts the orbiting camera there.
// Optional regions are named rectangles [left, top, right, bottom] in 0..1 screen coordinates.
export function frameBrightness({ fast = false, view = null, regions = null } = {}) {
  if (!scene || !composer || contextLost) return null;
  if (view) {
    if (mode === 'walk') setMode('orbit');
    camera.position.set(...view.position);
    controls.target.set(...view.target);
    controls.update();
  }
  const was = lastMotion;
  lastMotion = fast ? performance.now() : -Infinity;
  try { renderFrame(); } finally { lastMotion = was; }
  const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const mean = ([left, top, right, bottom]) => {
    const x0 = Math.floor(left * w), x1 = Math.ceil(right * w);
    const y0 = Math.floor((1 - bottom) * h), y1 = Math.ceil((1 - top) * h);
    let sum = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      sum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    }
    return sum / ((x1 - x0) * (y1 - y0) * 255);
  };
  requestRender(1);   // put the view back as it should be
  return regions ? Object.fromEntries(Object.entries(regions).map(([key, box]) => [key, mean(box)])) : mean([0, 0, 1, 1]);
}
// Whether the last frame was a fast one (camera moving), whether a shadow refresh is pending, and
// how many fast frames, full frames and shadow refreshes this view has drawn.
export function frameState() {
  return scene && renderer ? { fast: lastFrameFast, shadowRefreshPending: renderer.shadowMap.needsUpdate, ...frameCounts } : null;
}
// Whether MODEL has settled: a full frame drawn, every model loaded, every procedural texture
// in and the shader programs warmed after it, nothing left to draw. The browser checks wait
// for this before they tap: on a software GL the warm-up blocks the page for a long time, and
// a tap that lands in it is answered only when it ends.
// MODEL that is not showing a model (no property yet, or another page) has nothing to settle.
export function viewerIdle() { const s = viewerIdleState(); return !s.mounted || Object.values(s).every(Boolean); }
// The same, part by part, so a check that gave up waiting can say what was still going on.
export function viewerIdleState() {
  return {
    mounted: !!(scene && renderer), programsWarm, texturesIn: !texturesPending && !(scene && pendingTextureJobs() > 0),
    modelsLoaded: !Object.values(scanState).some(s => s === 'loading') && !(scene && splatBusy()),
    firstFrame: frameCounts.fullFrames > 0, nothingToDraw: framesLeft <= 0, shadowsFresh: !(renderer && renderer.shadowMap.needsUpdate),
    graphics: !contextLost, pickIndex: !pickIndexLoading && (!pickIndex || pickIndex.pendingPickBuilds() === 0),
  };
}
// For the browser checks: the quality this device draws at and what was set from it, and where
// each scan record stands ('hidden' is a scan that has not been loaded because it is not shown).
export function qualityState() {
  if (!scene || !composer || !sun || !prop) return null;
  return {
    quality: quality(), touch: ownQuality(), phoneLayout: fieldLayout(), shared: prop.env.quality, shadowMap: sun.shadow.mapSize.x, smoothingSamples: composer.renderTarget1.samples,
    shading: aoWanted, glow: passes.bloom.enabled, pixelRatio: renderer.getPixelRatio(), limits: memoryLimits(),
    roomLights: lampPools.point.length + lampPools.cone.length, litRooms: lampKey ? lampKey.split(/[|/]/).filter(Boolean) : [],
    lightSources: lampSources.map(s => ({ id: s.id, kind: s.kind, lumens: s.lumens, kelvin: s.kelvin, at: s.pos.toArray() })),
    // Pick trees made so far, by the background helper and by the page itself (null: the picking files are not loaded).
    pickTrees: pickIndex ? pickIndex.pickTreeCounts() : null,
  };
}
export function scanStates() {
  if (!scene || !prop) return null;
  return Object.fromEntries(prop.scans.map(s => [s.id, { state: scanObjs[s.id] ? 'ready' : (scanState[s.id] || 'loading'), label: scanObjs[s.id] ? scanStats(scanObjs[s.id]).label : '' }]));
}
// Whether MODEL currently draws this part of a loaded model (tag key from tags.js); null when the
// key names no loaded part. Grouped parts answer for their proxy, others for their own mesh.
export function partDrawn(key) {
  const m = /^node:([^#]+)#/.exec(key || '');
  const w = m && scanObjs[m[1]], part = w && partByKey(w, key);
  if (!part) return null;
  const grouped = batches && batches.drawsPart(part.object);
  return grouped !== null && grouped !== undefined ? grouped : isVisibleChain(part.object);
}

// For the browser checks: where a part of a loaded model stands now (the middle of its box,
// world metres), or null when the key names no loaded part.
export function partCentre(key) {
  const m = /^node:([^#]+)#/.exec(key || '');
  const w = m && scanObjs[m[1]], part = w && partByKey(w, key);
  if (!part) return null;
  return new THREE.Box3().setFromObject(part.object).getCenter(new THREE.Vector3()).toArray();
}

// For the browser checks: the tag keys of every object of a model with this name, in list order.
export function objectKeys(scanId, name) {
  const w = scanObjs[scanId];
  return w ? [...modelObjectTree(w).byKey.values()].filter(o => o.name === name).flatMap(o => o.meshKeys) : [];
}
// The camera the 3D view last showed, per property, so DOCUMENTS can place a 3D view from it.
let lastView = null, keepView = false;
export function lastCameraView(propId) { return lastView && lastView.propId === propId ? lastView : null; }
// The next open of MODEL starts from the camera it last showed, not from the overview: for a
// rebuild after another device's change (main.js), which must not move what is on screen.
export function keepViewOnNextMount() { keepView = true; }
function rememberView() {
  if (!camera || !prop) return;
  const dir = camera.getWorldDirection(new THREE.Vector3());
  const t = controls && controls.target && controls.enabled !== false ? controls.target.clone() : camera.position.clone().addScaledVector(dir, 5);
  if (t.distanceTo(camera.position) < 1e-3) t.copy(camera.position).addScaledVector(dir, 5);
  lastView = { propId: prop.id, position: camera.position.toArray(), target: t.toArray(), fov: camera.fov, parallel, walk: mode === 'walk' ? { floor: walkFloor } : null, painting: tool === 'paint' };
}

export function unmount() {
  cancelHold(); inspection?.remove(); inspection = null; grouping = null; clearGroupBoards();
  serviceTrace?.dispose(); serviceTrace = null;
  try { keepInView(); } catch (e) { console.warn('What shows was not kept in the view:', e); }
  try { rememberView(); } catch (e) { console.error(e); }
  if (besideMode) { document.removeEventListener('pointerdown', notePress, true); besideMode = false; keysHere = true; }
  if (offScreen) { offScreen(); offScreen = null; }
  if (offMenu) { offMenu(); offMenu = null; }
  if (offProgramTags) { offProgramTags(); offProgramTags = null; }
  if (exportDialog) exportDialog.close();
  if (renderer) renderer.setAnimationLoop(null);
  mountId++;
  revokePhotoUrls();   // object URLs handed to the lightbox, pin picker and pano loader
  // mount() bails out before building anything when there is no property; there is nothing to tear down.
  for (const k of Object.keys(notices)) hideNotice(k);
  appliedQuality = null;
  setTextureUse(null);
  if (!scene) { el = wrapEl = inspEl = null; hud = {}; return; }
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  if (renderer) {
    const c = renderer.domElement;
    c.removeEventListener('pointerdown', onTrimPointerDown, true);
    c.removeEventListener('pointerdown', onPointerDown);
    for (const event of ['pointercancel', 'lostpointercapture', 'pointerleave']) c.removeEventListener(event, cancelFieldPress);
    window.removeEventListener('blur', cancelFieldPress);
    c.removeEventListener('pointerup', onPointerUp);
    c.removeEventListener('pointermove', onPointerMove);
    c.removeEventListener('pointerleave', onPointerLeave);
    c.removeEventListener('contextmenu', onContextMenu);
    c.removeEventListener('wheel', closeContextMenu);
  }
  if (wrapEl) { wrapEl.removeEventListener('dragover', onTrimDragOver); wrapEl.removeEventListener('drop', onTrimDrop); }
  window.removeEventListener('tiksi:use-trim', onUseTrim);
  closeContextMenu();
  closeNoteEditor();
  if (markup) { markup.dispose(); markup = null; }
  markupLoading = null;
  // Every disk save remounts the view (a saved view among them): the match carries on after it.
  matchResume = match && camera && controls ? { at: performance.now(), id: match.id, hfov: match.hfov, roll: match.roll, prevFov: match.prevFov, prevLens: match.prevLens, position: camera.position.toArray(), target: (tween ? tween.t1 : controls.target).toArray() } : null;
  if (tween && matchResume) matchResume.position = tween.p1.toArray();
  if (match) { match.el.remove(); match = null; }
  if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
  clearTimeout(pmremTimer);
  if (mode === 'walk' && walk) { if (walkLocked) walk.unlock(); }
  if (walk) { walk.dispose(); walk = null; }
  // Materials are shared between mounts, so the planes come off them here; the cuts
  // themselves stay with the property and are put back by the next mount.
  if (scene) { const on = section.on; section.on = false; applySection(); section.on = on; }
  for (const g of [secMove, secTurn]) if (g) { g.detach(); g.dispose(); }
  secMove = null; secTurn = null; sheetRoot = null; sectionBoxCache = null; clipPlanes = []; capMeshes = [];
  // The navigation's listeners sit on the canvas and the window, which outlive this visit.
  if (nav) { nav.dispose(); nav = null; }
  if (controls) { controls.dispose(); controls = null; }
  if (modelGroup) { disposeBuilt(modelGroup); modelGroup = null; }
  interiorFill = false;
  if (groundGroup) { disposeBuilt(groundGroup); groundGroup = null; }
  if (lightRoot) { lightRoot.traverse(o => { if (o.geometry) o.geometry.dispose(); }); lightRoot = null; }
  clearMeasures();
  for (const id of Object.keys(pinObjs)) removePin(id);
  for (const id of Object.keys(cameraObjs)) removeCameraGlyph(id);
  for (const id of Object.keys(positionObjs)) removePositionMarker(id);
  for (const id of Object.keys(noteObjs)) removeNote(id);
  if (batches) { batches.dispose(); batches = null; }
  if (mirrors) { mirrors.dispose(); mirrors = null; }
  for (const id of Object.keys(scanObjs)) { disposeScanObject(scanObjs[id]); delete scanObjs[id]; }
  for (const id of Object.keys(scanState)) delete scanState[id];
  releaseSplatRenderer();
  if (composer) {
    for (const p of Object.values(passes)) if (p.dispose) p.dispose();
    composer.dispose();
    composer = null; passes = {};
  }
  if (envRT) { envRT.dispose(); envRT = null; }
  if (panoTex) { panoTex.dispose(); panoTex = null; panoId = null; }
  if (sky) { sky.geometry.dispose(); sky.material.dispose(); sky = null; }
  if (envSky) { envSky.geometry.dispose(); envSky.material.dispose(); envSky = null; }
  if (sun && sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  if (renderer) {
    renderer.domElement.remove();
    renderer.setRenderTarget(null);
    renderer.clear();
  }
  scene = null; camera = null; skyScene = null; sun = null; hemi = null; cameraLight = null; detailLight = null;
  walkGlide = null; walkClick = null; solidNear = null;
  scanRoot = null; pinRoot = null; noteRoot = null; measureRoot = null; markupRoot = null; cameraRoot = null; positionRoot = null;
  dimRoot = null; for (const d of dimLabels) d.el.remove(); dimLabels = []; dimSig = '';
  el = null; wrapEl = null; inspEl = null; hud = {};
  selection = null; hoverTarget = null; tween = null; pressed = null; dragLook = null; rightPress = null; movingNoteId = null;
}


// ---------- phone layout (field.js) ----------
// The phone layout hides the tool column, inspector and HUD; its side panel reads the view's
// state and drives it through these calls.
const fieldLayout = () => document.documentElement.classList.contains('phone');
export function fieldState() {
  if (!scene || !prop) return null;
  const hidden = hiddenLevels();
  const counts = tagCounts(prop);
  return {
    mode,
    // The client page (setClientMode): what it shows, for the phone panel.
    client: clientMode ? { states: clientControls ? clientControls.states.map(st => ({ id: st.id, label: st.label, on: st.id === clientControls.show() })) : [],
      furniture: clientControls && clientControls.hasFurniture ? clientControls.furniture() : null, renderings: clientRenderings() } : null,
    cameras: [{ id: 'frame', label: 'Overview' }, { id: 'front', label: 'Front' }, { id: 'iso', label: 'Corner' }],
    // The iPhone 17 Pro lens the view is framed with (lens.js), or the default.
    lenses: [...LENSES.map(l => ({ id: l.id, label: l.label, on: !parallel && lensPick === l.id })), { id: 'default', label: 'Default', on: !parallel && !lensPick && !!camera && Math.abs(camera.fov - DEFAULT_VFOV) < 0.05 },
      { id: 'parallel', label: 'Parallel', on: parallel }],
    views: (prop.savedViews || []).map(v => ({ id: v.id, label: v.name, on: v.id === activeViewId })),
    groups: (prop.componentGroups || []).map(g => ({ id: g.id, label: groupLabel(g) })),
    positions: (prop.photoPositions || []).map(p => ({ id: p.id, label: positionLabel(p) })),
    show: [
      { id: 'section', label: 'Section cut', on: section.on },
      { id: 'xray', label: 'X-ray', on: xray },
      { id: 'pins', label: 'Photos', on: markersShown('pins'), count: prop.photos.filter(ph => ph.pin).length },
      { id: 'notes', label: 'Notes', on: markersShown('notes'), count: prop.notePins.length },
      { id: 'dims', label: 'Dimensions', on: annotShown('dims') },
      { id: 'rooms', label: 'Rooms', on: annotShown('rooms') },
      { id: 'numbers', label: 'Door and window numbers', on: annotShown('numbers') },
    ],
    section: (() => {
      const s = section.on && activeSection();
      if (!s) return null;
      const sp = sliderSpan(s), r = sectionReadout(s);
      return { min: sp.min, max: sp.max, step: sp.step, value: r.d, label: r.label, kinds: SECTION_KINDS.map(k => ({ id: k, label: SECTION_LABELS[k][0] + SECTION_LABELS[k].slice(1).toLowerCase(), on: s.kind === k })) };
    })(),
    levels: prop.levels.map(l => ({ id: l.id, label: l.name, on: !hidden.has(l.id) })),
    // Marking up by tap: the tools the panel can switch on (the view shows what a tap does and
    // a DONE button while one is on), and how many measurements are drawn.
    tool,
    tools: [{ id: 'measure', label: 'Measure', on: tool === 'measure' }, { id: 'note', label: 'Note', on: tool === 'note' }, { id: 'markup', label: 'Mark up', on: !!markup && markup.isOn() }],
    measures: measures.length,
    // What a tap does now, for the banner: null while no tool and no PHOTO MODE is on.
    task: taskText() ? { text: taskText(), clear: tool === 'measure' && measures.length > 0 } : null,
    // Scans not loaded because they are over this device's size limit; 'load-scan' loads one anyway.
    tooLarge: prop.scans.filter(sc => scanState[sc.id] === 'too-large').map(sc => ({ id: sc.id, label: sc.name, detail: tooLargeText(sc) })),
    // The before / after pair, when the property has one.
    compare: prop.designComparison ? [{ id: 'before', label: 'Before', on: prop.designComparison.view === 'before' }, { id: 'after', label: 'After', on: prop.designComparison.view !== 'before' }] : [],
    // The quality this device draws at (a touch device's own choice; otherwise the property's).
    quality: QUALITY_NAMES.map(id => ({ id, label: id[0].toUpperCase() + id.slice(1), on: quality() === id })),
    // One switch per tag that holds something; Untagged only when objects sit on no tag.
    tags: [...prop.tags.map(t => {
      const program = programForTag(prop, t.id);
      const on = tagShown(prop, t.id);
      return { id: t.id, label: t.name, color: t.color, on,
        linked: !!program, partial: !!program && on && !program.checked, title: tagToggleTitle(t.id, t.name, on) };
    }),
      { id: UNTAGGED, label: UNTAGGED_LABEL, on: tagShown(prop, UNTAGGED) }].filter(t => (counts.get(t.id) || 0) > 0),
  };
}
export function fieldAction(kind, id, value) {
  dismissInspection();
  if (!scene || !prop) return;
  if (kind === 'group') { openComponentGroup(id); return; }
  if (kind === 'trace') { serviceTrace?.choose(id); return; }
  if (kind === 'mode') setMode(id);
  else if (kind === 'camera') { if (mode !== 'orbit') setMode('orbit'); presetView(id); }
  else if (kind === 'position') {
    const pos = (prop.photoPositions || []).find(x => x.id === id);
    if (!pos) return;
    if (mode !== 'orbit') setMode('orbit');
    flyTo(new THREE.Vector3(...pos.view.position), new THREE.Vector3(...pos.view.target), 700);
  }
  else if (kind === 'view') goToView(id);
  else if (kind === 'lens') { if (id === 'parallel') setParallel(!parallel); else applyLens(id === 'default' ? null : id); }
  else if (kind === 'save-view') addView();
  // Saved-view editing for the panel: `value` is the new name.
  else if (kind === 'view-rename') { if (String(value || '').trim() && renameSavedView(prop, id, String(value).trim())) { touch(); renderViews(); } }
  else if (kind === 'view-update') { if ((prop.savedViews || []).some(v => v.id === id)) { updateSavedView(prop, id, viewState(), camera.aspect); activeViewId = id; touch(); renderViews(); toast('View updated.', 'ok'); } }
  else if (kind === 'view-delete') { if ((prop.savedViews || []).some(v => v.id === id)) { deleteSavedView(prop, id); if (activeViewId === id) activeViewId = null; touch(); renderViews(); } }
  // Tools by tap. Choosing the tool that is on switches it off.
  else if (kind === 'tool') {
    if (mode === 'walk') setMode('orbit');
    // DONE ends PHOTO MODE too (choosing 'select' with no tool on).
    if (id === 'select' && match) endMatch();
    if (id === 'markup') toggleMarkup();
    else if (id === tool || id === 'select') { setTool('select'); if (markup && markup.isOn()) markup.setOn(false); }
    else if (id === 'measure') setTool('measure');
    else if (id === 'note') startNoteMode(null);
  }
  else if (kind === 'load-scan') loadScanAnyway(id);
  else if (kind === 'clear-measures') { clearMeasures(); refreshPane(); requestRender(2); }
  else if (kind === 'compare') { if (prop.designComparison && (id === 'before' || id === 'after')) compareDesignView(id); }
  else if (kind === 'tag') toggleTag(id || UNTAGGED);
  // The client page changed what is shown (prop.hidden, tags, scan.visible): show it.
  else if (kind === 'client-show') { if (clientControls) { clientControls.setShow(id); refreshPane(); } }
  else if (kind === 'client-furniture') { if (clientControls) { clientControls.setFurniture(!clientControls.furniture()); refreshPane(); } }
  else if (kind === 'client-rendering') { if (clientControls && clientControls.openRendering) clientControls.openRendering(id); }
  else if (kind === 'refresh-shown') {
    for (const s of prop.scans) if (scanObjs[s.id]) applyScanTransform(s, scanObjs[s.id]);
    applyTagVisibility(); loadShownScans();
  }
  else if (kind === 'level') toggleLevel(id);
  else if (kind === 'quality') {
    if (!QUALITY_NAMES.includes(id) || id === quality()) return;
    if (ownQuality() || clientMode) setDeviceQuality(id); else { prop.env.quality = id; touch(); }
    applyTextureLimits(); rebuildModel(); applyQuality(); applyEnvironment();
  }
  else if (kind === 'section-height') { slideSection(Number(value)); updateSectionReadout(); }
  else if (kind === 'section-kind') setSectionKind(id);
  else if (kind === 'show') {
    if (id === 'section') toggleSection();
    else if (id === 'xray') toggleXray();
    else if (id === 'pins' || id === 'notes') toggleMarkers(id);
    else if (id in ANNOT_KEYS) toggleAnnot(id);
  }
}
// Where the camera stands and looks, and whether the ground shows (BOTTOM puts it away).
// For checks: what is selected and outlined, and whether the model is beside another page.
export function selectionState() {
  if (!scene) return null;
  return { kind: selection ? selection.kind : null, id: selection ? selection.id : null, keys: tagPicks.slice(), things: picked.map(t => t.sel && t.sel.id),
    outlined: passes.outline ? passes.outline.selectedObjects.length : 0, beside: besideMode,
    edge: passes.outline ? { strength: passes.outline.edgeStrength, thickness: passes.outline.edgeThickness, fill: !!passes.outline.overlayMaterial.uniforms.fillColor } : null };
}
export function cameraState() {
  if (!camera || !controls) return null;
  return { position: camera.position.toArray(), target: controls.target.toArray(), mode, ground: !!(groundGroup && groundGroup.visible), lookingUp };
}
// The section cuts as plain data: every plane's cut-away direction and where it sits.
export function sectionState() {
  return {
    on: section.on, snap: sectionSnap, sheets: sectionSheets, active: section.active, done: !!section.done,
    planes: section.planes.map(s => { const { n, d } = planeOf(s); return { id: s.id, kind: s.kind, normal: n, d, pos: [...s.pos] }; }),
  };
}
// Hold-to-move for walking on a touch screen: dir is forward | back | left | right.
const WALK_CODES = { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD' };
export function fieldWalk(dir, down) {
  const code = WALK_CODES[dir];
  if (!code || !scene) return;
  if (down && mode === 'walk') walkKeys[code] = true; else delete walkKeys[code];
  requestRender(2);
}
