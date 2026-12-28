import './panels/editor-layers.js';
import './panels/editor-graph.js';
import './panels/editor-viewport.js';
import './panels/editor-inspector.js';
import './panels/editor-passport.js';
import './panels/editor-stages.js';
import './panels/editor-catalog.js';
import './panels/editor-snapshots.js';
import './panels/editor-settings.js';
import './panels/editor-tours.js';
import './panels/editor-perform.js';
import './panels/editor-issues.js';
import './panels/editor-changes.js';
import './panels/editor-import.js';
import './panels/editor-quality.js';
import './panels/editor-handoffs.js';
import './panels/scene-stage.js';
import './panels/scene-layers.js';
import './panels/scene-inspector.js';
import './panels/scene-assets.js';
import './panels/scene-timeline.js';
import { EDITOR_TEXT } from './editor-text.js';
import { PRODUCTION_TEXT } from './production-text.js';

/**
 * Each tool set of the editor is a panel of the layout: title, icon and the element it shows. The `scene-` panels
 * act on the scene tab in front (scene-session.js), `changes`, `quality` and `handoffs` on the tab in front of either kind, the others on the
 * character tab in front.
 */
export const PANELS = {
  graph: {
    title: EDITOR_TEXT.workspaces.production,
    icon: 'schema',
    component: 'robla-editor-graph',
  },
  layers: {
    title: EDITOR_TEXT.layers,
    icon: 'account_tree',
    component: 'robla-editor-layers',
  },
  viewport: {
    title: EDITOR_TEXT.viewport,
    icon: 'wallpaper',
    component: 'robla-editor-viewport',
  },
  inspector: {
    title: EDITOR_TEXT.inspector,
    icon: 'tune',
    component: 'robla-editor-inspector',
  },
  passport: {
    title: EDITOR_TEXT.passportPanel,
    icon: 'fact_check',
    component: 'robla-editor-passport',
  },
  stages: {
    title: EDITOR_TEXT.stagesPanel,
    icon: 'route',
    component: 'robla-editor-stages',
  },
  catalog: {
    title: EDITOR_TEXT.catalogPanel,
    icon: 'menu_book',
    component: 'robla-editor-catalog',
  },
  snapshots: {
    title: EDITOR_TEXT.history,
    icon: 'history',
    component: 'robla-editor-snapshots',
  },
  tours: {
    title: EDITOR_TEXT.toursPanel,
    icon: 'movie',
    component: 'robla-editor-tours',
  },
  perform: {
    title: EDITOR_TEXT.performPanel,
    icon: 'record_voice_over',
    component: 'robla-editor-perform',
  },
  issues: {
    title: EDITOR_TEXT.issuesPanel,
    icon: 'checklist',
    component: 'robla-editor-issues',
  },
  changes: {
    title: PRODUCTION_TEXT.changesPanel,
    icon: 'manage_history',
    component: 'robla-editor-changes',
  },
  import: {
    title: PRODUCTION_TEXT.importPanel,
    icon: 'upload_file',
    component: 'robla-editor-import',
  },
  quality: {
    title: PRODUCTION_TEXT.qualityPanel,
    icon: 'rule',
    component: 'robla-editor-quality',
  },
  handoffs: {
    title: PRODUCTION_TEXT.handoffsPanel,
    icon: 'assignment_return',
    component: 'robla-editor-handoffs',
  },
  settings: {
    title: EDITOR_TEXT.settingsPanel,
    icon: 'settings',
    component: 'robla-editor-settings',
  },
  'scene-stage': {
    title: EDITOR_TEXT.scene.stagePanel,
    icon: 'landscape',
    component: 'robla-scene-stage',
  },
  'scene-layers': {
    title: EDITOR_TEXT.scene.layersPanel,
    icon: 'stacks',
    component: 'robla-scene-layers',
  },
  'scene-inspector': {
    title: EDITOR_TEXT.scene.inspectorPanel,
    icon: 'tune',
    component: 'robla-scene-inspector',
  },
  'scene-assets': {
    title: EDITOR_TEXT.scene.assetsPanel,
    icon: 'photo_library',
    component: 'robla-scene-assets',
  },
  'scene-timeline': {
    title: EDITOR_TEXT.scene.timelinePanel,
    icon: 'timeline',
    component: 'robla-scene-timeline',
  },
};
