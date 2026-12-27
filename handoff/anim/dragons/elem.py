# surroundings, body ornaments and endings for the fire / wind / earth dragons.
# nothing here is stamped: every flame, leaf and rock gets its own random shape.
import math,random
import numpy as np, cv2, cairocffi as cairo
from ink import *
from brush import bristle,splatter

T=[0.0]                      # current time, set by the renderer
TAU=math.tau

def surf(w=W,h=H):
    s=cairo.ImageSurface(cairo.FORMAT_ARGB32,w,h); return s,cairo.Context(s)
def arr(s):
    s.flush(); return np.frombuffer(s.get_data(),np.uint8).reshape(s.get_height(),s.get_width(),4).copy()

def glow(c,x,y,r,col,a):
    if r<1 or a<=0: return
    g=cairo.RadialGradient(x,y,0,x,y,r); g.add_color_stop_rgba(0,*col,a); g.add_color_stop_rgba(0.5,*col,a*0.55); g.add_color_stop_rgba(1,*col,0)
    c.set_source(g); c.arc(x,y,r,0,TAU); c.fill()

# ===================== fire =====================
def flame(c,x,y,ang,ln,wd,seed,t,a=1.0,ink=True,core=True):
    """one tongue of flame from (x,y) toward ang. S-shaped, forked, flickering"""
    if ln<6 or a<=0.02: return
    r=random.Random(seed)
    dx,dy=math.cos(ang),math.sin(ang); px,py=-dy,dx
    ph=r.uniform(0,TAU); bend=r.uniform(-0.3,0.3); sp=r.uniform(8,12); fr=r.uniform(3.6,6.0)
    ln*=1+0.13*math.sin(t*sp*1.3+ph)
    def P(u,off=0.0,sc=1.0):
        s=(bend*u*u+0.17*math.sin(u*fr-t*sp+ph)*u)*ln
        return (x+dx*ln*sc*u+px*(s*sc+off), y+dy*ln*sc*u+py*(s*sc+off))
    def shape(sc,wk,col,al,tongue):
        n=22; L=[];R=[]
        for i in range(n+1):
            u=i/n
            w=wd*wk*(1-u)**0.9*(0.55+0.75*math.sin(math.pi*min(1,u*1.5)*0.75))
            L.append(P(u,w/2,sc)); R.append(P(u,-w/2,sc))
        fill(c,L+R[::-1],col,al)
        if tongue:                                   # side tongues peel off the body of the flame
            for sd,u0 in ((1,r.uniform(0.2,0.4)),(-1,r.uniform(0.4,0.6))):
                if r.random()<0.2: continue
                a0=P(u0,sd*wd*wk*0.28,sc); b=P(min(1,u0+r.uniform(0.22,0.38)),sd*wd*wk*r.uniform(0.65,1.05),sc)
                m1=P(u0+0.05,sd*wd*wk*0.75,sc); m2=P(u0+0.16,sd*wd*wk*0.38,sc)
                a1=P(u0+0.16,sd*wd*wk*0.1,sc)
                fill(c,bez(a0,m1,m2,b,10)+bez(b,m2,a1,a1,8),col,al)
                if ink and sc==1.0: brush(c,bez(a0,m1,m2,b,12),max(1.4,wd*0.07),INK,0.9*al,(0.1,0.5),seed+int(u0*90),0.4)
        return L,R
    L,R=shape(1.0,1.0,DEEP,0.94*a,True)
    if ink:
        e=L if seed%2 else R
        brush(c,e,max(1.6,wd*0.11),INK,0.95*a,(0.05,0.45),seed,0.5)
        brush(c,(R if seed%2 else L)[2:14],max(1.0,wd*0.055),INK,0.85*a,(0.2,0.4),seed+1,0.5)
    shape(0.76,0.68,MID,0.95*a,False)
    if core:
        shape(0.5,0.40,PALE,0.96*a,False)
        shape(0.27,0.18,WHITE,0.95*a,False)
    flying_white(c,[P(u/16*0.82+0.06,wd*0.12*math.sin(u*0.4)) for u in range(17)],wd*0.34,PALE,0.75*a,seed*3+1,3)
    if r.random()<0.7:                               # a torn-off lick above the tip
        u=1.08+((t*1.7+r.random())%0.5)
        q=P(u); q2=P(u+0.14,wd*0.12*r.choice((-1,1)))
        brush(c,bez(q,P(u+0.05,wd*0.1),P(u+0.1,-wd*0.05),q2,10),wd*0.2*max(0,1.6-u)*1.6,MID if r.random()<0.5 else DEEP,a*0.95,(0.35,0.45),seed,0.3)

def ember(c,x,y,r,heat,a,vx=0,vy=-1):
    """heat 1 = white-yellow, 0 = dark ash"""
    if a<=0.02 or r<0.4: return
    cols=(INK,DEEP,MID,PALE,WHITE); k=clamp(heat)*3.999; i=int(k); col=mix(cols[i],cols[i+1],k-i)
    if heat>0.4: glow(c,x,y,r*3.4,MID,0.35*a*heat)
    ang=math.atan2(vy,vx)
    c.save(); c.translate(x,y); c.rotate(ang)
    c.move_to(r*1.9,0); c.curve_to(r*0.5,r*0.9,-r*0.6,r*0.7,-r*2.3,0); c.curve_to(-r*0.7,-r*0.8,r*0.6,-r*0.8,r*1.9,0)
    c.restore(); c.set_source_rgba(*col,a); c.fill()

