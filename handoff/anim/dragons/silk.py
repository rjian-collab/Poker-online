# the fire dragon's silk flames: a few broad, translucent, folding sheets + sparks
import math,random,ctypes
import numpy as np, cv2, cairocffi as cairo
from ink import W,H,DUR,clamp,ss,noise,DEEP,MID,PALE,WHITE

lib=ctypes.CDLL('/home/claude/anim-elements/silkc.so')
def _tex():
    r=np.random.RandomState(12).rand(32,32).astype(np.float32)
    big=cv2.resize(np.tile(r,(3,3)),(768,768),interpolation=cv2.INTER_CUBIC)[256:512,256:512]
    r2=np.random.RandomState(13).rand(64,64).astype(np.float32)
    big=big*0.72+cv2.resize(np.tile(r2,(3,3)),(768,768),interpolation=cv2.INTER_CUBIC)[256:512,256:512]*0.28
    big=(big-big.mean())*1.45+0.5
    return np.ascontiguousarray(np.clip(big,0,1),np.float32)
TEX=_tex()
TAU=math.tau
P=lambda a:a.ctypes.data_as(ctypes.c_void_p)
F=ctypes.c_float

def smooth(a,k=6):
    p=np.pad(a,((k,k),(0,0)),mode='reflect',reflect_type='odd'); f=np.ones(2*k+1)/(2*k+1)
    return np.stack([np.convolve(p[:,0],f,'valid'),np.convolve(p[:,1],f,'valid')],1)
def bez(p0,p1,p2,p3,n=120):
    t=np.linspace(0,1,n)[:,None]; u=1-t
    return u**3*np.array(p0,float)+3*u*u*t*np.array(p1,float)+3*u*t*t*np.array(p2,float)+t**3*np.array(p3,float)
def normal(p):
    d=np.gradient(p,axis=0); d/=np.linalg.norm(d,axis=1,keepdims=True)+1e-9
    return np.stack([d[:,1],-d[:,0]],1)
def sway(p,amp,freq,t,speed,ph):
    """the sheet ripples: waves run from root to tip"""
    u=np.linspace(0,1,len(p))
    return p+normal(p)*(np.sin(u*freq*TAU-t*speed+ph)*amp*u**0.8 + np.sin(u*freq*TAU*2.1-t*speed*1.4+ph*2)*amp*0.28*u)[:,None]

class Sheet:
    def __init__(s,spine,width,seed,freq=1.0,omega=4.0,phase=0.0,opacity=0.9):
        s.p=spine; s.w=width; s.seed=seed; s.freq=freq; s.om=omega; s.ph=phase; s.op=opacity
    def draw(s,layer,t,opacity=1.0,burn=0.0,wscale=1.0):
        p=s.p; n=len(p); u=np.linspace(0,1,n)
        tw=u*s.freq*TAU-t*s.om+s.ph
        fold=np.cos(tw)
        prof=np.clip(u/0.16,0,1)**0.7*(1-0.55*u**2.2)*(1+0.22*np.sin(u*9.3-t*5+s.ph*3))
        wid=s.w*wscale*prof*(0.48+0.52*np.abs(fold))
        nm=normal(p)
        seg=np.linalg.norm(np.gradient(p,axis=0),axis=1)
        ang=np.unwrap(np.arctan2(np.gradient(p[:,1]),np.gradient(p[:,0])))
        curv=np.abs(np.gradient(ang))/(seg+1e-6)
        lim=1.7/(curv+1e-6)
        lim=np.minimum.reduce([np.roll(lim,k) for k in range(-5,6)])
        lim[:5]=lim[5]; lim[-5:]=lim[-6]
        lim=np.convolve(np.pad(lim.clip(0,400),7,mode='edge'),np.ones(15)/15,'valid')
        wid=np.minimum(wid,np.maximum(lim,0.42*wid))
        L=np.ascontiguousarray(p+nm*(wid/2)[:,None],np.float32); R=np.ascontiguousarray(p-nm*(wid/2)[:,None],np.float32)
        U=np.ascontiguousarray(u,np.float32); Fo=np.ascontiguousarray(fold,np.float32)
        length=float(np.linalg.norm(np.diff(p,axis=0),axis=1).sum())
        lib.silk(n,P(L),P(R),P(U),P(Fo),W,H,P(layer),P(TEX),F(t),F(length),F(s.op*opacity),F(burn),F(s.seed))

