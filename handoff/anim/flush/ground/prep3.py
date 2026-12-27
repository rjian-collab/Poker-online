# 從背景原畫上緣的櫻花裁出手繪花簇（天空去背），樹冠直接用同一套畫風
import numpy as np, cv2
from PIL import Image
a=np.array(Image.open('/home/claude/photo3/anime-dl/peach.png').convert('RGB')).astype(np.float32)
sky=a[...,2]-a[...,0]
al=np.clip((48-sky)/30,0,1)
rgb=a.copy()
edge=(al<.98)
rgb[...,2]=np.where(edge,np.minimum(rgb[...,2],rgb[...,0]+8),rgb[...,2])   # 去掉邊緣藍邊
boxes=[(190,135,335,268),(425,110,540,218),(395,15,535,110),(55,370,225,515),(140,375,295,505),(895,225,1080,325),(905,310,1080,425),(712,128,845,218),(250,0,440,195),(0,190,125,335)]
rng=np.random.default_rng(3)
for i,(x0,y0,x1,y1) in enumerate(boxes):
    c=rgb[y0:y1,x0:x1]; m=al[y0:y1,x0:x1].copy(); h,w=m.shape
    Y,X=np.mgrid[0:h,0:w]; th=np.arctan2((Y-h/2)/h,(X-w/2)/w); r=np.hypot((X-w/2)/(w/2),(Y-h/2)/(h/2))
    lim=1.0+.14*np.sin(th*5+rng.uniform(0,6))+.08*np.sin(th*11+rng.uniform(0,6))
    m*=np.clip((lim-r)/.1,0,1)
    n,lab,st,_=cv2.connectedComponentsWithStats((m>.3).astype(np.uint8))
    big=np.isin(lab,[k for k in range(1,n) if st[k,4]>250]).astype(np.uint8)
    m*=cv2.dilate(big,np.ones((3,3),np.uint8))
    im=Image.fromarray(np.dstack([c,m*255]).clip(0,255).astype(np.uint8))
    im.resize((w*2,h*2),Image.LANCZOS).save(f'sk{i}.png')
s=Image.new('RGBA',(1500,700),(60,120,80,255)); x=y=0
for i in range(10):
    im=Image.open(f'sk{i}.png'); s.alpha_composite(im,((i%5)*300,(i//5)*350) if True else (0,0),(0,0))
s.save('/tmp/fx/sk.png')