def wisp(c,pts,w,a,seed,t,sparks=4,edge=True):
    """a long silk of fire: thick at the root, thinning and turning transparent toward the tail,
    soft halo, stacked see-through layers, sparks coming off the end. smooth in t."""
    n=len(pts)
    if a<=0.02 or n<8 or w<2: return
    nm=normals(pts); rng=random.Random(seed); ph=rng.uniform(0,TAU); side=1 if seed%2 else -1
    for i in range(2,n-4,4):
        u=i/(n-1); glow(c,pts[i][0],pts[i][1],w*(1.7-u)+5,MID,0.10*a*(1-u*0.8))
    def width(u): return min(1,0.25+u/0.13)*(1-u)**0.75*(1+0.2*math.sin(u*11-t*7+ph))
    def grad(col,al):
        g=cairo.LinearGradient(*pts[0],*pts[-1])
        g.add_color_stop_rgba(0,*col,al*0.45); g.add_color_stop_rgba(0.18,*col,al); g.add_color_stop_rgba(0.6,*col,al*0.6); g.add_color_stop_rgba(1,*col,0)
        return g
    def ribbon(k,off,col,al):
        L=[];R=[]
        for i,(p,q) in enumerate(zip(pts,nm)):
            u=i/(n-1); h=w*k*width(u)*0.5
            o=off*w*(0.5+u)*math.sin(u*7-t*6+ph)
            L.append((p[0]+q[0]*(o+h),p[1]+q[1]*(o+h))); R.append((p[0]+q[0]*(o-h),p[1]+q[1]*(o-h)))
        poly(c,L+R[::-1]); c.set_source(grad(col,al*a)); c.fill()
        return L,R
    L,R=ribbon(1.15,0.0,DEEP,0.50)
    ribbon(0.66,0.12,MID,0.72)
    ribbon(0.34,-0.10,PALE,0.82)
    ribbon(0.13,0.05,WHITE,0.92)
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    for k in range(3):                          # loose hairs that stray from the silk and run longer
        off=rng.uniform(0.5,1.1)*(1 if k%2 else -1); ph2=rng.uniform(0,TAU)
        q=[(p[0]+m[0]*w*off*(i/(n-1))**0.7*(1+0.55*math.sin(i/(n-1)*9-t*8+ph2)), p[1]+m[1]*w*off*(i/(n-1))**0.7*(1+0.55*math.sin(i/(n-1)*9-t*8+ph2))) for i,(p,m) in enumerate(zip(pts,nm))]
        poly(c,q,False); c.set_line_width(max(0.9,w*rng.uniform(0.03,0.07))); c.set_source(grad((MID,PALE,DEEP)[k],0.9*a)); c.stroke()
    if edge:                                    # one fine ink line keeps it painted, not airbrushed
        e=L if side>0 else R
        poly(c,e[1:int(n*0.7)],False); c.set_line_width(max(1.0,w*0.035)); c.set_source(grad(INK,0.8*a)); c.stroke()
    ex,ey=pts[-1][0]-pts[-6][0],pts[-1][1]-pts[-6][1]; d=math.hypot(ex,ey) or 1; ex,ey=ex/d,ey/d
    for k in range(sparks):
        ph3=(t*rng.uniform(0.9,1.5)+rng.random())%1.0; far=rng.uniform(30,95); wig=rng.uniform(-18,18)
        x=pts[-4][0]+ex*far*ph3-ey*wig*math.sin(ph3*5); y=pts[-4][1]+ey*far*ph3+ex*wig*math.sin(ph3*5)-26*ph3*ph3
        ember(c,x,y,rng.uniform(1.0,3.2)*(1-0.5*ph3),0.95-0.75*ph3,a*math.sin(math.pi*ph3),ex,ey-0.6*ph3)

def rise(x,base,ln,amp,freq,lean,t,sp,ph,n=34):
    """S-shaped path climbing from (x,base); the waves travel upward continuously"""
    ln=ln*(1+0.16*math.sin(t*2.3+ph))
    return [(x+lean*u*u+amp*(0.15+u)*math.sin(u*freq*TAU-t*sp+ph),base-ln*u) for u in (i/(n-1) for i in range(n))]

# sparse rising silks, listed one by one: (x, length, width, sway, waves, lean, speed)
SILK_BACK=((2,500,32,34,1.3,40,5.2),(70,230,16,20,1.0,-16,6.8),(176,115,9,14,0.9,22,7.6),(372,135,10,16,1.1,-26,6.1),(470,270,18,26,1.2,18,5.8),(540,540,34,38,1.5,-52,4.8))
SILK_FRONT=((26,200,19,24,1.0,46,6.4),(116,95,10,12,0.8,-10,8.2),(318,80,8,13,0.8,-18,8.8),(512,240,22,27,1.1,-40,5.6))

def fire_base(front,t,grow):
    import silk, dissolve
    s,c=surf()
    if front: return arr(s)
    fade=1-ss(dissolve.T0,dissolve.T0+0.24,t)       # the ending takes the sheets over
    if fade<=0 or grow<=0: return arr(s)
    sh=silk.base_sheets(t,grow)
    layer=silk.blank()
    for x in sh: x.draw(layer,t,grow*fade)
    silk.paint_on(c,silk.glow_under(silk.veil(layer),0.18))
    silk.sheet_sparks(c,sh,t,grow*fade,44,31)
    return arr(s)

def along(B,i0,ln,off,t,seed,n=30):
    pts=[]
    for k in range(n):
        u=k/(n-1); i=i0+ln*u
        o=off*(1+1.2*u**1.7+0.14*math.sin(u*5-t*7+seed))
        q=[B.at(i+d,o) for d in (-12,-6,0,6,12)]
        pts.append((sum(p[0] for p in q)/5,sum(p[1] for p in q)/5))
    return pts

def fire_air(c,B,t,front,grow):
    """a few broad silks of flame streaming along the body"""
    import silk, dissolve
    fade=grow*(1-ss(dissolve.T0,dissolve.T0+0.24,t))
    if fade<=0: return
    back,fr=silk.body_sheets(B,t)
    sh=fr if front else back
    layer=silk.blank()
    for x in sh: x.draw(layer,t,fade)
    silk.paint_on(c,silk.glow_under(silk.veil(layer),0.0 if front else 0.16))
    silk.sheet_sparks(c,sh,t,fade,40 if front else 95,7+front)

def fire_particles(c,B,t,grow):
    rng=random.Random(5)
    for k in range(60):
        x0=rng.uniform(-20,560); y0=rng.uniform(0,1100); sp=rng.uniform(60,230); r=1.2+3.6*rng.random()**2.4; ph=rng.uniform(0,9)
        y=(y0-sp*t)%1150+20
        x=x0+math.sin(t*3+ph)*18+t*12*math.sin(ph)
        life=clamp((y-20)/500+0.25)
        ember(c,x,y,r,life*rng.uniform(0.7,1),grow*clamp((y-20)/120),math.cos(t*3+ph)*54,-sp)

