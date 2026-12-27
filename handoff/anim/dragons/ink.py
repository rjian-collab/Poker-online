import math, random, sys
import numpy as np, cv2, cairocffi as cairo

W,H=540,1168
FPS=20; DUR=5.2; N=int(FPS*DUR)
PAPER=(0.937,0.920,0.875)

import os
ELEM=os.environ.get('ELEM','fire')
_PAL=dict(
 fire =dict(INK=(0.16,0.045,0.035),DEEP=(0.55,0.08,0.045),MID=(0.90,0.29,0.06),PALE=(1.0,0.66,0.15),WHITE=(1.0,0.94,0.76),RED=(0.46,0.09,0.08),GOLD=(1.0,0.93,0.55)),
 wind =dict(INK=(0.035,0.13,0.15),DEEP=(0.11,0.37,0.40),MID=(0.40,0.72,0.66),PALE=(0.74,0.92,0.82),WHITE=(0.97,0.995,0.95),RED=(0.46,0.20,0.24),GOLD=(0.96,0.72,0.22)),
 earth=dict(INK=(0.125,0.08,0.045),DEEP=(0.37,0.23,0.11),MID=(0.63,0.44,0.22),PALE=(0.83,0.68,0.42),WHITE=(0.97,0.91,0.76),RED=(0.45,0.17,0.10),GOLD=(0.55,0.83,0.30)))
globals().update(_PAL[ELEM])
def mix(a,b,t): return tuple(a[i]+(b[i]-a[i])*t for i in range(3))
def clamp(v,a=0.,b=1.): return max(a,min(b,v))
def ss(a,b,t):
    x=clamp((t-a)/(b-a)); return x*x*(3-2*x)

# ---------- smooth value noise (1d) ----------
_rng=random.Random(7); _T=[_rng.random() for _ in range(1024)]
def noise(x):
    i=math.floor(x); f=x-i; f=f*f*(3-2*f)
    return _T[i&1023]*(1-f)+_T[(i+1)&1023]*f

# ---------- geometry ----------
def bez(p0,p1,p2,p3,n=20):
    out=[]
    for i in range(n+1):
        t=i/n; u=1-t
        out.append((u*u*u*p0[0]+3*u*u*t*p1[0]+3*u*t*t*p2[0]+t*t*t*p3[0],
                    u*u*u*p0[1]+3*u*u*t*p1[1]+3*u*t*t*p2[1]+t*t*t*p3[1]))
    return out
def path(cmds,n=14):
    """cmds: start point, then (c1,c2,end) triples"""
    pts=[cmds[0]]; cur=cmds[0]
    for c1,c2,e in cmds[1:]:
        pts+=bez(cur,c1,c2,e,n)[1:]; cur=e
    return pts
def normals(pts):
    out=[]
    for i in range(len(pts)):
        a=pts[max(i-1,0)]; b=pts[min(i+1,len(pts)-1)]
        dx,dy=b[0]-a[0],b[1]-a[1]; l=math.hypot(dx,dy) or 1
        out.append((dy/l,-dx/l))
    return out
def poly(c,pts,close=True):
    c.move_to(*pts[0])
    for p in pts[1:]: c.line_to(*p)
    if close: c.close_path()
def fill(c,pts,col,a=1.0):
    poly(c,pts); c.set_source_rgba(*col,a); c.fill()

def brush(c,pts,w,col=INK,a=1.0,taper=(0.15,0.3),seed=0,rough=0.35):
    """tapered calligraphic stroke"""
    n=len(pts)
    if n<2: return
    nm=normals(pts); L=[]; R=[]
    for i,(p,q) in enumerate(zip(pts,nm)):
        t=i/(n-1)
        k=1.0
        if taper[0]>0: k*=min(1,(t/taper[0]))**0.7 if t<taper[0] else 1
        if taper[1]>0 and t>1-taper[1]: k*=max(0,(1-t)/taper[1])**0.8
        h=w*0.5*k*(1-rough+2*rough*noise(seed*13.7+i*0.21))
        L.append((p[0]+q[0]*h,p[1]+q[1]*h)); R.append((p[0]-q[0]*h,p[1]-q[1]*h))
    fill(c,L+R[::-1],col,a)

