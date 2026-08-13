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
});