def fire_fin(c,B,i,z,fog):
    r=B.R[i]
    if r<6: return
    a=B.at(i,0.8); b=B.at(i+14,1.9); ang=math.atan2(b[1]-a[1],b[0]-a[0])
    flame(c,a[0],a[1],ang,r*(1.9+1.0*noise(i*0.31)),r*0.85,i*7+3,T[0],1.0,True,False)

# ===================== wind =====================
def arc(cx,cy,rx,ry,a0,a1,tilt=0.0,n=40,spiral=0.0):
    ct,st=math.cos(tilt),math.sin(tilt); out=[]
    for i in range(n):
        u=i/(n-1); a=a0+(a1-a0)*u; k=1-spiral*u
        x,y=math.cos(a)*rx*k,math.sin(a)*ry*k
        out.append((cx+x*ct-y*st,cy+x*st+y*ct))
    return out

def gust(c,pts,w,col,a,seed,edge=True):
    """one blade of wind: a soft dry body, a bright core line, a thin dark under-edge"""
    if a<=0.02: return
    bristle(c,pts,w,col,0.85*a,seed,16,0.45,0.6,0.0)
    brush(c,pts[2:-1],w*0.34,WHITE,0.95*a,(0.55,0.2),seed,0.3)
    if edge:
        nm=normals(pts); k=w*0.27
        brush(c,[(p[0]+n[0]*k,p[1]+n[1]*k) for p,n in zip(pts,nm)][4:],max(1.4,w*0.11),INK,0.82*a,(0.5,0.15),seed+1,0.4)

def leaf(c,x,y,ln,ang,seed,a=1.0,flip=1.0):
    if a<=0.02 or ln<3: return
    r=random.Random(seed)
    col=r.choice((MID,(0.62,0.80,0.36),(0.30,0.60,0.42),(0.85,0.80,0.42),PALE))
    wl=ln*r.uniform(0.16,0.30)*max(0.15,abs(flip)); wr=ln*r.uniform(0.16,0.30)*max(0.15,abs(flip)); bend=r.uniform(-0.25,0.25)*ln
    c.save(); c.translate(x,y); c.rotate(ang)
    p0=(-ln/2,0); p1=(ln/2,bend*0.4)
    top=bez(p0,(-ln*0.2,-wl*1.5+bend),(ln*0.2,-wl+bend),p1,14)
    bot=bez(p1,(ln*0.15,wr+bend),(-ln*0.25,wr*1.4+bend*0.6),p0,14)
    fill(c,top+bot,col,a)
    fill(c,bez(p0,(-ln*0.1,bend),(ln*0.2,bend),p1,14)+bot,mix(col,INK,0.32),0.8*a)
    brush(c,top,max(1.2,ln*0.07),INK,a,(0.2,0.25),seed,0.4); brush(c,bot,max(1.0,ln*0.045),INK,a,(0.2,0.3),seed+1,0.4)
    brush(c,bez((-ln*0.72,-bend*0.2),(-ln*0.3,bend*0.8),(ln*0.05,bend*0.7),(ln*0.32,bend*0.4),12),max(1.0,ln*0.05),INK,a,(0.02,0.6),seed+2,0.2)
    c.restore()

def catkin(c,x,y,r,ang,seed,a=1.0):
    if a<=0.02: return
    rng=random.Random(seed)
    glow(c,x,y,r*1.7,WHITE,0.45*a)
    c.set_line_cap(1)
    for k in range(rng.randint(13,22)):
        an=ang+rng.uniform(0,TAU); l=r*rng.uniform(0.6,1.6)
        c.set_line_width(rng.uniform(0.6,1.5)); c.set_source_rgba(*(WHITE if k%3 else PALE),a*rng.uniform(0.7,1))
        c.move_to(x,y); c.curve_to(x+math.cos(an)*l*0.4,y+math.sin(an)*l*0.4,x+math.cos(an+0.4)*l*0.8,y+math.sin(an+0.4)*l*0.8,x+math.cos(an+0.7)*l,y+math.sin(an+0.7)*l); c.stroke()
    c.arc(x,y,r*0.22,0,TAU); c.set_source_rgba(*PALE,a); c.fill()

def stream(c,pts,w,a,seed,col=None,edge=True):
    """a long thin thread of air with a faint dry halo"""
    if a<=0.02 or len(pts)<6: return
    bristle(c,pts,w*2.2,col or PALE,0.45*a,seed,6,0.45,0.6,0.0)
    brush(c,pts,w,WHITE if seed%3 else PALE,0.95*a,(0.6,0.15),seed,0.25)
    if edge:
        nm=normals(pts)
        brush(c,[(p[0]+n[0]*w*0.7,p[1]+n[1]*w*0.7) for p,n in zip(pts,nm)][5:],max(1.0,w*0.3),INK,0.7*a,(0.6,0.2),seed+1,0.3)

def flow(y,amp,ph,x0,x1,rise_,n=40):
    return [(x0+(x1-x0)*i/(n-1), y-rise_*i/(n-1)+amp*math.sin(i/(n-1)*4.2+ph)) for i in range(n)]

# (y, sway, length, width, speed, rise, seed)
LOW=((1180,26,620,8,430,90,1),(1118,38,400,5,610,60,2),(1062,18,300,3.5,520,110,3),(1205,14,480,6,700,30,4),(975,30,260,3,470,80,5))
def wind_base(front,t,grow):
    s,c=surf()
    for k,(y,amp,ln,w,sp,rise_,sd) in enumerate(LOW):
        if (k%2==1)!=front: continue
        x=(sd*233+sp*t)%(W+ln+160)-80
        stream(c,flow(y+(1-grow)*200,amp,sd+t*5,x-ln,x,rise_),w,grow,500+sd)
    return arr(s)