def body_spine(B,i0,i1,off0,grow,wav,t,ph,side,n=120):
    """points floating beside the body from index i0 (head side) toward the tail"""
    idx=np.linspace(i0,i1,n); u=np.linspace(0,1,n)
    pts=np.array(B.P); nm=np.array(B.N)
    k=np.arange(B.n)
    px=np.interp(idx,k,pts[:,0]); py=np.interp(idx,k,pts[:,1])
    nx=np.interp(idx,k,nm[:,0]); ny=np.interp(idx,k,nm[:,1])
    over=np.maximum(0,idx-(B.n-1))*5.0
    tx,ty=B.T[B.n-1]; px=px+tx*over; py=py+ty*over
    c=smooth(smooth(np.stack([px,py],1),11),11); px,py=c[:,0],c[:,1]
    nn=normal(c)
    if np.sum(nn[:,0]*nx+nn[:,1]*ny)<0: nn=-nn
    nx,ny=nn[:,0],nn[:,1]
    nx,ny=np.convolve(np.pad(nx,14,mode='edge'),np.ones(29)/29,'valid'),np.convolve(np.pad(ny,14,mode='edge'),np.ones(29)/29,'valid')
    o=side*(off0+grow*u**1.4+wav*np.sin(u*8.0-t*5.2+ph)*(0.3+u))
    q=smooth(smooth(smooth(np.stack([px+nx*o,py+ny*o],1),10),10),10)
    q[:,1]-=34*u**2
    return q

def body_sheets(B,t):
    # the big sheets flare well clear of the body so they are seen, not hidden behind it
    back=[
     Sheet(body_spine(B,30,340,55,190,34,t,0.3,1),   170, 1.3, 0.95,3.8,0.0),
     Sheet(body_spine(B,90,385,45,165,42,t,2.4,-1),  145,-2.1, 0.8, 3.3,2.2),
    ]
    hx,hy=B.P[0]; h=np.array((hx,hy))
    # two mantles thrown out from behind the head, deliberately unlike each other
    back.append(Sheet(sway(bez(h+(-40,40),h+(-300,70),h+(-130,-260),h+(-300,-330)),34,1.0,t,4.4,0.5),160,4.9,0.8,3.0,1.0,0.92))
    back.append(Sheet(sway(bez(h+(60,0),h+(270,-130),h+(330,150),h+(175,390)),40,0.9,t,3.8,3.1),132,-5.6,1.05,4.0,3.3,0.90))
    front=[Sheet(body_spine(B,175,400,-4,34,46,t,1.2,-1),88,6.2,1.3,4.4,1.7,0.55)]
    return back,front

def base_sheets(t,grow):
    d=(1-grow)*260
    a=sway(bez((-5,1240+d),(75,1110+d),(-45,950+d),(38,745+d)),30,1.0,t,4.4,0.0)
    b=sway(bez((548,1245+d),(440,1120+d),(575,1010+d),(492,860+d)),26,1.2,t,5.0,2.0)
    return [Sheet(a,118,7.4,1.0,3.4,0.6,0.9),Sheet(b,92,-8.3,1.3,4.1,2.9,0.85)]

