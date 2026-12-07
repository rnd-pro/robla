import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { rm, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { openChrome } from '../src/rhythm-live.js';

const [page, output, guide = 'dino'] = process.argv.slice(2);
if (!page || !output || !['host', 'dino'].includes(guide)) {
  throw new Error('Usage: node scripts/export-dialog-tour.mjs <tour URL> <output.mp4> [host|dino]');
}

const fps = 30;
const introFrames = 2 * fps;
const address = new URL(page);
address.searchParams.delete('guide');
address.searchParams.set('export-frames', '');
const browser = await openChrome({ width: 1920, height: 1080 });
const measureClipGainDb = (url) => {
  const res = spawnSync(ffmpeg, ['-nostdin', '-hide_banner', '-i', url, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { encoding: 'utf8' });
  const match = res.stderr?.match(/\{[\s\S]*\}/);
  if (!match) return 0;
  try {
    const { input_i, input_tp } = JSON.parse(match[0]);
    const i = Number(input_i);
    const tp = Number(input_tp);
    if (!Number.isFinite(i) || !Number.isFinite(tp)) return 0;
    return Math.max(-8, Math.min(8, Math.min(-17.5 - i, -1.2 - tp)));
  } catch {
    return 0;
  }
};

let encoder;
const narrated = `${output}.narration.mp4`;
const sounds = `${output}.sounds.wav`;
const ffmpeg = process.env.FFMPEG || 'ffmpeg';

try {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.result.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const until = async (expression) => {
    for (let attempt = 0; attempt < 200; attempt++) {
      if (await evaluate(expression)) return;
      await evaluate('window.frameExport?.advance(0)');
      await wait(100);
    }
    throw new Error(`Tour did not become ready: ${expression}`);
  };

  await send('Emulation.setDeviceMetricsOverride', {
    width: 1920, height: 1080, deviceScaleFactor: 2, mobile: false,
  });
  await send('Page.navigate', { url: address.href });
  await until('Boolean(window.frameExport && document.querySelector("#chooser-logo svg"))');

  const screenshot = async () => {
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 90, fromSurface: true });
    return Buffer.from(data, 'base64');
  };
  const intro = [];
  for (let frame = 0; frame < introFrames; frame++) {
    if (frame) await evaluate(`window.frameExport.advance(${1000 / fps})`);
    intro.push(await screenshot());
  }
  await evaluate(`document.querySelector('[data-lead="${guide}"]').click()`);
  await until('Boolean(window.tour?.exportAudio)');
  await evaluate('window.frameExport.advance(0); window.frameExport.advance(0)');
  await until('document.body.hasAttribute("data-ready")');

  const { audio, duration } = await evaluate('({ audio: tour.exportAudio, duration: tour.player.state().duration })');
  const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', 'pipe:0'];
  for (const clip of audio) args.push('-i', clip.url);
  const tracks = audio.map(({ url, startMs, durationMs }, i) => {
    const gainDb = measureClipGainDb(url);
    return `[${i + 1}:a]atrim=duration=${durationMs / 1000},asetpts=PTS-STARTPTS,volume=${gainDb.toFixed(2)}dB,adelay=${Math.round(startMs + 2000)}:all=1[a${i}]`;
  });
  const mix = audio.map((_, i) => `[a${i}]`).join('');
  args.push('-filter_complex', [...tracks, `${mix}amix=inputs=${audio.length}:normalize=0,aformat=channel_layouts=stereo,apad[mix]`].join(';'),
    '-map', '0:v', '-map', '[mix]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart', '-shortest', narrated);
  encoder = spawn(ffmpeg, args, { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = once(encoder, 'close');
  closed.catch(() => {});
  const write = (frame) => new Promise((resolve, reject) => {
    encoder.stdin.write(frame, (error) => error ? reject(error) : resolve());
  });
  encoder.stdin.on('error', () => {});
  for (const frame of intro) await write(frame);
  await evaluate('tour.player.play()');
  const frames = Math.ceil(duration * fps / 1000);
  for (let frame = 0; frame <= frames; frame++) {
    if (frame) await evaluate(`window.frameExport.advance(${500 / fps}); window.frameExport.advance(${500 / fps})`);
    await write(await screenshot());
    if (frame && frame % 300 === 0) console.log(`${frame}/${frames} frames`);
  }
  encoder.stdin.end();
  const [code] = await closed;
  if (code !== 0) throw new Error(`FFmpeg exited with status ${code}`);

  // The gesture and robot sounds are synthesized in the page: render them offline
  // on the export timeline, then mix them under the narration.
  const wav = await evaluate('tour.exportSounds()');
  await writeFile(sounds, Buffer.from(wav, 'base64'));
  const mixer = spawn(ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', narrated, '-i', sounds,
    '-filter_complex', `[1:a]adelay=2000:all=1,volume=3dB[fx];[0:a][fx]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95:attack=2:release=25[mix]`,
    '-map', '0:v', '-map', '[mix]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart', output], { stdio: 'inherit' });
  const [mixCode] = await once(mixer, 'close');
  if (mixCode !== 0) throw new Error(`FFmpeg mix exited with status ${mixCode}`);
  // The narration-only video and the sound WAV stay next to the result so the mix can be redone without a new render.
} finally {
  if (encoder?.exitCode === null) encoder.kill();
  await browser.close();
}