SIDE=((250,30,330,4.5,520,70,11),(560,44,420,6,640,150,12),(830,22,260,3,450,50,13))
def wind_air(c,B,t,front,grow):
    if not front:
        for y,amp,ln,w,sp,rise_,sd in SIDE:
            x=(sd*171+sp*t)%(W+ln+200)-90
            stream(c,flow(y,amp,sd+t*4,x-ln,x,rise_),w,0.85*grow,600+sd)
    tab=((200,105,-1.3,7,WHITE,13),) if front else ((12,150,1.75,11,MID,3),(125,160,-1.7,8,PALE,4),(215,125,2.1,6,WHITE,8))
    for i0,ln,off,w,col,seed in tab:
        st=i0+int((t*68+seed*9)%52)-24
        pts=along(B,st,ln,off,t,seed,44)
        k=B.R[int(clamp(st+ln*0.3,0,B.n-1))]/40
        stream(c,pts,w*k,0.95*grow,seed,col,not front)

def wind_particles(c,B,t,grow):
    rng=random.Random(5)
    for k in range(46):
        cx=270+rng.uniform(-60,60); cy=rng.uniform(120,1150); rx=rng.uniform(120,300); ph=rng.uniform(0,TAU); w=rng.uniform(1.4,3.0)
        ln=22+44*rng.random()**1.4; spin=rng.uniform(-7,7); fl=rng.uniform(5,11)
        a_=ph+t*w
        x=cx+math.cos(a_)*rx; y=cy+math.sin(a_)*rx*0.3-math.fmod(t*40+k*13,90)
        depth=0.8+0.3*math.sin(a_)
        if k%4==2: catkin(c,x,y,(4+ln*0.2)*depth,t*spin*0.3,900+k,grow)
        else: leaf(c,x,y,ln*depth,ph+t*spin,900+k,grow,math.sin(t*fl+ph))

def wind_fin(c,B,i,z,fog):
    r=B.R[i]
    if r<6: return
    t=T[0]; h=0.8+0.6*noise(i*0.31)
    for k,(u1,u2,ln,w,col) in enumerate(((1.25,1.55,34,0.55,PALE),(1.1,1.2,26,0.38,WHITE),(1.45,1.95,22,0.3,MID))):
        pts=bez(B.at(i-4+k*3,0.75),B.at(i+5,u1),B.at(i+14,u2*h+0.12*math.sin(t*9+i+k)),B.at(i+ln+k*3,u2*h+0.3*math.sin(t*8+i+k*2)),18)
        brush(c,pts,r*w*0.66,fog(col,z),0.96,(0.06,0.65),i+k,0.2)
        brush(c,pts[2:],max(1.0,r*0.07),fog(INK,z),0.9,(0.1,0.5),i+k+9,0.3)

# ===================== earth =====================
def jag(pts,rng,amp,depth=2):
    for _ in range(depth):
        out=[]
        for i,p in enumerate(pts):
            q=pts[(i+1)%len(pts)]
            dx,dy=q[0]-p[0],q[1]-p[1]; l=math.hypot(dx,dy) or 1
            d=rng.uniform(-amp,amp)*l
            out+=[p,((p[0]+q[0])/2-dy/l*d,(p[1]+q[1])/2+dx/l*d)]
        pts=out; amp*=0.7
    return pts

def rock(c,x,y,r,ang,seed,a=1.0,squash=1.0,fogk=0.0):
    """a faceted boulder with brush edges; light comes from the upper left"""
    if a<=0.02 or r<2.5: return
    rng=random.Random(seed)
    n=rng.randint(7,10)
    raw=[]
    for k in range(n):
        an=ang+(k+rng.uniform(-0.3,0.3))/n*TAU; rr=r*rng.uniform(0.68,1.18)
        raw.append((x+math.cos(an)*rr,y+math.sin(an)*rr*squash))
    edge=jag(raw,rng,0.11,3 if r>24 else 2)
    f=lambda col: mix(col,PALE,fogk)
    fill(c,edge,f(MID),a)
    c.save(); poly(c,edge); c.clip()
    # no two boulders are split the same way: one to three broken ridges cut across
    def crag(a_,off,amp):
        dx,dy=math.cos(a_),math.sin(a_); nx,ny=-dy,dx
        return [(x+dx*r*u+nx*r*(off+rng.uniform(-amp,amp)),y+(dy*r*u+ny*r*(off+rng.uniform(-amp,amp)))*squash) for u in (-1.4,-0.75,-0.25,0.2,0.7,1.4)]
    a1=rng.uniform(-0.7,0.5); r1=crag(a1,rng.uniform(-0.3,0.15),0.2)
    fill(c,r1+[(x+2*r,y-2*r*squash),(x-2*r,y-2*r*squash)],f(mix(PALE,MID,rng.uniform(0.0,0.6))),0.95*a)
    a2=a1+rng.uniform(0.9,2.2); r2=crag(a2,rng.uniform(-0.5,0.05),0.18)
    fill(c,r2+[(x+2.4*r*math.sin(a2),y-2.4*r*math.cos(a2)),(x+2.4*r*math.sin(a2)+1.4*r*math.cos(a2),y-2.4*r*math.cos(a2)+1.4*r*math.sin(a2))],f(DEEP),0.85*a)
    fill(c,crag(a1,rng.uniform(0.4,0.75),0.22)+[(x+2*r,y+2*r*squash),(x-2*r,y+2*r*squash)],f(mix(DEEP,INK,0.45)),0.7*a)
    if r>9:
        brush(c,r1,max(1.0,r*0.07),f(INK),0.9*a,(0.2,0.3),seed+1,0.85)
        brush(c,[(p[0],p[1]-r*0.07) for p in r1],max(0.8,r*0.045),f(WHITE),0.75*a,(0.3,0.4),seed+2,0.8)
        brush(c,r2[1:5],max(1.0,r*0.05),f(INK),0.85*a,(0.3,0.3),seed+3,0.85)
    for k in range(int(r*0.7)):               # grit and pits
        gx_=x+rng.uniform(-1,1)*r; gy_=y+rng.uniform(-1,1)*r*squash
        c.set_source_rgba(*f(INK if k%3 else WHITE),0.55*a); c.arc(gx_,gy_,rng.uniform(0.6,max(0.9,r*0.045)),0,TAU); c.fill()
    for k in range(int(3+r/5)):               # dry texture strokes
        sx=x+rng.uniform(-0.8,0.8)*r; sy=y+rng.uniform(-0.2,0.9)*r*squash; l=r*rng.uniform(0.2,0.55)
        bristle(c,bez((sx,sy),(sx+l*0.3,sy-l*0.1),(sx+l*0.6,sy+l*0.1),(sx+l,sy+l*rng.uniform(0.1,0.5)),9),r*0.16,f(INK),0.6*a,seed+k,6,0.2,0.6,0.0)
    c.restore()
    loop=edge+[edge[0],edge[1]]
    brush(c,loop,max(1.8,r*0.12),f(INK),a,(0.02,0.02),seed,0.75)

