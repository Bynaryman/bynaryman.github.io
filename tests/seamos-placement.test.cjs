const { test } = require("node:test");
const assert = require("node:assert/strict");
const { gzipSync } = require("node:zlib");

function recording(frames, changes = {}) {
  const members = frames.map((bytes) => gzipSync(bytes));
  const meta = { top: "MASK", count: 2, unitsPerMicron: 1000, layoutBytes: 2, frames: members.map((m, i) => [i * 3, m.length]), ...changes };
  const header = Buffer.from(JSON.stringify(meta)),
    size = Buffer.alloc(4);
  size.writeUInt32LE(header.length);
  return new Blob(["SEAMOS01", size, header, "AB", ...members]);
}

test("placement recordings seek directly to signed, little-endian X and Y deltas", async () => {
  const { openRecording } = await import("../apps/seamos/placement-recording.js");
  const values = [-300, 987654, 40000, -1234567],
    row = Buffer.alloc(16),
    planes = Buffer.alloc(16);
  values.forEach((value, i) => row.writeInt32LE(value, 4 * i));
  for (let b = 0; b < 8; b++) for (let i = 0; i < 2; i++) planes[2 * b + i] = row[8 * i + b];
  const file = await openRecording(recording([planes, Buffer.alloc(16)]));
  assert.deepEqual(
    file.frames.map((f) => f.iteration),
    [0, 3]
  );
  assert.equal(await file.layout.text(), "AB");
  assert.deepEqual([...(await file.read(1))], [0, 0, 0, 0]);
  assert.deepEqual([...(await file.read(0))], values);
  assert.equal(await openRecording(new Blob(["ordinary layout"])), null);
});

test("incomplete or oversized motion frames cannot replace instance geometry", async () => {
  const { openRecording } = await import("../apps/seamos/placement-recording.js");
  const base = recording([Buffer.alloc(16)]);
  await assert.rejects(openRecording(base.slice(0, -1)));
  await assert.rejects(openRecording(recording([], { count: -1 })));
  await assert.rejects((await openRecording(recording([Buffer.alloc(17)]))).read(0));
  await assert.rejects((await openRecording(recording([Buffer.alloc(15)]))).read(0));
});

test("scrubbing updates the preview and trace placements relative to the reference pose", async () => {
  const { Viewport } = await import("../apps/seamos/viewport.js");
  const transforms = new Float32Array(16),
    attribute = { array: new Float32Array(32) };
  const vp = {
    motionGroups: new Map([[transforms, { attribute, ids: [1, 0], origin: [4, 5, 6, 7] }]]),
    worldPerMicron: 0.5,
    geometryVersion: 0,
    update() {},
  };
  Viewport.prototype.setPlacement.call(vp, new Int32Array([4000, 2000, -2000, -4000]), 1000);
  assert.deepEqual([transforms[4], transforms[5], transforms[12], transforms[13]], [3, 7, 8, 6]);
  assert.deepEqual([attribute.array[12], attribute.array[14], attribute.array[28], attribute.array[30]], [3, 7, 8, 6]);
  Viewport.prototype.setPlacement.call(vp, new Int32Array(4), 1000);
  assert.deepEqual([transforms[4], transforms[5], transforms[12], transforms[13]], [4, 5, 6, 7]);
  assert.equal(vp.geometryVersion, 2);
});
