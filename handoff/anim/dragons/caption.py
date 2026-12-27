# call-out lettering, one treatment per element
import math,random
import numpy as np, cv2, cairocffi as cairo
from PIL import Image,ImageDraw,ImageFont
from ink import *
from brush import bristle
import elem

NAME="王小胖"
SERIF='/usr/share/fonts/opentype/noto/NotoSerifCJK-Black.ttc'
SANS='/usr/share/fonts/opentype/noto/NotoSansCJK-Black.ttc'
HH=330; OY=40                       # strip height, headroom above the letters
LINES=((NAME+"使用了",46,OY+46),("一條龍！",112,OY+158))

def fnoise(w,h,cell,seed):
    r=np.random.RandomState(seed).rand(h//cell+3,w//cell+3).astype(np.float32)
    return cv2.resize(r,(w+cell*3,h+cell*3),interpolation=cv2.INTER_CUBIC)[:h,:w]
def mask_of(font,shear=0.0):
    im=Image.new('L',(W,HH),0); d=ImageDraw.Draw(im)
    for text,size,y in LINES:
        f=ImageFont.truetype(font,size,index=3)
        d.text((W/2+(14 if "！" in text else 0),y),text,font=f,fill=255,anchor='mm')
    m=np.array(im)
    if shear:   # lean forward, each line about its own middle so both stay centred
        for y0,y1,cy in ((0,LINES[0][2]+34,LINES[0][2]),(LINES[0][2]+34,HH,LINES[1][2])):
            M=np.float32([[1,-shear,shear*(cy-y0)],[0,1,0]])
            m[y0:y1]=cv2.warpAffine(m[y0:y1],M,(W,y1-y0))
    return m
def wobble(m,cell,amp,seed):
    xx,yy=np.meshgrid(np.arange(W,dtype=np.float32),np.arange(HH,dtype=np.float32))
    mx=xx+((fnoise(W,HH,cell,seed)-0.5)*amp).astype(np.float32); my=yy+((fnoise(W,HH,cell,seed+1)-0.5)*amp).astype(np.float32)
    return cv2.remap(m,mx,my,cv2.INTER_LINEAR)
def dil(m,d): return cv2.dilate(m,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(d,d)))
def flat(mask,col,a=1.0):
    k=np.empty((HH,W,4),np.float32); k[:]=(col[2]*255,col[1]*255,col[0]*255,255)
    return k*(mask.astype(np.float32)[...,None]/255*a)
def paint(mask,rgb,a=1.0):          # rgb: HxWx3 (BGR, 0..255) through a mask
    al=mask.astype(np.float32)[...,None]/255*a
    return np.dstack([rgb*al,al*255])
def over(d,s): return s+d*(1-s[...,3:4]/255)
def done(a): return np.clip(a,0,255).astype(np.uint8)
def bgr(c): return np.array((c[2],c[1],c[0]),np.float32)*255
def arr(s):
    s.flush(); return np.frombuffer(s.get_data(),np.uint8).reshape(HH,W,4).astype(np.float32)
def surf():
    s=cairo.ImageSurface(cairo.FORMAT_ARGB32,W,HH); return s,cairo.Context(s)

def shade(m,d,sig): return cv2.GaussianBlur(dil(m,d),(0,0),sig)
def ramp(v,stops):
    xs=[a for a,_ in stops]
    return np.dstack([np.interp(v,xs,[bgr(c)[k] for _,c in stops]) for k in range(3)]).astype(np.float32)

