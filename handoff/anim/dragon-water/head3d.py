# 3-D dragon head: real geometry, rotated by yaw/pitch/roll, inked and washed.
# local axes: x right, y up, z forward (out of the snout); neck joins at z=-95
import math,ctypes
import numpy as np, cv2, cairocffi as cairo
from ink import INK,DEEP,MID,PALE,WHITE,RED,mix,bez,brush,fill,normals
from brush import bristle

lib=ctypes.CDLL('/home/claude/anim-ink/raster.so')
# materials
SKIN,JAW,HORN,TOOTH,EYE,SLIT,DARKM,MOUTH,TONGUE,BROW=range(1,11)

def norm(v): return v/(np.linalg.norm(v,axis=-1,keepdims=True)+1e-9)

class Mesh:
    def __init__(s): s.tris=[];s.ids=[];s.part=0
    def add(s,V,N,mat,F):
        s.part+=1
        s.tris.append(np.concatenate([V[F],N[F],V[F]],axis=2))
        s.ids.append(np.full(len(F),(s.part<<8)|mat,np.int32))
    def grid(s,P,mat,closed=True):
        a,b=P.shape[:2]
        du=np.gradient(P,axis=0); dv=(np.roll(P,-1,1)-np.roll(P,1,1)) if closed else np.gradient(P,axis=1)
        N=norm(np.cross(dv,du))
        cen=P.mean(axis=1,keepdims=True)
        flip=np.sum(N*(P-cen),axis=2,keepdims=True)<0
        N=np.where(flip,-N,N)
        F=[]
        for i in range(a-1):
            for j in range(b if closed else b-1):
                p=i*b+j; q=i*b+(j+1)%b; r=p+b; t=q+b
                F+= [(p,q,r),(q,t,r)]
        s.add(P.reshape(-1,3),N.reshape(-1,3),mat,np.array(F))
    def loft(s,st,mat,nz=34,nr=36,e=0.85):
        st=np.array(st,float)
        z=np.linspace(st[0,0],st[-1,0],nz)
        v=[np.interp(z,st[:,0],st[:,k]) for k in range(1,5)]
        k=np.array([0.25,0.5,0.25])
        v=[np.r_[x[0],np.convolve(x,k,'valid'),x[-1]] for x in v]
        cy,rx,t,b=v
        a=np.linspace(0,2*math.pi,nr,endpoint=False)
        ca=np.sign(np.cos(a))*np.abs(np.cos(a))**e; sa=np.sign(np.sin(a))*np.abs(np.sin(a))**e
        P=np.zeros((nz,nr,3))
        P[...,0]=rx[:,None]*ca; P[...,1]=cy[:,None]+np.where(sa>0,t[:,None],b[:,None])*sa; P[...,2]=z[:,None]
        s.grid(P,mat)
    def tube(s,pts,radii,mat,nr=10):
        pts=np.array(pts,float); n=len(pts)
        T=norm(np.gradient(pts,axis=0))
        ref=np.array([0.3,0.2,0.93])
        A=norm(np.cross(T,ref)); B=np.cross(T,A)
        r=np.interp(np.linspace(0,1,n),np.linspace(0,1,len(radii)),radii)
        ang=np.linspace(0,2*math.pi,nr,endpoint=False)
        P=pts[:,None,:]+r[:,None,None]*(A[:,None,:]*np.cos(ang)[None,:,None]+B[:,None,:]*np.sin(ang)[None,:,None])
        s.grid(P,mat)
    def decal(s,center,normal,outline,mat,lift=0.0,mirror=1):
        n=norm(np.array(normal,float)); c=np.array(center,float)+n*lift
        a=norm(np.cross(np.array([0,1.0,0]),n)); b=np.cross(n,a)
        V=[c]+[c+a*x*mirror+b*y for x,y in outline]
        V=np.array(V); m=len(outline)
        F=np.array([(0,1+i,1+(i+1)%m) for i in range(m)])
        s.add(V,np.tile(n,(len(V),1)),mat,F)

def bz3(p0,p1,p2,p3,n=24):
    t=np.linspace(0,1,n)[:,None]; u=1-t
    return u**3*np.array(p0,float)+3*u*u*t*np.array(p1,float)+3*u*t*t*np.array(p2,float)+t**3*np.array(p3,float)

