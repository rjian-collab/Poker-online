import math,random,sys
import numpy as np, cv2, cairocffi as cairo
from PIL import Image,ImageDraw,ImageFont
from ink import *
from head3d import Head
from brush import bristle,splatter
import dissolve
import caption

NAME="王小胖"
# layers are premultiplied BGRA uint8 so the result can sit on the real game screen
def surf(w=W,h=H):
    s=cairo.ImageSurface(cairo.FORMAT_ARGB32,w,h); return s,cairo.Context(s)
def arr(s):
    s.flush(); return np.frombuffer(s.get_data(),np.uint8).reshape(s.get_height(),s.get_width(),4)
def over(dst,src,alpha=1.0):
    if alpha<1: src=cv2.convertScaleAbs(src,alpha=alpha)
    inv=cv2.merge([255-src[...,3]]*4)
    return cv2.add(cv2.multiply(dst,inv,scale=1/255),src)
def bgra(col):
    return (col[2]*255,col[1]*255,col[0]*255,255)
def solid(mask,col):
    k=np.empty((H,W,4),np.uint8); k[:]=np.array(bgra(col),np.uint8)
    return cv2.multiply(k,cv2.merge([mask]*4),scale=1/255)

def fnoise(w,h,cell,seed):
    r=np.random.RandomState(seed).rand(h//cell+3,w//cell+3).astype(np.float32)
    return cv2.resize(r,(w+cell*3,h+cell*3),interpolation=cv2.INTER_CUBIC)[:h,:w]
qw,qh=W//4,H//4
gx,gy=np.meshgrid(np.arange(qw,dtype=np.float32),np.arange(qh,dtype=np.float32))
MX=gx+((fnoise(qw,qh,9,11)-0.5)*16+(fnoise(qw,qh,3,12)-0.5)*5).astype(np.float32)
MY=gy+((fnoise(qw,qh,9,13)-0.5)*16+(fnoise(qw,qh,3,14)-0.5)*5).astype(np.float32)
dens=(0.5+1.0*fnoise(qw,qh,14,15)).astype(np.float32)
def wash(drawfn,col,strength):
    s=cairo.ImageSurface(cairo.FORMAT_A8,qw,qh); c=cairo.Context(s); c.scale(0.25,0.25)
    drawfn(c); s.flush()
    m=np.frombuffer(s.get_data(),np.uint8).reshape(qh,s.get_stride())[:,:qw].copy()
    m=cv2.GaussianBlur(cv2.remap(m,MX,MY,cv2.INTER_LINEAR),(0,0),2.2)
    edge=cv2.subtract(m,cv2.GaussianBlur(m,(0,0),3.5))
    m=np.clip((m.astype(np.float32)*dens+edge*1.6)*strength,0,235).astype(np.uint8)
    return solid(cv2.resize(m,(W,H),interpolation=cv2.INTER_LINEAR),col)

# ---- ink wave: a few strong strokes, three foam hooks ----
def curl(c,x,y,sc,dirn,seed,col_body=MID):
    c.save(); c.translate(x,y); c.scale(sc*dirn,sc)
    rng=random.Random(seed)
    top=path([(-170,80),((-110,60),(-84,-40),(-10,-72)),((50,-98),(116,-74),(124,-24))],24)
    under=path([(124,-24),((96,-52),(44,-50),(28,-14)),((14,22),(46,58),(170,78))],24)
    body=top+under[1:]+[(190,260),(-190,260)]
    fill(c,body,WHITE)
    c.save(); poly(c,body); c.clip()
    for cx,cy,rr,col,a in ((-60,70,140,col_body,0.95),(40,70,110,DEEP,0.95),(-10,-40,66,col_body,0.6),(130,150,140,DEEP,0.85),(-120,170,130,DEEP,0.8)):
        g=cairo.RadialGradient(cx,cy,0,cx,cy,rr); g.add_color_stop_rgba(0,*col,a); g.add_color_stop_rgba(0.55,*col,a*0.75); g.add_color_stop_rgba(1,*col,0)
        c.set_source(g); c.paint()
    for k,(o,col,w) in enumerate(((10,INK,9),(40,WHITE,16),(68,INK,7))):
        ln=path([(-168+o*1.7,100),((-100+o,62),(-80+o,-30+o*0.6),(-6,-62+o)),((46,-84+o),(100-o*0.6,-66+o),(108-o,-30+o))],20)
        flying_white(c,ln,w*1.6,col,0.95,seed*7+k,3)
    c.restore()
    brush(c,top,13,INK,1,(0.35,0.02),seed); brush(c,under,7,INK,1,(0.02,0.5),seed+1)
    lip=top[24:]; nm=normals(lip)
    for i,l in ((5,26),(12,34),(20,22)):
        p=lip[i]; n=nm[i]; tx,ty=-n[1],n[0]
        a=(p[0]+n[0]*l,p[1]+n[1]*l); tip=(p[0]+n[0]*l*0.4+tx*l*1.2,p[1]+n[1]*l*0.4+ty*l*1.2)
        cu=bez((p[0]-tx*10,p[1]-ty*10),a,(a[0]+tx*l,a[1]+ty*l),tip,14)
        brush(c,cu,17,INK,1,(0.02,0.6),i,0.15); brush(c,cu,10,WHITE,1,(0.02,0.65),i,0.1)
    c.restore()

PADX=80
def layer(fn):
    s,c=surf(W+2*PADX,H); c.translate(PADX,0); fn(c); return arr(s).copy()
back=layer(lambda c:[curl(c,x,y,sc,d,sd) for x,y,sc,d,sd in ((40,1140,0.85,1,3),(350,1155,0.72,1,4),(600,1125,0.9,-1,5))])
front=layer(lambda c:[curl(c,x,y,sc,d,sd) for x,y,sc,d,sd in ((0,1200,1.0,1,7),(280,1235,0.85,1,8),(540,1190,1.15,-1,9))])
def shift(a,dx,dy):
    return cv2.warpAffine(a,np.float32([[1,0,dx-PADX],[0,1,dy]]),(W,H))

# long brush sweeps flung along the twisting body: (start, length, off0, off1, side, width, colour, seed)
AIR_BACK=((15,125,0.8,2.9,1,78,INK,3),(120,140,0.7,2.8,-1,64,DEEP,4),(205,120,0.7,3.0,1,60,INK,6),(70,100,1.3,2.5,-1,34,WHITE,8))
AIR_FRONT=((55,95,1.1,2.2,1,24,WHITE,12),(190,110,0.6,2.3,1,26,PALE,13))
def air(c,B,t,table):
    for i0,ln,o0,o1,side,w,colr,seed in table:
        start=i0+int((t*42+seed*9)%46)-18
        pts=[]
        for k in range(30):
            u=k/29; i=start+ln*u
            off=side*(o0+(o1-o0)*u**1.7+0.3*math.sin(u*5-t*7+seed))
            q=[B.at(i+d,off) for d in (-16,-8,0,8,16)]
            pts.append((sum(p[0] for p in q)/5,sum(p[1] for p in q)/5))
        k=B.R[int(clamp(start+ln*0.3,0,B.n-1))]/40
        bristle(c,pts,w*k,colr,0.93,seed,30,0.12,0.75,0.55)

def droplets(c,B,t,age):
    rng=random.Random(5)
    for k in range(26):
        i=int(rng.random()*(B.n-20))+8; side=rng.choice((-1,1))
        p=B.at(i,side*(rng.uniform(1.6,2.8)+0.3*math.sin(t*4+k))); r=rng.uniform(1.5,4)
        c.arc(p[0],p[1]+((t*26+k*7)%24),r,0,7)
        c.set_source_rgba(*(WHITE if k%2 else PALE),0.9*age); c.fill_preserve(); c.set_source_rgba(*INK,0.8*age); c.set_line_width(1.4); c.stroke()

# ---- caption (see caption.py) ----
CAPTION=caption.Caption(NAME); CAP_Y=700

def head_s(t):
    x=clamp((t-0.25)/2.35)
    e=1-(1-x)**1.8
    return 180+(TOTAL-180)*e + 16*ss(2.55,4.5,t)

def aim_raw(t):
    sh=head_s(t)
    d=spine_at(sh)-spine_at(sh-120)
    T=np.array([d[0],-d[1],d[2]*1.6]); T=T/np.linalg.norm(T)
    f=T*0.95+np.array([0,0,0.42])          # keep a bit of the face toward the viewer
    f=f/np.linalg.norm(f)
    return f, -0.5*T[0]
def aim(t):
    fs=[aim_raw(t+d) for d in (-0.12,-0.06,0,0.06,0.12)]
    f=sum(a for a,_ in fs); f=f/np.linalg.norm(f); roll=sum(b for _,b in fs)/5
    k=ss(2.0,2.7,t)
    end=np.array([0.10,-0.22,1.0]); end/=np.linalg.norm(end)
    f=f*(1-k)+end*k
    return f/np.linalg.norm(f), roll*(1-k)+0.04*math.sin(t*9)*k

def compose(t):
    img=np.zeros((H,W,4),np.uint8)
    sh=head_s(t); B=Body(sh,t)
    grow=ss(0.05,0.6,t)
    roar=ss(2.4,2.7,t)
    def stroke(c,i0,i1,wk,off):
        c.set_line_cap(cairo.LINE_CAP_ROUND); c.set_source_rgba(0,0,0,1)
        for i in range(i0,i1,8):
            a=B.at(i,off); b=B.at(i+8,off)
            c.set_line_width(max(6,B.R[i]*wk*(0.65+0.7*noise(i*0.05)))); c.move_to(*a); c.line_to(*b); c.stroke()
    def blot(c):
        c.set_source_rgba(0,0,0,0.9)
        for x,y,r in ((270,1190,200),(50,1130,120),(500,1110,130)):
            c.arc(x,y+(1-grow)*220,r,0,7); c.fill()
    # thin veil so the dragon separates from the felt
    veil=np.zeros((H,W,4),np.uint8); veil[...,3]=int(62*grow*(1-ss(dissolve.T0-0.1,dissolve.T0+0.3,t)))
    img=over(img,veil)
    img=over(img,wash(lambda c:stroke(c,10,B.n-10,4.0,0.2),PALE,0.34*grow))
    img=over(img,wash(lambda c:stroke(c,30,int(B.n*0.8),2.0,1.2),INK,0.36*grow))
    img=over(img,wash(blot,MID,0.55*grow))
    p=B.P[0]
    # roar: an ink burst that spreads out behind the head
    if roar>0:
        k=ss(2.4,3.0,t)
        def burst(c):
            rng=random.Random(8); c.set_source_rgba(0,0,0,1)
            for j in range(11):
                a=j/11*6.283+rng.uniform(-.2,.2); r0=110+60*k; r1=r0+rng.uniform(50,150)*k
                c.move_to(p[0]+math.cos(a-0.22)*r0,p[1]+math.sin(a-0.22)*r0); c.line_to(p[0]+math.cos(a)*r1,p[1]+math.sin(a)*r1)
                c.line_to(p[0]+math.cos(a+0.22)*r0,p[1]+math.sin(a+0.22)*r0); c.close_path(); c.fill()
            c.arc(p[0],p[1],130+60*k,0,7); c.fill()
        img=over(img,wash(burst,INK,0.36*roar))
        s,c=surf(); rng=random.Random(12)
        for j in range(7):
            a=(j+0.5)/7*6.283+rng.uniform(-.2,.2); r0=95+40*k; r1=r0+rng.uniform(100,170)*k
            pts=bez((p[0]+math.cos(a-0.35)*r0,p[1]+math.sin(a-0.35)*r0),(p[0]+math.cos(a-0.2)*(r0+r1)/2,p[1]+math.sin(a-0.2)*(r0+r1)/2),
                    (p[0]+math.cos(a)*r1*0.9,p[1]+math.sin(a)*r1*0.9),(p[0]+math.cos(a+0.12)*r1,p[1]+math.sin(a+0.12)*r1),20)
            bristle(c,pts,rng.uniform(34,60),INK if j%3 else DEEP,0.92*roar,60+j,26,0.2,0.7,0.5)
            splatter(c,pts[-1][0],pts[-1][1],math.cos(a),math.sin(a),10,INK,0.9*roar,80+j,40,6)
        img=over(img,arr(s))
    img=over(img,shift(back,math.sin(t*1.7)*16,(1-grow)*220+9+math.sin(t*3)*5))
    s,c=surf()
    air(c,B,t,AIR_BACK)
    for k,(i,side) in enumerate(((50,1),(130,-1),(215,1),(300,-1))):
        a_=B.at(i,side*1.5); b_=B.at(i,side*2.5)
        splatter(c,a_[0],a_[1],b_[0]-a_[0],b_[1]-a_[1],18,INK if k%2 else DEEP,0.9*ss(0.3,0.9,t),40+k,70,7)
    img=over(img,arr(s))
    # dragon body, painter's order by depth
    s,c=surf()
    items=[]
    for i0 in range(0,B.n-1,8):
        i1=min(i0+8,B.n-1); z=float(B.Z[i0:i1+1].mean()); items.append((z-0.001*i0,0,(i0,i1,z)))
    for u,side in ((0.25,-1),(0.29,1),(0.60,-1),(0.64,1)):
        i=int(u*(B.n-1)); items.append((float(B.Z[i])+(32 if side>0 else -32),1,(u,side,float(B.Z[i]))))
    for _,kind,a in sorted(items,key=lambda q:q[0]):
        if kind==0: segment(c,B,*a)
        else: leg(c,B,a[0],a[1],t,a[2])
    body=arr(s).copy()
    fwd,roll=aim(t)
    settle=ss(2.0,2.65,t)
    lunge=0.64+0.08*ss(1.8,2.65,t)+0.09*math.sin(clamp((t-2.4)/0.55)*math.pi)
    shake=roar*5*(1-ss(3.0,3.5,t))
    hd=Head(fwd,roll,B.R[0]/44*lunge,(p[0]+math.sin(t*71)*shake,p[1]+math.cos(t*63)*shake),
            0.4+0.72*roar+0.05*math.sin(t*32)*roar)
    def mane(front):
        s2,c=surf(); hd.strokes(c,t,front); return arr(s2).copy()
    back_m=mane(False); face=hd.solid(W,H); front_m=mane(True)
    # clear the body behind the face so the empty paper shows the table, not a tangle
    cv_=cv2.GaussianBlur(hd.cover,(0,0),3)
    keep=cv2.merge([255-cv2.convertScaleAbs(cv_,alpha=0.88)]*4)
    body=cv2.multiply(body,keep,scale=1/255)
    img_keep=cv2.merge([255-cv2.convertScaleAbs(cv_,alpha=0.5)]*4)
    img=cv2.multiply(img,img_keep,scale=1/255)
    dragon=over(over(over(body,back_m),face),front_m)
    a=cv2.resize(dragon[...,3],(qw,qh),interpolation=cv2.INTER_AREA)
    a=cv2.GaussianBlur(cv2.dilate(a,np.ones((3,3),np.uint8)),(0,0),1.3)
    a=cv2.resize(a,(W,H),interpolation=cv2.INTER_LINEAR)
    a=cv2.multiply(a,255-cv_,scale=1/255)           # no white behind the face
    img=over(img,solid(cv2.convertScaleAbs(a,alpha=0.8),WHITE))
    img=over(img,dragon)
    s,c=surf()
    droplets(c,B,t,ss(0.3,0.9,t))
    air(c,B,t,AIR_FRONT)
    img=over(img,arr(s))
    img=over(img,shift(front,-math.sin(t*1.9)*20,(1-grow)*300+9+math.cos(t*3.3)*6))
    return img,B

SPRAY=None
def frame(t):
    global SPRAY
    img,B=compose(t)
    if t>=dissolve.T0:
        if SPRAY is None:
            _,B0=compose(dissolve.T0); SPRAY=dissolve.Waves(B0)
        img=dissolve.apply(img,dissolve.timemap(B),t)
        img=over(img,SPRAY.draw(t))
    # the call-out blooms in the middle and returns to water at the end
    age=t-2.62
    if age>0 and t<dissolve.T0+0.75:
        lay=CAPTION.draw(age,t-(dissolve.T0-0.02),t)
        full=np.zeros((H,W,4),np.uint8)
        y0=CAP_Y-caption.TOP; h=min(caption.HH,H-y0); full[y0:y0+h]=lay[:h]
        img=over(img,full)
    a=ss(0.0,0.2,t)
    if t>=DUR-0.06: a=0
    if a<1: img=cv2.convertScaleAbs(img,alpha=a)
    return img

TABLE=None
def on_table(img):
    global TABLE
    if TABLE is None:
        TABLE=cv2.cvtColor(cv2.resize(cv2.imread('/home/claude/anim-ink/table.png'),(W,H),interpolation=cv2.INTER_CUBIC),cv2.COLOR_BGR2BGRA)
    return over(TABLE,img)[...,:3]
def straight(img):   # un-premultiply for PNG / video with alpha
    a=img[...,3:4].astype(np.float32)
    rgb=np.clip(img[...,:3].astype(np.float32)*255/np.maximum(a,1),0,255)
    return np.dstack([rgb,a]).astype(np.uint8)

if __name__=="__main__":
    if len(sys.argv)>1:
        for a in sys.argv[1:]:
            cv2.imwrite(f'/home/claude/anim-ink/t{a}.png',on_table(frame(float(a))))
    else:
        cv2.setNumThreads(1)
        for i in range(N):
            f=frame(i/FPS)
            cv2.imwrite(f'/home/claude/anim-ink/frames/f{i:03d}.png',on_table(f))
            cv2.imwrite(f'/home/claude/anim-ink/alpha/f{i:03d}.png',straight(f))
        print('done',N)
