import { readFileSync } from 'node:fs';
import { extname } from 'node:path';

import { ALIGNED_SEQUENCE_VERSION } from './align.js';
import { canonicalizeJson, sha256Hex } from './hash.js';

export const WEB_AUDIO_RELEASE_SCHEMA = 'cv-show-web-audio-release-v1';
export const WEB_AUDIO_SELECTOR_SCHEMA = 'cv-show-web-audio-selector-v1';

export const SUPPORTED_AUDIO_PROFILES = Object.freeze({
  '.opus': Object.freeze({
    id: 'ogg-opus-mono-48khz-48kbps-voip-v1',
    extension: '.opus',
    mimeType: 'audio/ogg',
    codecType: 'audio/ogg; codecs=opus',
    container: 'ogg',
    codec: 'opus',
    channels: 1,
    sampleRate: 48_000,
    targetBitrate: 48_000,
  }),
  '.mp3': Object.freeze({
    id: 'mpeg-mp3-v1',
    extension: '.mp3',
    mimeType: 'audio/mpeg',
    codecType: 'audio/mpeg',
    container: 'mpeg',
    codec: 'mp3',
    channels: 1,
    sampleRate: 44_100,
    targetBitrate: 128_000,
  }),
});

export const SUPPORTED_AUDIO_EXTENSIONS = Object.freeze(Object.keys(SUPPORTED_AUDIO_PROFILES));

const DELIVERY_FILE_RE = /^clips\/[a-z0-9][a-z0-9._-]*-([a-f0-9]{12,64})\.(opus|mp3)$/u;
const SEQUENCE_FILE_RE = /^aligned\/[a-z0-9][a-z0-9._-]*\.json$/u;

/**
 * @param {string} extension
 * @param {Record<string, any>} [overrides]
 */
export function resolveAudioProfile(extension, overrides = {}) {
  let ext = String(extension || '').toLowerCase();
  let base = SUPPORTED_AUDIO_PROFILES[ext];
  if (!base) {
    throw new TypeError(
      `Unsupported audio extension "${ext}". Supported: ${SUPPORTED_AUDIO_EXTENSIONS.join(', ')}`,
    );
  }
  return Object.freeze({ ...base, ...overrides });
}

/**
 * @param {{
 *   voiceId: string,
 *   locale: string,
 *   narrationLocale?: string,
 *   storyVersion?: string,
 *   contractRevision?: string,
 *   profile?: Record<string, any>,
 *   clips: Array<{
 *     id: string,
 *     kind?: 'short' | 'detail',
 *     speech: string,
 *     audioPath: string,
 *     deliveryFile: string,
 *     alignedPath: string,
 *     alignedSequenceFile: string,
 *   }>,
 * }} options
 * @returns {{ manifest: Record<string, any>, manifestJson: string, selector: Record<string, any> }}
 */
const DEFAULT_NARRATION_LOCALES = Object.freeze({
  en: 'en-US',
  ru: 'ru-RU',
  es: 'es-ES',
});

