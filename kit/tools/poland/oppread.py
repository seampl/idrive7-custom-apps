import osmium as o,json,collections
f='poland.osm.pbf'
rs=[]; ids=set()
for r in o.FileProcessor(f,o.osm.RELATION).with_filter(o.filter.KeyFilter('enforcement')):
 if r.tags.get('type')!='enforcement' and 'enforcement' not in r.tags:continue
 m=[(n.type,n.role,n.ref) for n in r.members]
 rs.append([r.id,dict(r.tags),m]);ids.update(n.ref for n in r.members if n.type=='n')
print(collections.Counter(t.get('enforcement') for i,t,m in rs),flush=True)
json.dump(rs,open('relations.json','w'))
ns={}
for n in o.FileProcessor(f,o.osm.NODE).with_filter(o.filter.IdFilter(ids)):
 ns[n.id]=[n.location.lat,n.location.lon,dict(n.tags)]
json.dump(ns,open('nodes.json','w'))
