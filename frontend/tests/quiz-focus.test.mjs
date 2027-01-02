import test from 'node:test';
import assert from 'node:assert/strict';
import { observeQuizFocus } from '../src/react/services/quizFocusGuard.ts';

function fixture({desktop = true, active = () => true, onViolation = () => {}} = {}) {
  let time = 30_000, nextId = 0;
  const timers = new Map();
  const browser = Object.assign(new EventTarget(), {
    matchMedia: () => ({matches: desktop}),
    setTimeout(fn, delay) { const id = ++nextId; timers.set(id, {fn, at: time + delay}); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  const doc = Object.assign(new EventTarget(), {hidden: false, fullscreenElement: null});
  const warnings = [], fullscreen = [];
  const dispose = observeQuizFocus(browser, doc, reason => { warnings.push(reason); onViolation(reason); }, value => fullscreen.push(value), () => time, active);
  const emit = (type, target = browser) => target.dispatchEvent(new Event(type));
  const visibility = hidden => { doc.hidden = hidden; emit('visibilitychange', doc); };
  const full = value => { doc.fullscreenElement = value ? {} : null; emit('fullscreenchange', doc); };
  const escape = () => {
    const event = new Event('keydown', {cancelable: true});
    Object.defineProperty(event, 'key', {value: 'Escape'});
    browser.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const tick = amount => {
    const end = time + amount;
    for (;;) {
      const next = [...timers].filter(([,t]) => t.at <= end).sort((a,b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [id, timer] = next;
      time = timer.at;
      timers.delete(id);
      timer.fn();
    }
    time = end;
  };
  return {emit, visibility, full, escape, tick, warnings, fullscreen, dispose};
}

test('normal reload preserves previous strikes rather than counting unload blur/fullscreen/visibility', () => {
  let strikes = 1;
  const page = fixture({onViolation: () => strikes++});
  page.full(true);
  page.emit('blur');
  page.tick(50);
  page.emit('beforeunload');
  page.full(false);
  page.emit('pagehide');
  page.visibility(true);
  page.tick(5_000);
  assert.equal(strikes, 1);
  assert.deepEqual(page.warnings, []);
  page.dispose();
  // The resumed attempt uses the existing count; later genuine departures still advance it.
  const resumed = fixture({onViolation: () => strikes++});
  resumed.visibility(true);
  assert.equal(strikes, 2);
  resumed.visibility(false);
  resumed.tick(2_100);
  resumed.visibility(true);
  assert.equal(strikes, 3);
  resumed.dispose();
});

test('a tab departure records immediately and overlapping blur/fullscreen events count once', () => {
  const page = fixture();
  page.full(true);
  page.emit('blur');
  page.full(false);
  page.visibility(true);
  assert.equal(page.warnings.length, 1);
  assert.match(page.warnings[0], /berpindah tab/);
  page.tick(300);
  assert.equal(page.warnings.length, 1);
  page.visibility(false);
  page.tick(2_100);
  page.visibility(true);
  assert.equal(page.warnings.length, 2);
  // Subsequent navigation does not undo a real departure already recorded.
  page.emit('beforeunload');
  page.emit('pagehide');
  page.tick(3_000);
  assert.equal(page.warnings.length, 2);
  page.dispose();
});

test('desktop app/window blur is recorded even for a short focus loss; mobile tab loss still works', () => {
  const desktop = fixture();
  desktop.emit('blur');
  assert.equal(desktop.warnings.length, 0);
  desktop.tick(250);
  assert.equal(desktop.warnings.length, 1);
  assert.match(desktop.warnings[0], /kehilangan fokus/);
  desktop.emit('focus');
  desktop.tick(2_100);
  desktop.emit('blur');
  desktop.tick(50);
  desktop.emit('focus');
  assert.equal(desktop.warnings.length, 2);
  desktop.dispose();

  const mobile = fixture({desktop:false});
  mobile.emit('blur');
  mobile.tick(300);
  assert.equal(mobile.warnings.length, 0);
  mobile.visibility(true);
  assert.equal(mobile.warnings.length, 1);
  mobile.dispose();
});

test('canceling a leave dialog or restoring from bfcache re-enables focus detection', () => {
  const page = fixture();
  page.emit('beforeunload');
  page.emit('blur');
  page.emit('focus'); // canceled browser confirmation
  page.visibility(true);
  assert.equal(page.warnings.length, 1);
  page.visibility(false);
  page.tick(2_100);
  page.emit('beforeunload');
  page.tick(1_100); // fallback if the browser never dispatches a focus event on cancellation
  page.visibility(true);
  assert.equal(page.warnings.length, 2);
  page.emit('pagehide');
  page.tick(3_000);
  page.visibility(false);
  page.visibility(true);
  assert.equal(page.warnings.length, 2);
  page.visibility(false);
  page.emit('pageshow');
  page.visibility(true);
  assert.equal(page.warnings.length, 3);
  page.dispose();
});

test('Escape and actual fullscreen exit still count; duplicate events do not', () => {
  const page = fixture();
  page.full(true);
  assert.equal(page.escape(), true);
  page.full(false);
  page.tick(250);
  assert.equal(page.warnings.length, 1);
  page.tick(2_100);
  page.full(true);
  page.full(false);
  page.tick(250);
  assert.equal(page.warnings.length, 2);
  assert.deepEqual(page.fullscreen, [true,false,true,false]);
  page.dispose();
});

test('cleanup and an inactive or replaced attempt cannot record pending violations or trap Escape', () => {
  let active = true;
  const page = fixture({active: () => active});
  page.emit('blur');
  active = false;
  page.tick(300);
  assert.equal(page.escape(), false);
  page.visibility(true);
  assert.equal(page.warnings.length, 0);
  active = true;
  page.visibility(false);
  page.emit('blur');
  page.dispose();
  page.tick(3_000);
  page.visibility(true);
  assert.equal(page.escape(), false);
  assert.equal(page.warnings.length, 0);
});

test('three separated departures reach limit once and missing matchMedia never throws', () => {
  const browser = Object.assign(new EventTarget(), {
    setTimeout(fn, delay) { return setTimeout(fn, delay); },
    clearTimeout(id) { clearTimeout(id); },
  });
  const doc = Object.assign(new EventTarget(), {hidden: false, fullscreenElement: null});
  const warnings = [];
  let time = 10_000;
  const dispose = observeQuizFocus(browser, doc, r => warnings.push(r), () => {}, () => time);
  browser.dispatchEvent(new Event('blur'));
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  doc.hidden = false;
  time += 2_100;
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  doc.hidden = false;
  time += 2_100;
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(warnings.length, 3);
  dispose();
});
