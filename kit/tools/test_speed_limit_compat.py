import copy
import json
from pathlib import Path
import tempfile

from build import manifest_for, portable_manifest, fit_to_unit

spec = json.loads((Path(__file__).resolve().parents[2] / 'apps/speed_limit/app.json').read_text())
full = manifest_for(copy.deepcopy(spec))
iface = 'de.bmw.infrastructure.VehicleInformation'
assert full['proxies'][iface]['attributes'] == {'statusGearboxDrive': 'rs', 'DataPowerTrain2': 'rs'}
portable = portable_manifest(copy.deepcopy(full), 'speed_limit')
attrs = portable['proxies'][iface]['attributes']
assert attrs == {'statusGearboxDrive': 's', 'DataPowerTrain2': 's'}
comparison = copy.deepcopy(full)
comparison['proxies'][iface]['attributes'] = attrs
assert portable == comparison
assert portable_manifest(copy.deepcopy(full), 'other') == full
with tempfile.TemporaryDirectory() as folder:
    catalog = Path(folder) / 'catalog.json'
    catalog.write_text(json.dumps({'interfaces': {iface: {'fields': {
        name: {'notifier': 1} for name in attrs
    }}}, 'instanceIDs': {iface: {'1': 1}}}))
    fitted, absent = fit_to_unit(copy.deepcopy(full), [iface], str(catalog))
    assert fitted == portable
    assert len(absent) == 2
    fitted, absent = fit_to_unit(copy.deepcopy(portable), [iface], str(catalog))
    assert fitted == portable and not absent
print('PASS Speed Limit subscription-only compatibility')
