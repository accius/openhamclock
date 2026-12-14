# Public-service event mode

Design for [#1249](https://github.com/accius/openhamclock/issues/1249), from Michael's note on [#1237](https://github.com/accius/openhamclock/issues/1237): a course overlay with tactical station names, a way to see only the stations working the event, and snap-to-route so GPS error does not park a sweep vehicle in an alley.

The mode is optional and **off** until an operator turns it on. A fresh install shows no course and does not filter APRS.

## User flow

1. Open **Public Service** (Dockable panel picker, Modern sidebar once **Settings → Display → Sidebar panels** shows it, or the **Event** button on Classic and EmComm).
2. Turn it **On** and, if you want, name the event.
3. Import a `.gpx` or `.kml` file. The longest track or line is the course. Named waypoints and KML point placemarks become aid stations under those names (Water 1, Mile 7, First Aid 12, Med Tent 3). You can add or remove a station by hand.
4. Add participating callsigns and an optional tactical name. **Map shows only these stations** limits the map to that roster.
5. Leave **Snap APRS onto the course** on (the default once the mode is on). Trackers inside the threshold are drawn on the route. The popup and the panel list show progress along the course and how far the raw GPS fix was.

Importing a course turns the mode on. Clearing the course keeps the roster. Turning the mode off hides the line and stops snapping and filtering; the file remains stored.

## Data model

Stored in `localStorage` under `openhamclock_publicServiceEvent` (the same per-browser settings family as the rest of the UI, included in settings sync on a self-hosted install). Shape:

| Field            | Meaning                                                                                 |
| ---------------- | --------------------------------------------------------------------------------------- |
| `enabled`        | Master switch. Default `false`.                                                         |
| `eventName`      | Free-text label.                                                                        |
| `rosterOnly`     | When true, the map drops stations that are not on the roster. Default `false`.          |
| `snapEnabled`    | Snap fixes that are close to the line. Default `true` (no effect until the mode is on). |
| `snapThresholdM` | Distance in metres. Default **61** (200 ft). Clamped to 15–500 m.                       |
| `roster[]`       | `{ call, name }`. `name` is the tactical name. At most 200 entries.                     |
| `course`         | `null`, or the imported geometry below.                                                 |

`course`:

| Field           | Meaning                                                                                                                                                           |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`          | Track name, or the file name.                                                                                                                                     |
| `sourceName`    | Original filename.                                                                                                                                                |
| `points[]`      | `{ lat, lon, distM }` along the line. `distM` is cumulative metres from the start. At most 2000 points; denser files are resampled without moving the mile marks. |
| `checkpoints[]` | `{ id, name, lat, lon, distM }`. `distM` is the along-course progress of a named station, or `null` when it sits more than 5 km from the line. At most 200.       |
| `totalM`        | Length of the course in metres.                                                                                                                                   |

A callsign with no SSID matches every SSID of that station. An entry with an SSID matches only that full address. Tactical names are the labels on the map; the APRS list keeps the callsign.

The stored JSON is capped (~180 KB) so a self-hosted settings sync cannot grow without a bound. Parsing happens in the browser. There is no new server route and the hosted process does not see the file.

## Snap to route

For each APRS position, project the course into local metres (equirectangular, using the course latitude) and find the closest point on any segment.

- If that distance is **greater than the threshold**, the station stays where the GPS said.
- If it is **inside the threshold**, the marker moves to the closest point. `rawLat` / `rawLon` keep the original fix. APRS `course` (the bearing) is not touched.
- **Progress** is `distM / totalM`. The popup and the panel show it as miles or kilometres (the operator's distance unit) and as a percent of the course, plus the offset of the raw fix ("GPS 115 ft off").

The default threshold is the 200 ft Michael described. It is editable. A fix in a field well beyond that stays off the route.

## Where it renders

- **Flat map** (Mercator and azimuthal): the `public-service` layer draws the line in `--accent-amber`, mile or kilometre ticks, and checkpoint labels in `--accent-green`. Turning the event on enables the layer; turning it off disables it.
- **3D globe**: the same vertices are a native polyline at marker altitude, with checkpoint names. The globe's shared overlay texture is far too coarse for a city course, so the line is not painted there.
- **APRS markers** on all three projections use the snapped position and the tactical name. While the mode is off, the station list passed to the map is unchanged. Modern and Classic do not plot APRS until the mode is on; Dockable, EmComm, and Mobile already do, and then gain snap and the roster filter.

On the EmComm layout, **EmComm only** still keeps event-roster stations (the same way it keeps net-roster stations), so a sweep vehicle with an ordinary APRS symbol is not dropped. **Map shows only these stations** then limits the map to the event roster.

## Left out

- KMZ (zipped KML). Export GPX or plain KML.
- A shared course for every operator on a hosted server. Each browser keeps its own file.
- Dragging the line, or clicking the map to drop a station.
- Changing positions inside the APRS station list. The list stays the GPS fix; the map and this panel show the snapped position.
