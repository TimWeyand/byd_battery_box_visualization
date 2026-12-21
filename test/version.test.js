// The version is kept only in package.json; the build sets it in the bundle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));

test('no copy of the version in the sources', () => {
  for (const dir of ['components', 'ha', 'styles', 'build']) {
    for (const file of readdirSync(new URL(`${dir}/`, root))) {
      const text = readFileSync(new URL(`${dir}/${file}`, root), 'utf8');
      assert.ok(!text.includes(version), `${dir}/${file} contains ${version}: use __BYD_VERSION__`);
    }
  }
});

test('the bundle has the version of package.json', () => {
  const bundle = readFileSync(new URL('byd-battery-box-visualization.js', root), 'utf8');
  assert.ok(bundle.startsWith(`/* BYD Battery Box Visualization v${version} `));
  assert.ok(!bundle.includes('__BYD_VERSION__'));
  // set by the build for UI version and CSS URL (the card test checks the UI version)
  assert.ok(bundle.includes(`"${version}"`));
});
