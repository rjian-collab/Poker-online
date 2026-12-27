# ending: the body's own brush ribbons loosen into water, gather into three waves
# (small, middle, large), and the crests break into fine beads. tail -> head.
import math,random
import numpy as np, cv2, cairocffi as cairo
from ink import *
from brush import bristle
import wavepaint

T0=3.84
SPREAD=0.60     # release, tail -> head
EDGE=0.34       # how long one spot takes to loosen (long = no hard edges)

qw,qh=W//4,H//4
GX,GY=np.meshgrid(np.arange(qw,dtype=np.float32)*4+2,np.arange(qh,dtype=np.float32)*4+2)
def _n(cell,seed,w=qw,h=qh):
    r=np.random.RandomState(seed).rand(h//cell+3,w//cell+3).astype(np.float32)
    return cv2.resize(r,(w+cell*3,h+cell*3),interpolation=cv2.INTER_CUBIC)[:h,:w]
NOISE=cv2.GaussianBlur((_n(16,51)-0.5)*0.22,(0,0),3)
FX=cv2.resize((_n(18,61)-0.5)*2,(W,H)).astype(np.float32)
FY=cv2.resize((_n(18,62)-0.5)*2,(W,H)).astype(np.float32)
PX,PY=np.meshgrid(np.arange(W,dtype=np.float32),np.arange(H,dtype=np.float32))

def visible_u(B):
    last=0
    for i in range(0,B.n,6):
        x,y=B.at(i,0)
        if 0<x<W and 0<y<H-110: last=i
    return max(0.3,last/(B.n-1))

def timemap(B):
    """smooth release time per pixel: a soft weighted blend, so there are no seams"""
    um=visible_u(B)
    ids=range(0,int(um*(B.n-1))+1,8)
    pts=np.array([B.at(i,0) for i in ids],np.float32)
    tm=np.array([(1-(i/(B.n-1))/um)*SPREAD for i in ids],np.float32)
    hx,hy=B.P[0]
    pts=np.vstack([pts,[[hx,hy]]*5]).astype(np.float32); tm=np.r_[tm,[SPREAD]*5].astype(np.float32)
    d=(GX[...,None]-pts[:,0])**2+(GY[...,None]-pts[:,1])**2
    w=1.0/(d+900.0)**2
    T=(w*tm).sum(2)/w.sum(2)
    return (T0+cv2.GaussianBlur(T.astype(np.float32),(0,0),7)+NOISE).astype(np.float32)

def apply(img,T,t):
    """the painted strokes drift and stretch like water while they thin out"""
    k=np.clip((t-T)/EDGE,0,1).astype(np.float32)
    k=cv2.resize(k,(W,H),interpolation=cv2.INTER_LINEAR)
    mx=PX-FX*k*80; my=PY-FY*k*55-k*k*70
    out=cv2.remap(img,mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
    keep=((1-k*k*(3-2*k))*255).astype(np.uint8)
    out=cv2.multiply(out,cv2.merge([keep]*4),scale=1/255)
    # leftovers far from the body go too, evenly
    return cv2.convertScaleAbs(out,alpha=1-ss(T0+0.62,T0+0.98,t))

def resample(pts,n=56):
    a=np.array(pts,float); d=np.r_[0,np.cumsum(np.hypot(*np.diff(a,axis=0).T))]
    s=np.linspace(0,d[-1],n)
    return np.stack([np.interp(s,d,a[:,0]),np.interp(s,d,a[:,1])],1)
def smooth(a,k=5):
    p=np.pad(a,((k,k),(0,0)),mode='edge'); f=np.ones(2*k+1)/(2*k+1)
    return np.stack([np.convolve(p[:,0],f,'valid'),np.convolve(p[:,1],f,'valid')],1)

# the three waves. each has its own silhouette and its own ribbon arrangement
WAVES=(
 dict(u=(0.98,0.66),delay=0.02,life=0.74,width=92,seed=5,
      crest=path([(-30,1050),((70,930),(150,1000),(260,940)),((330,895),(410,850),(470,925))],30), foam=((0.56,0.92,0.34),),
      ribbons=((0.30,9,WHITE,0.00,0.92),(0.02,30,DEEP,0.00,0.80),(-0.34,24,PALE,0.10,1.00),(-0.66,16,MID,0.22,0.74),(-0.92,8,INK,0.05,0.55))),
 dict(u=(0.66,0.36),delay=0.27,life=0.76,width=150,seed=23,
      crest=path([(590,920),((570,660),(390,520),(230,552)),((95,585),(70,745),(185,765)),((265,775),(285,685),(225,668))],24), foam=((0.34,0.45,0.18),(0.52,0.76,0.40)),
      ribbons=((0.36,10,INK,0.08,0.96),(0.18,20,WHITE,0.00,1.00),(-0.10,44,MID,0.00,0.84),(-0.46,46,DEEP,0.12,0.70),(-0.74,20,PALE,0.00,0.62),(-1.00,9,WHITE,0.28,0.90))),
 dict(u=(0.36,0.02),delay=0.54,life=0.78,width=215,seed=41,
      crest=path([(-10,760),((-10,470),(110,180),(310,190)),((430,196),(520,270),(548,420))],30), foam=((0.38,0.50,0.16),(0.55,0.74,0.34),(0.77,0.88,0.40)),
      ribbons=((0.34,13,INK,0.02,0.90),(0.20,24,WHITE,0.06,1.00),(-0.02,62,DEEP,0.00,0.94),(-0.30,30,PALE,0.18,0.82),(-0.50,66,MID,0.00,0.66),(-0.80,40,DEEP,0.20,0.78),(-1.02,14,WHITE,0.00,0.50))),
)

class Waves:
    def __init__(s,B):
        um=visible_u(B); s.w=[]
        for wv in WAVES:
            a,b=wv['u']
            src=smooth(resample([B.at(int(min(a+(b-a)*k/40,um)*(B.n-1)),0) for k in range(41)]),6)
            dst=resample(wv['crest'])
            rng=random.Random(wv['seed'])
            beads=[]
            W_=wv['width']
            def bead(r,spread):
                i=int(rng.triangular(12,55,46)); born=rng.uniform(0.22,0.52)
                off=rng.uniform(0.2,0.8) if rng.random()<0.75 else rng.uniform(-1.0,0.2)
                beads.append((i,off,born,rng.uniform(-spread,spread),rng.uniform(-spread*1.6,40),r,rng.choice((WHITE,WHITE,PALE,MID))))
                return i,off,born
            for k in range(int(W_*0.55)): bead(0.8+1.8*rng.random()**2,190)          # fine spray
            for k in range(int(W_*0.07)): bead(rng.uniform(3.5,7),150)               # middling
            for k in range(1+int(W_/75)):                                            # heavy gouts with satellites
                i,off,born=bead(rng.uniform(10,17),120); vx,vy=beads[-1][3],beads[-1][4]
                for m in range(4):
                    beads.append((i,off+rng.uniform(-0.25,0.25),born+rng.uniform(0,0.05),vx+rng.uniform(-60,60),vy+rng.uniform(-60,60),rng.uniform(1.5,5),WHITE))
            s.w.append((wv,src,dst,beads))

    def spine(s,src,dst,wv,age):
        e=ss(0.0,0.34,age)
        p=src+(dst-src)*e
        # the crest keeps travelling forward, then sags
        fwd=dst[34]-dst[6]; fwd=fwd/np.linalg.norm(fwd)
        u=np.linspace(0,1,len(p))[:,None]
        p=p+fwd*(70*max(0,age-0.2))*u
        p[:,1]+=260*max(0,age-0.36)**2*(1.3-u[:,0]*0.6)
        return p,e

    def draw(s,t):
        surf=cairo.ImageSurface(cairo.FORMAT_ARGB32,W,H); c=cairo.Context(surf)
        soft=cairo.ImageSurface(cairo.FORMAT_ARGB32,qw,qh); g=cairo.Context(soft); g.scale(0.25,0.25)
        allfade=1-ss(DUR-0.22,DUR-0.05,t)
        for wv,src,dst,beads in s.w:
            age=t-T0-wv['delay']
            if age<0 or age>wv['life']+0.4: continue
            p,e=s.spine(src,dst,wv,age); n=len(p)
            nm=np.array(normals([tuple(q) for q in p]))
            if np.mean(nm[5:30,1])>0: nm=-nm          # +offset = outside of the roll
            u=np.linspace(0,1,n)
            body=np.minimum(1,u/0.42)**0.8*(1-np.clip((u-0.58)/0.42,0,1)**1.6*0.72)
            wid=(34+(wv['width']-34)*e)*(0.28+0.72*body)
            fin=ss(0.0,0.12,age)*(1-ss(wv['life']-0.22,wv['life']+0.02,age))*allfade
            eat=ss(0.40,wv['life'],age)
            if fin>0.01:
                c.save(); c.set_operator(cairo.OPERATOR_OVER)
                body_img=wavepaint.paint(p,nm,wid*(0.85+0.35*e),age,wv['life'],eat,wv['seed'],fin)
                surf.flush()
                base=np.frombuffer(surf.get_data(),np.uint8).reshape(H,W,4)
                base[:]=cv2.add(cv2.multiply(base,cv2.merge([255-body_img[...,3]]*4),scale=1/255),body_img)
                surf.mark_dirty(); c.restore()
            ff=ss(0.08,0.22,age)*(1-ss(wv['life']-0.16,wv['life']+0.04,age))*allfade
            if ff>0.01:
                fo=wavepaint.foam(p,nm,wid*(0.85+0.35*e),wv['foam'],wv['width']*(0.55+0.45*e),age,wv['seed'],ff)
                surf.flush()
                base=np.frombuffer(surf.get_data(),np.uint8).reshape(H,W,4)
                base[:]=cv2.add(cv2.multiply(base,cv2.merge([255-fo[...,3]]*4),scale=1/255),fo)
                surf.mark_dirty()
            # spray leaves the crest: many fine beads, some middling, a few heavy gouts
            for i,off,born,vx,vy,r,colr in beads:
                a=age-born
                if a<0 or a>0.50: continue
                p0,_=s.spine(src,dst,wv,born); w0=34+(wv['width']-34)*ss(0,0.34,born)
                x=float(p0[i,0]+nm[i,0]*off*w0*0.9+vx*a); y=float(p0[i,1]+nm[i,1]*off*w0*0.9+vy*a+(430+r*28)*a*a)
                f=ss(0,0.04,a)*(1-ss(0.24,0.50,a))*allfade
                wavepaint.drop(c,x,y,vx,vy+2*(430+r*28)*a,r,colr,f)
            # mist: broad and faint, rendered into the blurred layer
            rng=random.Random(wv['seed']+9)
            f=ss(0.1,0.35,age)*(1-ss(0.45,wv['life']+0.25,age))*allfade
            if f>0.01:
                for k in range(9):
                    i=10+k*5; r=wv['width']*rng.uniform(0.28,0.5)*(0.8+age)
                    x=float(p[i,0])+rng.uniform(-30,30); y=float(p[i,1])+rng.uniform(-20,40)+50*age
                    gr=cairo.RadialGradient(x,y,0,x,y,r); gr.add_color_stop_rgba(0,*PALE,0.34*f); gr.add_color_stop_rgba(1,*PALE,0)
                    g.set_source(gr); g.arc(x,y,r,0,7); g.fill()
        surf.flush(); soft.flush()
        hard=np.frombuffer(surf.get_data(),np.uint8).reshape(H,W,4)
        m=np.frombuffer(soft.get_data(),np.uint8).reshape(qh,qw,4)
        m=cv2.resize(cv2.GaussianBlur(m,(0,0),4),(W,H),interpolation=cv2.INTER_LINEAR)
        return cv2.add(cv2.multiply(m,cv2.merge([255-hard[...,3]]*4),scale=1/255),hard)