def flying_white(c,pts,w,col,a,seed,strands=6):
    """dry brush: many broken hair strokes"""
    nm=normals(pts); rng=random.Random(seed); n=len(pts)
    for k in range(strands):
        off=(k/(strands-1)-0.5)*w+rng.uniform(-1,1)*w*0.07
        i=int(rng.uniform(0,0.15)*n)
        while i<n-3:
            ln=int(rng.uniform(0.15,0.55)*n)
            seg=[(pts[j][0]+nm[j][0]*off,pts[j][1]+nm[j][1]*off) for j in range(i,min(n,i+ln))]
            brush(c,seg,w/strands*rng.uniform(0.5,1.2),col,a*rng.uniform(0.55,1),(0.2,0.6),seed+k)
            i+=ln+int(rng.uniform(0.04,0.2)*n)+1

# ---------- dragon spine ----------
CTRL={
 'fire': [(60,1520,-60),(40,1230,-60),(190,1090,-40),(430,1010,40),(465,845,90),(300,730,30),
          (130,660,-80),(80,500,-90),(165,370,-40),(330,215,40),(445,265,130),(400,365,200),(270,358,250)],
 'wind': [(620,1420,-60),(430,1210,-60),(110,1120,-40),(60,975,40),(250,880,90),(470,800,30),
          (455,655,-60),(215,615,-90),(70,500,-40),(95,300,40),(275,190,130),(380,300,200),(270,358,250)],
 'earth':[(260,1560,-60),(520,1300,-60),(470,1080,-20),(235,1055,50),(90,940,80),(120,760,30),
          (320,720,-70),(480,610,-80),(470,420,-40),(375,245,40),(160,215,130),(140,345,200),(270,358,250)],
}[ELEM]
def catmull(P,step=3.0):
    pts=[]
    for i in range(len(P)-1):
        p0=P[max(i-1,0)];p1=P[i];p2=P[i+1];p3=P[min(i+2,len(P)-1)]
        for j in range(40):
            t=j/40
            pts.append(tuple(0.5*(2*p1[k]+(-p0[k]+p2[k])*t+(2*p0[k]-5*p1[k]+4*p2[k]-p3[k])*t*t+(-p0[k]+3*p1[k]-3*p2[k]+p3[k])*t*t*t) for k in range(3)))
    pts.append(P[-1])
    a=np.array(pts); d=np.r_[0,np.cumsum(np.hypot(*np.diff(a[:,:2],axis=0).T))]
    s=np.arange(0,d[-1],step)
    return s,np.stack([np.interp(s,d,a[:,k]) for k in range(3)],1),d[-1]
S,SP,TOTAL=catmull(CTRL)
def spine_at(s):
    if s<0:  # continue straight below the screen
        d=SP[4]-SP[0]; d=d/np.hypot(d[0],d[1]); return SP[0]+d*s
    if s>TOTAL:
        d=SP[-1]-SP[-5]; d=d/np.hypot(d[0],d[1]); return SP[-1]+d*(s-TOTAL)
    return np.array([np.interp(s,S,SP[:,k]) for k in range(3)])

BL=1850.0; DS=5.0; R0=42.0
def persp(z): return 900/(900-z)
def width_prof(u):   # u: 0 head ... 1 tail
    if u<0.06: return 0.94
    if u<0.3: return 0.94+0.12*math.sin((u-0.06)/0.24*math.pi/2)
    return max(0.04,1.04*(1-((u-0.3)/0.7)**1.5))

class Body:
    def __init__(self,sh,t):
        n=int(BL/DS)+1
        P=np.array([spine_at(sh-i*DS) for i in range(n)])
        nm=normals([(p[0],p[1]) for p in P])
        amp=np.array([ss(0,260,i*DS)*13 for i in range(n)])
        wig=amp*np.sin(np.arange(n)*DS/95-t*7.5)
        P[:,0]+=np.array([q[0] for q in nm])*wig; P[:,1]+=np.array([q[1] for q in nm])*wig
        self.P=[(float(p[0]),float(p[1])) for p in P]; self.Z=P[:,2]
        self.n=n
        nm=normals(self.P)          # points head->tail
        self.N=[(-a,-b) for a,b in nm]  # left of travel direction
        self.T=[(q[1],-q[0]) for q in self.N]   # tail direction
        # dorsal side: keep it mostly upward, rolling smoothly through vertical parts
        d=np.array([math.tanh(-q[1]*2.6+0.25) for q in self.N])
        d=np.convolve(np.pad(d,14,mode='edge'),np.ones(29)/29,'valid')
        self.D=np.ones(n)
        self.R=[R0*width_prof(i/(n-1))*persp(self.Z[i]) for i in range(n)]
    def at(self,i,u):
        """i float index, u in -1..1 where +1 = dorsal edge"""
        i=clamp(i,0,self.n-1.001); a=int(i); f=i-a
        p=self.P[a];q=self.P[a+1];m=self.N[a];o=self.N[a+1]
        r=self.R[a]*(1-f)+self.R[a+1]*f
        side=-1
        nx=m[0]*(1-f)+o[0]*f; ny=m[1]*(1-f)+o[1]*f
        return (p[0]*(1-f)+q[0]*f+nx*r*u*side, p[1]*(1-f)+q[1]*f+ny*r*u*side)
    def band(self,i0,i1,u0,u1):
        return [self.at(i,u0) for i in range(i0,i1+1)]+[self.at(i,u1) for i in range(i1,i0-1,-1)]

