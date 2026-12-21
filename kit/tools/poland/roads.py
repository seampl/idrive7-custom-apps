import osmium as o,collections,pickle,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import pack_sli as p
p.EXPLICIT_ONLY=True
cnt=collections.Counter()
with open('roads.bin','wb') as out:
 for w in o.FileProcessor('poland.osm.pbf',o.osm.NODE|o.osm.WAY).with_locations('sparse_mem_array').with_filter(o.filter.EntityFilter(o.osm.WAY)).with_filter(o.filter.KeyFilter('maxspeed','maxspeed:forward','maxspeed:backward','maxspeed:conditional')):
  t=w.tags;c=p.road_class(t)
  if c<0 or (c==8 and t.get('service') in ('parking_aisle','driveway')):continue
  fw=p.direction_rule(t,'forward');bw=p.direction_rule(t,'backward')
  ow,rb=p.oneway_of(t,c)
  if ow==-1:fw,bw=bw,fw
  if ow:bw=(0,0,False,None)
  if not (fw[0] or bw[0]):continue
  if max(fw[0],bw[0])>160:continue
  fl=bool(ow)+2*(t.get('tunnel') not in (None,'no'))+4*t.get('highway','').endswith('_link')+8*rb+32*(t.get('bridge') not in (None,'no'))
  try:pts=[p.merc(n.location.lat,n.location.lon) for n in w.nodes]
  except o.InvalidLocationError:cnt['missing']+=1;continue
  if len(pts)<2:continue
  if ow==-1:pts.reverse()
  pickle.dump((w.id,c,fl,fw,bw,pts),out,4);cnt[c]+=1
  if out.tell()//50000000>cnt['progress']:cnt['progress']+=1;print(cnt,flush=True)
print(cnt)
