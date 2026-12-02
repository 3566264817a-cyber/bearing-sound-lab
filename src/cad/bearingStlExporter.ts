import { BearingSpec, FaultType } from '../dsp/bearingModels';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Triangle {
  a: Vec3;
  b: Vec3;
  c: Vec3;
}

export interface StlValidationReport {
  valid: boolean;
  triangleCount: number;
  byteLength: number;
  expectedByteLength: number;
  hasNaN: boolean;
  hasInvalidNormal: boolean;
  boundsMm: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  };
}

export interface StlExportResult {
  bytes: Uint8Array;
  fileName: string;
  triangleCount: number;
  validation: StlValidationReport;
}

function pushTri(tris: Triangle[], a: Vec3, b: Vec3, c: Vec3): void {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.z - a.z;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vz = c.z - a.z;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz);
  if (len > 1e-9 && Number.isFinite(len)) {
    tris.push({ a, b, c });
  }
}

/** Add a closed manifold axis-aligned box with outward-facing CCW triangles */
function addBox(
  tris: Triangle[],
  cx: number,
  cy: number,
  zMin: number,
  w: number,
  d: number,
  h: number
): void {
  const x0 = cx - w * 0.5;
  const x1 = cx + w * 0.5;
  const y0 = cy - d * 0.5;
  const y1 = cy + d * 0.5;
  const z0 = zMin;
  const z1 = zMin + h;

  const p000 = { x: x0, y: y0, z: z0 };
  const p100 = { x: x1, y: y0, z: z0 };
  const p110 = { x: x1, y: y1, z: z0 };
  const p010 = { x: x0, y: y1, z: z0 };
  const p001 = { x: x0, y: y0, z: z1 };
  const p101 = { x: x1, y: y0, z: z1 };
  const p111 = { x: x1, y: y1, z: z1 };
  const p011 = { x: x0, y: y1, z: z1 };

  // Bottom (-Z)
  pushTri(tris, p000, p110, p100);
  pushTri(tris, p000, p010, p110);
  // Top (+Z)
  pushTri(tris, p001, p101, p111);
  pushTri(tris, p001, p111, p011);
  // Front (-Y)
  pushTri(tris, p000, p100, p101);
  pushTri(tris, p000, p101, p001);
  // Back (+Y)
  pushTri(tris, p110, p010, p011);
  pushTri(tris, p110, p011, p111);
  // Left (-X)
  pushTri(tris, p010, p000, p001);
  pushTri(tris, p010, p001, p011);
  // Right (+X)
  pushTri(tris, p100, p110, p111);
  pushTri(tris, p100, p111, p101);
}