def fog(col,z): return mix(col,PAPER,clamp((-z-40)/420,0,0.22))

def fin(c,B,i,z):
    import elem
    elem.fin(c,B,i,z,fog)

# brush hairs that live on the body: (u across, colour, seed, width)
_r=random.Random(77); HAIRS=[]
for _k in range(48):
    _u=_r.uniform(-0.95,1.12)
    if _u>0.45: _c=INK if _r.random()<0.75 else DEEP
    elif _u>0.0: _c=_r.choice((DEEP,MID,PALE,INK))
    elif _u>-0.45: _c=_r.choice((PALE,PALE,WHITE,MID))
    else: _c=_r.choice((WHITE,WHITE,PALE,INK))
    HAIRS.append((_u,_c,_k,_r.uniform(0.5,1.5)))
def hairs(c,B,j0,j1,z):
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    for u,col,k,wk in HAIRS:
        run=[]
        def flush():
            if len(run)>1:
                mid=run[len(run)//2][1]
                c.set_line_width(max(0.8,B.R[mid]*0.125*wk*(0.3+1.7*noise(mid*0.035+k*5.3))))
                c.set_source_rgba(*fog(col,z),0.92); poly(c,[p for p,_ in run],False); c.stroke()
            del run[:]
        for n,i in enumerate(range(j0,j1+1,2)):
            if noise(i*0.028+k*13.7)>0.47:
                run.append((B.at(i,clamp(u+0.45*math.sin(i*0.026+k*0.9)+0.25*math.sin(i*0.061+k*2.3),-1.05,1.18)),i))
                if len(run)>=5: last=run[-1]; flush(); run.append(last)
            else: flush()
        flush()

def segment(c,B,i0,i1,z):
    j1=min(i1+2,B.n-1); j0=max(i0-1,0)
    rm=B.R[(i0+i1)//2]
    full=B.band(j0,j1,1,-1)
    fill(c,full,fog(mix(MID,DEEP,0.35),z))
    c.save(); poly(c,full); c.clip()
    # wash: dark back, pale flank, white belly
    fill(c,B.band(j0,j1,1.1,0.55),fog(INK,z),0.45)
    fill(c,B.band(j0,j1,1.1,0.25),fog(DEEP,z),0.45)
    fill(c,B.band(j0,j1,0.0,-1.1),fog(PALE,z),0.55)
    fill(c,B.band(j0,j1,-0.34,-1.1),fog(WHITE,z),0.6)
    # wet blotches fixed to the body
    for i in range(j0-(j0%6),j1+6,6):
        rng=random.Random(i*31+5)
        p=B.at(i,rng.uniform(-0.3,1.0)); rr=max(2,rm*rng.uniform(0.45,1.0))
        col=fog(INK if rng.random()<0.45 else (PALE if rng.random()<0.5 else DEEP),z)
        g=cairo.RadialGradient(p[0],p[1],0,p[0],p[1],rr)
        g.add_color_stop_rgba(0,*col,0.34); g.add_color_stop_rgba(0.75,*col,0.2); g.add_color_stop_rgba(1,*col,0)
        c.set_source(g); c.arc(p[0],p[1],rr,0,7); c.fill()
    # scales: rows of crescents opening toward the head
    step=max(2,int(round(rm*0.36/DS)))
    rows=[0.40,0.08] if ELEM=='fire' else []
    if ELEM=='wind':       # long streamlines instead of scales
        for i in range((j0//22-3)*22,j1+22,22):
            if i<6 or i>B.n-30: continue
            rng=random.Random(i*7+2)
            for k in range(2):
                u=rng.uniform(-0.2,0.85)
                brush(c,bez(B.at(i,u),B.at(i+8,u+0.3),B.at(i+17,u-0.25),B.at(i+rng.randint(24,40),u+rng.uniform(-0.2,0.2)),14),max(1.0,rm*0.10),fog(INK if k else WHITE,z),0.85,(0.25,0.55),i+k,0.3)
    if ELEM=='earth':      # hide split into plates by cracks
        for i in range((j0//9-2)*9,j1+9,9):
            if i<6 or i>B.n-14: continue
            rng=random.Random(i*7+2)
            u=1.0; pts=[B.at(i,u)]; d=0
            while u>-0.3:
                u-=rng.uniform(0.2,0.45); d+=rng.uniform(-4,5); pts.append(B.at(i+d,u))
            brush(c,pts,max(1.2,rm*0.10),fog(INK,z),0.92,(0.05,0.4),i,0.6)
            brush(c,[(p[0]+1.6,p[1]+1.6) for p in pts],max(0.8,rm*0.05),fog(WHITE,z),0.6,(0.2,0.4),i+1,0.4)
            if rng.random()<0.6:
                q=pts[rng.randrange(1,len(pts))]
                brush(c,[q,B.at(i+rng.randint(6,11),rng.uniform(-0.1,0.8))],max(1.0,rm*0.07),fog(INK,z),0.85,(0.05,0.6),i+2,0.6)
    for i in range((j0//step-2)*step,j1+2*step,step):
        if i<8 or i>B.n-12 or noise(i*0.055+3)<0.56: continue
        for k,u in enumerate(rows):
            ii=i+(step*0.5 if k%2 else 0); du=0.19
            a=B.at(ii,u+du); m=B.at(ii+step*1.25,u); b=B.at(ii,u-du)
            cr=bez(a,(a[0]*0.2+m[0]*0.8,a[1]*0.2+m[1]*0.8),(b[0]*0.2+m[0]*0.8,b[1]*0.2+m[1]*0.8),b,8)
            brush(c,cr,max(1.0,rm*0.085),fog(INK,z),0.85 if u>-0.1 else 0.55,(0.3,0.3),int(ii*3)+k,0.2)
    hairs(c,B,j0,j1,z)
    # belly plates
    bs=max(4,int(round(rm*0.8/DS)))
    for i in range((j0//bs-1)*bs,j1+bs,bs):
        if i<3 or i>B.n-10: continue
        a=B.at(i,-0.42);m=B.at(i+bs*0.9,-0.72);b=B.at(i,-1.02)
        brush(c,bez(a,m,m,b,8),max(1.0,rm*0.07),fog(DEEP,z),0.85,(0.2,0.2),i)
    from brush import bristle
    for i in range((j0//34-2)*34,j1+1,34):
        if i<6 or i>B.n-50: continue
        rng=random.Random(i*19+3); s_=rng.choice((-1,1))
        sweep=bez(B.at(i,1.15*s_),B.at(i+14,0.55*s_),B.at(i+28,0.1*s_),B.at(i+52,rng.uniform(-0.5,0.2)*s_),14)
        bristle(c,sweep,rm*rng.uniform(0.6,1.05),fog(INK if s_>0 else (DEEP if rng.random()<0.6 else WHITE),z),0.9,i,14,0.2,0.75,0.35)
    c.restore()
    # ink contour with pressure changes following body coordinates
    for u,base,seed in ((1.0,0.22,3),(-1.0,0.15,91)):
        L=[];Rr=[]
        for i in range(j0,j1+1):
            r=B.R[i]; taper=1
            w=max(1.0,r*base*(0.08+3.0*noise(seed+i*0.033)**2.2))
            L.append(B.at(i,u*(1+w*0.55/max(r,1)))); Rr.append(B.at(i,u*(1-w*0.55/max(r,1))))
        fill(c,L+Rr[::-1],fog(INK,z))
    for i in range(i0,i1):
        if i%20==5 and 6<i<B.n-40: fin(c,B,i,z)
    if i1>=B.n-2:
        if ELEM!='fire': tail(c,B,z)
        tail_end(c,B,z)

def tail(c,B,z):
    i=B.n-3; p=B.P[i]; tx,ty=B.T[i]; nx,ny=-ty,tx
    for k,(side,ln) in enumerate(((-1,78),(-.45,105),(0,128),(.5,98),(1,72))):
        e=(p[0]+tx*ln+nx*side*46,p[1]+ty*ln+ny*side*46)
        cur=bez(p,(p[0]+tx*ln*0.45,p[1]+ty*ln*0.45),(p[0]+tx*ln*0.55+nx*side*55,p[1]+ty*ln*0.55+ny*side*55),e,16)
        brush(c,cur,17,fog(INK,z),0.95,(0.05,0.7),k+40)
        brush(c,cur,8,fog(MID,z),0.9,(0.1,0.7),k+50)

def tail_end(c,B,z):
    import elem
    i=B.n-6; p=B.P[i]; tx,ty=B.T[i]; ang=math.atan2(ty,tx)
    if ELEM=='fire':
        for k,(da,ln) in enumerate(((-0.6,110),(0.05,160),(0.62,100))):
            elem.flame(c,p[0],p[1],ang+da,ln,40,880+k,elem.T[0])
    elif ELEM=='earth':
        elem.rock(c,p[0]+tx*30,p[1]+ty*30,34,ang,31)
        for k,da in enumerate((-1.3,0.1,1.4)):
            elem.rock(c,p[0]+tx*30+math.cos(ang+da)*36,p[1]+ty*30+math.sin(ang+da)*36,15,ang+da,40+k)
    else:
        for k,(da,ln) in enumerate(((-0.75,120),(-0.25,165),(0.3,140),(0.8,100))):
            q=(p[0]+math.cos(ang+da)*ln,p[1]+math.sin(ang+da)*ln)
            cur=bez(p,(p[0]+tx*ln*0.5,p[1]+ty*ln*0.5),(q[0]-tx*ln*0.1,q[1]-ty*ln*0.1),q,18)
            brush(c,cur,22,fog(INK,z),0.95,(0.15,0.6),k+40); brush(c,cur,13,fog(PALE if k%2 else MID,z),0.97,(0.2,0.6),k+50)

def leg(c,B,s_u,sidek,t,z):
    i=int(s_u*(B.n-1)); r=B.R[i]; tx,ty=B.T[i]
    bm=B.at(i,-1); o=B.at(i,0); l=math.hypot(bm[0]-o[0],bm[1]-o[1]) or 1
    nx,ny=(bm[0]-o[0])/l,(bm[1]-o[1])/l
    if sidek<0: nx,ny=-nx,-ny
    sw=math.sin(t*6+i)*0.12
    hip=B.at(i,-0.35*sidek)
    knee=(hip[0]+nx*r*1.35+tx*r*(0.75+sw), hip[1]+ny*r*1.35+ty*r*(0.75+sw))
    paw=(knee[0]+nx*r*0.85-tx*r*(0.75-sw), knee[1]+ny*r*0.85-ty*r*(0.75-sw))
    far=sidek<0
    base=fog(mix(DEEP,PAPER,0.18 if far else 0.0),z); ink=fog(INK,z)
    def limb(a,b,w0,w1):
        dx,dy=b[0]-a[0],b[1]-a[1]; d=math.hypot(dx,dy) or 1; px,py=-dy/d,dx/d
        L=bez((a[0]+px*w0,a[1]+py*w0),(a[0]+px*w0*1.3+dx*.3,a[1]+py*w0*1.3+dy*.3),(b[0]+px*w1-dx*.3,b[1]+py*w1-dy*.3),(b[0]+px*w1,b[1]+py*w1),12)
        Rr=bez((b[0]-px*w1,b[1]-py*w1),(b[0]-px*w1-dx*.3,b[1]-py*w1-dy*.3),(a[0]-px*w0*1.2+dx*.3,a[1]-py*w0*1.2+dy*.3),(a[0]-px*w0,a[1]-py*w0),12)
        fill(c,L+Rr,base)
        brush(c,L,r*0.14,ink,1,(0.2,0.05),i); brush(c,Rr,r*0.11,ink,1,(0.05,0.2),i+2)
        for k in (0.3,0.5,0.7):
            q=(a[0]+dx*k,a[1]+dy*k); h=(w0+(w1-w0)*k)*0.55
            brush(c,bez((q[0]+px*h,q[1]+py*h),(q[0]+dx*.16,q[1]+dy*.16),(q[0]+dx*.16,q[1]+dy*.16),(q[0]-px*h,q[1]-py*h),8),r*0.06,ink,0.8,(0.3,0.3),k*10)
    limb(hip,knee,r*0.50,r*0.29); limb(knee,paw,r*0.29,r*0.21)
    # elbow tuft
    for k in range(3):
        e=(knee[0]+tx*r*(1.1+0.25*k)+nx*r*(0.25-0.3*k), knee[1]+ty*r*(1.1+0.25*k)+ny*r*(0.25-0.3*k))
        brush(c,bez(knee,(knee[0]+nx*r*0.5,knee[1]+ny*r*0.5),(e[0]-tx*r*0.5,e[1]-ty*r*0.5),e,12),r*0.2,ink,0.95,(0.1,0.7),k)
    ang=math.atan2(paw[1]-knee[1],paw[0]-knee[0])
    for k,da in enumerate((-1.25,-0.45,0.35,1.9)):
        a=ang+da; d=(math.cos(a),math.sin(a)); ln=r*(0.78 if k<3 else 0.5)
        j=(paw[0]+d[0]*ln,paw[1]+d[1]*ln)
        hook=a+(0.9 if k<3 else -0.9)
        tip=(j[0]+math.cos(hook)*r*0.55,j[1]+math.sin(hook)*r*0.55)
        brush(c,bez(paw,paw,j,j,8),r*0.33,ink,1,(0,0),k,0.1)
        brush(c,bez(paw,paw,j,j,8),r*0.19,base,1,(0,0),k,0.1)
        cl=bez(j,(j[0]+d[0]*r*0.4,j[1]+d[1]*r*0.4),(tip[0],tip[1]),tip,10)
        brush(c,cl,r*0.27,ink,1,(0,0.85),k,0.05)
        brush(c,cl[:6],r*0.09,WHITE,0.9,(0,0.6),k,0.05)
    c.arc(*paw,r*0.22,0,7); c.set_source_rgb(*base); c.fill()

# ---------- head (local: neck at 0,0, facing +x, up = -y, neck radius 40) ----------
def ol(c,pts,w,seed=0,col=INK,taper=(0.08,0.12)):
    brush(c,pts,w,col,1,taper,seed,0.28)

def lock(c,root,c1,c2,tip,w,col,seed):
    a=bez((root[0],root[1]-w*0.5),(c1[0],c1[1]-w*0.45),(c2[0],c2[1]-w*0.2),tip,16)
    b=bez(tip,(c2[0],c2[1]+w*0.25),(c1[0],c1[1]+w*0.5),(root[0],root[1]+w*0.5),16)
    fill(c,a+b,col)
    mid=bez(root,c1,c2,tip,16)
    flying_white(c,mid[2:-1],w*0.45,INK,0.75,seed,4)
    ol(c,a,4.2,seed); ol(c,b,3.0,seed+1)

def horn(c,pts_main,branches,col,w):
    for k,(pts,wd) in enumerate([(pts_main,w)]+[(b,w*0.62) for b in branches]):
        brush(c,pts,wd+7,INK,1,(0,0.45),k,0.1)
        brush(c,pts,wd,col,1,(0,0.5),k,0.1)
        nm=normals(pts)
        brush(c,[(p[0]-q[0]*wd*0.22,p[1]-q[1]*wd*0.22) for p,q in zip(pts,nm)],wd*0.3,mix(col,DEEP,0.55),0.8,(0.1,0.5),k+3)
        if k==0:
            for j in range(3,len(pts)//2+4,4):
                p=pts[j];q=nm[j];h=wd*0.45
                brush(c,[(p[0]+q[0]*h,p[1]+q[1]*h),(p[0]+2,p[1]),(p[0]-q[0]*h,p[1]-q[1]*h)],2.2,INK,0.8,(0.3,0.3),j)

def whisker(c,root,c1,c2,end,t,ph,w):
    pts=bez(root,c1,c2,end,44)
    nm=normals(pts)
    q=[(p[0]+n[0]*math.sin(i/44*7-t*8+ph)*13*(i/44),p[1]+n[1]*math.sin(i/44*7-t*8+ph)*13*(i/44)) for i,(p,n) in enumerate(zip(pts,nm))]
    brush(c,q,w+3.5,INK,1,(0,0.55),3,0.2)
    brush(c,q[:34],w*0.45,PALE,1,(0,0.5),4,0.1)

def head(c,t,op):
    sw=lambda k: math.sin(t*7+k)*7
    hb=(0.86,0.80,0.62)  # pale horn
    # far horn
    horn(c,bez((34,-52),(5,-96),(-50,-84),(-106,-134+sw(1)*.4),24),[bez((-8,-82),(-20,-108),(-20,-126),(-6,-150),14)],mix(hb,DEEP,0.45),13)
    # mane, far layer
    for k,(root,tip,w) in enumerate((((6,-40),(-92,-82),28),((-4,-18),(-118,-34),34),((-6,8),(-112,20),34),((0,30),(-82,66),28),((24,38),(-30,90),22))):
        tp=(tip[0],tip[1]+sw(k*1.3))
        lock(c,root,(root[0]-45,root[1]-14),(tp[0]+55,tp[1]+22*(1 if k%2 else -1)),tp,w,mix(DEEP,INK,0.25) if k%2==0 else MID,k+200)
    whisker(c,(146,-44),(168,-150),(40,-112),(-96,-168),t,1.7,4)
    jaw=op*0.50; up=op*0.13
    H=(44,4)
    def rot(pts,a):
        ca,sa=math.cos(a),math.sin(a)
        return [(H[0]+(x-H[0])*ca-(y-H[1])*sa, H[1]+(x-H[0])*sa+(y-H[1])*ca) for x,y in pts]
    lip=rot([(44,4)]+path([(44,4),((64,-8),(80,0),(98,-5)),((118,-12),(134,-4),(152,-9)),((162,-11),(170,-15),(172,-24))]),-up)
    ltop=rot(path([(44,4),((66,20),(100,12),(126,16)),((140,18),(150,8),(158,4))]),jaw)
    # mouth cavity
    cav=lip+ltop[::-1]
    fill(c,cav,mix(RED,INK,0.45))
    c.save(); poly(c,cav); c.clip()
    g=cairo.RadialGradient(100,18,4,100,18,60); g.add_color_stop_rgba(0,*RED,0.95); g.add_color_stop_rgba(1,*RED,0)
    c.set_source(g); c.paint(); c.restore()
    tg=rot(path([(52,10),((82,12),(104,-2),(130,4)),((146,8),(150,-4),(140,-8))]),jaw*0.62)
    brush(c,tg,17,INK,1,(0,0.3),5,0.1); brush(c,tg,11,(0.66,0.33,0.29),1,(0,0.35),5,0.1)
    def tooth(base,dx,dy,w,a):
        x,y=base
        pts=bez((x-w,y),(x-w*0.7,y+dy*0.55),(x+dx*0.3,y+dy*0.85),(x+dx,y+dy),8)+bez((x+dx,y+dy),(x+dx*0.6+w*0.6,y+dy*0.55),(x+w,y+dy*0.25),(x+w,y),8)
        pts=rot(pts,a); fill(c,pts,WHITE); ol(c,pts,2.6,int(x),taper=(0.05,0.05))
    # lower jaw
    lj=rot(path([(40,6),((66,20),(100,12),(126,16)),((140,18),(150,8),(158,4)),((170,8),(166,24),(150,34)),((128,52),(96,44),(70,50)),((46,56),(10,48),(-4,36)),((14,26),(28,16),(40,6))]),jaw)
    fill(c,lj,MID)
    c.save(); poly(c,lj); c.clip()
    fill(c,rot(path([(0,44),((50,30),(110,34),(170,14)),((170,70),(0,80),(0,44))]),jaw),WHITE,0.75)
    for k,x in enumerate(range(30,150,17)):
        ol(c,rot(bez((x,34),(x+10,42),(x+10,48),(x+2,56),8),jaw),2.4,k,DEEP,(0.3,0.3))
    c.restore()
    for x,y,dy,w in ((142,14,-27,7),(124,17,-12,4),(108,14,-11,4),(91,13,-10,4),(74,14,-9,3.5)):
        tooth((x,y),-4,dy,w,jaw)
    ol(c,lj,5.5,11)
    # chin beard
    for k,(x,y,ex,ey) in enumerate(((132,42,92,84),(104,46,52,92),(74,48,16,84))):
        r_,e_=rot([(x,y),(ex,ey+sw(k+2)*0.6)],jaw)
        lock(c,r_,(r_[0]+4,r_[1]+22),(e_[0]+22,e_[1]+4),e_,13,WHITE if k!=1 else PALE,k+300)
    # skull + upper jaw
    up_pts=rot(path([(-6,-36),((6,-54),(18,-60),(34,-60)),((42,-76),(66,-74),(74,-56)),((84,-42),(94,-40),(108,-42)),
                     ((124,-44),(128,-62),(146,-64)),((168,-66),(180,-44),(172,-24)),((170,-15),(162,-11),(152,-9)),
                     ((134,-4),(118,-12),(98,-5)),((80,0),(64,-8),(44,4)),((36,20),(16,34),(-6,36)),((-14,14),(-14,-14),(-6,-36))]),-up)
    fill(c,up_pts,MID)
    c.save(); poly(c,up_pts); c.clip()
    for cx,cy,rr,col,a in ((20,-52,60,INK,0.8),(110,-46,62,INK,0.55),(8,26,52,PALE,0.95),(120,-12,55,WHITE,0.95),(70,-2,40,WHITE,0.8),(150,-58,30,PALE,0.9),(48,-20,40,DEEP,0.7)):
        g=cairo.RadialGradient(cx,cy,0,cx,cy,rr); g.add_color_stop_rgba(0,*col,a); g.add_color_stop_rgba(0.6,*col,a*0.6); g.add_color_stop_rgba(1,*col,0)
        c.set_source(g); c.paint()
    # cheek scales
    for k,(x,y) in enumerate(((4,-8),(6,12),(18,2),(20,-18),(2,-26),(32,14),(16,24),(33,-4))):
        ol(c,bez((x+5,y-8),(x-7,y-7),(x-7,y+7),(x+5,y+8),8),2.6,k,INK,(0.3,0.3))
    c.restore()
    for x,y,dy,w in ((153,-12,34,8),(134,-9,13,4.5),(118,-9,11,4),(102,-7,12,4),(86,-4,10,3.5),(70,-3,8,3)):
        tooth((x,y),-5,dy,w,-up)
    ol(c,up_pts,6.0,21)
    ol(c,lip if False else rot(path([(46,-4),((68,-18),(86,-10),(104,-16)),((122,-22),(142,-16),(162,-22))]),-up),2.8,31,DEEP,(0.2,0.3))
    # snout: nostril curl, wrinkles
    R_=lambda p:rot(p,-up)
    ol(c,R_(path([(166,-34),((162,-52),(142,-54),(140,-42)),((139,-32),(153,-30),(154,-40))])),5,41,taper=(0.3,0.25))
    for k,x in enumerate((88,101,114)):
        ol(c,R_(bez((x,-40),(x+10,-34),(x+10,-28),(x+4,-22),8)),3.2,k+50,taper=(0.2,0.5))
    ol(c,R_(path([(34,-8),((48,4),(68,-6),(86,-22))])),3.4,61,taper=(0.3,0.5))
    # eye
    ew=R_(path([(48,-42),((58,-58),(76,-56),(84,-42)),((72,-30),(56,-30),(48,-42))]))
    fill(c,ew,WHITE); c.save(); poly(c,ew); c.clip()
    ix,iy=R_([(69,-43)])[0]
    c.arc(ix,iy,10.5,0,7); c.set_source_rgb(*GOLD); c.fill(); c.arc(ix+1.5,iy,5,0,7); c.set_source_rgb(*INK); c.fill()
    c.arc(ix-2,iy-3,2.4,0,7); c.set_source_rgb(1,1,1); c.fill(); c.restore()
    ol(c,ew,4,71,taper=(0.02,0.02))
    ol(c,R_(path([(92,-36),((82,-62),(52,-74),(30,-58)),((16,-50),(2,-54),(-14,-68))])),11,81,taper=(0.12,0.5))
    ol(c,R_(path([(72,-70),((52,-90),(28,-76),(6,-86))])),7,82,taper=(0.15,0.6))
    ol(c,R_(path([(80,-32),((68,-20),(50,-24),(36,-34))])),3.5,83,taper=(0.2,0.5))
    # near horn
    horn(c,bez((18,-54),(-28,-102),(-76,-62),(-150,-104+sw(0)*.4),30),
         [bez((-24,-78),(-44,-104),(-46,-128),(-32,-152),16),bez((-72,-80),(-96,-96),(-104,-116),(-100,-136),12)],hb,17)
    # ear fin
    for k,(e) in enumerate(((-58,-54),(-66,-30),(-60,-6))):
        lock(c,(6,-24+k*9),(-18,-44+k*10),(e[0]+20,e[1]-6),(e[0],e[1]+sw(k)*0.5),12,PALE if k%2 else WHITE,k+400)
    whisker(c,(150,-30),(232,-40),(196,74),(92,128),t,0,5.5)
    whisker(c,(60,40),(52,86),(20,96),(-22,140),t,3,3)
