# one thick wave painted as a volume in (along, across) coordinates:
# dark trough -> indigo body -> thin lit lip, dry-brush streaks, torn foam of unequal sizes.
import math,random
import numpy as np, cv2, cairocffi as cairo
import ctypes
from ink import *
lib=ctypes.CDLL('/home/claude/anim-ink/raster.so')

def _noise(h,w,sv,su,seed):
    r=np.random.RandomState(seed).rand(h,w).astype(np.float32)
    r=cv2.GaussianBlur(np.tile(r,(3,3)),(0,0),sigmaX=su,sigmaY=sv)[h:2*h,w:2*w]
    return (np.argsort(np.argsort(r.ravel())).reshape(h,w)/(h*w-1.0)).astype(np.float32)
# x = along the wave (long blur = brush hairs), y = across
HAIR=_noise(256,512,1.5,22,3); CLUMP=_noise(256,512,6,40,4); BLOT=_noise(256,512,14,22,5); FINE=_noise(256,512,0.6,5,6)

def col(c): return np.array([c[2],c[1],c[0]],np.float32)*255
C_INK=col(INK); C_DEEP=col(DEEP); C_MID=col(MID); C_PALE=col(PALE); C_WHITE=col(WHITE)
BLACKBLUE=col(mix(INK,DEEP,0.35)); C_TEAL=col(mix(MID,PALE,0.35))

