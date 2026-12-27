import math,random,sys,os
import numpy as np, cv2, cairocffi as cairo
from PIL import Image,ImageDraw,ImageFont
from ink import *
from head3d import Head
from brush import bristle,splatter
import dissolve
import elem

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

PADX=80
def shift(a,dx,dy):
    return cv2.warpAffine(a,np.float32([[1,0,dx],[0,1,dy]]),(W,H))

import caption
CAP_Y=735-caption.OY
T_HIT=2.95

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
    elem.T[0]=t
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
    img=over(img,wash(blot,MID,dict(fire=0.14,wind=0.3,earth=0.55)[ELEM]*grow))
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
    img=over(img,elem.base(False,t,grow))
    s,c=surf()
    elem.air(c,B,t,False,ss(0.25,0.8,t))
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
        s2,c=surf(); hd.strokes(c,t,front)
        if ELEM=='earth': elem.rock_mane(c,hd,t,front)
        return arr(s2).copy()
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
    elem.particles(c,B,t,ss(0.3,0.9,t))
    elem.air(c,B,t,True,ss(0.25,0.8,t))
    face_keep=cv2.merge([255-cv2.convertScaleAbs(cv_,alpha=0.88)]*4)     # nothing streaks across the face
    img=over(img,cv2.multiply(arr(s),face_keep,scale=1/255))
    img=over(img,elem.base(True,t,grow))
    return img,B

SPRAY=None
def frame(t):
    global SPRAY
    img,B=compose(t)
    if t>=dissolve.T0:
        if SPRAY is None:
            _,B0=compose(dissolve.T0); SPRAY=elem.Ending(B0,dissolve.T0,dissolve.SPREAD,dissolve.visible_u(B0))
            elem.T[0]=t
        img=dissolve.apply(img,dissolve.timemap(B),t)
        img=over(img,SPRAY.draw(t))
    fade=1-ss(dissolve.T0+0.15,dissolve.T0+0.75,t)
    if ELEM=='fire':
        k=clamp((t-2.65)/0.32)
        ca=min(1,k*2.0)*fade
        if ca>0:                       # bursts in: big, then settles
            sc=1+0.55*(1-k)**3
            M=cv2.getRotationMatrix2D((W/2,caption.LINES[1][2]-30),0,sc); M[1,2]+=CAP_Y
            img=over(img,cv2.warpAffine(caption.render(t),M,(W,H)),ca)
    elif ELEM=='wind':
        k=clamp((t-2.65)/0.34)
        ca=min(1,k*2.4)*fade
        if ca>0:                       # rushes in from the left, leaves to the right
            e=1+2.2*(k-1)**3+1.2*(k-1)**2
            out_=ss(dissolve.T0+0.1,dissolve.T0+0.85,t)
            M=np.float32([[1,0,-(1-e)*W*0.95+out_*out_*260],[0,1,CAP_Y]])
            img=over(img,cv2.warpAffine(caption.render(t,max(1-k,out_)**1.5),M,(W,H)),ca)
    else:
        k=clamp((t-2.65)/(T_HIT-2.65))
        hit=t-T_HIT
        if t>=2.65 and fade>0:         # falls from above, lands hard
            dy=CAP_Y-(1-k*k)*(CAP_Y+caption.HH) + ss(dissolve.T0+0.1,dissolve.T0+0.9,t)**2*240
            img_cap=caption.render(t,hit)
            if 0<=hit<0.35:            # the whole table jolts
                a_=(1-hit/0.35)*11
                img=shift(img,math.sin(hit*90)*a_*0.7,math.cos(hit*71)*a_)
            img=over(img,cv2.warpAffine(img_cap,np.float32([[1,0,0],[0,1,dy]]),(W,H)),fade)
    a=ss(0.0,0.2,t)
    if t>=DUR-0.06: a=0
    if a<1: img=cv2.convertScaleAbs(img,alpha=a)
    return img

TABLE=None
def on_table(img):
    global TABLE
    if TABLE is None:
        TABLE=cv2.cvtColor(cv2.resize(cv2.imread('/home/claude/anim-elements/table.png'),(W,H),interpolation=cv2.INTER_CUBIC),cv2.COLOR_BGR2BGRA)
    return over(TABLE,img)[...,:3]
def straight(img):   # un-premultiply for PNG / video with alpha
    a=img[...,3:4].astype(np.float32)
    rgb=np.clip(img[...,:3].astype(np.float32)*255/np.maximum(a,1),0,255)
    return np.dstack([rgb,a]).astype(np.uint8)

if __name__=="__main__":
    d=f'/home/claude/anim-elements/{ELEM}'
    for q in ('frames','alpha','test'): os.makedirs(f'{d}/{q}',exist_ok=True)
    if len(sys.argv)>1:
        for a in sys.argv[1:]:
            cv2.imwrite(f'{d}/test/t{a}.png',on_table(frame(float(a))))
    else:
        cv2.setNumThreads(1)
        # the ending is seeded from the body at its start, so it is the same for every frame order
        for i in range(N):
            f=frame(i/FPS)
            cv2.imwrite(f'{d}/frames/f{i:03d}.png',on_table(f))
            cv2.imwrite(f'{d}/alpha/f{i:03d}.png',straight(f))
        print('done',N)
