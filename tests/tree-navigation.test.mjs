import assert from 'node:assert/strict';
import test from 'node:test';
import { bindTreeNavigation, limitPan } from '../src/lib/tree-navigation.ts';

function controls(overrides = {}) {
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: 800, clientHeight: 600, style: {}, setAttribute() {}, setPointerCapture() {},
  });
  const pans = [], zooms = [], taps = [], doubleTaps = [];
  const listener = new AbortController();
  const navigation = bindTreeNavigation(canvas, {
    point: ({ clientX: x, clientY: y }) => ({ x, y }),
    pan: (...args) => pans.push(args),
    zoom: (...args) => zooms.push(args),
    tap: (p, touch) => taps.push(overrides.withTouch ? { ...p, touch } : p),
    doubleTap: overrides.doubleTap ?? (p => { doubleTaps.push(p); return true; }),
    hover() {},
    stop: overrides.stop ?? (() => false),
  }, listener.signal);
  function send(type, props = {}, time = 0) {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      clientX: 100, clientY: 120, pointerType: 'touch', pointerId: 1, button: 0,
      deltaMode: 0, deltaX: 0, deltaY: 0, ...props,
    });
    Object.defineProperty(event, 'timeStamp', { value: time });
    canvas.dispatchEvent(event);
    return event.defaultPrevented;
  }
  return { send, pans, zooms, taps, doubleTaps, navigation, listener, canvas };
}

test('vertical wheel zooms around the cursor and prevents page scrolling', () => {
  const { send, pans, zooms } = controls();
  assert.ok(send('wheel', { deltaY: -100 }));
  assert.ok(send('wheel', { deltaY: 3, deltaMode: 1, clientX: 240, clientY: 80 }));
  assert.equal(pans.length, 0);
  assert.ok(zooms[0][0] > 1 && zooms[1][0] < 1);
  assert.deepEqual(zooms.map(z => z.slice(1)), [[100, 120], [240, 80]]);
});

test('two-axis scroll and Shift+wheel pan without zoom, including line and page units', () => {
  const { send, pans, zooms } = controls();
  assert.ok(send('wheel', { deltaX: 11, deltaY: -3 }));
  send('wheel', { deltaY: 2, deltaMode: 1, shiftKey: true });
  send('wheel', { deltaX: -1, deltaY: 1, deltaMode: 2 });
  send('wheel', { deltaX: 30, deltaY: 1, shiftKey: true });
  assert.deepEqual(pans, [[-11, 3], [-32, 0], [800, -600], [-30, 0]]);
  assert.equal(zooms.length, 0);
});

test('pinching the trackpad and Ctrl/Meta+wheel zoom about the cursor', () => {
  const { send, pans, zooms } = controls();
  send('wheel', { ctrlKey: true, deltaY: -25 });
  send('wheel', { metaKey: true, deltaY: 25 });
  assert.equal(pans.length, 0);
  assert.ok(zooms[0][0] > 1.18 && zooms[1][0] < 0.85);
  assert.deepEqual(zooms.map(z => z.slice(1)), [[100, 120], [100, 120]]);

  // Safari trackpad pinch gestures zoom incrementally around the pointer.
  assert.ok(send('gesturestart', { scale: 1 }));
  assert.ok(send('gesturechange', { scale: 1.5, clientX: 220, clientY: 180 }));
  assert.ok(send('gesturechange', { scale: 1.2, clientX: 220, clientY: 180 }));
  assert.ok(send('gestureend', { scale: 1.2 }));
  assert.equal(zooms.length, 4);
  assert.ok(Math.abs(zooms[2][0] - 1.5) < 1e-9);
  assert.ok(Math.abs(zooms[3][0] - 0.8) < 1e-9);
  assert.deepEqual(zooms[2].slice(1), [220, 180]);
});

test('jitter is a tap, while crossing the drag threshold uses the full displacement', () => {
  const { send, taps, pans } = controls();
  send('pointerdown');
  for (const clientX of [104, 98, 103, 95, 102]) send('pointermove', { clientX });
  send('pointerup');
  assert.deepEqual(taps, [{ x: 100, y: 120 }]);
  assert.deepEqual(pans, []);
  send('pointerdown');
  send('pointermove', { clientX: 106 }, 10);
  send('pointermove', { clientX: 112 }, 25);
  send('pointerup', { clientX: 112 }, 200);
  assert.deepEqual(pans, [[12, 0]]);
  assert.equal(taps.length, 1);
});

