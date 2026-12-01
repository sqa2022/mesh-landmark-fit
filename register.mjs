// Fixed-scale least-squares rigid registration of paired 3D coordinates.
// The returned transform maps the first frame to the second.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const difference = (a, b) => a.map((v, axis) => v - b[axis]);

function checkPairs(moving, fixed, minimum) {
  if (
    !Array.isArray(moving) ||
    !Array.isArray(fixed) ||
    moving.length !== fixed.length ||
    moving.length < minimum
  ) {
    throw new RangeError(
      "Provide at least " + minimum + " corresponding points in each frame.",
    );
  }
  for (const set of [moving, fixed]) {
    for (const p of set) {
      if (
        !Array.isArray(p) ||
        p.length !== 3 ||
        ![0, 1, 2].every((axis) => Number.isFinite(p[axis]))
      ) {
        throw new TypeError(
          "Each point must contain exactly three finite numbers.",
        );
      }
    }
  }
}

function centred(points) {
  // Accumulate offsets rather than the full coordinates to preserve small separations.
  const base = points[0];
  const offsets = points.map((p) => difference(p, base));
  const mean = [0, 0, 0];
  for (const offset of offsets) {
    for (let axis = 0; axis < 3; axis++)
      mean[axis] += offset[axis] / points.length;
  }
  const local = offsets.map((p) => difference(p, mean));
  const radius = local.reduce((r, p) => Math.max(r, Math.hypot(...p)), 0);
  if (!(radius > 0) || !Number.isFinite(radius))
    throw new RangeError("Coincident or out-of-range landmarks.");
  const normalized = local.map((p) => p.map((v) => v / radius));
  const axis = normalized.reduce((longest, p) =>
    dot(p, p) > dot(longest, longest) ? p : longest,
  );
  if (!normalized.some((p) => Math.hypot(...cross(axis, p)) > 1e-8)) {
    throw new RangeError("Landmarks are collinear or too close to collinear.");
  }
  return { midpoint: mean.map((v, i) => v + base[i]), normalized };
}

function topEigenvector(matrix) {
  // Jacobi diagonalization. The largest algebraic eigenvalue is needed even
  // when a negative eigenvalue has the same or a larger absolute magnitude.
  const vectors = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j) => Number(i === j)),
  );
  for (let iteration = 0; iteration < 80; iteration++) {
    let p = 0,
      q = 1,
      largest = 0;
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        if (Math.abs(matrix[i][j]) > largest) {
          largest = Math.abs(matrix[i][j]);
          p = i;
          q = j;
        }
      }
    }
    if (largest < 2e-15) break;
    const pp = matrix[p][p],
      qq = matrix[q][q],
      pq = matrix[p][q];
    const angle = Math.atan2(2 * pq, qq - pp) / 2;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    for (let i = 0; i < 4; i++) {
      if (i !== p && i !== q) {
        const ip = matrix[i][p],
          iq = matrix[i][q];
        matrix[p][i] = matrix[i][p] = c * ip - s * iq;
        matrix[q][i] = matrix[i][q] = s * ip + c * iq;
      }
      const vp = vectors[i][p],
        vq = vectors[i][q];
      vectors[i][p] = c * vp - s * vq;
      vectors[i][q] = s * vp + c * vq;
    }
    matrix[p][p] = c * c * pp - 2 * s * c * pq + s * s * qq;
    matrix[q][q] = s * s * pp + 2 * s * c * pq + c * c * qq;
    matrix[p][q] = matrix[q][p] = 0;
  }
  const best = [0, 1, 2, 3].reduce((a, b) =>
    matrix[b][b] > matrix[a][a] ? b : a,
  );
  const vector = vectors.map((row) => row[best]);
  const length = Math.hypot(...vector);
  return vector.map((v) => v / length);
}

export function fitLandmarks(moving, fixed) {
  checkPairs(moving, fixed, 3);
  const from = centred(moving),
    to = centred(fixed);
  const h = Array.from({ length: 3 }, () => [0, 0, 0]);
  for (let k = 0; k < moving.length; k++) {
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++)
        h[i][j] +=
          (from.normalized[k][i] * to.normalized[k][j]) / moving.length;
    }
  }
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = h;
  const [w, x, y, z] = topEigenvector([
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ]);
  const rotation = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
  const t = to.midpoint.map((v, i) => v - dot(rotation[i], from.midpoint));
  return [
    rotation[0][0],
    rotation[1][0],
    rotation[2][0],
    0,
    rotation[0][1],
    rotation[1][1],
    rotation[2][1],
    0,
    rotation[0][2],
    rotation[1][2],
    rotation[2][2],
    0,
    t[0],
    t[1],
    t[2],
    1,
  ];
}

export function apply(matrix, point) {
  return [0, 1, 2].map(
    (i) =>
      matrix[i] * point[0] +
      matrix[i + 4] * point[1] +
      matrix[i + 8] * point[2] +
      matrix[i + 12],
  );
}

export function measure(matrix, moving, fixed) {
  checkPairs(moving, fixed, 1);
  const distances = moving.map((p, i) =>
    Math.hypot(...difference(apply(matrix, p), fixed[i])),
  );
  return {
    distances,
    rms: Math.sqrt(
      distances.reduce((sum, value) => sum + value * value, 0) /
        distances.length,
    ),
    maximum: distances.reduce((maximum, value) => Math.max(maximum, value), 0),
  };
}
