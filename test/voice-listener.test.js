import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVoiceListener } from '../src/voice/listener.js';

test('only repeated delivery of the same speech result is suppressed', (t) => {
  let original = globalThis.SpeechRecognition;
  t.after(() => { globalThis.SpeechRecognition = original; });
  let recognition;
  globalThis.SpeechRecognition = class {
    start() { recognition = this; }
    abort() {}
  };
  let sources = [];
  let listener = createVoiceListener({ onFinal: (_, meta) => sources.push(meta.source) });
  listener.start();
  let segment = (isFinal) => Object.assign([{ transcript: 'Hi!' }], { isFinal });
  let result = (index, final = true) => recognition.onresult({
    resultIndex: index, results: Array.from({ length: index + 1 }, () => segment(final)),
  });
  result(0);
  result(0);
  listener.submitText('Hi!');
  listener.submitText('Hi!');
  result(1);
  result(1, false);
  result(1);
  assert.deepEqual(sources, ['speech', 'text', 'text', 'speech', 'speech']);
  listener.stop();
});
