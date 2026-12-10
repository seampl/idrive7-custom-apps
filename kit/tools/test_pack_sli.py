#!/usr/bin/env python3
"""test_pack_sli.py - pack_sli.py's tag reading: maxspeed values, per-direction limits, one-way roads, road classes.

    python3 kit/tools/test_pack_sli.py
"""
import os
import sys
import subprocess
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pack_sli as P  # noqa: E402

fails = 0


def check(got, want, what):
    global fails
    ok = got == want
    print(('ok   ' if ok else 'FAIL ') + what + ('' if ok else ': got %r, want %r' % (got, want)))
    if not ok:
        fails += 1


# maxspeed values
check(P.parse_limit('50'), (50, P.SRC_NUM), 'a number')
check(P.parse_limit(' 60 '), (60, P.SRC_NUM), 'spaces')
check(P.parse_limit('30 mph'), (48, P.SRC_NUM), 'mph to km/h')
check(P.parse_limit('50;70'), (50, P.SRC_NUM), 'several values: the first')
check(P.parse_limit('GE:urban'), (60, P.SRC_ZONE), 'GE:urban zone')
check(P.parse_limit('GE:rural'), (90, P.SRC_ZONE), 'GE:rural zone')
check(P.parse_limit('GE:motorway'), (110, P.SRC_ZONE), 'GE:motorway zone')
check(P.parse_limit('RU:living_street'), (20, P.SRC_ZONE), 'living street zone (any country)')
check(P.parse_limit('signals'), (0, P.SRC_VAR), 'variable signs')
check(P.parse_limit('none'), (0, P.SRC_NONE), 'none: nothing usable')
check(P.parse_limit('GE:trunk'), (0, P.SRC_NONE), 'an unknown zone')
check(P.parse_limit('3'), (0, P.SRC_NONE), 'too low')
check(P.parse_limit('500'), (0, P.SRC_NONE), 'too high')
check(P.parse_limit(''), (0, P.SRC_NONE), 'empty')

# per direction
check(P.limits({'maxspeed': '60'}), (60, P.SRC_NUM, 60, P.SRC_NUM), 'one limit both ways')
check(P.limits({'maxspeed:forward': '70', 'maxspeed:backward': '50'}), (70, P.SRC_NUM, 50, P.SRC_NUM), 'forward / backward')
check(P.limits({'maxspeed': '60', 'maxspeed:backward': '40'}), (60, P.SRC_NUM, 40, P.SRC_NUM), 'backward over a general limit')
check(P.limits({'source:maxspeed': 'GE:urban'}), (60, P.SRC_ZONE, 60, P.SRC_ZONE), 'the zone from source:maxspeed')
check(P.limits({'maxspeed': '50', 'maxspeed:type': 'GE:urban'}), (50, P.SRC_NUM, 50, P.SRC_NUM), 'a number wins over its zone')
check(P.limits({}), (0, P.SRC_NONE, 0, P.SRC_NONE), 'untagged')

