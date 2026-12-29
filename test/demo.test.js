'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildTutorialHtml, buildExampleReportHtml, REPORT_PATH } = require('../src/demo');

test('tutorial explains the signal, settings, safety, and has live buttons', () => {
  const html = buildTutorialHtml('nonce123');
  for (const needle of ['preview-push.json', 'openMode', 'bringToFront', 'forbiddenPorts', 'write-signal', 'demo-report', 'demo-new', 'open-settings', 'nonce123']) {
    assert.ok(html.includes(needle), `tutorial missing: ${needle}`);
  }
});

test('example report is a presentational page at the demo path', () => {
  assert.equal(REPORT_PATH, 'demo/report.html');
  const html = buildExampleReportHtml();
  assert.match(html, /Example report/);
  assert.match(html, /<svg/);
  assert.match(html, /<table/);
});
