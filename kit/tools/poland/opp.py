import math,collections,json,sys,csv,heapq
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from pack_sli import merc
def load(file):return {int(k):v for k,v in json.load(open(file+'.json')).items()}
ways=load('ways');points=load('shape');nodes=load('nodes')
xy={k:merc(*v[:2]) for k,v in {**points,**nodes}.items()}
def dist(a,b):return math.dist(xy[a],xy[b])
def heading(a,b):
 x,y=xy[a];u,v=xy[b]
 return round(math.degrees(math.atan2(u-x,v-y)))%360
def path(a,b,edges):
 def near(n):return n if n in edges else min(edges,key=lambda k:dist(k,n))
 u,v=near(a),near(b)
 if dist(a,u)>150 or dist(b,v)>150:return []
 prev={u:None};cost={u:0};heap=[(0,u)]
 while heap:
  d,i=heapq.heappop(heap)
  if i==v:
   chain=[]
   while i is not None:chain.append(i);i=prev[i]
   return chain[::-1]
  if d>cost[i]:continue
  for j in edges[i]:
   w=d+dist(i,j)
   if w<cost.get(j,1e10):
    cost[j]=w;prev[j]=i;heapq.heappush(heap,(w,j))
 return []
opp=[];fixed={};rows=[]
for i,t,m in json.load(open('relations.json')):
 def get(r):return [n for k,role,n in m if k=='n' and r==role and n in nodes]
 if t.get('operator')!='CANARD' and not (t.get('ref','').startswith('SLA.O.') and t.get('enforcement')=='average_speed'):continue
 if t['enforcement']=='maxspeed':
  for n in get('device'):
   if nodes[n][2].get('highway')=='speed_camera':fixed[n]=[round(v,1) for v in xy[n]]
 if t['enforcement']!='average_speed' or get('disused'):continue
 a,b=get('from')[0],get('to')[0];edges=collections.defaultdict(set);refs=set()
 for k,r,n in m:
  if k!='w' or n not in ways:continue
  seq,ref,one=ways[n]
  if ref:refs.add(ref)
  for u,v in zip(seq,seq[1:]):edges[u].add(v);edges[v].add(u)
 chain=path(a,b,edges)
 if not chain and a in edges and len(edges[a])==1:
  chain=[a]
  while dist(a,chain[-1])<65 and len(chain)<30:
   options=edges[chain[-1]]-set(chain)
   if len(options)!=1:break
   chain.append(next(iter(options)))
  if dist(a,chain[-1])<65:chain=[]
 if not chain and i==20967015:
  more,positions=json.load(open('gaps.json'))
  seq=more['1564550774'][0]
  assert seq[0]==a
  for n in seq:xy[n]=merc(*positions[str(n)])
  chain=seq
 if not chain:
  print('missing',i,t.get('ref'),nodes[a][:2]);continue
 target=next((n for n in chain if dist(a,n)>65),b)
 h=heading(a,target)
 x,y=xy[a]
 opp.append([round(x,1),round(y,1),h,i])
 rows.append([i,t.get('ref'),'/'.join(sorted(refs)),*nodes[a][:2],*nodes[b][:2],h])
print('entries',len(opp),'distinct',len(set((x,y,h) for x,y,h,i in opp)),'fixed',len(fixed))
print('roads',collections.Counter(r[2] for r in rows).most_common(15))
with open('opp.csv','w') as f:
 w=csv.writer(f);w.writerow(['OSM relation','ref','road','entry_lat','entry_lon','exit_lat','exit_lon','heading']);w.writerows(rows)
json.dump(dict(opp=opp,fixed=list(fixed.values())),open('cams.json','w'),separators=(',',':'))
