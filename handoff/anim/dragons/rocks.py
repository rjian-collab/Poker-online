# falling rubble for the earth dragon: real tumbling 3-D stones (lit facets, grain, ink edge),
# smeared by their speed, shattering on the bottom edge of the screen.
import math,random
import numpy as np, cv2
from ink import W,H,DUR,clamp,ss

G=3000.0
def _bgr(c): return np.array((c[2],c[1],c[0]),np.float32)*255
TONES=np.array([0.0,0.28,0.50,0.70,0.88,1.0])
COLS=np.stack([_bgr(c) for c in ((0.13,0.08,0.05),(0.27,0.18,0.10),(0.44,0.31,0.18),(0.62,0.47,0.28),(0.80,0.67,0.45),(0.95,0.87,0.68))])
INKC=_bgr((0.10,0.065,0.04))
_rs=np.random.RandomState(4)
def _vol(n):
    v=_rs.rand(n,n,n).astype(np.float32); return v
N1=_vol(32); N2=_vol(64)
def tri(vol,p):
    """trilinear 3-D value noise, p: (...,3)"""
    n=vol.shape[0]; i=np.floor(p).astype(np.int32); f=p-i; i&=n-1; j=(i+1)&(n-1)
    x0,y0,z0=i[...,0],i[...,1],i[...,2]; x1,y1,z1=j[...,0],j[...,1],j[...,2]
    fx,fy,fz=f[...,0],f[...,1],f[...,2]
    a=vol[x0,y0,z0]*(1-fx)+vol[x1,y0,z0]*fx; b=vol[x0,y1,z0]*(1-fx)+vol[x1,y1,z0]*fx
    c=vol[x0,y0,z1]*(1-fx)+vol[x1,y0,z1]*fx; d=vol[x0,y1,z1]*(1-fx)+vol[x1,y1,z1]*fx
    return (a*(1-fy)+b*fy)*(1-fz)+(c*(1-fy)+d*fy)*fz