def paint(p,nm,wid,age,life,eat,seed,fin):
    """p: spine (n,2), nm: outward normals, wid: half thickness. returns premultiplied BGRA full frame"""
    n=len(p)
    hi=p+nm*(wid*0.46)[:,None]; lo=p-nm*(wid*1.08)[:,None]
    allp=np.vstack([hi,lo])
    x0=max(0,int(allp[:,0].min())-4); x1=min(W,int(allp[:,0].max())+4)
    y0=max(0,int(allp[:,1].min())-4); y1=min(H,int(allp[:,1].max())+4)
    out=np.zeros((H,W,4),np.uint8)
    if x1-x0<8 or y1-y0<8: return out
    w,h=x1-x0,y1-y0
    # rasterise the band as triangles carrying (u,v), smoothly interpolated
    NV=10
    vs=np.linspace(1,-1,NV+1)
    grid=np.stack([p+nm*(wid*(0.46 if v>0 else 1.08)*v)[:,None] for v in vs],0)-[x0,y0]
    us=np.linspace(0,1,n)
    V_=np.zeros((NV+1,n,9),np.float32)
    V_[...,0:2]=grid; V_[...,2]=-np.abs(us-0.58)[None,:]; V_[...,6]=us[None,:]; V_[...,7]=vs[:,None]
    a_=V_[:-1,:-1]; b_=V_[:-1,1:]; c_=V_[1:,:-1]; d_=V_[1:,1:]
    tris=np.concatenate([np.stack([a_,b_,c_],2),np.stack([b_,d_,c_],2)],1).reshape(-1,3,9)
    tris=np.ascontiguousarray(tris,np.float32)
    zb=np.full((h,w),-1e9,np.float32); ib=np.zeros((h,w),np.int32)
    nb=np.zeros((h,w,3),np.float32); ob=np.zeros((h,w,3),np.float32)
    ids=np.ones(len(tris),np.int32)
    ptr=lambda z:z.ctypes.data_as(ctypes.c_void_p)
    lib.raster(len(tris),ptr(tris),ptr(ids),w,h,ptr(zb),ptr(ib),ptr(nb),ptr(ob))
    cov=(ib>0).astype(np.uint8)*255
    cov=cv2.GaussianBlur(cov,(0,0),0.7)
    # blur weighted by coverage, so values do not sag toward zero at the border
    m_=(ib>0).astype(np.float32); den=cv2.GaussianBlur(m_,(0,0),2.0)+1e-5
    U=cv2.GaussianBlur(ob[...,0]*m_,(0,0),2.0)/den; V=cv2.GaussianBlur(ob[...,1]*m_,(0,0),2.0)/den
    iu=((U*430+seed*37-age*190).astype(np.int32))&511
    iv=((V*118+seed*11).astype(np.int32))&255
    iu2=((U*300+seed*91-age*120).astype(np.int32))&511
    hair=HAIR[iv,iu]; clump=CLUMP[iv,iu2]; blot=BLOT[iv,iu2]; fine=FINE[iv,iu]
    # ---- volume: height across the wave + wet blotches ----
    tone=V+(blot-0.5)*0.55+(clump-0.5)*0.35
    xs=[-1.1,-0.62,-0.18,0.22,0.50,0.70,0.86,1.2]
    cs=[C_PALE,C_TEAL,C_INK,BLACKBLUE,C_DEEP,C_MID,C_PALE,C_WHITE]
    img=np.zeros((h,w,3),np.float32)
    for k in range(3): img[...,k]=np.interp(tone,xs,[c[k] for c in cs])
    def lay(a,c):
        a=np.clip(a,0,1)[...,None]; img[:]=img*(1-a)+c*a
    # wet ink pooled in the hollow of the roll
    hollow=np.exp(-((V+0.05)/0.26)**2)*np.clip((U-0.06)*5,0,1)*np.clip((0.86-U)*5,0,1)
    lay(hollow*np.clip((blot-0.30)*2.4,0,1),C_INK)
    # brush hairs: dark loaded strokes and pale scratches following the flow
    lay(np.clip((0.22-hair)*11,0,1)*(0.55+0.45*clump)*(V<0.6),C_INK)
    lay(np.clip((hair-0.80)*11,0,1)*(0.35+0.65*clump)*np.clip(V+0.9,0,1),C_PALE)
    # flying white: broken paper-white streaks, dense at the lit lip and the underside
    lit=np.exp(-((V-0.64)/0.20)**2)+0.55*np.exp(-((V+0.78)/0.13)**2)+0.35*np.exp(-((V-0.26)/0.07)**2)
    lay(np.clip((hair-0.55)*7,0,1)*np.clip((clump-0.42)*6,0,1)*np.clip(0.4+fine,0,1)*lit*1.4,C_WHITE)
    # dry, torn tail: the brush runs out toward the root
    dry=np.clip((0.34+eat*0.55-U)*2.6,0,1)
    keep=1-np.clip((dry*1.5-(hair*0.75+fine*0.25))*5,0,1)
    # ragged silhouette
    ragged=np.clip((np.abs(V)-0.80-(clump-0.5)*0.42)*7,0,1)*np.clip((0.66-hair)*8,0,1)
    keep=keep*np.clip(((1-U)/0.17-hair*0.85)*3.5,0,1)          # the leading end frays out too
    alpha=(cov/255.0)*keep*(1-ragged*0.95)
    # heavy ink edge under the belly of the roll
    a8=(alpha*255).astype(np.uint8)
    edge=cv2.subtract(a8,cv2.erode(a8,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9))))
    lay((edge/255.0)*((V<0.1)|(clump<0.3))*np.clip(clump*2,0,1),C_INK)
    alpha=alpha*(0.90+0.10*blot)*fin
    full=np.dstack([img*alpha[...,None],alpha*255])
    out[y0:y1,x0:x1]=np.clip(full,0,255).astype(np.uint8)
    return out

