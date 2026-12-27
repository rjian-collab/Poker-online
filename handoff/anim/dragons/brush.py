# bristle brush: many hairs that run dry toward the tail (flying white)
import math,random
from ink import normals,noise,poly,fill,brush,bez

def bristle(c,pts,w,col,alpha=1.0,seed=0,n=26,press=0.18,dry=0.55,core=0.6):
    m=len(pts)
    if m<4: return
    nm=normals(pts); rng=random.Random(seed)
    def W(u):   # fat where the brush lands, swelling and thinning, pointed tail
        land=min(1,u/press)**0.6
        return w*land*max(0,1-u**2.2)**0.6*(0.45+1.0*noise(seed*3.1+u*3.7))
    Ws=[W(i/(m-1)) for i in range(m)]
    if core>0:
        k=int(m*core)
        L=[];R=[]
        for i in range(k):
            h=Ws[i]*0.34*(1-(i/k)**2)
            L.append((pts[i][0]+nm[i][0]*h,pts[i][1]+nm[i][1]*h)); R.append((pts[i][0]-nm[i][0]*h,pts[i][1]-nm[i][1]*h))
        if L: fill(c,L+R[::-1],col,alpha)
    c.set_line_cap(1); c.set_line_join(1)
    for b in range(n):
        off=(b+rng.random())/n-0.5
        start=int(rng.uniform(0,0.12)*m*abs(off)*2)
        end=int(m*min(1,rng.uniform(1-dry,1.12)))
        c.set_line_width(max(0.7,w/n*rng.uniform(0.8,2.2)))
        c.set_source_rgba(*col,alpha*rng.uniform(0.55,1))
        pen=False
        for i in range(start,end):
            u=i/(m-1)
            if noise(b*7.3+seed+u*9)<dry*u*0.85: pen=False; continue
            p=(pts[i][0]+nm[i][0]*off*Ws[i],pts[i][1]+nm[i][1]*off*Ws[i])
            if pen: c.line_to(*p)
            else: c.move_to(*p); pen=True
        c.stroke()

def splatter(c,x,y,dx,dy,n,col,alpha,seed,spread=60,r=5):
    rng=random.Random(seed)
    for k in range(n):
        d=rng.random()**1.6; a=math.atan2(dy,dx)+rng.gauss(0,0.45)
        px=x+math.cos(a)*spread*d*1.6+rng.gauss(0,5); py=y+math.sin(a)*spread*d*1.6+rng.gauss(0,5)
        rr=r*(1-d*0.8)*rng.uniform(0.25,1)
        c.set_source_rgba(*col,alpha)
        if k%4==0:
            brush(c,[(px-math.cos(a)*rr*4,py-math.sin(a)*rr*4),(px,py),(px+math.cos(a)*rr,py+math.sin(a)*rr)],rr*1.8,col,alpha,(0.8,0.1),k,0.1)
        c.arc(px,py,rr,0,7); c.fill()
