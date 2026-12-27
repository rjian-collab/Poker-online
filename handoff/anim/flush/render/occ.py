import json
from PIL import Image, ImageDraw
for k in ['peach','peony','hydra','plum']:
    f=json.load(open(f'frames/{k}.json'))['frames']; bad=[]
    for i,fr in enumerate(f):
        for c,(q,s) in enumerate(zip(fr['q'],fr['seen'])):
            if not q: continue
            m=Image.new('1',(360,640)); ImageDraw.Draw(m).polygon([(q[j],q[j+1]) for j in range(0,8,2)],fill=1)
            area=sum(1 for v in m.getdata() if v)
            if area>150 and s<.9: bad.append((i,c,s,area))
    print(k,len(bad),bad[:40:3])