def jawrot(P,th,h=(0,-20,-35)):
    h=np.array(h,float); Q=P-h; c,s_=math.cos(th),math.sin(th)
    y=Q[...,1]*c-Q[...,2]*s_; z=Q[...,1]*s_+Q[...,2]*c
    if h.any(): y=y-92*max(0.0,(th-0.16)/0.9)      # the hinge also drops (points only)
    return np.stack([Q[...,0],y,z],-1)+h

def build(op):
    m=Mesh(); th=0.16+0.80*op
    m.loft([(-95,5,56,48,42),(-55,12,112,70,52),(-10,22,128,68,44),(35,20,108,54,36),(68,10,62,32,27),(105,6,52,27,23),
            (135,12,66,32,28),(156,12,48,26,20),(168,12,8,5,5)],SKIN)
    for sx in (-1,1):   # nostril mounds
        m.tube([(sx*23,28,128),(sx*25,32,140),(sx*26,33,152),(sx*26,30,163),(sx*25,26,170)],(10,17,20,14,2),SKIN,16)
    j=Mesh()
    j.loft([(-55,-30,66,14,24),(-30,-35,98,14,36),(2,-36,92,12,32),(42,-35,72,11,24),(78,-34,63,10,22),(108,-33,62,10,24),
            (130,-33,54,10,27),(146,-32,39,9,24),(157,-31,22,6,15),(163,-30,3,2,3)],JAW,46,40,1.0)
    j.loft([(-30,-24,30,8,6),(20,-22,34,11,6),(70,-20,26,10,6),(105,-13,14,7,5),(114,-8,3,2,2)],TONGUE,16,18)
    for tri,nrm,ids in zip(j.tris,[None]*len(j.tris),j.ids):
        t=tri.copy(); t[...,0:3]=jawrot(t[...,0:3],th); t[...,3:6]=jawrot(t[...,3:6],th,(0,0,0))
        m.tris.append(t); m.ids.append(ids+(1000<<8))
    def stand(x,y,z,ht,r,lean=0.0):
        p=jawrot(np.array([x,y,z],float),th); sx=math.copysign(1,x)
        d=norm(np.array([-sx*0.08,0.95,0.10+0.25*math.cos(th)]))
        m.tube(bz3(p,p+d*ht*0.4+[sx*ht*lean,0,ht*0.12],p+d*ht*0.75+[sx*ht*lean*0.6,0,ht*0.12],p+d*ht,8),(r,r*0.68,0.5),TOOTH,8)
    for sx in (-1,1):
        stand(sx*40,-29,126,86,14,0.16)
        for x,z,ht,r in ((48,100,36,10),(50,72,30,9),(58,42,23,8),(15,142,27,8)):
            stand(sx*x,-30,z,ht,r)
    # throat: back wall + cheek membranes between the jaws
    zz=np.linspace(-45,8,8)
    for sx in (-1,1):
        up=np.stack([sx*np.interp(zz,[-45,8],[82,70]),np.full(8,-10.0),zz],1)
        lo=jawrot(np.stack([sx*np.interp(zz,[-45,8],[62,58]),np.full(8,-32.0),zz],1),th)
        m.grid(np.stack([up,lo],0),MOUTH,False)
    xs=np.linspace(-80,80,9)
    up=np.stack([xs,np.full(9,-6.0),np.full(9,-30.0)],1)
    lo=jawrot(np.stack([xs*0.8,np.full(9,-30.0),np.full(9,-30.0)],1),th)
    m.grid(np.stack([up,(up+lo)/2+[0,0,-12],lo],0),MOUTH,False)
    for sx in (-1,1):
        m.tube(bz3((sx*47,-4,132),(sx*60,-40,152),(sx*54,-76,150),(sx*38,-108,138)),(17,11,0.5),TOOTH)
        for x,z,h,r in ((54,104,23,8),(60,78,18,7),(78,52,16,6),(13,154,15,5)):
            m.tube(bz3((sx*x,-8,z),(sx*x,-16,z+2),(sx*x,-22,z+2),(sx*x,-10-h,z),8),(r,r*0.6,0.5),TOOTH,8)
        # eyes, cut off flat by the brow
        nrm=(sx*0.36,0.10,0.93); cen=(sx*66,43,80)
        m.decal(cen,nrm,[(-45,-11),(-7,13),(45,37),(41,-6),(15,-24),(-25,-22)],DARKM,0,sx)
        m.decal(cen,nrm,[(-35,-10),(-8,7),(36,27),(31,-5),(9,-18),(-18,-16)],EYE,2.5,sx)
        m.decal(cen,nrm,[(-4,16),(2,1),(-4,-17),(-10,0)],SLIT,4.5,sx)
        # nostril
        m.decal((sx*27,33,171),(sx*0.3,0.35,0.88),[(-11,-2),(-3,8),(10,7),(12,-3),(1,-7)],DARKM,3,sx)
        # brow ridge: low at the nose, flaring high and back
        m.tube(bz3((sx*4,42,100),(sx*36,70,108),(sx*88,93,88),(sx*160,142,10),30),(5,17,18,12,0.5),BROW,12)
        m.tube(bz3((sx*3,56,104),(sx*14,68,108),(sx*24,72,106),(sx*34,80,96),10),(2,6,0.5),BROW,8)
        # horns
        m.tube(bz3((sx*40,66,-25),(sx*78,150,-50),(sx*145,140,-105),(sx*165,238,-150),34),(19,15,10,0.5),HORN,12)
        m.tube(bz3((sx*99,128,-72),(sx*96,160,-62),(sx*78,180,-68),(sx*72,214,-92),18),(10,6,0.5),HORN,8)
    V=np.concatenate(m.tris).astype(np.float64); I=np.concatenate(m.ids)
    return V,I,th