# ---------------- fire: the strokes themselves burn - charred crust, white-hot cracks, flame threads pouring up ----------------
if ELEM=='fire':
    SPLIT=LINES[0][2]+32
    M0=mask_of(SERIF)
    M0=wobble(wobble(M0,9,2.4,31),3,2.0,33)
    nz=fnoise(W,HH,5,41)*0.6+fnoise(W,HH,13,42)*0.4
    dist=cv2.distanceTransform((M0>127).astype(np.uint8),cv2.DIST_L2,3)
    lim=np.where(np.arange(HH)[:,None]<SPLIT,0.0,1.7).astype(np.float32)
    M=np.where(dist<lim*np.clip((nz-0.52)*5,0,1.2),0,M0).astype(np.uint8)            # edges burnt away
    D=cv2.distanceTransform((M>127).astype(np.uint8),cv2.DIST_L2,3)
    def scroll(cx,cy,seed):
        """smooth noise that can be slid upward by any fraction of a pixel"""
        r=np.random.RandomState(seed).rand(64,W//cx+4).astype(np.float32)
        big=cv2.resize(r,((W//cx+4)*cx,64*cy),interpolation=cv2.INTER_CUBIC)[:,:W]
        big=np.vstack([big,big[:HH+2]])
        def at(dy):
            dy=dy%(64*cy); i=int(dy); f=dy-i
            return big[i:i+HH]*(1-f)+big[i+1:i+1+HH]*f
        return at
    SW=scroll(17,27,5); CO=scroll(8,33,6); HEAT=scroll(11,11,7)
    def flames(t):
        """fire grows out of the glyph: each row inherits the one below, swaying and dying"""
        sway=(SW(t*85)-0.5)*4.6
        cool=CO(t*120)
        src=cv2.GaussianBlur(M,(0,0),1.0).astype(np.float32)/255
        out=np.zeros((HH,W),np.float32); carry=src[HH-1].copy(); xs=np.arange(W,dtype=np.float32)
        for y in range(HH-2,-1,-1):
            carry=np.interp(xs+sway[y],xs,carry)
            rate=0.006+0.10*np.clip(cool[y]*1.9-0.6,0,1)
            if y<SPLIT: rate=rate*2.4
            carry=np.maximum(carry-rate,src[y]); out[y]=carry
        return cv2.GaussianBlur(out,(0,0),0.8)
    CR=np.zeros((HH,W),np.uint8)
    rng=random.Random(9)
    for k in range(5):
        x=rng.uniform(70,480); y=rng.uniform(LINES[1][2]-55,LINES[1][2]+55); a=rng.uniform(0,6.3); pts=[(x,y)]
        for j in range(5):
            a+=rng.uniform(-1.1,1.1); x+=math.cos(a)*6; y+=math.sin(a)*6; pts.append((x,y))
        cv2.polylines(CR,[np.array(pts,np.int32)],False,255,4,cv2.LINE_AA)
    CRc=np.zeros_like(CR); CRc[cv2.erode(CR,np.ones((3,3),np.uint8))>100]=255
    SHADE=shade(M,45,12)
    def render(t):
        F=flames(t)
        fr=ramp(F,[(0,(0.10,0.0,0.0)),(0.3,(0.34,0.0,0.0)),(0.55,(0.78,0.04,0.0)),(0.8,(0.98,0.16,0.02)),(1,(1.0,0.46,0.12))])
        out=flat(SHADE,(0.05,0.0,0.0),0.9)
        out=over(out,paint((np.clip((F-0.05)*1.5,0,1)*215).astype(np.uint8),fr))
        sw_,cw=surf()
        y2=LINES[1][2]
        for k,(x,dy,ln,w,lean,sp) in enumerate(((80,-6,105,17,-34,7.4),(152,-38,72,11,16,9.0),(205,-44,128,20,30,6.2),(286,-46,84,13,-18,8.3),(352,-40,142,21,-28,6.8),(418,-28,70,10,20,9.6),(465,-46,112,16,38,7.0))):
            elem.wisp(cw,elem.rise(x,y2+dy+16,ln,w*0.9,1.1,lean,t,sp,k*2.3),w,0.95,70+k,t,3)
        out=over(out,arr(sw_))
        o=dil(M,13); o[:SPLIT]=dil(M,9)[:SPLIT]
        out=over(out,flat(o,(0.04,0.0,0.0),1.0))
        v=np.where(np.arange(HH)[:,None]<SPLIT,D/2.0+0.40,D/6.5+0.16)+(HEAT(t*45)-0.5)*0.24
        body=ramp(v,[(0,(0.16,0.0,0.0)),(0.2,(0.55,0.01,0.0)),(0.36,(0.95,0.10,0.02)),(0.55,(1.0,0.55,0.40)),(0.72,(1.0,0.93,0.86)),(1.0,(1.0,0.99,0.97))])
        out=over(out,paint(M,body))
        out=over(out,flat(cv2.multiply(CR,M,scale=1/255),(0.06,0.0,0.0),1.0))
        out=over(out,flat(cv2.multiply(CRc,M,scale=1/255),(1.0,0.93,0.88),1.0))
        s,c=surf(); rng=random.Random(2)
        for k in range(60):
            x0=rng.uniform(55,490); y0=rng.uniform(0,HH); sp=rng.uniform(40,130); r=rng.uniform(0.8,2.6); col=rng.choice(((1,0.25,0.03),(1,0.85,0.7),(1,0.45,0.1),(0.8,0.03,0)))
            y=(y0-sp*t)%(HH-20)+10
            a=clamp((y-10)/90)*clamp((HH-10-y)/60)
            x=x0+9*math.sin(t*4+k)
            c.set_source_rgba(*col,a); c.move_to(x,y-r*2.4); c.line_to(x+r,y); c.line_to(x,y+r*1.3); c.line_to(x-r,y); c.fill()
        out=over(out,arr(s))
        return done(out)

# ---------------- wind: strokes blown apart into threads, leaning and stretched ----------------
if ELEM=='wind':
    SANSB='/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
    M0=mask_of(SANSB)
    M=np.zeros_like(M0)
    for y0,y1,cy,sh in ((0,LINES[0][2]+32,LINES[0][2],0.32),(LINES[0][2]+32,HH,LINES[1][2],0.38)):
        # lean hard, stretch wider, and climb toward the right
        Mx=np.float32([[1.09,-sh,sh*cy-0.09*W/2],[-0.075,1,0.075*W/2]])
        part=np.zeros_like(M0); part[y0:y1]=M0[y0:y1]
        M=np.maximum(M,cv2.warpAffine(part,Mx,(W,HH),flags=cv2.INTER_CUBIC))
    XX,YY=np.meshgrid(np.arange(W,dtype=np.float32),np.arange(HH,dtype=np.float32))
    DIAG=YY+0.075*XX                                   # coordinate across the wind
    def band(seed,cell):
        r=np.random.RandomState(seed).rand(600//cell+4).astype(np.float32)
        return np.interp(DIAG,np.arange(len(r))*cell,r).astype(np.float32)
    OFF=(band(3,4)-0.5)*2
    big=(YY>LINES[0][2]+32)
    ragged=cv2.remap(M,(XX+OFF*np.where(big,4,1.5)).astype(np.float32),YY,cv2.INTER_LINEAR)
    patch=fnoise(W,HH,22,12)
    slit=(np.abs(np.mod(DIAG,15)-7.5)<0.9)&(patch>0.54)&big
    slit|=(np.abs(np.mod(DIAG,11)-5.5)<0.5)&(patch>0.68)&(~big)
    FACE=np.where(slit,0,ragged).astype(np.uint8)
    def smear(m,sign,decay):
        out=m.astype(np.float32); cur=out.copy()
        for i in range(70):
            cur=cv2.warpAffine(cur,np.float32([[1,0,sign*3],[0,1,-sign*3*0.075]]),(W,HH))*decay
            out=np.maximum(out,cur)
        return out
    r1=band(21,2); r2=band(22,3)
    TL=smear(M,-1,np.clip(0.80+0.19*r1,0,0.99).astype(np.float32))*((r1>0.50)*1.0)
    TR=smear(M,1,np.clip(0.66+0.26*r2,0,0.95).astype(np.float32))*((r2>0.66)*1.0)
    THREAD=cv2.GaussianBlur(np.clip(np.maximum(TL,TR),0,255).astype(np.uint8),(0,0),0.5)
    SHADE=shade(M,37,10)
    body=ramp(np.clip((np.mod(DIAG,37)/37),0,1),[(0,(1,1,1)),(0.5,(0.93,1.0,1.0)),(1,(0.70,0.93,1.0))])
    def render(t,rush=0.0):
        flow=np.mod(XX*1.0-t*520+OFF*300,230)/230               # light running along the threads
        thr=THREAD.astype(np.float32)*(0.45+0.75*np.clip(1-np.abs(flow-0.5)*1.6,0,1))
        if rush>0: thr=np.maximum(thr,smear(M,-1,np.float32(0.97))*(r1>0.35)*min(1,rush*2))
        thr=np.clip(thr,0,255).astype(np.uint8)
        out=flat(SHADE,(0.01,0.07,0.12),0.82)
        out=over(out,flat(dil(thr,3),(0.02,0.16,0.24),0.75))
        out=over(out,flat(dil(FACE,11),(0.02,0.14,0.24),0.55))
        out=over(out,flat(thr,(0.82,0.97,1.0),1.0))
        out=over(out,flat(dil(FACE,5),(0.02,0.14,0.24),1.0))
        out=over(out,paint(FACE,body))
        s,c=surf(); rng=random.Random(4)
        for k in range(8):
            y=rng.uniform(30,HH-40); sp=rng.uniform(500,850); ln=rng.uniform(170,330)
            x=(rng.uniform(0,900)+sp*t)%(W+500)-200
            pts=bez((x-ln,y+ln*0.075),(x-ln*0.6,y+ln*0.075-12),(x-ln*0.3,y+9),(x,y-4),30)
            brush(c,pts,rng.uniform(1.4,3.2),(0.86,0.98,1.0),0.9,(0.8,0.1),k,0.15)
        for k in range(5):
            x=(rng.uniform(0,700)+rng.uniform(150,320)*t)%(W+80)-40; y=rng.uniform(20,HH-30)+14*math.sin(t*4+k)
            elem.leaf(c,x,y,rng.uniform(18,30),t*rng.uniform(3,7)+k,40+k,1.0,math.sin(t*9+k))
        out=over(out,arr(s))
        return done(out)

# ---------------- earth: hewn grey-brown rock, thick, split right through, shedding crumbs ----------------
if ELEM=='earth':
    SPLIT=LINES[0][2]+32
    M0=mask_of('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc')
    M0[:SPLIT]=mask_of(SANS)[:SPLIT]
    rng=random.Random(8)
    cnts,_=cv2.findContours((M0>127).astype(np.uint8),cv2.RETR_CCOMP,cv2.CHAIN_APPROX_SIMPLE)
    polys=[]; corners=[]
    for q in cnts:
        big=q[0,0,1]>SPLIT
        a=cv2.approxPolyDP(q,1.7 if big else 1.0,True)[:,0,:].astype(np.float32)
        a+=np.array([[rng.uniform(-1,1),rng.uniform(-1,1)] for _ in a],np.float32)*(1.4 if big else 0.7)
        polys.append(a.astype(np.int32))
        if big: corners+=[tuple(p) for p in a if rng.random()<0.12 and 185<p[0] and not 328<p[0]<442]
    M=np.zeros((HH,W),np.uint8); cv2.fillPoly(M,polys,255,cv2.LINE_AA)
    for x,y in corners:                                # knocked-off corners
        an=rng.uniform(0,6.3); r=rng.uniform(5,10)
        tri=[(x+r*math.cos(an+k*2.1+rng.uniform(-0.4,0.4)),y+r*math.sin(an+k*2.1)) for k in range(3)]
        cv2.fillPoly(M,[np.array(tri,np.int32)],0,cv2.LINE_AA)
    y2=LINES[1][2]; y1=LINES[0][2]
    def fracture(x,y0,y1_,lean):
        return [(x+lean*(i/9-0.5)+rng.uniform(-9,9),y0+(y1_-y0)*i/9) for i in range(10)]
    FR=[fracture(232,y2-75,y2+75,-22),fracture(352,y2-75,y2+75,18)]
    xs=np.arange(W,dtype=np.float32)
    lab=np.zeros((HH,W),np.int32)
    for f in FR:
        lab+=(xs[None,:]>np.interp(np.arange(HH),[p[1] for p in f],[p[0] for p in f])[:,None])
    lab[:SPLIT]=0
    out_=np.zeros_like(M)
    for k,(dx,dy) in enumerate(((0,0),(1,-2),(-1,2),(1,-1))):
        part=np.where(lab==k,M,0).astype(np.uint8)
        out_=np.maximum(out_,cv2.warpAffine(part,np.float32([[1,0,dx],[0,1,dy]]),(W,HH)))
    M=out_
    CR=np.zeros((HH,W),np.uint8)
    for f in FR: cv2.polylines(CR,[np.array(f,np.int32)],False,255,3,cv2.LINE_AA)
    for x,y,a in ((232,y2+22,-0.5),(252,y2-30,0.9)):
        pts=[(x,y)]
        for j in range(5):
            x+=math.cos(a)*8; y+=math.sin(a)*8; a+=rng.uniform(-0.9,0.9); pts.append((x,y))
        cv2.polylines(CR,[np.array(pts,np.int32)],False,255,2,cv2.LINE_AA)
    M=np.where(CR>128,0,M).astype(np.uint8)
    DEPTH=np.zeros((HH,W),np.uint8); SIDE=np.zeros((HH,W,3),np.float32)
    for d in range(11,0,-1):
        sh=cv2.warpAffine(M,np.float32([[1,0,d*0.5],[0,1,d]]),(W,HH))
        DEPTH=np.maximum(DEPTH,sh)
        SIDE[sh>100]=bgr(mix((0.30,0.24,0.20),(0.11,0.085,0.07),d/11))
    grit=np.random.RandomState(64).rand(HH,W).astype(np.float32)
    SIDE*=(0.75+0.5*cv2.GaussianBlur(grit,(0,0),0.8))[...,None]
    g=fnoise(W,HH,19,62)*0.62+fnoise(W,HH,5,63)*0.38
    face=ramp(g,[(0.2,(0.36,0.31,0.27)),(0.45,(0.56,0.50,0.43)),(0.62,(0.68,0.63,0.56)),(0.85,(0.84,0.80,0.73))])
    face*=(1+(cv2.GaussianBlur(grit,(0,0),0.7)-0.5)*0.9)[...,None]
    face[(grit>0.975)]=bgr((0.20,0.16,0.13))
    hi=cv2.subtract(M,cv2.warpAffine(M,np.float32([[1,0,3],[0,1,4]]),(W,HH)))
    lo=cv2.subtract(M,cv2.warpAffine(M,np.float32([[1,0,-3],[0,1,-5]]),(W,HH)))
    SHADE=shade(M,45,12)
    under=np.argwhere((M>128)&(np.roll(M,-4,0)<40))
    DRIP=[tuple(under[rng.randrange(len(under))]) for _ in range(34)]
    def render(t,hit=1.0):
        """hit: seconds since the slab landed (negative while falling)"""
        out=flat(SHADE,(0.03,0.02,0.015),0.88)
        all_=np.maximum(M,DEPTH)
        o=dil(all_,11); o[:SPLIT]=dil(all_,7)[:SPLIT]
        out=over(out,flat(o,(0.05,0.035,0.025),1.0))
        out=over(out,paint(DEPTH,SIDE))
        out=over(out,flat(dil(M,3),(0.07,0.05,0.035),1.0))
        out=over(out,paint(M,face))
        out=over(out,flat(hi,(0.95,0.93,0.88),0.9))
        out=over(out,flat(lo,(0.24,0.19,0.15),0.85))
        s,c=surf(); r_=random.Random(31)
        if hit>=0:
            for k,(y,x) in enumerate(DRIP):              # crumbs keep dropping off the undersides
                ph=(hit*r_.uniform(0.7,1.5)+r_.random())%1.0
                elem.grain(c,x+r_.uniform(-3,3),y+8+ph*ph*110,r_.uniform(1.2,4.2),1-ss(0.55,1,ph),2500+k)
            rng2=random.Random(21)
            for k in range(14):
                x=rng2.uniform(60,480); vx=(x-270)*rng2.uniform(0.5,1.6); vy=rng2.uniform(-240,-20); r=3+22*rng2.random()**2.5; spin=rng2.uniform(-9,9)
                y=y2+52+vy*hit+900*hit*hit
                if y<HH-14: elem.rock(c,x+vx*hit,y,r,spin*hit+k,2000+k,1-ss(0.2,0.45,hit),rng2.uniform(0.5,1.1))
            for k in range(7):
                x=75+k*65; side=(x-270)/270
                elem.dust_puff(c,x+side*170*hit,y2+92,22+55*min(hit,0.5),(1-ss(0.08,0.5,hit))*0.9,2100+k,t)
        out=over(out,arr(s))
        return done(out)