test('touch swipes coast briefly, while mouse and cancelled drags stop at release', () => {
  for (const pointerType of ['touch', 'mouse']) {
    const { send, pans, taps } = controls();
    send('pointerdown', { pointerType });
    send('pointermove', { pointerType, clientX: 300 }, 20);
    send('pointerup', { pointerType, clientX: 300 }, 28);
    assert.deepEqual(pans[0], [200, 0]);
    assert.equal(pans.length, pointerType === 'touch' ? 2 : 1);
    if (pointerType === 'touch') {
      const [dx, dy, duration] = pans[1];
      assert.ok(dx > 0 && dx <= 330 && dy === 0 && duration > 0);
    }
    assert.equal(taps.length, 0);
  }
  for (const type of ['pointercancel', 'lostpointercapture']) {
    const { send, navigation, pans, taps } = controls();
    send('pointerdown');
    send('pointermove', { clientX: 130 }, 25);
    send(type, {}, 30);
    assert.equal(navigation.active(), false);
    assert.deepEqual(pans, [[30, 0]]);
    send('pointerdown', { pointerId: 2 });
    send('pointerup', { pointerId: 2 });
    assert.equal(taps.length, 1);
  }
});

test('pinch tracks the midpoint and releasing a finger allows continued panning without a tap', () => {
  const { send, pans, zooms, taps } = controls();
  send('pointerdown');
  send('pointerdown', { pointerId: 2, clientX: 200 });
  send('pointermove', { pointerId: 2, clientX: 250 });
  send('pointerup', { pointerId: 2, clientX: 250 });
  send('pointermove', { clientX: 106 }, 12);
  send('pointerup', { clientX: 106 }, 100);
  assert.deepEqual(zooms, [[1.5, 150, 120]]);
  assert.deepEqual(pans, [[25, 0], [6, 0]]);
  assert.deepEqual(taps, []);
});

test('arrow shortcuts respect history and listener teardown', () => {
  const { send, pans, listener } = controls();
  assert.ok(send('keydown', { key: 'ArrowRight' }));
  assert.ok(send('keydown', { key: 'ArrowUp', shiftKey: true }));
  assert.ok(!send('keydown', { key: 'ArrowLeft', altKey: true }));
  listener.abort();
  assert.ok(!send('keydown', { key: 'ArrowDown' }));
  assert.deepEqual(pans, [[-64, 0], [0, 450]]);
});

test('panning leaves a visible part of the tree and preserves the scale', () => {
  const box = { left: -100, right: 200, top: -50, bottom: 50 };
  const camera = { x: 150, y: 130, scale: 0.5 };
  assert.deepEqual(limitPan(camera, box, 800, 600), camera);
  for (const sign of [-1, 1]) {
    const { x, y, scale } = limitPan({ ...camera, x: sign * 10000, y: sign * 10000 }, box, 800, 600);
    assert.equal(scale, camera.scale);
    assert.ok(x + box.left * scale < 800 && x + box.right * scale > 0);
    assert.ok(y + box.top * scale < 600 && y + box.bottom * scale > 0);
  }
});

test('tapping to stop an active inertia swipe neither taps a card nor restarts inertia', () => {
  const { send, pans, taps } = controls({ stop: () => true });
  send('pointerdown', { clientX: 100, clientY: 120 }, 100);
  // Slight finger jitter under the 10px touch threshold while stopping momentum.
  send('pointermove', { clientX: 106, clientY: 121 }, 112);
  send('pointerup', { clientX: 107, clientY: 121 }, 118);
  assert.deepEqual(taps, []);
  assert.deepEqual(pans, []);
});

test('double-tap zooms on empty canvas, falls back to tap on cards, and double-tap+drag zooms with one finger', () => {
  const empty = controls();
  empty.send('pointerdown', { clientX: 150, clientY: 160 }, 10);
  empty.send('pointerup', { clientX: 150, clientY: 160 }, 40);
  empty.send('pointerdown', { clientX: 154, clientY: 162 }, 180);
  empty.send('pointerup', { clientX: 154, clientY: 162 }, 210);
  assert.equal(empty.taps.length, 1);
  assert.deepEqual(empty.doubleTaps, [{ x: 154, y: 162 }]);

  const card = controls({ doubleTap: () => false, withTouch: true });
  card.send('pointerdown', { clientX: 150, clientY: 160 }, 10);
  card.send('pointerup', { clientX: 150, clientY: 160 }, 40);
  card.send('pointerdown', { clientX: 152, clientY: 160 }, 180);
  card.send('pointerup', { clientX: 152, clientY: 160 }, 210);
  assert.equal(card.taps.length, 2);
  assert.equal(card.taps[1].touch, true);

  const oneFinger = controls();
  oneFinger.send('pointerdown', { clientX: 200, clientY: 200 }, 10);
  oneFinger.send('pointerup', { clientX: 200, clientY: 200 }, 40);
  oneFinger.send('pointerdown', { clientX: 202, clientY: 202 }, 170);
  oneFinger.send('pointermove', { clientX: 202, clientY: 230 }, 200);
  oneFinger.send('pointermove', { clientX: 202, clientY: 180 }, 240);
  oneFinger.send('pointerup', { clientX: 202, clientY: 180 }, 260);
  assert.equal(oneFinger.pans.length, 0);
  assert.equal(oneFinger.doubleTaps.length, 0);
  assert.equal(oneFinger.taps.length, 1);
  assert.ok(oneFinger.zooms[0][0] > 1 && oneFinger.zooms[1][0] < 1);
  assert.deepEqual(oneFinger.zooms[0].slice(1), [202, 202]);
});
