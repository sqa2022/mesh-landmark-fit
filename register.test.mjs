import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  Matrix4,
  Quaternion,
  Vector3,
  BufferGeometry,
  Float32BufferAttribute,
} from "three";
import { Matrix, SingularValueDecomposition, determinant } from "ml-matrix";
import { apply, fitLandmarks, measure } from "./register.mjs";

const fixture = JSON.parse(
  readFileSync(new URL("./pairs.json", import.meta.url)),
);
const close = (actual, expected, tolerance = 1e-9) =>
  assert.ok(
    Math.abs(actual - expected) < tolerance,
    actual + " differs from " + expected,
  );
const vec = (a) => new Vector3(...a);
const identity = new Matrix4().elements;
const rotate = (point, matrix) => vec(point).applyMatrix4(matrix).toArray();

function kabsch(source, target) {
  const X = new Matrix(source),
    Y = new Matrix(target);
  X.subRowVector(X.mean("column"));
  Y.subRowVector(Y.mean("column"));
  const decomposition = new SingularValueDecomposition(X.transpose().mmul(Y));
  const { leftSingularVectors: U, rightSingularVectors: V } = decomposition;
  const handedness = Math.sign(determinant(V.mmul(U.transpose())));
  const R = V.mmul(Matrix.diag([1, 1, handedness])).mmul(U.transpose());
  const p = new Matrix(source).mean("column"),
    q = new Matrix(target).mean("column");
  const rp = R.mmul(Matrix.columnVector(p)).to1DArray();
  const t = q.map((v, i) => v - rp[i]);
  const [a, b, c] = R.to2DArray();
  return new Matrix4().set(...a, t[0], ...b, t[1], ...c, t[2], 0, 0, 0, 1);
}

test("known moving-to-fixed transformation, including off-origin translation", () => {
  const matrix = fitLandmarks(fixture.fit.moving, fixture.fit.fixed);
  matrix.forEach((value, i) =>
    close(value, [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 12, -4, 3, 1][i]),
  );
  close(measure(matrix, fixture.fit.moving, fixture.fit.fixed).rms, 0);
});
test("withheld points expose an independent 1 mm discrepancy", () => {
  const m = fitLandmarks(fixture.fit.moving, fixture.fit.fixed);
  const held = measure(m, fixture.holdout.moving, fixture.holdout.fixed);
  close(held.distances[0], 0);
  close(held.distances[1], 1);
  close(held.rms, Math.SQRT1_2);
});
test("a real Three.js BufferGeometry receives column-major moving-to-fixed elements", () => {
  const m = new Matrix4().fromArray(
    fitLandmarks(fixture.fit.moving, fixture.fit.fixed),
  );
  const geometry = new BufferGeometry().setAttribute(
    "position",
    new Float32BufferAttribute(fixture.fit.moving.flat(), 3),
  );
  geometry.applyMatrix4(m);
  const attribute = geometry.getAttribute("position");
  fixture.fit.fixed.forEach((p, i) =>
    vec(p)
      .toArray()
      .forEach((v, axis) => close(attribute.array[i * 3 + axis], v, 1e-5)),
  );
  assert.equal(
    geometry.getAttribute("position").count,
    fixture.fit.moving.length,
  );
});
test("fit direction reverses consistently when the pair order is swapped", () => {
  const reverse = new Matrix4().fromArray(
    fitLandmarks(fixture.fit.fixed, fixture.fit.moving),
  );
  const forward = new Matrix4().fromArray(
    fitLandmarks(fixture.fit.moving, fixture.fit.fixed),
  );
  forward.multiply(reverse).elements.forEach((v, i) => close(v, identity[i]));
});
test("a half turn and a planar noncollinear triangle have a valid proper rotation", () => {
  const points = [
    [0, 0, 0],
    [3, 0, 0],
    [0, 4, 0],
  ];
  const expected = new Matrix4().makeRotationAxis(
    vec([1, 2, 3]).normalize(),
    Math.PI,
  );
  expected.setPosition(4, -9, 3);
  const m = fitLandmarks(
    points,
    points.map((p) => rotate(p, expected)),
  );
  m.forEach((v, i) => close(v, expected.elements[i]));
  close(new Matrix4().fromArray(m).determinant(), 1);
});
test("reflection of a nonplanar set leaves measurable error; it is never applied as a rotation", () => {
  const source = fixture.fit.moving,
    target = source.map(([x, y, z]) => [-x, y, z]);
  const m = fitLandmarks(source, target);
  close(new Matrix4().fromArray(m).determinant(), 1);
  assert.ok(measure(m, source, target).rms > 1);
});
test("a millimetre-scale fit retains accuracy in a large coordinate frame", () => {
  const p = fixture.fit.moving.map(([x, y, z]) => [x + 1e7, y - 2e7, z + 1e7]);
  const q = p.map(([x, y, z]) => [10 - y, 7 + x, z - 9]);
  const m = fitLandmarks(p, q);
  assert.ok(measure(m, p, q).rms < 1e-7);
});
test("missing coordinates, unequal counts, coincident and collinear sets are rejected", () => {
  const v = fixture.fit.moving,
    repeated = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    line = [
      [0, 0, 0],
      [1, 0, 0],
      [2, 0, 0],
    ];
  for (const [x, y] of [
    [[], []],
    [v, v.slice(1)],
    [repeated, repeated],
    [line, line],
    [line, v.slice(0, 3)],
    [v.slice(0, 3), line],
    [v, v.map((p) => [NaN, ...p.slice(1)])],
    [v, v.map((p) => p.slice(1))],
    [v, v.map(() => Array(3))],
  ]) {
    assert.throws(() => fitLandmarks(x, y));
  }
});
test("128 deterministic, noisy fits agree with an independent SVD implementation", () => {
  let state = 27;
  function draw() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  for (let trial = 0; trial < 128; trial++) {
    const p = Array.from({ length: 9 }, () => [
      20 * draw() - 10,
      20 * draw() - 10,
      20 * draw() - 10,
    ]);
    const rot = new Quaternion().setFromAxisAngle(
      vec([draw(), draw(), draw()]).normalize(),
      Math.PI * 2 * draw(),
    );
    const expected = new Matrix4().compose(
      vec([100 * draw(), -50 * draw(), 30 * draw()]),
      rot,
      vec([1, 1, 1]),
    );
    const q = p.map((point) =>
      rotate(point, expected).map((v) => v + 0.05 * (draw() - 0.5)),
    );
    const fit = fitLandmarks(p, q),
      other = kabsch(p, q);
    fit.forEach((v, i) => close(v, other.elements[i], 1e-9));
    close(measure(fit, p, q).rms, measure(other.elements, p, q).rms);
  }
});
