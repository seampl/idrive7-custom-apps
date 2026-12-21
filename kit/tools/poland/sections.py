import osmium as o,json
rs=[(i,t,m) for i,t,m in json.load(open('relations.json')) if t['enforcement']=='average_speed']
ids=set(n for i,t,m in rs for k,r,n in m if k=='w')
ways={};refs=set()
for w in o.FileProcessor('poland.osm.pbf',o.osm.WAY).with_filter(o.filter.IdFilter(ids)):
 a=[n.ref for n in w.nodes];ways[w.id]=[a,w.tags.get('ref'),w.tags.get('oneway')];refs.update(a)
json.dump(ways,open('ways.json','w'))
ns={}
for n in o.FileProcessor('poland.osm.pbf',o.osm.NODE).with_filter(o.filter.IdFilter(refs)):
 ns[n.id]=[n.location.lat,n.location.lon]
json.dump(ns,open('shape.json','w'))
