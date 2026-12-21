# iDrive 7 custom apps

Four apps for BMW iDrive 7 head units (MGU), installed through the [MGU Store](https://github.com/robertnisipeanu/mgu-store). They run on the app runtime and GPU renderer from [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps).

| App | Version | Internet | Reads from the car |
| :--- | :---: | :---: | :--- |
| [Spotify](#spotify) | 2.0.0 | Yes | Nothing |
| [M-Copilot](#m-copilot) | 2.0.0 | Yes | Driving signals, service list, fault memory (read-only) |
| [Speed Limit PL](#speed-limit) | 1.0.47 | Yes | Position, speed and power state; manual parked audio tests |
| [MGU Audio Test](#mgu-audio-test) | 0.1.0 | No | Speed, selector and audio routes |

## Install

1. In the car, open **MGU Store > Sources > Add source** and enter `hexlay/idrive7-custom-apps`.
2. For Spotify and M-Copilot, add `cauliflowermossgrape/idrive7-apps` as a source too, and install the renderer (`idrive7-renderd`) and the controller gate (`mgu-inputgate`) from it. Most cars that run these apps already have them. Speed Limit needs neither.
3. Install the apps. New versions show up in the store.

Spotify and M-Copilot need the store's internet uplink: a phone hotspot, a USB-tethered phone, an LTE stick or a USB Ethernet adapter.

On older firmware (such as MainApp 6.5.5) the store leaves out any vehicle signal the head unit doesn't know, so the apps still install. The app's log lists what was left out.

## Spotify

![Spotify](docs/screenshots/spotify.png)

Control Spotify Connect and browse your playlists and liked songs on the central display in the **Afterglow** cockpit interface (60 fps full-screen GPU).

- **Playlists & Liked Songs:** Cover-art playlist cards, editorial headers with one-tap **Play** and **Shuffle**, two-line track rows with album art, a two-column **Liked Songs** grid, and an ambient-tinted mini player dock.
- **Now Playing:** Blurred cover-art backdrop, seek bar, shuffle, repeat, like, and a 3D depth **Up Next** cover queue. Playback control needs Spotify Premium.
- **Connect:** Pair by scanning the QR code on the Connect tab and signing in to Spotify on your phone, and switch between Spotify Connect devices. Disconnect from the phone too.
- **Demo mode:** Plays built-in sample tracks with generated artwork without an account.
- **Settings:** Inline segmented controls for playback mode (Online / Demo) and playback sync rate (1–10 s).

| Now Playing | Liked Songs |
| :---: | :---: |
| ![Spotify Now Playing](docs/screenshots/spotify_now_playing.png) | ![Spotify Liked Songs](docs/screenshots/spotify_liked.png) |
| **Connect & pairing** | **Settings** |
| ![Spotify Connect](docs/screenshots/spotify_connect.png) | ![Spotify Settings](docs/screenshots/spotify_settings.png) |

## M-Copilot

![M-Copilot](docs/screenshots/m_copilot.png)

An AI co-driver in the **Afterglow** cockpit interface that answers with your car's own data: live readings, warning messages, the service list, the fault memory with BMW's fault descriptions, and a read of the engine computer (boost, intake air, load, timing, fuel pressure, gearbox oil, misfires).

- **Answer & 3D telemetry:** Clean answer view paired with a live 3D extruded history ribbon for **Oil**, **Coolant**, **Boost**, and **12 V battery** with peak/delta tracking and operating limits.
- **Topics & custom questions:** 24 categorized topics across Check, Drive, Perform, and Know-how (with `ECU SCAN` indicators for fault-reading prompts), plus an on-screen keyboard with quick presets.
- **Driving safety:** While the car is moving, answers are shorter in larger text and typing is locked; topics and follow-up chips still work, and a half-typed question is kept for when you stop.
- **Data check:** Two-zone telemetry coverage console showing live readiness across Car & links, Live signals, and Engine computer, with manual **Read engine** and **Read fault memory** triggers.
- **Connect:** Scan the QR code from your phone to choose Gemini, Claude, OpenAI, Groq, or OpenRouter, enter your API key, and set your car profile (model, tune, mods) and answer language.
- **Strictly read-only:** Enforced at the diagnostic transport layer — fault memory and engine values are read-only (no fault clearing or ECU writes are possible) and never read while the engine is starting or stopping. Nothing runs while the app is off screen.

| Topics | Your own question |
| :---: | :---: |
| ![M-Copilot Topics](docs/screenshots/m_copilot_topics.png) | ![M-Copilot Keyboard](docs/screenshots/m_copilot_keyboard.png) |
| **Data check** | **Connected** |
| ![M-Copilot Data Check](docs/screenshots/m_copilot_data_check.png) | ![M-Copilot Connected](docs/screenshots/m_copilot_connected.png) |
| **Phone page QR** | |
| ![M-Copilot Pairing](docs/screenshots/m_copilot_pairing.png) | |

The screenshots are from the browser emulator with its sample B58.

## Speed Limit

[Polska offline i ostrzeżenia OPP](kit/tools/poland/README.md)

1.0.47: prebuilt packages use subscriptions for selector fields on older ID7 units. On-unit builds retain firmware-specific fitting. Manual audio testing still requires confirmed Park and speed; unavailable selector data keeps that test disabled.

![Speed Limit](docs/screenshots/speed_limit.png)

> [!NOTE]
> **Georgia only.** The app ships with an offline OpenStreetMap map of Georgia and Georgia's default limits.
> Tested in the car (G15, HU_MGU_01 030_016_002) and it works.

> [!CAUTION]
> ### The limits come from OpenStreetMap and some are wrong or out of date. Always follow the signs on the road.

The speed limit of the road you're on, on the head-up display and on the cluster's phone map, worked out offline.
No internet, no BMW map, and nothing is sent to the car: it only reads the car's position, speed and power state.

- **Page** laid out like Maps on cluster's: Show on (Cluster, HUD, both, Off), red sign over the limit (+5 to +20
  km/h), what to show when there's no limit (nothing or ---), speed cameras, and size and position for each sign.
- **Speed cameras:** a camera ahead on your road within 400 m adds a pill with the distance to the sign.
- **Roads without a limit** show Georgia's legal default with a grey ring: 60 in a settlement, 90 outside, 110 on
  motorways (not their ramps), 20 in living streets.
- **Correct a wrong limit in the car:** on the road, pick its real limit under **This road > Correct its limit**. It
  covers that OpenStreetMap road (both directions, unless the map gives them different limits) and nothing past it,
  is kept by app updates and new maps, and goes by itself once OpenStreetMap has the same limit. **Undo** and
  **Clear all** are there too.
- **Report a problem without SSH:** the drive log (on by default) notes each road and limit change with its place.
  **Show the log as QR codes** puts it on screen, with your corrections: photograph the codes and attach them to a
  [Speed Limit issue](https://github.com/hexlay/idrive7-custom-apps/issues/new?template=speed_limit.yml).
- **A fresh map every month:** OpenStreetMap is read again on the 2nd of each month; when a road, limit or camera
  changed, a new version comes to the MGU Store. Corrections sent in are fixed in OpenStreetMap by a person (never
  from the car), reach every car with the next map, and the car's own correction then goes by itself.
- **Starts with the car and draws no power parked:** stopped, locked or Off, it drops its subscriptions, closes the
  map and gives the displays back. About 1 MB of memory; wakes twice a second while driving, never while parked.
- Needs **cluster-render** (comes with Maps on cluster from `robertnisipeanu/idrive-apps`) for the HUD and cluster.

| Show on | Red sign over the limit |
| :---: | :---: |
| ![Speed Limit show on](docs/screenshots/speed_limit_show_on.png) | ![Speed Limit over the limit setting](docs/screenshots/speed_limit_overspeed.png) |
| **HUD settings** | **Show on: Cluster** (the HUD settings greyed) |
| ![Speed Limit HUD settings](docs/screenshots/speed_limit_hud_settings.png) | ![Speed Limit cluster only](docs/screenshots/speed_limit_cluster_only.png) |
| **Cluster settings** | |
| ![Speed Limit cluster settings](docs/screenshots/speed_limit_cluster_settings.png) | |
| **Speed cameras** | |
| ![Speed Limit speed cameras](docs/screenshots/speed_limit_cameras.png) | |
| **When there's no limit** | **The signs** |
| ![Speed Limit when there's no limit](docs/screenshots/speed_limit_nolimit.png) | ![Speed Limit signs](docs/screenshots/speed_limit_signs.png) |
| **This road** (corrected to 50 km/h) | **The log as QR codes** |
| ![Speed Limit this road](docs/screenshots/speed_limit_road.png) | ![Speed Limit QR log](docs/screenshots/speed_limit_qr.png) |
| **Head-up display** (black is see-through) | **Cluster, over the phone map** |
| ![Speed Limit on the HUD](docs/screenshots/speed_limit_hud.png) | ![Speed Limit on the cluster](docs/screenshots/speed_limit_cluster.png) |

Screenshots are from the emulator; the HUD and cluster pictures are the layers the app sends, not photos. Map data © OpenStreetMap
contributors, [ODbL](https://opendatacommons.org/licenses/odbl/1-0/) (`apps/speed_limit/georgia.pack`, from
Geofabrik's Georgia extract).

## Phone pages

The pairing pages ([My cars](https://hexlay.github.io/idrive7-custom-apps/)) can be added to the home screen as an app called **iDrive Apps**: on iPhone use Safari's **Share > Add to Home Screen**, on Android Chrome's **Install app**.

New phone or cleared browser? Scan **Show QR for the phone page** on the app's Connect tab to get the car back.

## Privacy

- Keys and Spotify logins go from the phone to the car through the public relay `ntfy.sh`, end-to-end encrypted (AES-256-GCM) with a key that exists only in the car's QR code. Old or repeated messages are rejected. See [`kit/runtime/link_crypto.js`](kit/runtime/link_crypto.js).
- On the car they are stored in the app's data folder, readable only by that app. This repository contains no keys or secrets.
- Every request that carries a key checks the server's certificate.

## When an app says it's offline

If the store shows **Online** but an app doesn't, look at the `uplink:` line near the top of the app's log (`<app>.log` in its data folder):

- `lease <ip> via <interface>`: the app is routed, the problem is somewhere else.
- `no lease ... not routed`: reinstall the app from the store.
- `no lease ... uplink offline or not installed`: connect the store to a network first.

## Development

- `python3 kit/tools/build.py <app_id>` builds `dist/<app_id>@<version>.mgu`. It needs `oap-sdk`, extracted from your own head unit with `kit/tools/extract_sdk.js`.
- `node kit/tools/emu.js <app_id>` runs an app in the browser emulator. Add `--car b58` or `--car n63` for a sample car.
- The tests are in `kit/tools/test_*.js` and run in CI on Node 8.9.4 and 8.16.2, the versions on the head units.
- Speed Limit's map: `python3 kit/tools/pack_sli.py georgia-latest.osm.pbf -o apps/speed_limit/georgia.pack` (a
  Geofabrik extract, `https://download.geofabrik.de/europe/georgia/georgia-latest.osm.pbf`; about a minute).
  `node kit/tools/test_speed_limit.js` replays drives through Tbilisi on it; after a build,
  `node kit/tools/test_speed_limit_power.js` checks its wake-ups from start-up to parked. Wrong limits are fixed in
  OpenStreetMap and come in with the next map, never by editing the pack.
- The monthly map: `.github/workflows/speed_limit_map.yml` (also **Actions > Speed Limit map > Run workflow**)
  builds it again, compares it (`kit/tools/sli_diff.py old.pack new.pack`), tests it and pushes a new version
  (`kit/tools/bump_version.py speed_limit`) only when a road, limit or camera changed.
- Speed Limit's QR log: `pip install zxing-cpp pillow`, then `python3 kit/tools/qrlog_decode.py photos/` prints the
  log from the photos (the format of idrive7-apps' QR log). With `--osm` it prints the drivers' corrections as roads
  to check and fix in OpenStreetMap, with links to each road and the editor and the tag to set; it also takes a
  decoded log or the car's `corrections.json`.

For the platform itself (signals, renderer, controller input, deploying over SSH) see [idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps).

## Credits and license

Built on [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) (MIT): the runtime, renderer, vehicle signals and diagnostics transport. M-Copilot also uses its fault-text database (`dtc_db.pack`) and the engine and battery identifier tables from its M Vitals and eDrive apps. The [MGU Store](https://github.com/robertnisipeanu/mgu-store) is by Robert Nisipeanu.

Released under GPL-3.0-or-later ([`LICENSE`](LICENSE)). The MIT notice of idrive7-apps is kept in [`LICENSE.MIT`](LICENSE.MIT) and ships with every app package. `kit/renderd` keeps its own licence files.

Not affiliated with or endorsed by BMW AG.

For TomTom configuration while parked, save only the API key in `tomtom-key.txt` at the root of a USB stick, insert it into the head unit, and select **Import tomtom-key.txt from USB**. The app copies the key to its private data directory; remove the file from the stick after a successful import.

Speed Limit also supports **Show phone link (no QR)**: the two lines form a 32-digit hexadecimal one-time code, valid for three minutes while parked with the menu open. The phone link derives its channel and encryption key using SHA-256 of `speed-limit/channel/` and `speed-limit/key/` followed by the lowercase code; the channel uses the first 24 hex digits with the `bmw_copilot_` prefix. Treat the temporary code as private.

The same button shows the complete pairing URL in the main menu, followed by short consecutive lines for displays that cut long text. Join those lines without spaces and open the URL on the phone. The existing two-line code is still available. Keep the menu open while pairing; the link disappears when the session ends.

Speed Limit displays explicit `maxspeed=none` as the no-numeric-limit sign and a supported single `maxspeed:conditional` rule beside the base limit (WET, RAIN, SNOW, FOG or a daily time range), including directional and legacy wet tags. Complex conditions remain unknown, not unconditional limits. Hybrid prefers matched offline special rules over the numeric TomTom result. Offline packs cover Alsace and the installed regional extracts for Franche-Comte, Western Switzerland and the Northern French Alps. Coverage and road matching are shown separately in the app menu. TomTom diagnostics report DNS, TLS, HTTP and session counters. The drive log can be displayed as QR codes while parked; it includes location history and should be shared privately. Parked previews are marked TEST and expire after eight seconds. Rebuild the map for live special-sign data; old packs remain readable.

The Alpine trip map build adds regional extracts for western Switzerland, Franche-Comte and the northern French Alps, alongside Alsace. The extracts retain local roads within their selected areas; total committed map data is capped at 32 MB. The trip map build includes OSM speed-camera data in each region. The update is published only after the new maps pass validation.

Enable Speed cameras > Warn for the amber distance badge. The number of imported OSM camera entries is shown in settings, not an estimate of real-world coverage. Parked camera previews are marked TEST.

For QR-free Speed Limit pairing, open the dedicated `docs/speed-limit.html` page on this fork's GitHub Pages site (enable Pages for this branch, `/docs`, if needed). Enter the two code lines as one 32-character code, or paste the complete fallback link; paste the TomTom key into the page, not into GitHub. It encrypts the key in the phone browser and sends only ciphertext through ntfy. The app must remain open and parked. The page never stores the API key. Sign digits use the existing high-resolution bold numeric atlas.

Speed Limit can read the independent Lufop European camera database from a bundled `lufop-cameras.pack` or from a parked USB import. Its search is independent of OSM road matching and internet access. Enable Speed cameras > Warn; possible/historical locations are opt-in and marked `?`. Camera positions are approximate and do not determine the road speed limit. Data: Lufop.net and OpenStreetMap contributors — ODbL 1.0. See [Lufop database](SPEED-LIMIT-LUFOP.md).

## MGU Audio Test

Parked-only manual audio routing diagnostics. Test OAPGenericOverlay and OAPGenericInterrupt using playFile followed by a confirmed temporary connection to MediaSink_Front. OAPGenericMedia is tested only with an idle front sink, connecting before playFile. The app never changes volume, edits system files, or disconnects a pre-existing route. It stops its own player and releases only a confirmed connection, records the observed player state, and accepts a manual listening result. An uncertain cleanup blocks additional playback tests until the app restarts. No background playback. Both short tones are original synthesized samples; no Waze or Yanosik assets. Interface behavior references: [Active Sound](https://github.com/NamelsMissing/mgu-apps/blob/main/apps/active_sound/README.md), [MGU Media Client](https://github.com/leschi/mgu-media-client). Player state is not proof of audible output. See the app log and audio-results.jsonl for reports.

Speed Limit 1.0.38 includes the manual **Camera sound test (parked)** submenu. Audio probes and park subscriptions are started only in that submenu. Overlay and Interrupt use playFile followed by a confirmed temporary audio connection; Media requires an idle front sink. Closing the submenu or leaving P cancels the test. No automatic camera sound is enabled, and road matching and camera detection are unchanged. Test results are written to the existing Speed Limit log and audio-results.jsonl.

Speed Limit 1.0.39 accepts both AudioManager connection-list field names (`listConnections` and `listMainConnections`), validates returned IDs, and shows the last audio test stage and discovered OAP channels. Invalid routing replies still block playback.

Speed Limit 1.0.40 waits for audio services and verifies asynchronous audio-route release. If release is uncertain, a parked recovery button retries only the confirmed owned connection, never existing CarPlay or other routes. A separate listening verdict records ducking without an audible tone.

Speed Limit 1.0.41 plays the same tested MP3 double beep through Overlay when a real camera warning first appears while moving. Camera sound defaults on and can be disabled. Recent camera coordinates suppress repeats for two minutes within 50 ground metres, including OSM/Lufop source changes. The manual sound-test menu shares the same audio player and release lock; automatic playback is paused there. No Media or Interrupt fallback is attempted automatically. Detection geometry and map data are unchanged.

Speed Limit 1.0.42 adds Camera warning distance (300/400/500/600/800/1000 m), default 600 m, applied to both OSM and Lufop and saved with the app settings. The existing Overlay alert follows the detected camera and is unchanged. The distance is a forward projection, not a routed driving distance. Camera pill sizing also accommodates four-digit distances.

Speed Limit 1.0.43 bundles five Polish Zuzanna alerts (HeyGen stock voice, 1.1x speed). Camera sound offers Off, Beep, and Zuzanna PL; previously disabled sound stays disabled. Warning volume adjusts sample amplitude only (25/50/75/100%, default 75%). The default is voice. Known Lufop red-light and section cameras have dedicated alerts; generic OSM uses speed-camera voice; possible locations are never announced as confirmed police. The police clip is available for parked preview and future verified live data only. Overlay playback uses stereo 44.1 kHz PCM WAV with a short lead-in and duration-aware cleanup. Map data and visual warning distances are unchanged.

Speed Limit 1.0.44 adds opt-in experimental Blitzer live support. When enabled with camera warnings, the app requests a coarse local map bounding box while moving, at most once per minute, from the public map endpoint, subject to provider terms and local laws. No account credentials or exact GPS point are sent; the approximate search area and connection IP are visible to the provider. Only recent supported community reports are accepted, with a two-minute in-memory cache; unknown types and clusters are ignored. Police reports use the possible-control voice, not a confirmed-police claim. Network failure leaves offline OSM/Lufop unaffected; access denial stops requests until disabled/re-enabled. No retry bypass, report uploads, or persisted live dataset. The integration is disabled by default; enable only with permission to use the service this way. Reference schema: somansch/blitzer. Real head-unit connectivity and report coverage are not yet validated.
