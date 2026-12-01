import { apply, fitLandmarks, measure } from "./register.mjs";

const find = (id) => document.getElementById(id);
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const edges = [
  [0, 1],
  [1, 2],
  [2, 0],
  [0, 3],
  [1, 3],
  [2, 3],
  [1, 4],
  [2, 4],
  [3, 4],
];
const canvas = find("plot");
const context = canvas.getContext("2d");

function plot(axis, fit, check, reference, moving, transformedCheck) {
  const { width, height } = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  const all = [
    ...fit.moving,
    ...fit.fixed,
    ...check.moving,
    ...reference,
    ...moving,
    ...transformedCheck,
  ];
  const xMin = Math.floor(Math.min(...all.map((p) => p[0])) / 4) * 4 - 2;
  const xMax = Math.ceil(Math.max(...all.map((p) => p[0])) / 4) * 4 + 2;
  const yMin = Math.floor(Math.min(...all.map((p) => p[axis])) / 4) * 4 - 2;
  const yMax = Math.ceil(Math.max(...all.map((p) => p[axis])) / 4) * 4 + 2;
  const scale = Math.min(
    (width - 56) / (xMax - xMin),
    (height - 40) / (yMax - yMin),
  );
  function screen(x, y) {
    return [
      width / 2 + (x - (xMin + xMax) / 2) * scale,
      height / 2 - (y - (yMin + yMax) / 2) * scale,
    ];
  }
  const project = (p) => screen(p[0], p[axis]);
  function line(p, q, colour, stroke) {
    context.beginPath();
    context.moveTo(...p);
    context.lineTo(...q);
    context.strokeStyle = colour;
    context.lineWidth = stroke;
    context.stroke();
  }
  context.font = "11px system-ui";
  context.fillStyle = "#506c67";
  for (let x = Math.ceil(xMin / 2) * 2; x <= xMax; x += 2) {
    const [px] = screen(x, 0);
    line([px, 12], [px, height - 20], "#e3ebe1", 1);
    if (x % 4 === 0) context.fillText(String(x), px + 3, height - 6);
  }
  for (let y = Math.ceil(yMin / 2) * 2; y <= yMax; y += 2) {
    const [, py] = screen(0, y);
    line([22, py], [width - 12, py], "#e3ebe1", 1);
    if (y % 4 === 0) context.fillText(String(y), 4, py - 2);
  }
  for (const [points, colour] of [
    [fit.fixed, "#8195c1"],
    [moving, "#63a58a"],
  ]) {
    for (const [a, b] of edges)
      line(project(points[a]), project(points[b]), colour, 1.7);
  }
  function marker(point, colour, radius, shape) {
    const [x, y] = project(point);
    context.beginPath();
    if (shape === "diamond") {
      context.moveTo(x, y - radius);
      context.lineTo(x + radius, y);
      context.lineTo(x, y + radius);
      context.lineTo(x - radius, y);
      context.closePath();
    } else context.arc(x, y, radius, 0, 2 * Math.PI);
    if (shape === "dot") {
      context.fillStyle = colour;
      context.fill();
    } else {
      context.strokeStyle = colour;
      context.lineWidth = 2;
      context.stroke();
    }
  }
  fit.fixed.forEach((p) => marker(p, "#33508c", 6.3, "ring"));
  moving.forEach((p) => marker(p, "#236e50", 3.3, "dot"));
  reference.forEach((p, i) => {
    line(project(p), project(transformedCheck[i]), "#b33f17", 2.7);
    marker(p, "#b33f17", 7, "diamond");
    marker(transformedCheck[i], "#236e50", 3.3, "dot");
  });
}

async function start() {
  const response = await fetch("./pairs.json");
  if (!response.ok) throw new Error("Could not load the example coordinates.");
  const { fit, holdout } = await response.json();
  const fitted = fitLandmarks(fit.moving, fit.fixed);
  let plane = "xz";
  function render() {
    const enabled = find("apply").checked;
    const matrix = enabled ? fitted : identity;
    const offset = Number(find("offset").value);
    const reference = holdout.fixed.map((p) => p.slice());
    // The fixture already contains a 1 mm offset on the second held-out Z coordinate.
    reference[1][2] += offset - 1;
    const training = measure(matrix, fit.moving, fit.fixed);
    const held = measure(matrix, holdout.moving, reference);
    find("training").textContent = training.rms.toFixed(3) + " mm";
    find("held").textContent = held.rms.toFixed(3) + " mm";
    find("maximum").textContent = held.maximum.toFixed(3) + " mm";
    find("offset-value").textContent = offset.toFixed(1) + " mm";
    canvas.setAttribute(
      "aria-label",
      (plane === "xz" ? "Front XZ" : "Top XY") +
        " projection, " +
        (enabled ? "aligned" : "unregistered") +
        ". Maximum 3D holdout distance " +
        held.maximum.toFixed(3) +
        " millimetres.",
    );
    plot(
      plane === "xz" ? 2 : 1,
      fit,
      holdout,
      reference,
      fit.moving.map((p) => apply(matrix, p)),
      holdout.moving.map((p) => apply(matrix, p)),
    );
  }
  for (const button of document.querySelectorAll("[data-view]")) {
    button.addEventListener("click", () => {
      plane = button.dataset.view;
      for (const b of document.querySelectorAll("[data-view]"))
        b.setAttribute("aria-pressed", String(b === button));
      render();
    });
  }
  find("apply").addEventListener("change", render);
  find("offset").addEventListener("input", render);
  new ResizeObserver(render).observe(canvas.parentElement);
  render();
}
start().catch((error) => {
  find("error").textContent = error.message;
});
