import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

describe('Brand Assets Regression Guard', () => {
  const publicDir = resolve(__dirname, '../../public');
  const indexHtml = resolve(__dirname, '../../index.html');

  it('should have exactly one image/svg+xml icon link in index.html', () => {
    const content = readFileSync(indexHtml, 'utf-8');
    const svgCount = (content.match(/type="image\/svg\+xml"/g) || []).length;
    expect(svgCount).toBe(1);
  });

  it('should not reference deprecated SVG files in index.html', () => {
    const content = readFileSync(indexHtml, 'utf-8');
    expect(content).not.toContain('favicon.svg');
    expect(content).not.toContain('razzoozle-mark.svg');
    expect(content).not.toContain('razzoozle-logo.svg');
  });

  it('should have deleted deprecated SVG asset files', () => {
    expect(existsSync(resolve(publicDir, 'favicon.svg'))).toBe(false);
    expect(existsSync(resolve(publicDir, 'razzoozle-mark.svg'))).toBe(false);
    expect(existsSync(resolve(publicDir, 'razzoozle-logo.svg'))).toBe(false);
  });

  it('should have the new icon.svg in place', () => {
    expect(existsSync(resolve(publicDir, 'icon.svg'))).toBe(true);
  });

  it('ships the same mark in the app and as the public icon', () => {
    const mark = readFileSync(resolve(__dirname, '../assets/logo-mark.svg'));
    expect(mark.equals(readFileSync(resolve(publicDir, 'icon.svg')))).toBe(true);
  });

  it.each([
    ['favicon-64.png', 64],
    ['apple-touch-icon.png', 180],
    ['pwa-192.png', 192],
    ['pwa-512.png', 512],
    ['pwa-maskable-512.png', 512],
  ] as const)('ships %s at its declared resolution', (file, size) => {
    const png = readFileSync(resolve(publicDir, file));
    expect(png.toString('ascii', 12, 16)).toBe('IHDR');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
  });

  it('ships a separate safe-zone rendering for maskable launchers', () => {
    const full = readFileSync(resolve(publicDir, 'pwa-512.png'));
    const masked = readFileSync(resolve(publicDir, 'pwa-maskable-512.png'));
    expect(masked.equals(full)).toBe(false);
  });
});
