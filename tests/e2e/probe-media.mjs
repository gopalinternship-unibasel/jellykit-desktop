// What the app's engine can record, capture and decode: the tools' hints about WebM, MP4 and
// AVIF are worded from this. Prints the result and keeps it in .e2e/probe-media.json.
//   node tests/e2e/probe-media.mjs
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, root, sitePage } from './harness.mjs';

const profile = path.join(root, '.e2e', 'profile-probe-media');
rmSync(profile, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });
writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false } }));

const app = await launch({ profile });
try {
  const page = await sitePage(app);
  await page.waitForLoadState('domcontentloaded');
  const report = await page.evaluate(async () => {
    const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'audio/webm;codecs=opus', 'audio/mp4'];
    const decodes = async (type) => (typeof ImageDecoder === 'undefined' ? null : await ImageDecoder.isTypeSupported(type).catch(() => false));
    return {
      userAgent: navigator.userAgent,
      recorder: Object.fromEntries(types.map((t) => [t, typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)])),
      imageDecoder: { 'image/avif': await decodes('image/avif'), 'image/webp': await decodes('image/webp'), 'image/jpeg': await decodes('image/jpeg') },
      // Whether a canvas is written as WebP (a canvas that cannot is written as PNG instead).
      canvasWebp: document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'),
      displayMedia: typeof navigator.mediaDevices?.getDisplayMedia === 'function',
      userMedia: typeof navigator.mediaDevices?.getUserMedia === 'function',
      serviceWorker: 'serviceWorker' in navigator,
      print: typeof window.print === 'function',
    };
  });
  const text = JSON.stringify(report, null, 1);
  console.log(text);
  writeFileSync(path.join(root, '.e2e', 'probe-media.json'), text + '\n');
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}
