import { describe, expect, it } from 'vitest';
import { BEARING_CATALOG, FAULT_PRESETS, getBearingById } from '../dsp/bearingModels';
import { generateBearingTeachingStandStl, validateBinaryStl } from './bearingStlExporter';

describe('3D-Printable Bearing Fault Teaching Stand Binary STL Exporter', () => {
  it('generates valid, zero-NaN, unit-normal Binary STL for all fault modes', () => {
    const bearing = getBearingById('6205');

    for (const preset of FAULT_PRESETS) {
      const res = generateBearingTeachingStandStl(bearing, preset.id);
      expect(res.validation.valid).toBe(true);
      expect(res.validation.hasNaN).toBe(false);
      expect(res.validation.hasInvalidNormal).toBe(false);
      expect(res.validation.byteLength).toBe(res.validation.expectedByteLength);
      expect(res.triangleCount).toBeGreaterThan(1500);
      expect(res.fileName).toMatch(/^bearing-stand-6205-.*\.stl$/);

      // Verify FDM flat bed seating (minZ === 0) and sensible desktop dimensions (~76 x 64 mm)
      expect(res.validation.boundsMm.minZ).toBeCloseTo(0, 3);
      expect(res.validation.boundsMm.maxX - res.validation.boundsMm.minX).toBeGreaterThan(70);
      expect(res.validation.boundsMm.maxY - res.validation.boundsMm.minY).toBeGreaterThan(58);
      expect(res.validation.boundsMm.maxZ).toBeGreaterThan(14);
    }
  });

  it('scales cleanly across all catalog bearing geometries without NaN or degenerate normals', () => {
    for (const spec of BEARING_CATALOG) {
      const res = generateBearingTeachingStandStl(spec, 'inner');
      expect(res.validation.valid).toBe(true);
      expect(res.validation.hasNaN).toBe(false);
      expect(res.validation.hasInvalidNormal).toBe(false);
      expect(res.bytes.byteLength).toBe(84 + res.triangleCount * 50);
    }
  });

  it('rejects truncated or corrupted STL buffers cleanly in validateBinaryStl', () => {
    const tiny = new Uint8Array(40);
    expect(validateBinaryStl(tiny).valid).toBe(false);

    const validStl = generateBearingTeachingStandStl(getBearingById('6205'), 'outer').bytes;
    const truncated = validStl.slice(0, validStl.byteLength - 25);
    expect(validateBinaryStl(truncated).valid).toBe(false);
  });
});
