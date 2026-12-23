import { describe, expect, it } from 'vitest';

const { normalizeScheduledActivation, normalizeScheduledList, parseUtc } = require('./potaSchedule.js');

const now = Date.parse('2026-12-23T12:00:00Z');

describe('potaSchedule', () => {
  it('parses UTC date + time', () => {
    expect(parseUtc('2026-12-23', '14:30')).toBe(Date.parse('2026-12-23T14:30:00Z'));
    expect(parseUtc('nope', '14:30')).toBeNull();
  });

  it('keeps upcoming and in-progress activations and drops ended ones', () => {
    const upcoming = normalizeScheduledActivation(
      {
        scheduledActivitiesId: 1,
        activator: 'w1aw',
        reference: 'us-0001',
        name: 'Park',
        startDate: '2026-12-24',
        endDate: '2026-12-24',
        startTime: '15:00',
        endTime: '17:00',
        frequencies: '14074',
        comments: 'FT8',
      },
      now,
    );
    expect(upcoming).toMatchObject({ activator: 'W1AW', reference: 'US-0001', active: false });

    const live = normalizeScheduledActivation(
      {
        activator: 'K0CJH',
        reference: 'US-1211',
        startDate: '2026-12-23',
        endDate: '2026-12-23',
        startTime: '11:00',
        endTime: '13:00',
      },
      now,
    );
    expect(live.active).toBe(true);

    expect(
      normalizeScheduledActivation(
        {
          activator: 'N0CALL',
          reference: 'US-0002',
          startDate: '2026-12-22',
          endDate: '2026-12-22',
          startTime: '10:00',
          endTime: '11:00',
        },
        now,
      ),
    ).toBeNull();
  });

  it('sorts by start time and caps the list', () => {
    const rows = [
      {
        activator: 'B',
        reference: 'US-0002',
        startDate: '2026-12-25',
        endDate: '2026-12-25',
        startTime: '10:00',
        endTime: '12:00',
      },
      {
        activator: 'A',
        reference: 'US-0001',
        startDate: '2026-12-24',
        endDate: '2026-12-24',
        startTime: '10:00',
        endTime: '12:00',
      },
    ];
    expect(normalizeScheduledList(rows, now).map((r) => r.activator)).toEqual(['A', 'B']);
    const mixed = normalizeScheduledList(
      [
        {
          activator: 'OLD',
          reference: 'US-0003',
          startDate: '2026-05-18',
          endDate: '2026-12-30',
          startTime: '11:00',
          endTime: '00:00',
        },
        {
          activator: 'SOON',
          reference: 'US-0004',
          startDate: '2026-12-23',
          endDate: '2026-12-23',
          startTime: '18:00',
          endTime: '20:00',
        },
      ],
      now,
    );
    expect(mixed.map((r) => r.activator)).toEqual(['OLD', 'SOON']);
    expect(mixed[0].active).toBe(true);
    expect(normalizeScheduledList(null, now)).toEqual([]);
  });
});
