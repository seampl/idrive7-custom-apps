import osmium as o,json
targets={n for i,t,m in json.load(open('relations.json')) if i in (6696787,20967015) for k,r,n in m if r=='from'}
ways={}
for w in o.FileProcessor('poland.osm.pbf',o.osm.WAY).with_filter(o.filter.TagFilter(('highway','motorway'),('highway','primary'),('highway','trunk'))):
 ids=[n.ref for n in w.nodes]
 if targets.intersection(ids):ways[w.id]=[ids,w.tags.get('ref'),w.tags.get('oneway')]
print(ways,flush=True)
refs={n for seq,r,o1 in ways.values() for n in seq}
ns={}
for n in o.FileProcessor('poland.osm.pbf',o.osm.NODE).with_filter(o.filter.IdFilter(refs)):
 ns[n.id]=[n.location.lat,n.location.lon]
json.dump([ways,ns],open('gaps.json','w'))