def rotmat(fwd,roll):
    f=norm(np.array(fwd,float)); up=np.array([0,1.0,0])
    up=norm(up-f*np.dot(up,f)); right=np.cross(up,f)
    c,s=math.cos(roll),math.sin(roll)
    r2=right*c+up*s; u2=up*c-right*s
    return np.stack([r2,u2,f],1)          # columns = local axes in camera space

# brush-streak textures living on the surface (stretched along the head's length)
def streak(seed,sv,su):
    r=np.random.RandomState(seed).rand(512,512).astype(np.float32)
    r=cv2.GaussianBlur(np.tile(r,(3,3)),(0,0),sigmaX=su,sigmaY=sv)[512:1024,512:1024]
    return (np.argsort(np.argsort(r.ravel())).reshape(512,512)/(512*512-1.0)).astype(np.float32)
BL1=streak(11,13,13); BL2=streak(12,20,9)
TX1=streak(1,22,2.2); TX2=streak(2,14,1.1); TX3=streak(3,6,6)

def col(c): return np.array([c[2],c[1],c[0]],np.float32)*255

class Head:
    def __init__(s,fwd,roll,scale,neck,op):
        s.R=rotmat(fwd,roll); s.sc=scale; s.op=op; s.th=0.16+0.80*op
        s.neck=np.array(neck,float)     # screen position of the neck joint
    def proj(s,P):
        """local 3-D -> screen x,y and camera depth"""
        Q=(np.atleast_2d(P)-[0,0,-80])@s.R.T*s.sc
        k=1100/(1100-np.clip(Q[:,2],-500,600))
        return np.stack([s.neck[0]+Q[:,0]*k, s.neck[1]-Q[:,1]*k, Q[:,2]],1)

    def solid(s,W,H):
        V,I,s.th=build(s.op)
        n=len(V)
        S=s.proj(V[...,0:3].reshape(-1,3))
        N=V[...,3:6].reshape(-1,3)@s.R.T
        N=np.where(N[:,2:3]<-0.05,-N,N)
        x0=max(0,int(S[:,0].min())-14); x1=min(W,int(S[:,0].max())+14)
        y0=max(0,int(S[:,1].min())-14); y1=min(H,int(S[:,1].max())+14)
        if x1-x0<8 or y1-y0<8: s.cover=np.zeros((H,W),np.uint8); return np.zeros((H,W,4),np.uint8)
        w,h=(x1-x0)*2,(y1-y0)*2
        S[:,0]=(S[:,0]-x0)*2; S[:,1]=(S[:,1]-y0)*2
        data=np.ascontiguousarray(np.concatenate([S,N,V[...,6:9].reshape(-1,3)],1).reshape(n,3,9),np.float32)
        zb=np.full((h,w),-1e9,np.float32); ib=np.zeros((h,w),np.int32)
        nb=np.zeros((h,w,3),np.float32); ob=np.zeros((h,w,3),np.float32)
        ptr=lambda a:a.ctypes.data_as(ctypes.c_void_p)
        lib.raster(n,ptr(data),ptr(np.ascontiguousarray(I)),w,h,ptr(zb),ptr(ib),ptr(nb),ptr(ob))
        mat=ib&255; cov=mat>0
        L=norm(np.array([-0.45,0.72,0.55]))
        ndl=np.clip(np.sum(norm(nb)*L,axis=2),0,1)
        ox,oy,oz=ob[...,0],ob[...,1],ob[...,2]
        # big soft blotches (no streaks): where the wet brush pooled
        b1=BL1[(oy*2.2+oz*0.7).astype(np.int32)&511,(ox*2.2).astype(np.int32)&511]
        b2=BL2[(oz*2.6).astype(np.int32)&511,((ox+oy)*2.0).astype(np.int32)&511]
        img=np.zeros((h,w,3),np.float32); al=np.zeros((h,w),np.float32)
        def lay(mask,color,a_):
            aa=(np.broadcast_to(a_,mask.shape)*mask)[...,None]
            img[:]=img*(1-aa)+col(color)*aa
        def base(mask,color,a_):
            img[mask]=col(color); al[mask]=a_
        def wash(mask,color,strength):
            k=np.clip(strength,0,1)*mask
            img[:]=img*(1-k[...,None])+col(color)*k[...,None]
            al[:]=al+(1-al)*k
        skin=(mat==SKIN)|(mat==JAW)
        base(skin,mix(PALE,WHITE,0.7),0.55)                      # mostly empty paper
        shade=np.clip((0.66-ndl)*2.6+(b1-0.5)*1.3,0,1)
        wash(skin,MID,shade*0.62)
        wash(skin,DEEP,np.clip((0.40-ndl)*3.0+(b2-0.6)*1.6,0,1)*0.7)
        wash(skin&(oy>48)&(oz<110),DEEP,0.35+0.3*b2)             # forehead shadow
        floor=(mat==JAW)&(oy>-33)&(oz<128)&(np.abs(ox)<np.interp(oz,[-55,-25,42,108,146],[48,72,54,46,24]))
        base(floor,mix(RED,INK,0.45),0.86); wash(floor,INK,np.clip((55-oz)/75,0,1)*0.85)
        brow=mat==BROW
        base(brow,mix(MID,DEEP,0.5),0.72)
        wash(brow,INK,np.clip((b1-0.34)*3.2,0,1)*0.92)
        base(mat==HORN,(0.93,0.91,0.82),0.80)
        wash(mat==HORN,MID,np.clip((0.55-ndl)*2.2+(b2-0.6),0,1)*0.6)
        base(mat==TOOTH,WHITE,1.0); wash(mat==TOOTH,PALE,np.clip((0.45-ndl)*2,0,1)*0.6)
        mouth=mat==MOUTH
        base(mouth,mix(RED,INK,0.6),0.88); wash(mouth,INK,np.clip((b1-0.45)*2,0,1)*0.6)
        tng=mat==TONGUE
        base(tng,(0.72,0.30,0.27),0.94); wash(tng,mix(RED,INK,0.35),np.clip((0.6-ndl)*2+(b2-0.5),0,1)*0.8)
        e=mat==EYE
        for k_ in range(3):
            img[...,k_][e]=np.interp(np.clip((np.abs(ox[e])-48)/55,0,1),[0,0.6,1],[col(c)[k_] for c in ((1.0,0.88,0.34),(0.96,0.70,0.18),(0.74,0.22,0.10))])
        al[e]=1
        dk=(mat==SLIT)|(mat==DARKM); base(dk,INK,0.95)
        # ---- ink contours: thick-and-thin outline, finer lines between parts ----
        a=cov.astype(np.uint8)*255
        key=np.where((mat==SKIN)|(mat==JAW),ib>>8,(ib>>8)).astype(np.float32)
        soft=(mat==MOUTH)|(mat==EYE)|(mat==SLIT)
        k3=np.ones((3,3),np.uint8)
        idedge=(cv2.dilate(key,k3)!=cv2.erode(key,k3))&cov
        z=np.where(cov,zb,-600).astype(np.float32)
        zedge=((z-cv2.erode(z,k3))>16)&cov
        inner=((idedge&~soft)|zedge).astype(np.uint8)*255
        press=cv2.resize(np.random.RandomState(9).rand(h//46+2,w//46+2).astype(np.float32),(w,h),interpolation=cv2.INTER_CUBIC)
        inner=cv2.dilate(inner,k3)
        inner=np.where(press>0.55,cv2.dilate(inner,k3),inner)
        ln=(inner>0)&cov
        img[ln]=col(INK); al[ln]=0.97
        ell=lambda d:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(d,d))
        thin=cv2.dilate(a,ell(7)); mid=cv2.dilate(a,ell(13)); fat=cv2.dilate(np.roll(a,(6,3),(0,1)),ell(19))
        outline=np.where(press<0.42,thin,np.where(press<0.64,mid,np.maximum(fat,thin)))
        img[~cov]=col(INK)
        alpha=np.where(cov,al,outline.astype(np.float32)/255).astype(np.float32)
        out=np.dstack([img*alpha[...,None],alpha*255]).astype(np.uint8)
        out=cv2.resize(out,(x1-x0,y1-y0),interpolation=cv2.INTER_AREA)
        full=np.zeros((H,W,4),np.uint8); full[y0:y1,x0:x1]=out
        s.cover=np.zeros((H,W),np.uint8)
        s.cover[y0:y1,x0:x1]=cv2.resize(a,(x1-x0,y1-y0),interpolation=cv2.INTER_AREA)
        return full

    # ---- mane, whiskers, beard: single bold brush strokes hung on 3-D curves ----
    def strokes(s,c,t,front):
        sw=lambda k,a=14: math.sin(t*7+k*1.7)*a
        items=[]
        def add(p3,w,color,seed,n=22,press=0.08,dry=0.55,core=0.65):
            q=s.proj(bz3(*p3,n=34))
            items.append((q[:,2].mean(),[(float(a),float(b)) for a,b,_ in q],w*s.sc,color,seed,n,press,dry,core))
        for sx in (-1,1):
            for k,(a,b,cc,d,w,color) in enumerate((
                    ((70,60,-55),(130,120,-100),(150,70,-190),(215,120+sw(1),-270),50,MID),
                    ((95,15,-45),(170,35,-70),(165,-15,-160),(250,10+sw(2),-230),56,DEEP),
                    ((70,-35,-50),(125,-85,-75),(130,-130,-145),(200,-130+sw(3),-220),46,MID))):
                m=lambda p:(sx*p[0],p[1],p[2])
                add((m(a),m(b),m(cc),m(d)),w,color,100+k+sx*7,9,0.1,0.5,0.0)
            add(((sx*46,26,146),(sx*150,60+sw(sx),170),(sx*165,-80,90),(sx*255,-30+sw(2+sx,26),-30)),17,INK,200+sx,10,0.05,0.4,0.9)
        for k,(x,z,color,w,ln) in enumerate(((-44,128,MID,27,74),(-18,150,PALE,30,96),(3,158,WHITE,34,110),(24,148,PALE,30,90),(46,126,MID,26,68))):
            p0=jawrot(np.array([x,-50,z],float),s.th); o=x/46.0
            p=[p0, p0+[o*14,-ln*0.36,10], p0+[o*26+sw(k,8),-ln*0.70,6], p0+[o*48+sw(k,14),-ln,-4]]
            add(tuple(p),w,color,300+k,11,0.05,0.45,0.5)
        ref=s.proj([(0,0,-30)])[0,2]
        for z,pts,w,color,seed,n,press,dry,core in sorted(items,key=lambda i:i[0]):
            if (z>ref or seed>=300)!=front: continue
            if seed>=200 and seed<300:          # whiskers: one ink line
                bristle(c,pts,w,color,1,seed,n,press,dry,core); continue
            nm=normals(pts); m_=len(pts)
            wd=[w*min(1,(i/(m_-1))/0.15+0.35)*max(0,1-(i/(m_-1))**2) for i in range(m_)]
            L=[(p[0]+q[0]*d*0.45,p[1]+q[1]*d*0.45) for p,q,d in zip(pts,nm,wd)]
            R=[(p[0]-q[0]*d*0.45,p[1]-q[1]*d*0.45) for p,q,d in zip(pts,nm,wd)]
            fill(c,L+R[::-1],PALE,0.32)
            bristle(c,pts,w*0.62,color,0.6,seed,n,press,dry,core)
            edge,other=(L,R) if seed%2 else (R,L)
            brush(c,edge,max(2.0,w*0.17),INK,1,(0.06,0.55),seed,0.4)
            brush(c,other[6:],max(1.2,w*0.08),INK,0.95,(0.2,0.5),seed+1,0.4)
