import cv2, numpy as np
from PIL import Image
f=np.array(Image.open('figures.png').convert('RGBA'))
hsv=cv2.cvtColor(f[...,:3],cv2.COLOR_RGB2HSV); h,s=hsv[...,0].astype(int),hsv[...,1].astype(int)
red=((h<10)|(h>165))&(s>100)
for name,(x0,y0,x1,y1) in [('fig_a',(125,0,325,308)),('fig_b',(430,10,625,308)),('fig_c',(318,248,460,316))]:
    c=f[y0:y1,x0:x1].copy(); r=red[y0:y1,x0:x1].copy(); Y,X=np.mgrid[0:y1-y0,0:x1-x0]
    if name=='fig_a': r&=(Y>205)
    elif name=='fig_b': r&=(Y>255)|((Y>195)&((X<52)|(X>150)))
    else: r&=(Y>50)
    a=c[...,3].copy(); a[r]=0
    m=cv2.morphologyEx((a>100).astype(np.uint8),cv2.MORPH_OPEN,np.ones((5,5),np.uint8))
    n,lab,st,_=cv2.connectedComponentsWithStats(m)
    c[...,3]=a*np.isin(lab,[i for i in range(1,n) if st[i,4]>600])
    ys,xs=np.where(c[...,3]>20); Image.fromarray(c[ys.min():ys.max()+1,xs.min():xs.max()+1]).save(name+'.png'); print(name,xs.max()-xs.min(),ys.max()-ys.min())
s_=Image.new('RGBA',(640,320),(0,255,255,255)); x=0
for n in ['fig_a','fig_b','fig_c']:
    im=Image.open(n+'.png'); s_.alpha_composite(im,(x,0)); x+=im.width+10
s_.save('/tmp/fx/fig2.png')
# 梅：月亮往下移
a=cv2.imread('/home/claude/photo3/anime-dl/plum.png').astype(np.float32)
cx,cy,R=872,216,190; out=a.copy(); rng=np.random.default_rng(1)
for y in range(cy-R,cy+R):
    w=int((R*R-(y-cy)**2)**.5)
    if w<2: continue
    l=a[y-3:y+4,cx-w-12:cx-w].mean((0,1)); rr=a[y-3:y+4,min(1079-12,cx+w):min(1079,cx+w+12)].mean((0,1))
    t=np.linspace(0,1,2*w)[:,None]; line=l*(1-t)+rr*t
    out[y,cx-w:min(1080,cx+w)]=line[:min(1080,cx+w)-(cx-w)]
out=cv2.GaussianBlur(out,(0,0),6)+rng.normal(0,1.2,a.shape)
al=np.zeros(a.shape[:2],np.float32); cv2.circle(al,(cx,cy),R-25,1.,-1); al=cv2.GaussianBlur(al,(0,0),12)[...,None]
clean=a*(1-al)+out*al
d=np.zeros(a.shape[:2],np.float32); cv2.circle(d,(cx,cy),57,1.,-1); d=cv2.GaussianBlur(d,(0,0),1.5)
M=np.float32([[1,0,-40],[0,1,400]])
disc=cv2.warpAffine(a,M,(1080,1920)); dw=cv2.warpAffine(d,M,(1080,1920))[...,None]
Y,X=np.mgrid[0:1920,0:1080]; rad=np.hypot(X-(cx-40),Y-(cy+400))
glow=(np.exp(-((np.maximum(rad-56,0))/38.0)**1.3)*.45)[...,None]
res=clean+glow*(np.array([215,225,240],np.float32)-clean)*.6
res=res*(1-dw)+disc*dw
cv2.imwrite('bg_plum.webp',res.clip(0,255).astype(np.uint8),[cv2.IMWRITE_WEBP_QUALITY,90])
Image.open('bg_plum.webp').resize((540,960)).save('/tmp/fx/plum.png')

# 茶籃與茶杯：用多邊形乾淨裁出；人物圖裡重複的半個杯子去掉
def poly_cut(name, polys):
    m=np.zeros(f.shape[:2],np.uint8)
    for p in polys: cv2.fillPoly(m,[np.array(p,np.int32)],255)
    m=cv2.GaussianBlur(m,(3,3),0); c=f.copy(); c[...,3]=m
    ys,xs=np.where(m>20); Image.fromarray(c[ys.min():ys.max()+1,xs.min():xs.max()+1]).save(name+'.png')
poly_cut('fig_c',[[(336,266),(348,257),(357,251),(362,253),(356,260),(392,260),(392,252),(397,252),(405,263),(418,266),(418,290),(411,304),(340,299),(337,292)]])
s_=Image.new('RGBA',(640,320),(0,255,255,255)); x=0
for n in ['fig_a','fig_b','fig_c']:
    im=Image.open(n+'.png'); s_.alpha_composite(im,(x,0)); x+=im.width+10
s_.save('/tmp/fx/fig2.png')