# ---------- compositing ----------
def blank(): return np.zeros((H,W,4),np.float32)
def glow_under(layer,strength):
    a=cv2.resize(layer[...,3],(W//6,H//6),interpolation=cv2.INTER_AREA)
    a=cv2.resize(cv2.GaussianBlur(a,(0,0),3.2),(W,H),interpolation=cv2.INTER_LINEAR)*strength
    a=np.clip(a,0,255)[...,None]/255
    g=np.concatenate([np.array((10,95,255),np.float32)*a,255*a],-1).astype(np.float32)
    return layer+g*(1-layer[...,3:4]/255)
_YY=np.arange(H,dtype=np.float32)[:,None]
LOW=(1-0.34*np.clip((_YY-800)/90,0,1))[...,None]          # thinner over the hand so the cards stay readable
def veil(layer): layer*=LOW; return layer
def to_u8(layer): return np.ascontiguousarray(np.clip(layer,0,255).astype(np.uint8))
def paint_on(c,layer):
    arr=to_u8(layer)
    s=cairo.ImageSurface(cairo.FORMAT_ARGB32,W,H,data=memoryview(arr).cast("B"),stride=W*4)
    c.save(); c.set_source_surface(s,0,0); c.paint(); c.restore(); s.finish()

# ---------- sparks ----------
def spark(c,x,y,r,a,heat,ang):
    if a<=0.02: return
    col=WHITE if heat>0.8 else PALE if heat>0.5 else MID if heat>0.25 else DEEP
    g=cairo.RadialGradient(x,y,0,x,y,r*3.6)
    g.add_color_stop_rgba(0,*MID,0.6*a); g.add_color_stop_rgba(0.4,*MID,0.22*a); g.add_color_stop_rgba(1,*DEEP,0)
    c.set_source(g); c.arc(x,y,r*3.6,0,TAU); c.fill()
    c.save(); c.translate(x,y); c.rotate(ang)
    c.move_to(r*1.7,0); c.curve_to(r*0.5,r*0.95,-r*0.7,r*0.55,-r*2.6,0); c.curve_to(-r*0.7,-r*0.65,r*0.6,-r*0.9,r*1.7,0)
    c.restore(); c.set_source_rgba(*col,a); c.fill()
    c.arc(x,y,r*0.62,0,TAU); c.set_source_rgba(*PALE,a); c.fill()
    if r>3.2:
        c.arc(x,y,r*0.34,0,TAU); c.set_source_rgba(*WHITE,a); c.fill()

def sheet_sparks(c,sheets,t,grow,count,seed):
    rng=random.Random(seed)
    for k in range(count):
        sh=sheets[rng.randrange(len(sheets))]
        u0=rng.uniform(0.12,0.98); per=rng.uniform(0.7,1.5); ph0=rng.random(); side=rng.choice((-1,1))
        r=1.8+7.2*rng.random()**2.4; far=rng.uniform(55,190); rise=rng.uniform(50,180); wig=rng.uniform(5,20)
        ph=(t/per+ph0)%1.0
        i=int(u0*(len(sh.p)-1)); p=sh.p[i]; nm=normal(sh.p)[i]
        d=sh.w*0.28+far*ph
        x=p[0]+side*nm[0]*d+wig*math.sin(ph*7+k)
        y=p[1]+side*nm[1]*d-rise*ph*ph
        vx=side*nm[0]*far+wig*7*math.cos(ph*7+k); vy=side*nm[1]*far-2*rise*ph
        a=math.sin(math.pi*min(1,ph*1.05))**0.6*grow
        spark(c,float(x),float(y),r*(1-0.35*ph),a,1-ph*0.9+rng.uniform(-0.1,0.1),math.atan2(vy,vx))

# ---------- ending: the sheets unfurl, roll over, burn into holes and scatter as sparks ----------
class SilkEnding:
    def __init__(s,B,T0):
        s.B=B; s.T0=T0
    def draw(s,t,c,allfade):
        a=t-s.T0
        if a<0: return
        k=clamp(a/1.25)
        back,front=body_sheets(s.B,t)
        sheets=back+front+base_sheets(t,1.0)
        layer=blank()
        inn=ss(0.0,0.24,a)
        moved=[]
        for n,sh in enumerate(sheets):
            p=sh.p; u=np.linspace(0,1,len(p))[:,None]
            cen=p.mean(0)
            side=1 if n%2 else -1
            ang=side*(0.55+0.18*(n%3))*ss(0,1,k)*(0.25+u[:,0])          # rolling over, tip first
            q=p-cen
            q=np.stack([q[:,0]*np.cos(ang)-q[:,1]*np.sin(ang), q[:,0]*np.sin(ang)+q[:,1]*np.cos(ang)],1)
            away=(cen-np.array((270.0,560.0))); away/=np.linalg.norm(away)+1e-9
            sh.p=cen+q*(1+0.22*k)+away*(95*k)+np.array((0,-190.0))*k*k*(0.35+u)
            burn=clamp((a-0.20-0.04*(n%4))/0.92)
            sh.draw(layer,t,inn*allfade,burn,1+0.75*ss(0,0.55,k))
            moved.append((sh,burn))
        hx,hy=s.B.P[0]
        yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
        face=np.exp(-(((xx-hx)/125)**2+((yy-hy-25)/165)**2)**2)
        layer*=(1-0.82*face*(1-ss(0.35,0.8,a)))[...,None]
        veil(layer)
        layer=glow_under(layer,0.2*(1-ss(0.4,1.0,k)))
        paint_on(c,layer)
        # sparks shaken out of the holes
        rng=random.Random(404)
        for j in range(420):
            n=rng.randrange(len(moved)); sh,burn=moved[n]
            u0=rng.uniform(0.02,0.95); born=0.22+0.04*(n%4)+rng.uniform(0.02,0.80); life=rng.uniform(0.35,0.85)
            off=rng.uniform(-0.5,0.5); vx=rng.uniform(-120,120); vy=rng.uniform(-240,30); r=1.6+7.0*rng.random()**2.6
            age=a-born
            if age<0 or age>life: continue
            i=int(u0*(len(sh.p)-1)); p=sh.p[i]; nm=normal(sh.p)[i]
            x=p[0]+nm[0]*off*sh.w+vx*age+9*math.sin(age*11+j); y=p[1]+nm[1]*off*sh.w+vy*age+60*age*age
            q=age/life
            spark(c,float(x),float(y),r*(1-0.45*q),(1-ss(0.6,1,q))*ss(0,0.1,q)*allfade,1-q,math.atan2(vy+120*age,vx))
