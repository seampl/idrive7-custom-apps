# Speed Limit Alsace (experimental)

Based on hexlay's Speed Limit. The application is disabled by default and requires apps/speed_limit/alsace.pack. No pack is included in the initial source commit. Map data must be generated from Geofabrik's Alsace extract; OpenStreetMap contributors, ODbL 1.0. No guessing from Georgia's default limits, no cameras, no automatic fallback to an old sign. Numeric, non-conditional tags only. Outside coverage or when no usable fix or limit is available, show --- or nothing. Matching can still be wrong, notably at junctions. Always obey physical signs. Not tested on a vehicle; do not install until the map build and review are complete.

Build: python3 kit/tools/pack_sli.py alsace-latest.osm.pbf -o apps/speed_limit/alsace.pack --region 'Alsace (explicit limits only)'
Check: node kit/tools/test_speed_limit_alsace.js apps/speed_limit/alsace.pack
Remove georgia.pack from this branch after generating the regional map.
