// Builds store-ready packages for Chrome and Firefox from the single source tree.
// Usage: node scripts/build.mjs [chrome|firefox|all]   ->  dist/youtube-companion-<version>-<target>.zip
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = ['background.js', 'bridge.js', 'content.js', 'content.css', 'popup.html', 'popup.css', 'popup.js', 'manager.html'];
const DIRS = ['agent', 'manager', 'llm', 'icons'];
const GECKO_ID = 'youtube-companion@sin2akshay.github.io';

const base = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

function manifestFor(target) {
  const m = structuredClone(base);
  if (target === 'firefox') {
    // Firefox has no MV3 service workers: it runs an event page from "scripts" (ES modules since Firefox 112).
    m.background = { scripts: [m.background.service_worker], type: 'module' };
    // "world": "MAIN" content scripts need Firefox 128; built-in data consent needs 140.
    m.browser_specific_settings = {
      gecko: {
        id: GECKO_ID,
        strict_min_version: '140.0',
        // Nothing is collected by default; page transcripts go to Google only when the user runs an AI feature with their own key.
        data_collection_permissions: { required: ['none'], optional: ['websiteContent'] },
      },
      gecko_android: { strict_min_version: '142.0' },
    };
  }
  return m;
}

function walk(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name).split(path.sep).join('/')]);
}

// Minimal zip writer (deflate, no dependencies) so the build runs anywhere Node does.
function zip(entries) {
  const chunks = []; const central = []; let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name); const comp = zlib.deflateRawSync(data); const crc = zlib.crc32(data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(0x00210000, 10); // fixed date 1980-01-01 for reproducible output
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nameBuf.length, 26);
    chunks.push(h, nameBuf, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(0x00210000, 12); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(nameBuf.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, cd, end]);
}

const arg = process.argv[2] || 'all';
const targets = arg === 'all' ? ['chrome', 'firefox'] : [arg];
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
for (const t of targets) {
  if (!['chrome', 'firefox'].includes(t)) throw new Error(`unknown target ${t}`);
  const files = [...FILES, ...DIRS.flatMap(walk)].sort();
  const entries = [{ name: 'manifest.json', data: Buffer.from(JSON.stringify(manifestFor(t), null, 2) + '\n') },
    ...files.map((f) => ({ name: f, data: fs.readFileSync(path.join(root, f)) }))];
  const out = path.join(root, 'dist', `youtube-companion-${base.version}-${t}.zip`);
  fs.writeFileSync(out, zip(entries));
  console.log(`${t}: ${out} (${entries.length} files)`);
}