export function buildAudioManifest({
  voiceId,
  locale,
  narrationLocale = DEFAULT_NARRATION_LOCALES[locale] || locale,
  storyVersion = 'robla-showmd-v1',
  contractRevision,
  profile,
  clips,
}) {
  if (!Array.isArray(clips) || clips.length === 0) {
    throw new TypeError('buildAudioManifest requires at least one clip.');
  }
  let firstExt = extname(clips[0].deliveryFile).toLowerCase();
  let resolvedProfile = profile || resolveAudioProfile(firstExt, {
    toolchainIdentity: 'robla-openrouter-audio-v1',
  });

  let shortOrder = 0;
  let detailOrder = 0;
  let builtClips = clips.map((item, idx) => {
    let kind = item.kind === 'detail' ? 'detail' : 'short';
    let order = kind === 'detail' ? (detailOrder += 1) : (shortOrder += 1);
    let audioBytes = readFileSync(item.audioPath);
    let deliverySha256 = sha256Hex(audioBytes);
    let alignedBytes = readFileSync(item.alignedPath);
    let alignedSha256 = sha256Hex(alignedBytes);
    let aligned = JSON.parse(alignedBytes.toString('utf8'));
    let speech = String(item.speech || '').replace(/\s+/gu, ' ').trim();
    let speechSha256 = sha256Hex(speech);
    let masterWavSha256 = String(aligned.media?.hash || '').replace(/^sha256:/u, '') || deliverySha256;
    return {
      alignedSequenceFile: item.alignedSequenceFile,
      alignedSequenceHash: aligned.hash,
      alignedSequenceSha256: alignedSha256,
      deliveryBytes: audioBytes.byteLength,
      deliveryFile: item.deliveryFile,
      deliverySha256,
      id: item.id,
      index: idx + 1,
      kind,
      masterDurationMs: Number(aligned.media?.durationMs || 0),
      masterWavSha256,
      order,
      speech,
      speechSha256,
      timelineHash: aligned.timelineHash,
    };
  });

  let resolvedContractRevision = contractRevision || sha256Hex(canonicalizeJson({
    locale,
    narrationLocale,
    clips: builtClips.map(({ id, kind, order, speechSha256 }) => ({ id, kind, order, speechSha256 })),
  }));
  let masterDigest = sha256Hex(canonicalizeJson({
    voiceId,
    locale,
    clips: builtClips.map(({ id, deliverySha256, alignedSequenceSha256, speechSha256 }) => ({
      id,
      deliverySha256,
      alignedSequenceSha256,
      speechSha256,
    })),
  }));
  let masterReleaseId = `cv-show-audio-release-v1:${masterDigest}`;

  let projection = {
    alignedSequenceVersion: ALIGNED_SEQUENCE_VERSION,
    clips: builtClips,
    locale,
    profile: resolvedProfile,
    schemaVersion: WEB_AUDIO_RELEASE_SCHEMA,
    source: {
      masterReleaseId,
      generator: 'robla',
    },
    story: {
      contractRevision: resolvedContractRevision,
      detailCount: detailOrder,
      narrationLocale,
      shortCount: shortOrder,
      version: storyVersion,
    },
    voiceId,
  };
  let revision = sha256Hex(canonicalizeJson(projection));
  let releaseId = `${WEB_AUDIO_RELEASE_SCHEMA}:${revision}`;
  let manifest = {
    ...projection,
    releaseId,
    revision,
  };
  let manifestJson = `${canonicalizeJson(manifest)}\n`;
  let manifestBytes = Buffer.byteLength(manifestJson, 'utf8');
  let manifestSha256 = sha256Hex(manifestJson);

  let selector = {
    schemaVersion: WEB_AUDIO_SELECTOR_SCHEMA,
    releaseId,
    sourceMasterReleaseId: masterReleaseId,
    voiceId,
    locale,
    revision,
    manifest: {
      path: `${voiceId}/${revision}/manifest.json`,
      sha256: manifestSha256,
      bytes: manifestBytes,
    },
  };
  return { manifest, manifestJson, selector };
}

/**
 * @param {Record<string, any>} manifest
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateAudioManifest(manifest) {
  let errors = [];
  if (!manifest || typeof manifest !== 'object') {
    return { ok: false, errors: ['manifest must be an object'] };
  }
  if (manifest.schemaVersion !== WEB_AUDIO_RELEASE_SCHEMA) {
    errors.push(`unexpected schemaVersion "${manifest.schemaVersion}"`);
  }
  if (manifest.alignedSequenceVersion !== ALIGNED_SEQUENCE_VERSION) {
    errors.push(`unexpected alignedSequenceVersion "${manifest.alignedSequenceVersion}"`);
  }
  if (manifest.revision && manifest.releaseId) {
    let { releaseId: _releaseId, revision: _revision, ...projection } = manifest;
    let expectedRevision = sha256Hex(canonicalizeJson(projection));
    if (manifest.revision !== expectedRevision || manifest.releaseId !== `${WEB_AUDIO_RELEASE_SCHEMA}:${expectedRevision}`) {
      errors.push('manifest revision/releaseId does not match canonical projection SHA-256');
    }
  }
  if (!Array.isArray(manifest.clips) || !manifest.clips.length) {
    errors.push('manifest.clips must be a non-empty array');
    return { ok: false, errors };
  }
  for (let clip of manifest.clips) {
    if (!DELIVERY_FILE_RE.test(String(clip.deliveryFile || ''))) {
      errors.push(`clip "${clip.id}" has invalid deliveryFile "${clip.deliveryFile}"`);
    }
    if (!SEQUENCE_FILE_RE.test(String(clip.alignedSequenceFile || ''))) {
      errors.push(`clip "${clip.id}" has invalid alignedSequenceFile "${clip.alignedSequenceFile}"`);
    }
    if (!Number.isSafeInteger(clip.masterDurationMs) || clip.masterDurationMs <= 0) {
      errors.push(`clip "${clip.id}" has invalid masterDurationMs`);
    }
  }
  return { ok: errors.length === 0, errors };
}