# Regional explicit-only policy
P.EXPLICIT_ONLY = True
check(P.parse_limit('50'), (50, P.SRC_NUM), 'explicit numeric limit')
check(P.parse_limit('50;70'), (0, P.SRC_NONE), 'ambiguous values omitted')
check(P.parse_limit('GE:urban'), (0, P.SRC_NONE), 'country zone not inferred')
check(P.limits({'maxspeed': '50', 'maxspeed:conditional': '30 @ (wet)'}), (50, P.SRC_VAR, 50, P.SRC_VAR), 'conditional base kept for new reader')
check(P.limits({'maxspeed': '50', 'maxspeed:backward': 'signals'}), (50, P.SRC_NUM, 0, P.SRC_VAR), 'variable direction not replaced')
check(P.direction_rule({'maxspeed':'none'}, 'forward'), (0,P.SRC_VAR,True,None), 'unrestricted road')
check(P.direction_rule({'maxspeed':'120','maxspeed:conditional':'100 @ wet'}, 'forward'), (120,P.SRC_VAR,False,(100,1,0,0)), 'base and wet')
check(P.direction_rule({'maxspeed':'50','maxspeed:forward:conditional':'30 @ (22:00-06:00)'}, 'forward'), (50,P.SRC_VAR,False,(30,5,1320,360)), 'directional time')
check(P.direction_rule({'maxspeed':'50','maxspeed:forward:conditional':'30 @ wet'}, 'backward'), (50,P.SRC_NUM,False,None), 'other direction unchanged')
check(P.direction_rule({'maxspeed':'120','maxspeed:conditional':'80 @ wet; 60 @ snow'}, 'forward'), (0,P.SRC_VAR,False,None), 'unsupported compound condition not guessed')
check(P.direction_rule({'maxspeed':'80','maxspeed:conditional':'none @ (20:00-22:00)'}, 'forward'), (80,P.SRC_VAR,False,(255,5,1200,1320)), 'conditional no limit')
check(P.direction_rule({'maxspeed':'100','maxspeed:wet':'80'}, 'forward'), (100,P.SRC_VAR,False,(80,1,0,0)), 'legacy wet')
check(P.conditional_rule('255 @ wet'), None, '255 is not an unlimited numeric speed')
with tempfile.TemporaryDirectory() as tmp:
    file = os.path.join(tmp, 'special.pack')
    roads = [
        (1, [1, 2], {'highway':'primary', 'maxspeed':'120', 'maxspeed:conditional':'100 @ wet'}, 2),
        (2, [3, 4], {'highway':'motorway', 'maxspeed':'none', 'oneway':'yes'}, 0),
        (3, [5, 6], {'highway':'primary', 'maxspeed':'50', 'maxspeed:backward:conditional':'30 @ (22:00-06:00)', 'oneway':'-1'}, 2),
    ]
    coordinates = {1:(1000,1000),2:(1100,1000),3:(1000,1100),4:(1100,1100),5:(1000,1200),6:(1100,1200)}
    pieces, cells, grid, bbox, stats = P.compile_pack(roads, [], [], lambda refs: [coordinates[n] for n in refs], lambda s: None)
    P.write(file, pieces, cells, grid, bbox, {'region':'fixture'})
    reader = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'apps', 'speed_limit', 'limitpack.js'))
    matcher = os.path.join(os.path.dirname(reader), 'matcher.js')
    subprocess.run(['node', '-e', """
const assert=require('assert'), {LimitPack}=require(process.argv[1]), {limitOf}=require(process.argv[2]);
const pack=LimitPack.open(process.argv[3]), d={explicitOnly:true};
assert.strictEqual(pack.meta.specialSigns,1);
assert.strictEqual(pack.meta.conditionalRules,3);
const byWay={};
for(let i=0;i<pack.count;i++){const p=pack.piece(i);byWay[p.way]=p;}
assert.strictEqual(limitOf(byWay[1],1,d).limit,120);
assert.deepStrictEqual(limitOf(byWay[1],-1,d).conditional,{limit:100,unlimited:false,plate:'WET'});
assert.strictEqual(limitOf(byWay[2],1,d).unlimited,true);
assert.strictEqual(limitOf(byWay[2],-1,d).unlimited,false);
assert.deepStrictEqual(limitOf(byWay[3],1,d).conditional,{limit:30,unlimited:false,plate:'22:00-06:00'});
assert.strictEqual(limitOf(byWay[3],-1,d).conditional,null);
pack.close();
""", reader, matcher, file], check=True)
P.EXPLICIT_ONLY = False

# one-way
check(P.oneway_of({'oneway': 'yes'}, 3), (1, False), 'oneway=yes')
check(P.oneway_of({'oneway': '-1'}, 3), (-1, False), 'oneway=-1')
check(P.oneway_of({'junction': 'roundabout'}, 4), (1, True), 'a roundabout is one-way')
check(P.oneway_of({'highway': 'motorway'}, 0), (1, False), 'a motorway is one-way')
check(P.oneway_of({'highway': 'motorway', 'oneway': 'no'}, 0), (0, False), 'unless oneway=no')
check(P.oneway_of({}, 6), (0, False), 'two-way')

# speed cameras: the direction of the traffic they check
check(P.camera_direction('75'), 75, 'camera direction in degrees')
check(P.camera_direction('370'), 10, 'degrees past 360 wrap')
check(P.camera_direction('ne'), 45, 'a cardinal direction')
check(P.camera_direction('forward'), 0xFFFF, 'forward: not known without the way')
check(P.camera_direction(None), 0xFFFF, 'no direction')

# classes
check(P.road_class({'highway': 'primary'}), 2, 'primary')
check(P.road_class({'highway': 'trunk_link'}), 1, 'a trunk ramp is trunk')
check(P.road_class({'highway': 'footway'}), -1, 'no footways')
check(P.road_class({'highway': 'residential', 'access': 'private'}), -1, 'no private roads')
check(P.road_class({'highway': 'service', 'access': 'private', 'motor_vehicle': 'destination'}), 8, 'private but open to cars going there')
check(P.road_class({'highway': 'pedestrian'}), -1, 'no pedestrian areas')

print()
if fails:
    print('%d failed' % fails)
    sys.exit(1)
print('ok')
