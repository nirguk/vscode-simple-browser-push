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

const { buildTimedReportHtml, TIMED_REPORTS } = require('../src/demo');

test('timed reports carry 15/12/6 live countdowns and distinct themes', () => {
  assert.deepEqual(TIMED_REPORTS.map((r) => r.seconds), [15, 12, 6]);
  const htmls = TIMED_REPORTS.map(buildTimedReportHtml);
  assert.equal(new Set(htmls).size, 3, 'differently themed');
  TIMED_REPORTS.forEach((r, i) => {
    assert.ok(htmls[i].includes('endsAt'), `report ${r.n} counts to an absolute deadline`);
    assert.ok(htmls[i].includes('visibilitychange'), 'refreshes on reveal');
    assert.ok(htmls[i].includes('setInterval'), 'live JS countdown');
    assert.ok(htmls[i].includes(r.accent), 'themed accent present');
  });
});
