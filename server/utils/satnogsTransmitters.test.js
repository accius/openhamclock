import { describe, expect, it } from 'vitest';
import satnogs from './satnogsTransmitters.js';

const { transmittersFromPayload, groupTransmittersByNorad } = satnogs;

describe('transmittersFromPayload', () => {
  it('accepts a bare array or a paginated { results } body', () => {
    expect(transmittersFromPayload([{ norad_cat_id: 1 }])).toHaveLength(1);
    expect(transmittersFromPayload({ results: [{ norad_cat_id: 2 }] })).toHaveLength(1);
    expect(transmittersFromPayload(null)).toEqual([]);
  });
});

describe('groupTransmittersByNorad', () => {
  const catalog = [
    { norad_cat_id: 25544, description: 'ISS voice' },
    { norad_cat_id: 25544, description: 'ISS packet' },
    { norad_cat_id: 43017, description: 'AO-91' },
    { norad_cat_id: 99999, description: 'not tracked' },
    { description: 'no norad' },
  ];

  it('keeps only wanted NORAD ids and drops the rest', () => {
    const { recordsByNorad, totalRecords } = groupTransmittersByNorad(catalog, [25544, 43017]);
    expect(Object.keys(recordsByNorad).sort()).toEqual(['25544', '43017']);
    expect(recordsByNorad['25544']).toHaveLength(2);
    expect(totalRecords).toBe(3);
  });

  it('caps transmitters per satellite', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ norad_cat_id: 1, description: String(i) }));
    const { recordsByNorad, totalRecords } = groupTransmittersByNorad(many, [1], 16);
    expect(recordsByNorad['1']).toHaveLength(16);
    expect(totalRecords).toBe(16);
  });
});
