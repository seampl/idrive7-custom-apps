import os,struct,json,math,sys,zlib,collections,pickle
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from pack_sli import simplify
tile=4096
cells=collections.defaultdict(bytearray)
limits=[None];stats=collections.Counter()
def cond(f):
 if not f[3]:return 0
 if f[3] not in limits:limits.append(f[3])
 return limits.index(f[3])
def emit(pts):
 xs,ys=zip(*pts)
 if len(pts)>250 or max(xs)-min(xs)>9000 or max(ys)-min(ys)>9000:
  if len(pts)==2:
   a,b=pts;pts=[a,((a[0]+b[0])//2,(a[1]+b[1])//2),b]
  h=len(pts)//2;emit(pts[:h+1]);emit(pts[h:]);return
 flags=(fw[1]+bw[1]*4+fw[2]*16+bw[2]*32)
 head=struct.pack('<IBBBBBB',wid,cls+16*(fl&15),fl>>4,fw[0],bw[0],flags,len(pts))
 if fw[3] or bw[3]:head=head[:8]+bytes([flags|128,len(pts),cond(fw),cond(bw)])
 body=struct.pack('<'+'hh'*(len(pts)-1),*(v for a,b in zip(pts,pts[1:]) for v in (b[0]-a[0],b[1]-a[1])))
 for x in range(min(xs)//(2*tile),max(xs)//(2*tile)+1):
  for y in range(min(ys)//(2*tile),max(ys)//(2*tile)+1):
   cells[x+4096*y].extend(head+struct.pack('<hh',xs[0]-2*x*tile,ys[0]-2*y*tile)+body)
 stats['pieces']+=1
with open('roads.bin','rb') as src:
 while True:
  try:wid,cls,fl,fw,bw,points=pickle.load(src)
  except EOFError:break
  pts=[(round(x*2),round(y*2)) for x,y in simplify(points,1.5)]
  if len(set(pts))<2:continue
  emit(pts);stats['ways']+=1
  if stats['ways']%250000==0:print(stats,flush=True)
meta=json.dumps(dict(region='Polska',source='OpenStreetMap contributors / Geofabrik 2026-12-20',license='ODbL-1.0',conditions=limits,stats=stats)).encode()
with open('poland.pack','wb') as out:
 out.write(struct.pack('<4sII',b'PL01',len(cells),len(meta))+meta)
 pos=out.tell();out.write(bytes(len(cells)*12));index=bytearray()
 for key in sorted(cells):
  data=zlib.compress(cells[key],6)
  index.extend(struct.pack('<III',key,out.tell(),len(data)));out.write(data)
 print(stats,len(cells),max(map(len,cells.values())),out.tell(),len(limits))
 out.seek(pos);out.write(index)