class Stone:
    def __init__(s,seed,r):
        rng=random.Random(seed); s.r=r; s.seed=seed
        kind=rng.choice(('chunk','slab','wedge','long','chunk'))
        sc=dict(chunk=(1,0.92,0.9),slab=(1.0,0.55,0.85),wedge=(0.95,0.85,0.7),long=(1.0,0.5,0.55))[kind]
        n=rng.randint(11,17); P=[]; D=[]
        ga=math.pi*(3-math.sqrt(5))
        for k in range(n):
            z=1-2*(k+0.5)/n; q=math.sqrt(1-z*z); a=k*ga
            v=np.array((q*math.cos(a),q*math.sin(a),z))+np.array([rng.uniform(-0.35,0.35) for _ in range(3)])
            v/=np.linalg.norm(v); d=rng.uniform(0.62,0.95)
            # squash the body along its axes
            m=v/np.array(sc); l=np.linalg.norm(m); P.append(m/l); D.append(d/l)
        if kind=='wedge':
            v=np.array((0.7,0.7,0.1)); P.append(v/np.linalg.norm(v)); D.append(0.34)
        s.P=np.array(P,np.float32); s.D=np.array(D,np.float32)
        ax=np.array([rng.uniform(-1,1) for _ in range(3)]); s.ax=ax/np.linalg.norm(ax)
        s.a0=rng.uniform(0,6.3)
        k=np.array([rng.uniform(-1,1) for _ in range(3)]); k/=np.linalg.norm(k)
        s.R0=s.rot(k,rng.uniform(0,6.3))
        s.off=np.array([rng.uniform(0,30) for _ in range(3)],np.float32)
    @staticmethod
    def rot(a,t):
        x,y,z=a; c,sn=math.cos(t),math.sin(t); C=1-c
        return np.array(((c+x*x*C,x*y*C-z*sn,x*z*C+y*sn),(y*x*C+z*sn,c+y*y*C,y*z*C-x*sn),(z*x*C-y*sn,z*y*C+x*sn,c+z*z*C)),np.float32)
    def sprite(s,ang):
        big_=s._render(ang,s.r*2)
        return cv2.resize(big_,(big_.shape[1]//2,big_.shape[0]//2),interpolation=cv2.INTER_AREA)
    def _render(s,ang,r):
        """premultiplied BGRA float, centred. view ray goes toward -z."""
        S=int(r*2.3)+20; S=(S+3)//4*4
        R=s.rot(s.ax,s.a0+ang)@s.R0
        nw=(s.P@R.T).astype(np.float32)                       # plane normals in view space
        xs=(np.arange(S,dtype=np.float32)-S/2)/r
        X,Y=np.meshgrid(xs,-xs)
        # ragged, chipped silhouette and facet borders
        gx,gy=np.meshgrid(np.arange(S,dtype=np.float32),np.arange(S,dtype=np.float32))
        p2=np.stack([gx*0.08+s.off[0],gy*0.08+s.off[1],np.full((S,S),s.off[2],np.float32)],-1)
        wob=min(0.09,7.0/r)
        X=(X+(tri(N1,p2)-0.5)*wob*1.7+(tri(N2,p2*2.6)-0.5)*wob).astype(np.float32)
        Y=(Y+(tri(N1,p2+7.3)-0.5)*wob*1.7+(tri(N2,p2*2.6+9.1)-0.5)*wob).astype(np.float32)
        zmax=np.full((S,S),9.0,np.float32); zmin=np.full((S,S),-9.0,np.float32); idx=np.zeros((S,S),np.int32)
        ok=np.ones((S,S),bool)
        for k,(n,d) in enumerate(zip(nw,s.D)):
            rest=d-n[0]*X-n[1]*Y
            if n[2]>1e-4:
                z=rest/n[2]; m=z<zmax; zmax=np.where(m,z,zmax); idx=np.where(m,k,idx)
            elif n[2]<-1e-4:
                zmin=np.maximum(zmin,rest/n[2])
            else: ok&=rest>=0
        cov=ok&(zmax>zmin)&(zmax<8)
        obj=np.stack([X,Y,np.where(cov,zmax,0)],-1)@R            # back into the stone's own space
        q=obj.astype(np.float32)*r/r
        tex_s=max(3.0,r/9.0)
        big=tri(N1,q*2.4+s.off)
        fine=tri(N2,q*tex_s*2.0+s.off)
        bump=np.stack([tri(N1,q*4.5+s.off+k*5.7)-0.5 for k in range(3)],-1)
        nrm=nw[idx]+bump*0.9
        nrm/=np.linalg.norm(nrm,axis=-1,keepdims=True)+1e-6
        L=np.array((-0.55,0.66,0.50),np.float32); L/=np.linalg.norm(L)
        lam=np.clip(nrm@L,0,1)
        v=0.04+1.05*lam+(big-0.5)*0.38+(fine-0.5)*0.55
        col=np.stack([np.interp(v,TONES,COLS[:,c]) for c in range(3)],-1).astype(np.float32)
        col[(fine>0.73)&cov]*=0.55                                 # pits
        col[(fine<0.17)&cov]=np.minimum(255,col[(fine<0.17)&cov]*1.35)
        # strata
        strata=np.abs(np.sin(q[...,1]*7.5+q[...,0]*2.2+tri(N1,q*3)*4))
        col[strata<0.13]*=0.72
        # ink: facet ridges (broken, dry) and a heavy uneven contour
        k3=np.ones((3,3),np.uint8)
        lab=np.where(cov,idx+1,0).astype(np.uint8)
        ridge=(cv2.dilate(lab,k3)!=cv2.erode(lab,k3))&cov&(tri(N1,q*3.1+11)>0.47)
        hi=cv2.dilate(ridge.astype(np.uint8),k3,anchor=(0,0)).astype(bool)&~ridge&cov
        col[hi]=col[hi]*0.45+COLS[5]*0.55
        col[ridge]=INKC
        a=cov.astype(np.uint8)*255
        t=max(3,int(r*0.15))|1
        ell=lambda d:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(d,d))
        thin=cv2.dilate(a,ell(5 if r>18 else 3)); fat=cv2.dilate(cv2.warpAffine(a,np.float32([[1,0,t*0.3],[0,1,t*0.45]]),(S,S)),ell(t))
        out=np.where(tri(N1,p2*0.8+3)>0.5,fat,thin)
        al=np.maximum(out,a).astype(np.float32)/255
        al=cv2.GaussianBlur(al,(0,0),0.6)
        rgb=np.where(cov[...,None],col,INKC)
        return np.dstack([rgb*al[...,None],al*255]).astype(np.float32)

def put(canvas,spr,cx,cy,alpha):
    if alpha<=0.01: return
    h,w=spr.shape[:2]; x0=int(round(cx-w/2)); y0=int(round(cy-h/2))
    X0,Y0=max(0,x0),max(0,y0); X1,Y1=min(W,x0+w),min(H,y0+h)
    if X1<=X0 or Y1<=Y0: return
    s=spr[Y0-y0:Y1-y0,X0-x0:X1-x0]*alpha
    d=canvas[Y0:Y1,X0:X1]
    canvas[Y0:Y1,X0:X1]=s+d*(1-s[...,3:4]/255)

def smear(spr,vx,vy):
    """speed blur: a fading streaked tail behind the stone; the stone itself stays crisp"""
    sp=math.hypot(vx,vy); L=int(min(60,sp*0.034))
    if L<5: return spr
    ux,uy=vx/sp,vy/sp
    pad=L+2
    p=cv2.copyMakeBorder(spr,pad,pad,pad,pad,cv2.BORDER_CONSTANT,value=0)
    k=np.zeros((2*L+1,2*L+1),np.float32)
    for i in range(L):
        k[int(round(L+uy*i)),int(round(L+ux*i))]+=1-i/L
    k/=k.sum()
    tail=cv2.filter2D(p,-1,k,borderType=cv2.BORDER_CONSTANT)
    tail=np.minimum(tail*1.15,255)      # samples ahead -> trails behind
    return p+tail*(1-p[...,3:4]/255)

class Rubble:
    def __init__(s,seeds,T0):
        rng=random.Random(71); s.items=[]
        sizes=[rng.uniform(32,37) for _ in range(6)]+[rng.uniform(21,29) for _ in range(15)]+[rng.uniform(9,18) for _ in range(27)]
        rng.shuffle(sizes)
        order=list(range(len(seeds))); rng.shuffle(order)
        for n,r in enumerate(sizes):
            x,y,R,tm,sd,tan=seeds[order[n%len(order)]]
            x=clamp(x+rng.uniform(-45,45),20,520); y=clamp(y+rng.uniform(-40,40),150,860)
            rel=T0+clamp((tm-T0)*0.4+rng.uniform(-0.12,0.40),0.02,0.62)
            floor=rng.uniform(1112,1160)
            vy0=rng.uniform(-260,40); vx=rng.uniform(-90,90)+(x-270)*0.25
            T=(-vy0+math.sqrt(vy0*vy0+2*G*(floor-y)))/G
            T=min(T,DUR-0.34-rel)                       # everything has landed before the end
            vy0=(floor-y-0.5*G*T*T)/T
            st=Stone(900+n,r)
            frags=[(Stone(5000+n*7+k,max(6,r*rng.uniform(0.28,0.5))),rng.uniform(-260,260),rng.uniform(-330,-90),rng.uniform(-14,14)) for k in range(5 if r>30 else 3)]
            crumbs=[(rng.uniform(-1.1,1.1),rng.uniform(-2.2,-0.3),rng.uniform(1.0,3.2),rng.randrange(10**6)) for _ in range(int(3+r/7))]
            s.items.append((r,st,x,y,vx,vy0,rel,T,floor,rng.uniform(-7,7),frags,crumbs))
        s.items.sort(key=lambda i:i[0])                  # small ones behind

    def draw(s,t,canvas,allfade,grain,puff):
        """canvas: float premultiplied layer. grain / puff draw onto cairo layers handed in by the caller"""
        for n,(r,st,x,y,vx,vy0,rel,T,floor,spin,frags,crumbs) in enumerate(s.items):
            a=t-rel
            if a<0: continue
            if a<T:
                px=x+vx*a; py=y+vy0*a+0.5*G*a*a; vy=vy0+G*a
                al=ss(0,0.08,a)*allfade
                for dx,dy,cr,cs in crumbs:               # grit breaking off the edges, lagging behind
                    lag=min(1,a*4)
                    grain(px+dx*r*(1+a),py+dy*r*lag-max(0,vy)*0.02*(-dy),cr,al,cs)
                put(canvas,smear(st.sprite(spin*a),vx,vy),px,py,al)
            else:
                b=a-T                                    # impact: break up, puff, gone
                if b>0.30: continue
                lx=x+vx*T; al=(1-ss(0.07,0.28,b))*allfade
                for fs,fx,fy,fspin in frags:
                    put(canvas,fs.sprite(fspin*b),lx+fx*b*(0.5+r/60),floor+fy*b+0.5*G*b*b,al)
                for dx,dy,cr,cs in crumbs:
                    grain(lx+dx*r*(1+b*9),floor+dy*r*b*7+0.5*G*b*b,cr*1.2,al,cs)
                al2=(1-ss(0.08,0.30,b))*ss(0,0.02,b)*allfade
                puff(lx,floor+6-60*b,14+r*(1.0+3.6*b),al2,6000+n)
                if r>20: puff(lx+(30+180*b)*(1 if n%2 else -1),floor+10-30*b,10+r*(0.6+2.4*b),al2*0.9,7000+n)
