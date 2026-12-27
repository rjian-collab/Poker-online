import numpy as np, cv2
from PIL import Image
S='/home/claude/photo3/anime-dl/'
for k in ['peach','peony','hydra','plum']:
    a=cv2.imread(S+k+'.png')
    if k=='peach':
        mask=np.zeros(a.shape[:2],np.uint8); bgd=np.zeros((1,65)); fgd=np.zeros((1,65))
        x0,y0,x1,y1=120,1310,900,1712
        cv2.setRNGSeed(1); cv2.grabCut(a,mask,(x0,y0,x1-x0,y1-y0),bgd,fgd,8,cv2.GC_INIT_WITH_RECT)
        m=((mask==1)|(mask==3)).astype(np.uint8)*255
        hsv=cv2.cvtColor(a,cv2.COLOR_BGR2HSV); grass=((hsv[...,0]>22)&(hsv[...,0]<50)&(hsv[...,1]>80)).astype(np.uint8)*255
        m[grass>0]=0
        m=cv2.morphologyEx(m,cv2.MORPH_OPEN,np.ones((5,5),np.uint8))
        n,lab,st,_=cv2.connectedComponentsWithStats(m); keep=np.zeros_like(m)
        for i in range(1,n):
            if st[i,4]>4000: keep[lab==i]=255
        cnt,_=cv2.findContours(keep,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE); cv2.drawContours(keep,cnt,-1,255,-1)
        O=np.array([138,1339])
        P=lambda pts:(np.array(pts)+O).astype(np.int32)
        cv2.fillPoly(keep,[P([(196,62),(236,60),(242,92),(254,104),(215,112),(182,104),(192,90)])],255)
        cv2.fillPoly(keep,[P([(280,250),(322,250),(332,312),(285,312)])],255)
        cv2.fillPoly(keep,[P([(562,0),(765,0),(765,262),(640,262),(590,135),(560,100)])],0)
        al=cv2.GaussianBlur(cv2.erode(keep,np.ones((3,3),np.uint8)),(3,3),0)
        ys,xs=np.where(al>10); box=(xs.min(),ys.min(),xs.max()+1,ys.max()+1)
        rgba=np.dstack([cv2.cvtColor(a,cv2.COLOR_BGR2RGB),al])
        Image.fromarray(rgba).crop(box).save('figures.png'); print('figures',box)
        hole=cv2.dilate(keep,np.ones((25,25),np.uint8))
        small=cv2.resize(a,(540,960)); h=cv2.resize(hole,(540,960),interpolation=cv2.INTER_NEAREST)
        fill=cv2.resize(cv2.inpaint(small,h,9,cv2.INPAINT_TELEA),(1080,1920))
        a=np.where(hole[...,None]>0,fill,a)
    cv2.imwrite(f'bg_{k}.webp',a,[cv2.IMWRITE_WEBP_QUALITY,90])
