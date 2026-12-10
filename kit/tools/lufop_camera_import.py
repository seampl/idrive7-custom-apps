#!/usr/bin/env python3
import argparse
import csv
import json
import math
import struct
from collections import Counter, defaultdict
from pathlib import Path

ATTRIBUTION = 'Data: Lufop.net and OpenStreetMap contributors — ODbL 1.0'
LICENSE = 'https://opendatacommons.org/licenses/odbl/1-0/'
R = 6378137
CELL = 250


def read_rows(file):
    file = Path(file)
    with file.open(encoding='utf-8-sig', newline='') as f:
        if file.suffix.lower() == '.csv':
            dialect = csv.Sniffer().sniff(f.read(8192), delimiters=',;\t')
            f.seek(0)
            rows = csv.DictReader(f, dialect=dialect)
            if not {'lat', 'lng'} <= set(rows.fieldnames or []):
                raise ValueError('CSV must have named lat and lng columns; inspect the export first')
            return list(rows)
        data = json.load(f)
    if isinstance(data, dict) and isinstance(data.get('s'), list) and isinstance(data.get('d'), list):
        fields = data['s']
        if len(fields) != len(set(fields)) or any(len(row) != len(fields) for row in data['d']):
            raise ValueError('Invalid JSONC rows')
        data = [dict(zip(fields, row)) for row in data['d']]
    if not isinstance(data, list) or not all(isinstance(row, dict) for row in data):
        raise ValueError('Expected documented Lufop JSON/JSONC or named CSV')
    return data


def normalize(rows):
    records = []
    ids = {}
    repeated = 0
    for i, row in enumerate(rows, 1):
        try:
            lat, lon = float(row['lat']), float(row['lng'])
            if not (math.isfinite(lat) and math.isfinite(lon) and -85 <= lat <= 85 and -180 <= lon <= 180):
                raise ValueError('coordinate out of range')
        except (ValueError, TypeError, KeyError) as exc:
            raise ValueError('Invalid coordinates in record %d' % i) from exc
        country = str(row.get('pays') or '').upper().strip()
        if len(country) != 2 or not country.isascii() or not country.isalpha():
            country = 'UNKNOWN'
        record = dict(id=str(row.get('ID') or ''), lat=lat, lon=lon, country=country,
                      type=str(row.get('type') or ''), name=str(row.get('name') or ''),
                      subtype=str(row.get('typeradar') or ''), updated=str(row.get('update') or ''))
        if record['id']:
            previous = ids.get(record['id'])
            if previous is not None:
                if previous != record:
                    raise ValueError('Conflicting duplicate source ID: ' + record['id'])
                repeated += 1
                continue
            ids[record['id']] = record
        records.append(record)
    if not records:
        raise ValueError('No camera records')
    return records, repeated


def merc(lat, lon):
    return (R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)))


def ground_scale(y):
    return math.cos(2 * math.atan(math.exp(y / R)) - math.pi / 2)


def read_osm(file):
    with Path(file).open('rb') as f:
        head = f.read(16)
        if len(head) != 16 or head[:4] != b'SLIP':
            raise ValueError('Invalid Speed Limit pack: ' + str(file))
        ver, n = struct.unpack_from('<HH', head, 4)
        if ver != 1:
            raise ValueError('Unsupported pack version')
        sections = {}
        for _ in range(n):
            key, offset, length = struct.unpack('<4sII', f.read(12))
            sections[key] = (offset, length)
        def section(key):
            offset, length = sections[key]
            f.seek(offset)
            data = f.read(length)
            if len(data) != length:
                raise ValueError('Truncated section')
            return data
        meta = json.loads(section(b'META'))
        cameras = []
        if b'CAMS' in sections:
            raw = section(b'CAMS')
            count, = struct.unpack_from('<I', raw)
            if len(raw) != 4 + count * 12:
                raise ValueError('Invalid CAMS section')
            cameras = [(x / 10, y / 10) for x, y, _, _ in struct.iter_unpack('<iiH2x', raw[4:])]
        return meta, cameras


def compare(records, packs, distance=50):
    regions = []
    covered = defaultdict(Counter)
    all_cameras = set()
    for meta, cameras in packs:
        b = meta['bbox']
        lo, hi = merc(b[0], b[1]), merc(b[2], b[3])
        regions.append((meta['region'], lo, hi))
        all_cameras.update(cameras)
    grid = defaultdict(list)
    for x, y in all_cameras:
        grid[(math.floor(x / CELL), math.floor(y / CELL))].append((x, y))
    for record in records:
        x, y = merc(record['lat'], record['lon'])
        names = [name for name, lo, hi in regions if lo[0] <= x <= hi[0] and lo[1] <= y <= hi[1]]
        counter = covered[record['country']]
        if not names:
            counter['outside_pack_bbox'] += 1
            continue
        counter['inside_pack_bbox'] += 1
        radius = distance / ground_scale(y)
        nearby = any((a-x)**2 + (b-y)**2 <= radius**2
                     for i in range(math.floor((x-radius)/CELL), math.floor((x+radius)/CELL)+1)
                     for j in range(math.floor((y-radius)/CELL), math.floor((y+radius)/CELL)+1)
                     for a, b in grid.get((i, j), ()))
        counter['near_osm_camera' if nearby else 'no_near_osm_camera'] += 1
    return dict(covered)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('--packs', type=Path, nargs='+', required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    rows = read_rows(args.source)
    records, repeated = normalize(rows)
    packs = [read_osm(file) for file in args.packs]
    result = {
        'source': args.source.name,
        'input_records': len(rows),
        'normalized_records': len(records),
        'repeated_source_ids': repeated,
        'countries': dict(Counter(r['country'] for r in records)),
        'source_types': dict(Counter(r['type'] for r in records)),
        'osm_regions': [{'region': m['region'], 'camera_entries': len(c)} for m, c in packs],
        'proximity_50m_by_country': compare(records, packs),
        'note': 'Bounding boxes are not national coverage. Nearby coordinates do not prove identical cameras. Source types are not interpreted as live reports.'
    }
    args.output.write_text(json.dumps({'version': 1, 'attribution': ATTRIBUTION,
                                      'license': LICENSE, 'records': records},
                                     ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))


if __name__ == '__main__':
    main()
