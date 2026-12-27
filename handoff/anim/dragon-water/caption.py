# water-element call-out: ink blooms into the words, water moves inside them and runs
# down from the strokes, and at the end the words turn back into water.
import math,random
import numpy as np, cv2, cairocffi as cairo
from PIL import Image,ImageDraw,ImageFont
from ink import *
import wavepaint

FONT='/usr/share/fonts/opentype/noto/NotoSerifCJK-Black.ttc'
HH=470                      # layer height (room for running water)
TOP=20
XX,YY=np.meshgrid(np.arange(W,dtype=np.float32),np.arange(HH,dtype=np.float32))
def _n(cell,seed):
    r=np.random.RandomState(seed).rand(HH//cell+3,W//cell+3).astype(np.float32)
    return cv2.resize(r,(W+cell*3,HH+cell*3),interpolation=cv2.INTER_CUBIC)[:HH,:W]
def col(c): return np.array([c[2],c[1],c[0]],np.float32)*255
ELL=lambda d:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(d,d))

class Caption:
    def __init__(s,name):
        im=Image.new('L',(W,HH),0); d=ImageDraw.Draw(im)
        for text,size,y,dx in ((name+"使用了",46,TOP+40,0),("一條龍！",114,TOP+138,14)):
            f=ImageFont.truetype(FONT,size,index=3); d.text((W/2+dx,y),text,font=f,fill=255,anchor='mm')
        m=np.array(im)
        # edges soften the way wet ink creeps into paper
        mx=XX+((_n(7,31)-0.5)*5).astype(np.float32); my=YY+((_n(7,32)-0.5)*5).astype(np.float32)
        s.m=cv2.remap(m,mx,my,cv2.INTER_LINEAR)
        # bloom order: several drops of ink land and spread
        rng=random.Random(5); ys,xs=np.nonzero(s.m>200)
        D=np.full((HH,W),1e9,np.float32)
        for k in range(16):
            j=rng.randrange(len(xs)); delay=rng.uniform(0,55)
            D=np.minimum(D,np.hypot(XX-xs[j],YY-ys[j])+delay)
        s.D=D+(_n(12,33)-0.5)*44+(_n(4,34)-0.5)*14
        s.dmax=float(s.D[s.m>40].max())
        # drip points: lowest ink in chosen columns of the big line
        s.drips=[]; used=[]
        cols=list(range(30,W-30)); rng.shuffle(cols)
        for x in cols:
            if len(s.drips)>=13: break
            if any(abs(x-u)<22 for u in used): continue
            yy_=np.nonzero(s.m[TOP+75:TOP+215,x]>200)[0]
            if len(yy_)<8: continue
            used.append(x)
            s.drips.append((x,TOP+75+int(yy_.max())-3,rng.choice((18,24,32,44,66,96)),rng.uniform(0.02,0.45),rng.uniform(3.0,7.0),rng.random()))
        # droplets the words break into
        s.bits=[]
        for k in range(120):
            j=rng.randrange(len(xs))
            s.bits.append((float(xs[j]),float(ys[j]),rng.uniform(0,0.28),rng.uniform(-45,45),rng.uniform(-70,60),1.0+9*rng.random()**4,rng.choice((DEEP,MID,PALE,WHITE))))
        s.fall=40+150*cv2.GaussianBlur(_n(16,35),(0,0),3)

    def draw(s,age,out,t):
        """age: seconds since the words start; out: seconds since they start melting (<0 none)"""
        p=ss(0.0,0.42,age)*(s.dmax+40)
        rev=np.clip((p-s.D)/16.0,0,1)
        ink=(s.m*rev).astype(np.uint8)
        front=np.clip(1-np.abs(p-s.D-10)/22.0,0,1)          # wet advancing edge
        grown=cv2.dilate(ink,ELL(13))
        halo=cv2.GaussianBlur(grown,(0,0),0.9)
        rim=cv2.GaussianBlur(cv2.dilate(ink,ELL(19)),(0,0),1.0)
        shade=cv2.GaussianBlur(cv2.dilate(ink,ELL(27)),(0,0),8)
        bloom=cv2.GaussianBlur(cv2.dilate((front*(s.m>0)*255).astype(np.uint8),ELL(15)),(0,0),7)
        # water inside the letters: dark at the crown, indigo at the foot, moving ripple lines
        big=YY>TOP+74
        v=np.where(big,(YY-(TOP+82))/112.0,(YY-(TOP+18))/50.0)
        wob=np.sin(XX/23+t*5)*5+np.sin(XX/9-t*7)*2
        fill_=np.zeros((HH,W,3),np.float32)
        for k in range(3):
            fill_[...,k]=np.interp(v,[0,0.45,0.75,1.0],[col(INK)[k],col(mix(INK,DEEP,0.6))[k],col(DEEP)[k],col(mix(DEEP,MID,0.7))[k]])
        rip=np.clip((np.sin((YY+wob)/5.2-t*6)-0.90)*11,0,1)*np.clip((v-0.42)*3,0,1)*big
        fill_=fill_*(1-rip[...,None])+col(PALE)*rip[...,None]
        wet=(front*(rev>0))[...,None]*0.8
        fill_=fill_*(1-wet)+col(MID)*wet
        lay=np.zeros((HH,W,4),np.float32)
        def over_(a,c):
            a=(a/255.0)[...,None]
            rgb=c if isinstance(c,np.ndarray) and c.ndim==3 else np.broadcast_to(c,(HH,W,3))
            lay[...,:3]=lay[...,:3]*(1-a)+rgb*a
            lay[...,3:]=lay[...,3:]*(1-a)+255*a
        over_(shade*0.72,col(INK)); over_(bloom*0.75,col(MID))
        over_(rim*1.0,col(DEEP)); over_(halo*1.0,col(WHITE))
        # running water, behind the glyph faces
        surf=cairo.ImageSurface(cairo.FORMAT_ARGB32,W,HH); c=cairo.Context(surf)
        for x,y,ln,delay,w,r in s.drips:
            g=ss(0.40+delay,1.25+delay*0.6,age)
            if g<=0: continue
            L=ln*g
            pts=[(x+math.sin(k/3+r*6)*1.6*k/12,y+L*k/12) for k in range(13)]
            for extra,colr in ((4.5,WHITE),(0,DEEP)):
                half=[(w*(0.5-0.28*math.sin(math.pi*k/12))+extra/2) for k in range(13)]
                fill(c,[(px-h,py) for (px,py),h in zip(pts,half)]+[(px+h,py) for (px,py),h in zip(pts,half)][::-1],colr)
                c.arc(pts[-1][0],pts[-1][1]+w*0.2,w*0.68+extra/2,0,7); c.set_source_rgb(*colr); c.fill()
            c.arc(pts[-1][0]-w*0.22,pts[-1][1],max(1,w*0.18),0,7); c.set_source_rgb(*PALE); c.fill()
            if r>0.55 and age>1.0+delay:           # a bead lets go
                a=age-1.0-delay
                wavepaint.drop(c,pts[-1][0],pts[-1][1]+6+420*a*a,0,840*a+1,w*0.62,MID,1-ss(0.1,0.3,a))
        surf.flush()
        dr=np.frombuffer(surf.get_data(),np.uint8).reshape(HH,W,4).astype(np.float32)
        lay=lay*(1-dr[...,3:]/255)+dr
        over_(ink*1.0,fill_)
        lay=np.clip(lay,0,255).astype(np.uint8)
        if out>0:                                  # back into water
            k=ss(0.0,0.55,out)
            mx=XX+np.sin(YY/13+t*13+XX/41)*k*15
            my=YY-s.fall*k*k-np.sin(XX/17+t*9)*k*7
            lay=cv2.remap(lay,mx.astype(np.float32),my.astype(np.float32),cv2.INTER_LINEAR)
            lay=cv2.convertScaleAbs(lay,alpha=1-ss(0.08,0.58,out))
            surf=cairo.ImageSurface(cairo.FORMAT_ARGB32,W,HH); c=cairo.Context(surf)
            for x,y,delay,vx,vy,r,colr in s.bits:
                a=out-delay
                if a<0 or a>0.45: continue
                f=ss(0,0.06,a)*(1-ss(0.22,0.45,a))
                wavepaint.drop(c,x+vx*a,y+vy*a+(420+30*r)*a*a,vx,vy+(840+60*r)*a,r,colr,f)
            surf.flush()
            dr=np.frombuffer(surf.get_data(),np.uint8).reshape(HH,W,4)
            lay=cv2.add(cv2.multiply(lay,cv2.merge([255-dr[...,3]]*4),scale=1/255),dr)
        return lay
