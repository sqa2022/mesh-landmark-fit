# Paired 3D landmark registration

Fit a fixed-scale rigid transform from one frame to another using paired 3D landmarks, then measure the error on points withheld from the fit. The output loads directly into a Three.js `Matrix4`. Both frames must use the same units and each index must refer to the same landmark in both arrays.

[Open the interactive example](https://sqa2022.github.io/mesh-landmark-fit/)

### Reproduce the example

```sh
node fit.mjs pairs.json
```

The example uses fabricated coordinates in millimetres. Five landmarks describe a quarter turn about Z and a translation of `[12, -4, 3]`. Two additional landmarks are reserved for evaluation. One has a deliberate 1 mm displacement along Z.

| Points | RMS distance | Maximum distance |
| --- | ---: | ---: |
| Five fitted landmarks | < 0.000001 mm | < 0.000001 mm |
| Two held-out landmarks | 0.707107 mm | 1.000000 mm |

In the browser, change the Z displacement or switch between the front and top projections. The reported distances use all three dimensions in either view. Uncheck **Apply fitted transform** to measure the original mismatch.

### Apply to Three.js geometry

```js
import { Matrix4 } from "three";
import { fitLandmarks, measure } from "./register.mjs";

const elements = fitLandmarks(fit.moving, fit.fixed);
const movingToFixed = new Matrix4().fromArray(elements);
const aligned = movingGeometry.clone().applyMatrix4(movingToFixed);
const holdoutError = measure(elements, holdout.moving, holdout.fixed);
```

`movingGeometry` and `fit.moving` must share a coordinate frame. For a scene with parent transforms, convert both landmark sets to the chosen frames before fitting. The module returns column-major elements that map moving coordinates to fixed coordinates. It keeps scale and handedness. Rotations about a line are underdetermined, so it rejects collinear landmarks. Three noncollinear points are sufficient for a fit. Additional correspondences and held-out evaluation points can be supplied.

The core and command line have no runtime dependencies. The rotation uses Horn's quaternion absolute-orientation method. The regression tests use a separate SVD/Kabsch solver as an oracle, check 128 seeded noisy point clouds, and apply the result to a real Three.js buffer geometry.

```sh
npm ci --ignore-scripts
npm test
```

Inputs are known point correspondences. Automatic surface matching, segmentation and clinical accuracy evaluation are outside this sample's scope.

**References.** [Horn's absolute-orientation paper](https://people.csail.mit.edu/bkph/papers/Absolute_Orientation.pdf) · [Three.js Matrix4 storage and fromArray](https://threejs.org/docs/pages/Matrix4.html)
