# Independent camera database — Lufop evaluation

The Lufop API documents JSON records containing `lat`, `lng`, `ID`, `type`, and optionally `pays` and other fields. A full export is advertised at https://lufop.net/full-access/. Standard CSV downloads require a free account: https://lufop.net/en/asc-and-csv-speed-camera-files/.

Download the actual export and inspect its format before importing. The tool currently accepts the documented JSON array, compact JSONC object, or CSV with named lat/lng columns. It does not guess the order of unnamed coordinates or the meaning of numeric type codes. Extract a ZIP locally before importing. If country codes are missing they remain UNKNOWN.

From the repository root:

```sh
python3 kit/tools/lufop_camera_import.py /path/to/export.json --packs apps/speed_limit/alsace.pack apps/speed_limit/franche-comte-trip.pack apps/speed_limit/switzerland-west.pack apps/speed_limit/alps-north.pack --output /tmp/lufop-normalized.json
```

The tool reports input counts, source types, country counts, records inside the installed OSM pack bounding boxes, and proximity to existing OSM cameras within 50 m. Proximity is only a comparison heuristic, not proof of identity. Regions are not full-country coverage; do not report missing OSM cameras outside them as gaps.

Lufop azimuth is camera orientation, not necessarily the travel direction; it is not imported as a direction filter. Static/mobile/section types must be verified on a real export before building the runtime pack. An old mobile location must not be presented as a live report.

Data: Lufop.net and OpenStreetMap contributors — ODbL 1.0 (https://opendatacommons.org/licenses/odbl/1-0/). Preserve attribution and comply with the database license before publishing derived data.

No external records are bundled by this commit. The MGU application and its version remain unchanged pending inspection of the actual data.

## Runtime pack (LFC1)

The app reads `lufop-cameras.pack` in its installed application directory or its private data directory. A user-imported pack takes precedence. Copy the validated file to the root of a USB stick and choose Import Lufop pack from USB while parked. The app validates the header, sorted coordinates, record count and file size before atomic installation. The bundle may instead be added at `apps/speed_limit/lufop-cameras.pack`, with a subsequent version bump for existing installations. No bundled data is included in this code commit.

The format is 12-byte little-endian header (`LFC1`, uint32 record count, uint32 JSON metadata length), metadata, then 12-byte records (`int32 x, int32 y` in decimetres Web Mercator, `uint8 kind, uint8 speed, 2 ASCII country bytes`). The generator must sort records by x, preserve source metadata, and mark the derived database ODbL 1.0. The app performs a binary search by x, then applies cross-track and forward-distance checks. Lufop has no reliable direction information, so parallel roads and opposite-direction cameras can yield false alerts. Possible locations (mobile, temporary, unknown, construction and special-purpose categories) are opt-in and marked `?`; they are not live events. Limits continue to come only from the existing OSM/TomTom engine.