def slab(c,x,y,ang,shape,seed,a):
    """one particular broken block: its own outline, broken ridge, strata and pits"""
    if a<=0.02: return
    rng=random.Random(seed); ca,sa=math.cos(ang),math.sin(ang)
    pts=[(x+px*ca-py*sa,y+px*sa+py*ca) for px,py in shape]
    e=jag(pts,rng,0.075,3)
    xs=[p[0] for p in pts]; ys=[p[1] for p in pts]; W_=max(xs)-min(xs); H_=max(ys)-min(ys)
    g=cairo.LinearGradient(min(xs),min(ys),max(xs),max(ys))
    g.add_color_stop_rgba(0,*mix(PALE,MID,0.2),a); g.add_color_stop_rgba(0.55,*MID,a); g.add_color_stop_rgba(1,*DEEP,a)
    poly(c,e); c.set_source(g); c.fill()
    c.save(); poly(c,e); c.clip()
    i=rng.randrange(len(pts)); p=pts[i]; q=pts[(i+len(pts)//2)%len(pts)]
    ridge=jag([p,((p[0]+x)/2+rng.uniform(-14,14),(p[1]+y)/2+rng.uniform(-14,14)),q,q],rng,0.09,2)[:9]
    fill(c,ridge+[(q[0]+W_,q[1]+H_),(p[0]+W_,p[1]+H_)],mix(DEEP,INK,0.35),0.72*a)
    brush(c,ridge,4.5,INK,0.95*a,(0.1,0.3),seed,0.85)
    brush(c,[(v[0]-3,v[1]-3) for v in ridge],3.0,WHITE,0.7*a,(0.2,0.4),seed+1,0.8)
    for k in range(int(4+W_*H_/2200)):
        sx=rng.uniform(min(xs),max(xs)); sy=rng.uniform(min(ys),max(ys)); an=ang+rng.uniform(-0.3,0.3); l=rng.uniform(10,34)
        brush(c,[(sx,sy),(sx+math.cos(an)*l*0.5,sy+math.sin(an)*l*0.5+rng.uniform(-4,4)),(sx+math.cos(an)*l,sy+math.sin(an)*l)],rng.uniform(1.4,3.6),INK,0.75*a,(0.2,0.5),seed*5+k,0.8)
    for k in range(int(20+W_*H_/260)):
        c.set_source_rgba(*(INK if k%3 else WHITE),0.55*a); c.arc(rng.uniform(min(xs),max(xs)),rng.uniform(min(ys),max(ys)),rng.uniform(0.6,2.4),0,TAU); c.fill()
    c.restore()
    brush(c,e+[e[0],e[1]],6.0,INK,a,(0.02,0.02),seed,0.8)

def dust_puff(c,x,y,r,a,seed,t=0.0):
    """billowing dust: overlapping soft lobes and curling dry strokes"""
    if a<=0.02 or r<4: return
    rng=random.Random(seed)
    for k in range(6):
        an=rng.uniform(0,TAU); d=rng.uniform(0,0.75)*r
        glow(c,x+math.cos(an)*d,y+math.sin(an)*d*0.6,r*rng.uniform(0.45,0.85),mix(PALE,WHITE,rng.random()*0.5),0.34*a)
    for k in range(4):
        cx=x+rng.uniform(-0.6,0.6)*r; cy=y+rng.uniform(-0.45,0.35)*r; rr=r*rng.uniform(0.28,0.55)
        a0=rng.uniform(2.6,4.0)+t*rng.uniform(-1.5,1.5)
        pts=arc(cx,cy,rr*rng.uniform(0.8,1.9),rr*rng.uniform(0.2,0.75),a0,a0+rng.uniform(1.4,3.6),rng.uniform(-0.9,0.9),26,rng.uniform(0.0,0.55))
        bristle(c,pts,rr*rng.uniform(0.2,0.6),(PALE,MID,WHITE,DEEP)[k],rng.uniform(0.35,0.65)*a,seed*5+k,rng.randint(7,14),0.3,0.7,0.0)

def grain(c,x,y,r,a,seed):
    rng=random.Random(seed)
    c.set_source_rgba(*rng.choice((INK,DEEP,DEEP,MID,PALE)),a)
    n=rng.randint(3,5)
    for k in range(n):
        an=k/n*TAU+rng.uniform(-0.5,0.5); rr=r*rng.uniform(0.5,1.4)
        (c.move_to if k==0 else c.line_to)(x+math.cos(an)*rr,y+math.sin(an)*rr)
    c.close_path(); c.fill()

_R=random.Random(57)
def _pile(y0,y1,r0,r1,n,sd):
    out=[]
    for i in range(n):
        x=-30+600*(i+0.5)/n+_R.uniform(-30,30)
        side=1+0.55*abs(x-270)/270
        out.append((x,_R.uniform(y0,y1),_R.uniform(r0,r1)*side,_R.uniform(0,TAU),sd+i,_R.uniform(0.8,1.25)))
    return out
PILE_BACK=_pile(1095,1150,34,78,9,1000)
PILE_FRONT=_pile(1150,1200,30,66,10,1100)

def earth_base(front,t,grow):
    s,c=surf()
    tab=PILE_FRONT if front else PILE_BACK
    if not front:   # pillars of stone thrusting up at both sides
        for j,(x,y,h,w,lean) in enumerate(((-6,1150,330,56,0.25),(58,1170,215,42,0.12),(548,1150,372,62,-0.22),(478,1175,205,38,-0.1))):
            rng=random.Random(70+j); y_=y+(1-grow)*(h+60)
            tipx=x+lean*h
            raw=[(x-w,y_+40),(x-w*0.8+lean*h*0.35,y_-h*0.4),(tipx-w*0.55,y_-h*0.8),(tipx,y_-h),(tipx+w*0.2,y_-h*0.72),(tipx+w*0.55,y_-h*0.68),(x+w*0.75+lean*h*0.3,y_-h*0.32),(x+w,y_+40)]
            e=jag(raw,rng,0.07,3)
            fill(c,e,MID)
            c.save(); poly(c,e); c.clip()
            fill(c,jag([(tipx,y_-h),(tipx+w,y_-h*0.7),(x+w*1.6,y_+60),(x+w*0.05,y_+60),(x+lean*h*0.45,y_-h*0.45)],rng,0.08,3),DEEP,0.95)
            fill(c,jag([(tipx,y_-h),(tipx-w,y_-h*0.75),(x-w*0.7,y_-h*0.2),(x-w*0.5+lean*h*0.3,y_-h*0.5)],rng,0.1,3),PALE,0.9)
            for k in range(14):
                v=rng.random(); sx=x+lean*h*v+rng.uniform(-w,w)*0.8; sy=y_-h*v
                bristle(c,bez((sx,sy),(sx+4,sy+18),(sx+2,sy+34),(sx+rng.uniform(-9,14),sy+rng.uniform(36,66)),10),rng.uniform(8,16),INK,0.75,j*31+k,7,0.2,0.6,0.0)
            c.restore()
            brush(c,e+[e[0],e[1]],6.5,INK,1,(0.01,0.01),j+80,0.8)
    for x,y,r,an,sd,sq in tab:
        rise=(1-grow)*(150+r)
        rock(c,x,y+rise+4*math.sin(t*23+sd)*(1-ss(2.6,3.2,t)),r,an,sd,1.0,sq*0.85)
    for k in range(7):
        x=-20+k*98+22*math.sin(k*2.1)
        dust_puff(c,x+math.sin(t*1.3+k)*20,(1185 if front else 1070)+(1-grow)*120,62+14*(k%3),(0.95 if front else 0.75)*grow,200+k+int(front)*40,t)
    return arr(s)

_R=random.Random(12)
FLOAT=[(_R.uniform(0.04,0.78),_R.choice((-1,1))*_R.uniform(1.9,3.4),_R.uniform(8,27),_R.uniform(0,TAU),_R.uniform(-1.6,1.6),1300+i,i%3==0) for i in range(24)]

def earth_air(c,B,t,front,grow):
    """stones lifted by the dragon, sand streaming along the body"""
    for u,off,r,ph,spin,sd,fr in FLOAT:
        if fr!=front: continue
        p=B.at(int(u*(B.n-1)),off+0.25*math.sin(t*3+ph))
        x=clamp(p[0],14,526); y=p[1]+9*math.sin(t*4+ph)
        rr=r*(1.15 if front else 1.0)*grow
        bristle(c,bez((x,y+rr*3.6),(x+rr*0.5,y+rr*2.4),(x-rr*0.2,y+rr*1.6),(x,y+rr*0.7),12),rr*1.2,PALE,0.7*grow,sd,9,0.5,0.4,0.0)
        rock(c,x,y,rr,ph+t*spin,sd)
        for k in range(3): grain(c,x+rr*math.sin(sd+k*2.2)*1.8,y+rr*(1.3+k*0.6)+6*math.sin(t*5+k),2+k%2*1.5,grow,sd*7+k)
    tab=((60,100,1.25,22,PALE,12),(215,85,-1.2,18,WHITE,13)) if front else \
        ((14,135,1.7,56,MID,3),(115,130,-1.65,46,PALE,4),(200,120,1.8,40,DEEP,6),(75,100,-2.1,22,WHITE,8))
    for i0,ln,off,w,col,seed in tab:
        st=i0+int((t*34+seed*9)%46)-18
        pts=along(B,st,ln,off,t,seed)
        k=B.R[int(clamp(st+ln*0.3,0,B.n-1))]/40
        bristle(c,pts,w*k,col,0.9*grow,seed,30,0.12,0.8,0.35)
        rng=random.Random(seed*3)
        for j in range(34):
            q=pts[rng.randrange(len(pts))]
            grain(c,q[0]+rng.gauss(0,w*k*0.5),q[1]+rng.gauss(0,w*k*0.5)+(t*40+j*7)%18,rng.uniform(1.4,4.2),grow*0.95,seed*100+j)

def earth_particles(c,B,t,grow):
    rng=random.Random(5)
    for k in range(80):
        x0=rng.uniform(0,540); y0=rng.uniform(100,1100); sp=rng.uniform(70,260); r=1.2+3.4*rng.random()**2
        y=(y0+sp*t)%1050+100
        grain(c,x0+math.sin(t*2+k)*9,y,r,grow*0.9*clamp((y-100)/150)*clamp((1150-y)/150),k)

def earth_fin(c,B,i,z,fog):
    r=B.R[i]
    if r<6: return
    rng=random.Random(i*13+1); h=rng.uniform(0.6,1.25)
    a=B.at(i-6,0.72); b=B.at(i+17,0.72); m=B.at(i+rng.randint(0,5),1.3+0.3*h)
    notch=B.at(i+rng.randint(6,9),1.2+0.2*h)
    tip=B.at(i+rng.randint(10,18),1.4+0.65*h); m2=B.at(i+rng.randint(16,22),1.2+0.2*h)
    e=jag([a,m,notch,tip,m2,b],rng,0.11,3)
    base=B.at(i+4,0.7)
    g=cairo.LinearGradient(*m,*b)
    g.add_color_stop_rgb(0,*fog(mix(PALE,MID,0.35),z)); g.add_color_stop_rgb(0.55,*fog(MID,z)); g.add_color_stop_rgb(1,*fog(DEEP,z))
    poly(c,e); c.set_source(g); c.fill()
    c.save(); poly(c,e); c.clip()
    fill(c,jag([tip,m2,b,base],rng,0.1,3),fog(mix(DEEP,INK,0.2),z),0.75)
    brush(c,jag([base,notch,tip],rng,0.08,2)[:9],max(1.2,r*0.09),fog(INK,z),0.95,(0.1,0.3),i,0.8)
    for k in range(7):
        u=rng.uniform(-4,16); v=rng.uniform(0.8,1.5)
        brush(c,[B.at(i+u,v),B.at(i+u+rng.uniform(1,4),v+rng.uniform(0.08,0.3)),B.at(i+u+rng.uniform(3,8),v+rng.uniform(0.15,0.55))],max(1.0,r*rng.uniform(0.04,0.11)),fog(INK,z),0.8,(0.1,0.6),i*3+k,0.8)
    for k in range(4):
        u=rng.uniform(-3,12); v=rng.uniform(0.8,1.4)
        bristle(c,bez(B.at(i+u,v),B.at(i+u+3,v+0.1),B.at(i+u+6,v+0.15),B.at(i+u+11,v+0.3),9),r*0.3,fog(INK if k%2 else WHITE,z),0.65,i+k,8,0.2,0.6,0.0)
    for k in range(22):
        q=B.at(i+rng.uniform(-4,18),rng.uniform(0.8,1.8))
        c.set_source_rgba(*fog(INK if k%3 else WHITE,z),0.55); c.arc(q[0],q[1],rng.uniform(0.6,max(0.9,r*0.045)),0,TAU); c.fill()
    c.restore()
    brush(c,e+[e[0],e[1]],max(1.4,r*0.11),fog(INK,z),1,(0.02,0.02),i,0.8)

def rock_mane(c,hd,t,front):
    """the earth dragon wears a ruff of stone shards and a stone beard instead of hair"""
    from head3d import jawrot
    items=[]
    for sx in (-1,1):
        for k,(x,y,z,dx,dy,ln,w) in enumerate(((66,70,-55,0.55,0.85,118,32),(98,32,-48,0.92,0.45,138,38),(104,-6,-48,1.0,0.02,118,34),(82,-42,-50,0.8,-0.55,106,30),(40,86,-80,0.22,1.0,96,26))):
            root=np.array((sx*x,y,z),float); d=np.array((sx*dx,dy,-0.45)); d/=np.linalg.norm(d)
            perp=np.array((-sx*dy,dx,0.0));
            items.append((root,d,perp,ln*(1+0.04*math.sin(t*5+k)),w,1500+k*2+(sx+1)//2,False))
    for k,(x,z,ln,w) in enumerate(((-46,126,82,22),(-20,150,120,27),(8,158,142,30),(32,148,104,25),(52,124,72,19))):
        root=jawrot(np.array((x,-46,z),float),hd.th)
        d=np.array((x/90,-1.0,0.02)); d/=np.linalg.norm(d)
        items.append((root,d,np.array((1.0,x/90,0.0)),ln,w,1600+k,True))
    ref=hd.proj([(0,0,-30)])[0,2]
    # each shard is a cluster: two short splinters flanking the long one, every one differently broken
    cluster=[]
    for root,d,perp,ln,w,sd,beard in items:
        rng=random.Random(sd*3+1)
        for side in (-1,1):
            d2=d+perp*side*rng.uniform(0.22,0.42); d2=d2/np.linalg.norm(d2)
            cluster.append((root+perp*w*side*0.7,d2,perp,ln*rng.uniform(0.42,0.68),w*rng.uniform(0.38,0.6),sd*7+side+2,beard))
        cluster.append((root,d,perp,ln,w*0.74,sd,beard))
    for root,d,perp,ln,w,sd,beard in cluster:
        rng=random.Random(sd)
        P3=[root-perp*w, root+d*ln*0.45-perp*w*rng.uniform(0.6,1.05), root+d*ln, root+d*ln*0.55+perp*w*rng.uniform(0.1,0.45), root+d*ln*rng.uniform(0.62,0.82)+perp*w*rng.uniform(0.6,1.05), root+perp*w, root-d*ln*0.12]
        q=hd.proj(np.array(P3))
        if (beard or q[:,2].mean()>ref)!=front: continue
        pts=[(float(a),float(b)) for a,b,_ in q]
        e=jag(pts,rng,0.10,3)
        g=cairo.LinearGradient(*pts[1],*pts[5])
        g.add_color_stop_rgb(0,*mix(PALE,MID,0.25)); g.add_color_stop_rgb(0.5,*MID); g.add_color_stop_rgb(1,*DEEP)
        poly(c,e); c.set_source(g); c.fill()
        c.save(); poly(c,e); c.clip()
        def at(u,v): return tuple(map(float,hd.proj(np.array([root+d*ln*u+perp*w*v]))[0,:2]))
        ridge=[at(u/5,rng.uniform(-0.25,0.3)*(1-u/6)) for u in range(5)]+[pts[2]]
        fill(c,jag(ridge+[pts[3],pts[4],pts[5],pts[6]],rng,0.07,2),mix(DEEP,INK,0.25),0.72)
        brush(c,ridge,max(1.5,4.0*hd.sc),INK,0.95,(0.1,0.3),sd,0.85)
        brush(c,[(p[0]-3,p[1]-1) for p in ridge],max(1.2,3.0*hd.sc),WHITE,0.65,(0.2,0.3),sd+1,0.85)
        for k in range(9):                      # strata and breaks
            u=rng.uniform(0.05,0.8); v=rng.uniform(-0.8,0.5)
            brush(c,[at(u,v),at(u+rng.uniform(-0.05,0.08),v+rng.uniform(0.15,0.35)),at(u+rng.uniform(0.02,0.16),v+rng.uniform(0.3,0.75))],max(1.2,rng.uniform(1.5,4.5)*hd.sc),INK,0.8,(0.1,0.6),sd*5+k,0.8)
        for k in range(8):
            u=rng.uniform(0.0,0.65); v=rng.uniform(-0.8,0.8)
            bristle(c,bez(at(u,v),at(u+0.1,v*0.9),at(u+0.2,v*0.8),at(u+0.34,v*0.55),9),w*0.45*hd.sc,INK if k%3 else PALE,0.7,sd+k,8,0.2,0.6,0.0)
        for k in range(30):
            a_=at(rng.uniform(0,0.85),rng.uniform(-0.8,0.8))
            c.set_source_rgba(*(INK if k%3 else WHITE),0.55); c.arc(a_[0],a_[1],rng.uniform(0.7,2.2),0,TAU); c.fill()
        c.restore()
        brush(c,e+[e[0],e[1]],max(2.0,6.0*hd.sc),INK,1,(0.02,0.02),sd,0.8)

# ===================== endings =====================
class Ending:
    """the dragon breaks up into its own element, tail first"""
    def __init__(s,B,T0,SPREAD,um):
        s.T0=T0; s.B=B; s.seeds=[]; rng=random.Random(17)
        n=B.n-1
        for j in range(64):                       # along the visible body
            u=um*j/63; i=int(u*n)
            x,y=B.at(i,rng.uniform(-0.8,0.8))
            tm=T0+(1-u/um)*SPREAD
            s.seeds.append((float(x),float(y),float(B.R[i]),tm+rng.uniform(-0.03,0.1),j+rng.randrange(1000)*100,(float(B.T[i][0]),float(B.T[i][1]))))
        hx,hy=B.P[0]
        for j in range(30):                       # and the head
            x=hx+rng.gauss(0,62); y=hy+rng.gauss(0,66)
            tm_=T0+(SPREAD*0.45+rng.uniform(-0.05,0.22) if ELEM=='earth' else SPREAD+rng.uniform(-0.04,0.14))
            s.seeds.append((x,y,rng.uniform(34,62),tm_,7000+j,(0.0,1.0)))

    def draw(s,t):
        surf_,c=surf()
        allfade=1-ss(DUR-0.24,DUR-0.05,t)
        getattr(s,ELEM)(c,t,allfade)
        if ELEM!='earth': return arr(surf_)
        low=arr(surf_).astype(np.float32)
        top,tc=surf()
        s.rubble.draw(t,low,allfade,lambda x,y,r,al,sd:grain(tc,x,y,r,al,sd),
                      lambda x,y,r,al,sd:dust_puff(tc,x,y,r,al,sd,t))
        up=arr(top).astype(np.float32)
        return np.clip(up+low*(1-up[...,3:4]/255),0,255).astype(np.uint8)

    def fire(s,c,t,allfade):
        import silk
        if not hasattr(s,'silk'): s.silk=silk.SilkEnding(s.B,s.T0)
        s.silk.draw(t,c,allfade)
        for x,y,R,tm,sd,tan in s.seeds:            # fine embers left drifting where the dragon was
            age=t-tm
            if age<0: continue
            rng=random.Random(sd)
            for m in range(4):
                vx=rng.uniform(-90,90); vy=rng.uniform(-270,-30); life=rng.uniform(0.4,1.1); r=0.8+2.6*rng.random()**2.8; ph=rng.uniform(0,9)
                a=age-rng.uniform(0,0.3)
                if a<0 or a>life: continue
                k=a/life
                px=x+rng.uniform(-R,R)+vx*a+26*math.sin(a*6+ph); py=y+rng.uniform(-R,R)+vy*a+50*a*a
                ember(c,px,py,r*(1-0.45*k),1.0-k*1.05,ss(0,0.1,k)*(1-ss(0.62,1,k))*allfade,vx+156*math.cos(a*6+ph),vy+100*a)

    def wind(s,c,t,allfade):
        for x,y,R,tm,sd,tan in s.seeds:
            age=t-tm
            if age<0: continue
            rng=random.Random(sd)
            if age<0.6 and rng.random()<0.3:
                k=age/0.6; ln=rng.uniform(120,330); amp=rng.uniform(10,46)*rng.choice((-1,1))
                head=x+90*k+380*k*k; yy=y-110*k
                pts=flow(yy,amp,rng.uniform(0,6)+age*6,head-ln,head,rng.uniform(20,130))
                stream(c,pts,rng.uniform(2.5,8),(1-ss(0.3,0.6,age))*ss(0,0.08,age)*allfade,sd%997,rng.choice((MID,PALE,PALE)))
            for m in range(2):
                life=rng.uniform(0.6,1.2); a=age-rng.uniform(0,0.12)
                ph=rng.uniform(0,TAU); ln=12+38*rng.random()**1.7; spin=rng.uniform(-10,10); vx=rng.uniform(60,380); vy=rng.uniform(-300,20); fl=rng.uniform(6,12)
                if a<0 or a>life or rng.random()<0.45: continue
                k=a/life
                px=x+vx*a+20*math.sin(ph+a*7); py=y+vy*a+24*math.cos(ph+a*5)
                leaf(c,px,py,ln,ph+a*spin,sd*3+m,(1-ss(0.6,1,k))*ss(0,0.12,k)*allfade,math.sin(a*fl+ph))

    def earth(s,c,t,allfade):
        import rocks
        if not hasattr(s,'rubble'): s.rubble=rocks.Rubble(s.seeds,s.T0)
        G=3000.0
        late=1-ss(DUR-0.2,DUR-0.05,t)
        for x,y,R,tm,sd,tan in s.seeds:               # fine gravel and sand, all falling and gone at the bottom
            age=t-tm
            if age<0: continue
            rng=random.Random(sd)
            for m in range(9):
                vx=rng.uniform(-110,110); vy=rng.uniform(-170,90); r=0.8+3.4*rng.random()**3; floor=rng.uniform(1110,1165)
                a=max(0,age-rng.uniform(0,0.15))
                px=x+rng.uniform(-R,R)+vx*a; py=y+rng.uniform(-R,R)+vy*a+0.5*G*a*a
                if py>floor: continue
                grain(c,px,py,r,late*ss(0,0.05,a),sd*13+m)

# ===================== dispatch =====================
def base(front,t,grow): return dict(fire=fire_base,wind=wind_base,earth=earth_base)[ELEM](front,t,grow)
def air(c,B,t,front,grow): dict(fire=fire_air,wind=wind_air,earth=earth_air)[ELEM](c,B,t,front,grow)
def particles(c,B,t,grow): dict(fire=fire_particles,wind=wind_particles,earth=earth_particles)[ELEM](c,B,t,grow)
def fin(c,B,i,z,fog): dict(fire=fire_fin,wind=wind_fin,earth=earth_fin)[ELEM](c,B,i,z,fog)
