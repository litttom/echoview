import { describe, expect, it } from 'vitest';
import pagesYml from '../../.github/workflows/pages.yml?raw';
import packageJson from '../../package.json?raw';
import styleCss from '../../src/app/style.css?raw';

/** Checks on the repository's own files (plan step F3): things no other check would notice coming back. */

describe('Pages workflow permissions', () => {
  const yml = pagesYml;
  /** The text of a top-level key's block, comments left out. */
  const block = (text: string, key: string, indent = ''): string => {
    const lines = text.split('\n').filter((l) => !/^\s*#/.test(l));
    const start = lines.indexOf(`${indent}${key}:`);
    if (start < 0) return '';
    const end = lines.findIndex((l, i) => i > start && l.trim() !== '' && !l.startsWith(`${indent} `));
    return lines.slice(start + 1, end < 0 ? undefined : end).join('\n');
  };
  const jobs = block(yml, 'jobs');

  it('only the deploy job may write', () => {
    expect(block(yml, 'permissions').trim()).toBe('contents: read');
    expect(block(jobs, 'build', '  ')).not.toBe('');
    expect(block(jobs, 'build', '  ')).not.toContain('permissions');
    const deploy = block(block(jobs, 'deploy', '  '), 'permissions', '    ');
    expect(deploy.split('\n').map((l) => l.trim()).filter(Boolean).sort()).toEqual(['id-token: write', 'pages: write']);
    expect(yml.match(/: write/g)).toHaveLength(2);
  });
});

describe('debug folder', () => {
  it('is type-checked by npm run check', () => {
    const { scripts } = JSON.parse(packageJson) as { scripts: Record<string, string> };
    expect(scripts['check']).toContain('npm run typecheck');
    expect(scripts['typecheck']).toContain('tsc --noEmit -p debug');
  });
});

describe('style sheet', () => {
  it('has one rule per selector', () => {
    const css = styleCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim().replace(/\s+/g, ' '));
    expect(selectors.length).toBeGreaterThan(50);
    expect(selectors.filter((s, i) => selectors.indexOf(s) !== i)).toEqual([]);
  });
});