/** Add a closed manifold annular ring or cutaway arc segment along Z */
function addAnnularArc(
  tris: Triangle[],
  rInner: number,
  rOuter: number,
  z0: number,
  z1: number,
  startRad: number,
  sweepRad: number,
  segments: number,
  spallAngleRad?: number,
  spallOnOuterWall?: boolean
): void {
  const isFullCircle = sweepRad >= Math.PI * 2 - 1e-4;
  const steps = Math.max(8, segments);

  const innerAt = (ang: number): number => {
    if (spallAngleRad !== undefined && !spallOnOuterWall) {
      const diff = Math.abs(Math.atan2(Math.sin(ang - spallAngleRad), Math.cos(ang - spallAngleRad)));
      if (diff < 0.14) {
        // Tactile V-notch spall recess on outer-ring inner raceway
        return rInner + 1.35 * (1 - diff / 0.14);
      }
    }
    return rInner;
  };

  const outerAt = (ang: number): number => {
    if (spallAngleRad !== undefined && spallOnOuterWall) {
      const diff = Math.abs(Math.atan2(Math.sin(ang - spallAngleRad), Math.cos(ang - spallAngleRad)));
      if (diff < 0.16) {
        // Tactile V-notch spall recess on inner-ring outer raceway
        return rOuter - 1.25 * (1 - diff / 0.16);
      }
    }
    return rOuter;
  };

  for (let i = 0; i < steps; i++) {
    const a0 = startRad + (i / steps) * sweepRad;
    const a1 = isFullCircle && i === steps - 1 ? startRad : startRad + ((i + 1) / steps) * sweepRad;

    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const ri0 = innerAt(a0);
    const ri1 = innerAt(a1);
    const ro0 = outerAt(a0);
    const ro1 = outerAt(a1);

    const ib0 = { x: ri0 * c0, y: ri0 * s0, z: z0 };
    const ib1 = { x: ri1 * c1, y: ri1 * s1, z: z0 };
    const it0 = { x: ri0 * c0, y: ri0 * s0, z: z1 };
    const it1 = { x: ri1 * c1, y: ri1 * s1, z: z1 };

    const ob0 = { x: ro0 * c0, y: ro0 * s0, z: z0 };
    const ob1 = { x: ro1 * c1, y: ro1 * s1, z: z0 };
    const ot0 = { x: ro0 * c0, y: ro0 * s0, z: z1 };
    const ot1 = { x: ro1 * c1, y: ro1 * s1, z: z1 };

    // Top ring face (+Z)
    pushTri(tris, it0, ot0, ot1);
    pushTri(tris, it0, ot1, it1);
    // Bottom ring face (-Z)
    pushTri(tris, ib0, ob1, ob0);
    pushTri(tris, ib0, ib1, ob1);
    // Outer wall (+R)
    pushTri(tris, ob0, ob1, ot1);
    pushTri(tris, ob0, ot1, ot0);
    // Inner wall (-R)
    pushTri(tris, ib1, ib0, it0);
    pushTri(tris, ib1, it0, it1);
  }

  // Cap cutaway ends if partial arc
  if (!isFullCircle) {
    const aStart = startRad;
    const aEnd = startRad + sweepRad;
    const cs = Math.cos(aStart);
    const ss = Math.sin(aStart);
    const ce = Math.cos(aEnd);
    const se = Math.sin(aEnd);

    const sIB = { x: innerAt(aStart) * cs, y: innerAt(aStart) * ss, z: z0 };
    const sOB = { x: outerAt(aStart) * cs, y: outerAt(aStart) * ss, z: z0 };
    const sIT = { x: innerAt(aStart) * cs, y: innerAt(aStart) * ss, z: z1 };
    const sOT = { x: outerAt(aStart) * cs, y: outerAt(aStart) * ss, z: z1 };

    pushTri(tris, sIB, sOB, sOT);
    pushTri(tris, sIB, sOT, sIT);

    const eIB = { x: innerAt(aEnd) * ce, y: innerAt(aEnd) * se, z: z0 };
    const eOB = { x: outerAt(aEnd) * ce, y: outerAt(aEnd) * se, z: z0 };
    const eIT = { x: innerAt(aEnd) * ce, y: innerAt(aEnd) * se, z: z1 };
    const eOT = { x: outerAt(aEnd) * ce, y: outerAt(aEnd) * se, z: z1 };

    pushTri(tris, eOB, eIB, eIT);
    pushTri(tris, eOB, eIT, eOT);
  }
}

/** Add a closed manifold UV sphere (representing a rolling element ball) */
function addSphere(
  tris: Triangle[],
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  latSegments = 12,
  lonSegments = 18
): void {
  const ringPoint = (latIdx: number, lonIdx: number): Vec3 => {
    const phi = (latIdx / latSegments) * Math.PI;
    const theta = ((lonIdx % lonSegments) / lonSegments) * Math.PI * 2;
    const sinP = Math.sin(phi);
    return {
      x: cx + radius * sinP * Math.cos(theta),
      y: cy + radius * sinP * Math.sin(theta),
      z: cz + radius * Math.cos(phi),
    };
  };

  for (let lat = 0; lat < latSegments; lat++) {
    for (let lon = 0; lon < lonSegments; lon++) {
      const p00 = ringPoint(lat, lon);
      const p10 = ringPoint(lat + 1, lon);
      const p11 = ringPoint(lat + 1, lon + 1);
      const p01 = ringPoint(lat, lon + 1);

      if (lat > 0) {
        pushTri(tris, p00, p10, p01);
      }
      if (lat < latSegments - 1) {
        pushTri(tris, p10, p11, p01);
      }
    }
  }
}

/** Add a closed solid cylinder along Z (used for ball pedestal stems & tactile indicator pins) */
function addCylinder(
  tris: Triangle[],
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  radius: number,
  segments = 16
): void {
  const bCenter = { x: cx, y: cy, z: z0 };
  const tCenter = { x: cx, y: cy, z: z1 };

  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const b0 = { x: cx + radius * Math.cos(a0), y: cy + radius * Math.sin(a0), z: z0 };
    const b1 = { x: cx + radius * Math.cos(a1), y: cy + radius * Math.sin(a1), z: z0 };
    const t0 = { x: cx + radius * Math.cos(a0), y: cy + radius * Math.sin(a0), z: z1 };
    const t1 = { x: cx + radius * Math.cos(a1), y: cy + radius * Math.sin(a1), z: z1 };

    pushTri(tris, bCenter, b1, b0);
    pushTri(tris, tCenter, t0, t1);
    pushTri(tris, b0, b1, t1);
    pushTri(tris, b0, t1, t0);
  }
}

