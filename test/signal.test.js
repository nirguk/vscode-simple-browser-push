'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseSignal } = require('../src/signal');

test('parses a well-formed signal', () => {
  const s = parseSignal('{"url":"http://localhost:8317/2026-12-29.html","title":"2026-12-29","ts":42}');
  assert.equal(s.url, 'http://localhost:8317/2026-12-29.html');
  assert.equal(s.title, '2026-12-29');
  assert.equal(s.key, '42|http://localhost:8317/2026-12-29.html');
});

test('rejects half-written and malformed JSON', () => {
  assert.equal(parseSignal('{"url":"http://x'), null);
  assert.equal(parseSignal('not json'), null);
  assert.equal(parseSignal(''), null);
});

test('rejects missing or non-http(s) URLs', () => {
  assert.equal(parseSignal('{"title":"x"}'), null);
  assert.equal(parseSignal('{"url":42}'), null);
  assert.equal(parseSignal('{"url":"file:///etc/passwd"}'), null);
  assert.equal(parseSignal('{"url":"javascript:alert(1)"}'), null);
});

test('falls back to the URL path as title', () => {
  const s = parseSignal('{"url":"https://example.com/a/b.html"}');
  assert.equal(s.title, '/a/b.html');
});

test('parses a path signal (preferred form)', () => {
  const s = parseSignal('{"path":"sweep/digest/2026-12-29.html","ts":9}');
  assert.equal(s.path, 'sweep/digest/2026-12-29.html');
  assert.equal(s.key, '9|path:sweep/digest/2026-12-29.html');
});

test('rejects absolute and traversing paths', () => {
  assert.equal(parseSignal('{"path":"/etc/passwd"}'), null);
  assert.equal(parseSignal('{"path":"../secret.html"}'), null);
  assert.equal(parseSignal('{"path":"a/../../b.html"}'), null);
});

test('openMode override is accepted when valid, ignored otherwise', () => {
  assert.equal(parseSignal('{"path":"a.html","openMode":"new"}').openMode, 'new');
  assert.equal(parseSignal('{"path":"a.html","openMode":"sideways"}').openMode, undefined);
  assert.equal(parseSignal('{"path":"a.html"}').openMode, undefined);
});

test('panelKey is accepted when well-formed, ignored otherwise', () => {
  assert.equal(parseSignal('{"path":"a.html","panelKey":"demo2"}').panelKey, 'demo2');
  assert.equal(parseSignal('{"path":"a.html","panelKey":"bad key!"}').panelKey, undefined);
  assert.equal(parseSignal('{"path":"a.html","panelKey":""}').panelKey, undefined);
  const keyed = parseSignal('{"path":"a.html","ts":5,"panelKey":"demo2"}');
  const plain = parseSignal('{"path":"a.html","ts":5}');
  assert.notEqual(keyed.key, plain.key, 'panelKey is part of dedupe identity');
});
