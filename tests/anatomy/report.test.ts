import { describe, expect, it } from 'vitest';
import { anatomyReport } from '../../src/anatomy/report';
import viewData from '../../docs/echoview-v1.views/anatomy-parts/data.json';

describe('anatomy report', () => {
  it('matches the committed anatomy-parts view data (regenerate with src/anatomy/report-cli.ts)', () => {
    expect(viewData).toEqual(anatomyReport());
  });

  it('puts every part in a group', () => {
    const r = anatomyReport();
    expect(r.parts.length).toBe(r.part_count);
    expect(r.schema_problems).toBe(0);
  });
});