/**
 * Compile a 3D-printable, flat-bottomed, support-free miniature bearing fault teaching stand
 * into a standard Binary .STL file (units: millimeters).
 */
export function generateBearingTeachingStandStl(
  spec: BearingSpec,
  faultType: FaultType
): StlExportResult {
  const tris: Triangle[] = [];

  // Normalize desktop teaching model outer diameter to ~56 mm while preserving real bearing proportions
  const targetOuterD = 56.0;
  const scale = targetOuterD / spec.outerDiameterMm;
  const rOuter = (spec.outerDiameterMm * 0.5) * scale;
  const rPitch = (spec.pitchDiameterMm * 0.5) * scale;
  const rBall = Math.max(2.6, (spec.ballDiameterMm * 0.5) * scale);
  const rBore = Math.max(7.5, (spec.boreMm * 0.5) * scale);

  const rOuterRaceInner = Math.min(rOuter - 2.4, rPitch + rBall * 0.78);
  const rInnerRaceOuter = Math.max(rBore + 2.4, rPitch - rBall * 0.78);
  const bearingHeight = Math.max(11.0, Math.min(18.0, spec.widthMm * scale * 0.85));

  const baseHeight = 5.0;
  const zBearing0 = baseHeight - 0.4; // slight overlap ensures clean boolean fusion during slicing
  const zBearing1 = baseHeight + bearingHeight;
  const ballCenterZ = baseHeight + bearingHeight * 0.52;

  // 1. Flat-bottomed FDM-friendly display base plate (76 x 64 x 5 mm)
  addBox(tris, 0, -2, 0, 76, 64, baseHeight);

  // Front raised tactile legend lip + load-zone directional indicator bar at 6 o'clock (-Y)
  addBox(tris, 0, -31.5, baseHeight - 0.2, 42, 4.5, 2.2);
  addBox(tris, 0, -(rOuter + 3.2), baseHeight - 0.2, 4.0, 5.2, 3.0);

  // 2. Cutaway Outer Ring (270 deg arc leaving upper-front inspection window, with tactile spall notch)
  const hasOuterSpall = faultType === 'outer' || faultType === 'combined';
  const hasInnerSpall = faultType === 'inner' || faultType === 'combined';
  const spallAngle = -Math.PI * 0.5; // 6 o'clock load zone

  addAnnularArc(
    tris,
    rOuterRaceInner,
    rOuter,
    zBearing0,
    zBearing1,
    Math.PI * 0.72,
    Math.PI * 1.56,
    64,
    hasOuterSpall ? spallAngle : undefined,
    false
  );

  // 3. Full 360 deg Inner Ring (with tactile spall notch if inner/combined fault)
  addAnnularArc(
    tris,
    rBore,
    rInnerRaceOuter,
    zBearing0,
    zBearing1,
    0,
    Math.PI * 2,
    56,
    hasInnerSpall ? spallAngle : undefined,
    true
  );

  // 4. Center alignment hub stub with directional pointer ridge
  addCylinder(tris, 0, 0, zBearing0, baseHeight + bearingHeight * 0.48, rBore - 0.8, 32);
  addBox(tris, 0, -rBore * 0.45, baseHeight + bearingHeight * 0.42, 2.6, rBore * 0.75, 2.4);

  // 5. Rolling Element Balls seated on short printable stems (support-free!)
  const ballCount = Math.max(6, Math.min(18, spec.ballCount));
  for (let i = 0; i < ballCount; i++) {
    const ang = -Math.PI * 0.5 + (i / ballCount) * Math.PI * 2;
    const bx = rPitch * Math.cos(ang);
    const by = rPitch * Math.sin(ang);

    // Support-free pedestal column fusing ball onto base plate
    addCylinder(tris, bx, by, zBearing0, ballCenterZ - rBall * 0.35, rBall * 0.52, 12);

    // Slightly enlarged tactile indicator dimple ring on Ball #0 when ball fault is selected
    const effectiveR = faultType === 'ball' && i === 0 ? rBall * 1.12 : rBall;
    addSphere(tris, bx, by, ballCenterZ, effectiveR, 10, 16);

    if (faultType === 'ball' && i === 0) {
      addCylinder(tris, bx, by, ballCenterZ, ballCenterZ + effectiveR + 1.8, 1.5, 10);
    }
  }

  // Encode Binary STL: 80-byte header + uint32 count + 50 bytes per triangle
  const triCount = tris.length;
  const byteLength = 84 + triCount * 50;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const headerText = `BearingSoundLab Teaching Stand | ${spec.id} | fault=${faultType} | mm`;
  for (let i = 0; i < Math.min(79, headerText.length); i++) {
    bytes[i] = headerText.charCodeAt(i);
  }

  view.setUint32(80, triCount, true);

  let offset = 84;
  for (let i = 0; i < triCount; i++) {
    const { a, b, c } = tris[i];
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const uz = b.z - a.z;
    const vx = c.x - a.x;
    const vy = c.y - a.y;
    const vz = c.z - a.z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const invLen = 1 / Math.max(1e-12, Math.hypot(nx, ny, nz));
    nx *= invLen;
    ny *= invLen;
    nz *= invLen;

    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);

    view.setFloat32(offset + 12, a.x, true);
    view.setFloat32(offset + 16, a.y, true);
    view.setFloat32(offset + 20, a.z, true);

    view.setFloat32(offset + 24, b.x, true);
    view.setFloat32(offset + 28, b.y, true);
    view.setFloat32(offset + 32, b.z, true);

    view.setFloat32(offset + 36, c.x, true);
    view.setFloat32(offset + 40, c.y, true);
    view.setFloat32(offset + 44, c.z, true);

    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }

  const validation = validateBinaryStl(bytes);
  const safeId = spec.id.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  return {
    bytes,
    fileName: `bearing-stand-${safeId}-${faultType}.stl`,
    triangleCount: triCount,
    validation,
  };
}

