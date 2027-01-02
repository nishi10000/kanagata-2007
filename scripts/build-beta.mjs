// Run from the repository root. Emit only the files needed to play the beta.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [out, revision] = process.argv.slice(2);
assert.ok(out && /^[0-9a-f]{7,40}$/.test(revision), 'Usage: node scripts/build-beta.mjs OUTPUT COMMIT');
const target = join(out, 'kanagata-story');
mkdirSync(target, { recursive: true });
const production = 'kanagata_story_v5';
const beta = 'kanagata_story_beta_v5';
const files = ['index.html', 'styles.css', 'data.js', 'sprites.js', 'sim.js', 'render.js', 'ui.js'];
for (const file of files) {
  let src = readFileSync(join('kanagata-story', file), 'utf8');
  if (file === 'sim.js') {
    assert.ok(src.includes("const SAVE_KEY = '" + production + "';"), 'Review the save key before publishing');
    src = src.replace(production, beta);
  }
  if (file === 'index.html') {
    src = src.replace('<head>', '<head>\n<meta name="robots" content="noindex,nofollow">')
      .replace('<title>', '<title>【開発版 β】')
      .replace('property="og:title" content="', 'property="og:title" content="【開発版 β】')
      .replace(/<div class="title-ver">.*?<\/div>/,
        '<div class="title-ver" style="color:#863900">開発版 β　' + revision.slice(0,7) + '<br>セーブは正式版と別です</div>')
      .replace('<div class="hud-date">', '<div class="hud-date"><b title="開発版" style="background:#873600;color:white;padding:1px 3px">β</b>')
      .replace(/\?v=[\w.-]+/g, '?v=' + revision);
    assert.ok(src.includes('セーブは正式版と別です') && src.includes('title="開発版"'));
    for (const asset of files.slice(1)) assert.ok(src.includes(asset + '?v=' + revision), asset);
  }
  assert.ok(!src.includes(production), 'Unexpected production key in ' + file);
  writeFileSync(join(target, file), src);
}
writeFileSync(join(out, '.nojekyll'), '');
writeFileSync(join(out, 'index.html'), '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0; url=./kanagata-story/"><title>金型発展国++ 開発版 β</title><a href="./kanagata-story/">開発版を開く</a></html>\n');
