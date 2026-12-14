/**
 * Public-service event mode (#1249): GPX/KML import, tactical roster,
 * and snap-to-route. Geometry is client-side and off unless enabled.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SNAP_M,
  STORAGE_KEY,
  clearCourse,
  courseRuns,
  courseTicks,
  formatOffset,
  formatProgress,
  getPublicServiceState,
  importCourseText,
  normalizeEventCall,
  parseCourseText,
  presentAprsStations,
  readPublicService,
  resetPublicServiceCache,
  rosterEntryFor,
  savePublicService,
  setPublicServiceEnabled,
  snapToCourse,
  stationMatchesRoster,
} from './publicServiceEvent.js';

const GPX = `<?xml version="1.0"?>
<gpx version="1.1">
  <wpt lat="39.01" lon="-84.5"><name>Water 1</name></wpt>
  <wpt lat="39.02" lon="-84.5"><name>Mile 7</name></wpt>
  <trk><name>Flying Pig</name><trkseg>
    <trkpt lat="39.0" lon="-84.5"></trkpt>
    <trkpt lat="39.01" lon="-84.5"></trkpt>
    <trkpt lat="39.02" lon="-84.5"></trkpt>
  </trkseg></trk>
  <trk><name>shortcut</name><trkseg>
    <trkpt lat="39.0" lon="-84.5"></trkpt>
    <trkpt lat="39.001" lon="-84.5"></trkpt>
  </trkseg></trk>
</gpx>`;

const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <Placemark><name>Med Tent 3</name>
      <Point><coordinates>-84.5,39.01,0</coordinates></Point>
    </Placemark>
    <Placemark><name>Course</name>
      <LineString><coordinates>-84.5,39.0,0 -84.5,39.01,0 -84.5,39.02,0</coordinates></LineString>
    </Placemark>
  </Document>
</kml>`;

afterEach(() => {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem('openhamclock_mapSettings');
  resetPublicServiceCache();
});

describe('parseCourseText', () => {
  it('reads the longest GPX track and named waypoints', () => {
    const course = parseCourseText(GPX, 'flying-pig.gpx');
    expect(course.name).toBe('Flying Pig');
    expect(course.points.length).toBe(3);
    expect(course.points[0]).toMatchObject({ lat: 39, lon: -84.5, distM: 0 });
    expect(course.totalM).toBeGreaterThan(2000);
    expect(course.checkpoints.map((c) => c.name)).toEqual(['Water 1', 'Mile 7']);
    const water = course.checkpoints[0];
    expect(water.distM).toBeGreaterThan(1000);
    expect(water.distM).toBeLessThan(course.totalM);
  });

  it('reads a namespaced KML line and point placemarks', () => {
    const course = parseCourseText(KML, 'course.kml');
    expect(course.points).toHaveLength(3);
    expect(course.checkpoints.map((c) => c.name)).toEqual(['Med Tent 3']);
  });

  it('connects named waypoints when a file has no track', () => {
    const only = `<?xml version="1.0"?><gpx>
      <wpt lat="39.0" lon="-84.5"><name>Start</name></wpt>
      <wpt lat="39.02" lon="-84.5"><name>Finish</name></wpt>
    </gpx>`;
    const course = parseCourseText(only, 'aids.gpx');
    expect(course.points).toHaveLength(2);
    expect(course.checkpoints).toHaveLength(2);
  });

  it('rejects a file that is not a course', () => {
    expect(() => parseCourseText('<html></html>')).toThrow(/not-course/);
    expect(() => parseCourseText('')).toThrow(/empty/);
    expect(() => parseCourseText(`<gpx><trk><trkseg><trkpt lat="1" lon="2"/></trkseg></trk></gpx>`)).toThrow(
      /no-route/,
    );
  });

  it('simplifies a track denser than the storage cap', () => {
    const pts = [];
    for (let i = 0; i < 4000; i++) pts.push(`<trkpt lat="${39 + i * 0.0001}" lon="-84.5"/>`);
    const course = parseCourseText(`<gpx><trk><trkseg>${pts.join('')}</trkseg></trk></gpx>`, 'dense.gpx');
    expect(course.points.length).toBeLessThanOrEqual(2000);
    expect(course.points[0].lat).toBeCloseTo(39, 4);
    expect(course.points.at(-1).distM).toBe(course.totalM);
    expect(course.totalM).toBeGreaterThan(course.points[1].distM);
  });
});

describe('snapToCourse', () => {
  const course = () => parseCourseText(GPX, 'flying-pig.gpx');

  it('pulls a fix within 200 ft onto the route and reports the mile', () => {
    // ~35 m east of the middle vertex. 0.0004° lon at lat 39 ≈ 34.6 m.
    const snap = snapToCourse(39.01, -84.4996, course(), DEFAULT_SNAP_M);
    expect(snap).not.toBeNull();
    expect(snap.lon).toBeCloseTo(-84.5, 4);
    expect(snap.lat).toBeCloseTo(39.01, 3);
    expect(snap.offRouteM).toBeLessThan(DEFAULT_SNAP_M);
    expect(snap.offRouteM).toBeGreaterThan(10);
    expect(snap.progress).toBeGreaterThan(0.4);
    expect(snap.progress).toBeLessThan(0.6);
    expect(formatProgress(snap.distM, course().totalM, 'imperial')).toMatch(/mi/);
    expect(formatOffset(snap.offRouteM, 'imperial')).toMatch(/ft/);
  });

  it('leaves a fix in a field 200 m away unsnapped', () => {
    expect(snapToCourse(39.01, -84.497, course(), DEFAULT_SNAP_M)).toBeNull();
  });

  it('does nothing when the mode has no course', () => {
    expect(snapToCourse(39, -84, null, 61)).toBeNull();
  });
});

describe('roster and presentAprsStations', () => {
  const roster = [
    { call: 'W8ABC', name: 'Sweep 1' },
    { call: 'W8DEF-9', name: 'Bike 3' },
  ];

  it('matches a base call to every SSID and an SSID only to itself', () => {
    expect(rosterEntryFor({ call: 'W8ABC', ssid: 'W8ABC-5' }, roster)?.name).toBe('Sweep 1');
    expect(rosterEntryFor({ call: 'W8DEF', ssid: 'W8DEF-9' }, roster)?.name).toBe('Bike 3');
    expect(stationMatchesRoster({ call: 'W8DEF', ssid: 'W8DEF-1' }, roster)).toBe(false);
    expect(normalizeEventCall('w8abc-9')).toBe('W8ABC-9');
    expect(normalizeEventCall('EMCOMM')).toBeNull();
  });

  it('is a no-op while the mode is off', () => {
    const stations = [{ call: 'W8ABC', ssid: 'W8ABC-5', lat: 1, lon: 2 }];
    expect(presentAprsStations(stations, { enabled: false, roster, rosterOnly: true })).toBe(stations);
  });

  it('keeps only the roster, labels the tactical name, and snaps onto the course', () => {
    const course = parseCourseText(GPX, 'flying-pig.gpx');
    const stations = [
      { call: 'W8ABC', ssid: 'W8ABC-5', lat: 39.01, lon: -84.4996, course: 90 },
      { call: 'K0ZZZ', ssid: 'K0ZZZ', lat: 39.01, lon: -84.5 },
    ];
    const shown = presentAprsStations(stations, {
      enabled: true,
      rosterOnly: true,
      snapEnabled: true,
      snapThresholdM: DEFAULT_SNAP_M,
      roster,
      course,
    });
    expect(shown).toHaveLength(1);
    expect(shown[0].tacticalName).toBe('Sweep 1');
    expect(shown[0].mapLabel).toBe('Sweep 1');
    expect(shown[0].lon).toBeCloseTo(-84.5, 4);
    expect(shown[0].rawLon).toBeCloseTo(-84.4996, 4);
    expect(shown[0].course).toBe(90);
    expect(shown[0].courseSnap.offRouteM).toBeGreaterThan(0);
  });

  it('shows nobody when roster-only is on and the roster is empty', () => {
    expect(
      presentAprsStations([{ call: 'W8ABC', lat: 1, lon: 2 }], {
        enabled: true,
        rosterOnly: true,
        roster: [],
        snapEnabled: false,
        course: null,
      }),
    ).toEqual([]);
  });
});

describe('course geometry helpers', () => {
  it('places a mile tick on a course longer than a mile and splits the antimeridian', () => {
    const course = parseCourseText(GPX, 'flying-pig.gpx');
    expect(course.totalM).toBeGreaterThan(1609);
    const ticks = courseTicks(course, 'imperial');
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks[0].label).toBe('1');
    expect(
      courseRuns([
        { lon: 179, lat: 0 },
        { lon: 178, lat: 0 },
        { lon: -179, lat: 0 },
        { lon: -178, lat: 0 },
      ]),
    ).toHaveLength(2);
  });
});

describe('storage', () => {
  it('stays off and empty until an operator imports a course', () => {
    expect(readPublicService().enabled).toBe(false);
    expect(readPublicService().course).toBeNull();
    expect(getPublicServiceState().snapThresholdM).toBe(DEFAULT_SNAP_M);
  });

  it('persists the course, turns the mode on, and clears it again', () => {
    const saved = importCourseText(GPX, 'flying-pig.gpx');
    expect(saved.enabled).toBe(true);
    expect(saved.course.name).toBe('Flying Pig');
    resetPublicServiceCache();
    expect(readPublicService().course.checkpoints).toHaveLength(2);
    const layers = JSON.parse(localStorage.getItem('openhamclock_mapSettings')).layers['public-service'];
    expect(layers.enabled).toBe(true);

    const withRoster = savePublicService({
      eventName: 'Flying Pig',
      roster: [{ call: 'w8abc', name: 'Sweep 1' }, { call: 'nope' }],
      snapThresholdM: 10,
      rosterOnly: true,
    });
    expect(withRoster.roster).toEqual([{ call: 'W8ABC', name: 'Sweep 1' }]);
    expect(withRoster.snapThresholdM).toBe(15);
    expect(withRoster.eventName).toBe('Flying Pig');

    clearCourse();
    expect(getPublicServiceState().course).toBeNull();
    expect(getPublicServiceState().enabled).toBe(true);
    setPublicServiceEnabled(false);
    expect(getPublicServiceState().enabled).toBe(false);
    expect(JSON.parse(localStorage.getItem('openhamclock_mapSettings')).layers['public-service'].enabled).toBe(false);
  });
});