/** Verify Binary STL header, exact length, finite vertices, and unit-length normals */
export function validateBinaryStl(bytes: Uint8Array): StlValidationReport {
  if (bytes.byteLength < 84) {
    return {
      valid: false,
      triangleCount: 0,
      byteLength: bytes.byteLength,
      expectedByteLength: 84,
      hasNaN: false,
      hasInvalidNormal: true,
      boundsMm: { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 },
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const triangleCount = view.getUint32(80, true);
  const expectedByteLength = 84 + triangleCount * 50;

  let hasNaN = false;
  let hasInvalidNormal = false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  if (bytes.byteLength === expectedByteLength && triangleCount > 0) {
    let offset = 84;
    for (let i = 0; i < triangleCount; i++) {
      const nx = view.getFloat32(offset, true);
      const ny = view.getFloat32(offset + 4, true);
      const nz = view.getFloat32(offset + 8, true);
      const nLen = Math.hypot(nx, ny, nz);
      if (!Number.isFinite(nLen) || Math.abs(nLen - 1) > 1e-2) {
        hasInvalidNormal = true;
      }

      for (let v = 0; v < 3; v++) {
        const vx = view.getFloat32(offset + 12 + v * 12, true);
        const vy = view.getFloat32(offset + 16 + v * 12, true);
        const vz = view.getFloat32(offset + 20 + v * 12, true);
        if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) {
          hasNaN = true;
        } else {
          if (vx < minX) minX = vx;
          if (vx > maxX) maxX = vx;
          if (vy < minY) minY = vy;
          if (vy > maxY) maxY = vy;
          if (vz < minZ) minZ = vz;
          if (vz > maxZ) maxZ = vz;
        }
      }
      offset += 50;
    }
  }

  const valid =
    triangleCount > 0 &&
    bytes.byteLength === expectedByteLength &&
    !hasNaN &&
    !hasInvalidNormal;

  return {
    valid,
    triangleCount,
    byteLength: bytes.byteLength,
    expectedByteLength,
    hasNaN,
    hasInvalidNormal,
    boundsMm: {
      minX: Number.isFinite(minX) ? minX : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      maxY: Number.isFinite(maxY) ? maxY : 0,
      minZ: Number.isFinite(minZ) ? minZ : 0,
      maxZ: Number.isFinite(maxZ) ? maxZ : 0,
    },
  };
}
