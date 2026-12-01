import { readFile } from "node:fs/promises";
import { fitLandmarks, measure } from "./register.mjs";

try {
  if (process.argv.length !== 3)
    throw new Error("Usage: node fit.mjs path/to/pairs.json");
  const data = JSON.parse(await readFile(process.argv[2], "utf8"));
  const matrix = fitLandmarks(data.fit.moving, data.fit.fixed);
  const result = {
    units: data.units || "input units",
    movingToFixedColumnMajor: matrix,
    fit: measure(matrix, data.fit.moving, data.fit.fixed),
  };
  if (data.holdout)
    result.holdout = measure(matrix, data.holdout.moving, data.holdout.fixed);
  console.log(JSON.stringify(result, null, 2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
