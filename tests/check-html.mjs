import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

async function checkHtmlPage(file) {
  const html = await readFile(file, 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const duplicateIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
  assert.deepEqual(duplicateIds, [], `${file} duplicate element IDs: ${duplicateIds.join(', ')}`);

  const idSet = new Set(ids);
  const internalHrefIds = [...html.matchAll(/\bhref="#([^"]+)"/g)].map(match => match[1]);
  for (const refId of internalHrefIds) {
    assert.ok(idSet.has(refId), `${file} missing internal href target ID: #${refId}`);
  }

  const idRefAttrs = [...html.matchAll(/\b(?:for|aria-controls|aria-labelledby)="([^"]+)"/g)]
    .flatMap(match => match[1].trim().split(/\s+/))
    .filter(Boolean);
  for (const refId of idRefAttrs) {
    assert.ok(idSet.has(refId), `${file} missing referenced element ID: ${refId}`);
  }

  // MV3 CSP checks: no inline <script>, no inline on*= handlers, no external script/stylesheet links
  const inlineScripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/gi)];
  assert.equal(inlineScripts.length, 0, `${file} contains inline <script> violating MV3 CSP`);

  const inlineHandlers = [...html.matchAll(/\s(on[a-z]+)=["']/gi)].map(m => m[1]);
  assert.equal(inlineHandlers.length, 0, `${file} contains inline event handlers: ${inlineHandlers.join(', ')}`);

  const extAssets = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="(https?:\/\/[^"]+)"/gi)].map(m => m[1]);
  assert.equal(extAssets.length, 0, `${file} references external CDN assets: ${extAssets.join(', ')}`);

  const invalidSvgAuto = [...html.matchAll(/<svg[^>]+(?:width|height)="auto"/gi)];
  assert.equal(invalidSvgAuto.length, 0, `${file} contains invalid SVG width/height="auto" attribute`);

  const localReferences = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)]
    .map(match => match[1].split('#')[0].split('?')[0])
    .filter(reference => reference && !/^(?:https?:|data:|#)/.test(reference));
  for (const reference of localReferences) {
    await access(reference);
  }

  return { file, idCount: ids.length, assetCount: localReferences.length };
}

const results = [
  await checkHtmlPage('index.html'),
  await checkHtmlPage('spectralab.html'),
  await checkHtmlPage('manual.html'),
  await checkHtmlPage('experiment-tools.html'),
  await checkHtmlPage('data-workspace.html'),
  await checkHtmlPage('raman.html')
];

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
for (const script of manifest.content_scripts?.flatMap(entry => entry.js || []) || []) await access(script);
for (const file of Object.values(manifest.icons || {})) await access(file);

for (const r of results) {
  console.log(`PASS HTML/CSP (${r.file}): ${r.idCount} unique IDs and ${r.assetCount} local assets resolved`);
}