_SPK=cv2.resize(np.random.RandomState(12).rand(H//5,W//5).astype(np.float32),(W,H),interpolation=cv2.INTER_CUBIC)
_SPK2=cv2.resize(np.random.RandomState(13).rand(H//2,W//2).astype(np.float32),(W,H),interpolation=cv2.INTER_LINEAR)
_HOLE=(1-np.clip((_SPK*0.8+_SPK2*0.4-0.86)*4,0,1)*0.6)
_HOLE=(_HOLE*255).astype(np.uint8)

def foam(p,nm,wid,stretches,width,age,seed,alpha):
    """torn froth along the lip: irregular lobes, grainy, loose beads of unequal sizes"""
    surf=cairo.ImageSurface(cairo.FORMAT_ARGB32,W,H); c=cairo.Context(surf)
    n=len(p); rng=random.Random(seed+4)
    def at(x,off):
        x=clamp(x,0,0.999)
        i=min(n-2,int(x*(n-1))); f=x*(n-1)-i
        q=p[i]*(1-f)+p[i+1]*f; m=nm[i]*(1-f)+nm[i+1]*f
        o=0.34*(wid[i]*(1-f)+wid[i+1]*f)+off
        return (float(q[0]+m[0]*o),float(q[1]+m[1]*o))
    beads=[]
    for s0,s1,hgt in stretches:
        x=s0
        while x<s1-0.012:
            wd=min(s1-x,rng.choice((0.012,0.018,0.026,0.038,0.06,0.085)))
            env=math.sin(math.pi*(x+wd/2-s0)/(s1-s0))**0.7
            hh=width*hgt*env*rng.choice((0.3,0.45,0.65,0.9,1.5))*rng.uniform(0.8,1.15)
            lean=rng.uniform(0.2,0.8)*wd+0.006
            tip=at(x+wd+lean,hh*rng.uniform(0.5,1.0))
            lobe=[at(x,-width*0.05)]
            lobe+=bez(lobe[-1],at(x,hh*0.7),at(x+lean*0.6,hh*1.25),tip,10)[1:]
            lobe+=bez(tip,at(x+wd+lean*0.3,hh*0.5),at(x+wd,hh*0.38),at(x+wd*1.1,-width*0.05),9)[1:]
            fill(c,lobe,WHITE if rng.random()<0.65 else mix(PALE,WHITE,0.4),0.97)
            brush(c,lobe[:12],max(2.5,min(11,hh*0.15)),INK,0.95,(0.3,0.25),int(x*900)+seed,0.8)
            flying_white(c,[at(x+wd*k/10-0.01,-width*0.03+hh*0.35*(k/10)) for k in range(13)],hh*0.38,MID,0.85,int(x*700),4)
            for _ in range(int(1+hh*0.09)):
                beads.append((at(x+rng.uniform(0,wd*2),hh*rng.uniform(0.6,1.9)+rng.uniform(0,6)),0.8+min(9,hh*0.2)*rng.random()**3))
            x+=wd*rng.uniform(0.7,1.1)
    for (x,y),r in beads:
        y+=age*age*rng.uniform(10,190); x+=age*rng.uniform(-30,30)
        c.arc(x,y,r,0,7); c.set_source_rgba(*WHITE,0.97); c.fill_preserve(); c.set_source_rgba(*INK,0.6); c.set_line_width(0.5+r*0.14); c.stroke()
    surf.flush()
    a=np.frombuffer(surf.get_data(),np.uint8).reshape(H,W,4)
    return cv2.multiply(a,cv2.merge([cv2.convertScaleAbs(_HOLE,alpha=alpha)]*4),scale=1/255)

def drop(c,x,y,vx,vy,r,colr,f):
    """one drop; big ones get an ink rim, a highlight and a teardrop tail"""
    a=math.atan2(vy,vx); sp=math.hypot(vx,vy)
    c.save(); c.translate(x,y); c.rotate(a)
    L=r*(1.0+min(2.0,sp/330))
    c.move_to(-L,0); c.curve_to(-r*0.3,-r*0.55,-r*0.1,-r,r*0.2,-r); c.curve_to(r*1.25,-r,r*1.25,r,r*0.2,r)
    c.curve_to(-r*0.1,r,-r*0.3,r*0.55,-L,0); c.close_path()
    c.set_source_rgba(*colr,f); c.fill_preserve(); c.set_source_rgba(*INK,0.75*f); c.set_line_width(0.6+r*0.13); c.stroke()
    if r>5:
        c.arc(r*0.3,-r*0.35,r*0.25,0,7); c.set_source_rgba(1,1,1,f); c.fill()
    c.restore()
