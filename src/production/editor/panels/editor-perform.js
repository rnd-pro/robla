import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import { editor } from '../editor-session.js';
import { avatarGestures, avatarMoods, listPhrases, playGesture, playMood, speakPhrase, stopSpeaking } from '../editor-perform.js';
import { EDITOR_TEXT } from '../editor-text.js';
import { GRAPH_TEXT } from '../graph-text.js';
import './editor-rehearsal.js';

const CAPTURES = new Set([
  'rehearsal',
  'comparison',
  'tour',
]);

/**
 * `<robla-editor-perform>`: the live avatar's emotions, its own gestures and phrases. An emotion button shows that
 * mood; a gesture button plays it; a phrase plays its recorded clip and the mouth follows its aligned words, as in a
 * tour, with the emotion chosen. Agents do the same with `robla_ui_avatar_mood`, `robla_ui_avatar_gesture` and
 * `robla_ui_avatar_speak`.
 */
export class RoblaEditorPerform extends Symbiote {
  init$ = {
    'EDITOR/hasRig': false,
    'EDITOR/portrait': null,
    '+hidePlaceholder': () => Boolean(this.$['EDITOR/portrait'] || this.$['EDITOR/hasRig']),
    captures: [],
    hasCaptures: false,
    'EDITOR/liveReady': 0,
    'EDITOR/performMood': 'idle',
    'EDITOR/performSpeaking': '',
    moodRows: [],
    gestureRows: [],
    noGestures: true,
    phraseRows: [],
    voiceText: '',
    noPhrases: true,
    notSpeaking: true,
    silent: false,
    onStop: () => stopSpeaking(),
  };

  /** @type {Array<{ id: string, text: string, durationMs: number, visemes: string[] }>} */
  #phrases = [];

  #renderMoods() {
    let current = this.$['EDITOR/performMood'];
    this.$.moodRows = avatarMoods().map((mood) => ({
      mood,
      pressed: mood === current,
      onPlay: () => playMood(mood).catch((error) => this.#notice(error)),
    }));
  }

  #renderGestures() {
    this.$.gestureRows = avatarGestures().map((gesture) => ({
      gesture,
      onPlay: () => playGesture(gesture).catch((error) => this.#notice(error)),
    }));
    this.$.noGestures = !this.$.gestureRows.length;
  }

  #renderPhrases() {
    let speaking = this.$['EDITOR/performSpeaking'];
    this.$.notSpeaking = !speaking;
    this.$.phraseRows = this.#phrases.map((phrase) => ({
      text: phrase.text,
      meta: EDITOR_TEXT.phraseMeta(phrase),
      pressed: phrase.id === speaking,
      onSpeak: () => {
        this.$.silent = false;
        speakPhrase(phrase.id).then(({ heard }) => {
          this.$.silent = !heard;
        }).catch((error) => this.#notice(error));
      },
    }));
  }

  async #loadPhrases() {
    let { voice, model, phrases } = await listPhrases();
    this.#phrases = phrases;
    this.$.noPhrases = !phrases.length;
    this.$.voiceText = phrases.length ? EDITOR_TEXT.phraseVoice({
      source: phrases[0].source,
      voice,
      model,
    }) : '';
    this.#renderPhrases();
  }

  /**
   * @param {Error} error
   */
  #notice(error) {
    editor.active?.set({
      notice: error.message,
    });
  }

  renderCallback() {
    this.sub('EDITOR/portrait', report => {
      let captures = [];
      for (let step of report?.steps ?? []) {
        if (!step.revision || !CAPTURES.has(step.slot)) continue;
        for (let file of step.record.files) {
          if (!/\.(png|jpg|webp)$/i.test(file.path)) continue;
          captures.push({
            label: GRAPH_TEXT.steps[step.slot],
            url: editor.active.base + 'character/' + file.path + '?v=' + file.sha256,
          });
        }
      }
      this.$.captures = captures;
      this.$.hasCaptures = captures.length > 0;
    });
    this.sub('EDITOR/liveReady', () => {
      this.#renderMoods();
      this.#renderGestures();
      this.#loadPhrases().catch((error) => this.#notice(error));
    });
    this.sub('EDITOR/performMood', () => this.#renderMoods(), false);
    this.sub('EDITOR/performSpeaking', () => this.#renderPhrases(), false);
  }
}

RoblaEditorPerform.template = html`
  <sn-empty-state ${{
    '@hidden': '+hidePlaceholder',
  }}>${EDITOR_TEXT.noLiveAvatar}</sn-empty-state>
  <section ${{
    '@hidden': '!EDITOR/portrait',
  }}>
    <h3>${GRAPH_TEXT.observations}</h3>
    <p ${{
      '@hidden': 'hasCaptures',
    }}>${GRAPH_TEXT.noCaptures}</p>
    <div class="portrait-captures" itemize="captures">
      <template>
        <a target="_blank" rel="noopener" ${{
          '@href': 'url',
        }}>
          <img alt="" ${{
            '@src': 'url',
          }} />
          {{label}} ↗
        </a>
      </template>
    </div>
  </section>
  <div ${{'@hidden': '!EDITOR/hasRig'}}>
    <robla-editor-rehearsal></robla-editor-rehearsal>
    <h3>${EDITOR_TEXT.emotions}</h3>
    <div class="actions" itemize="moodRows">
      <template>
        <sn-button size="sm" process-inner-html="false" ${{onclick: 'onPlay', '@pressed': 'pressed'}}>{{mood}}</sn-button>
      </template>
    </div>
    <h3 ${{'@hidden': 'noGestures'}}>${EDITOR_TEXT.gestures}</h3>
    <div class="actions" itemize="gestureRows" ${{'@hidden': 'noGestures'}}>
      <template>
        <sn-button size="sm" process-inner-html="false" ${{onclick: 'onPlay'}}>{{gesture}}</sn-button>
      </template>
    </div>
    <h3>${EDITOR_TEXT.phrases}</h3>
    <p>{{voiceText}}</p>
    <p ${{'@hidden': '!noPhrases'}}>${EDITOR_TEXT.noPhrases}</p>
    <p ${{'@hidden': '!silent'}}>${EDITOR_TEXT.speakingSilently}</p>
    <ul itemize="phraseRows">
      <template>
        <li>
          <span>{{text}} <small>{{meta}}</small></span>
          <sn-button size="sm" ${{onclick: 'onSpeak', '@pressed': 'pressed'}}>${EDITOR_TEXT.speak}</sn-button>
        </li>
      </template>
    </ul>
    <div class="actions">
      <sn-button size="sm" ${{onclick: 'onStop', '@disabled': 'notSpeaking'}}>${EDITOR_TEXT.stopSpeaking}</sn-button>
    </div>
  </div>
`;

RoblaEditorPerform.reg('robla-editor-perform');
