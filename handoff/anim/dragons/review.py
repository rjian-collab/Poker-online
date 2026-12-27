import cv2,numpy as np,sys
from PIL import Image
for e,n in (('fire','火龍'),('wind','風龍'),('earth','土龍')):
    im=Image.open(f'/home/claude/out/一條龍_水墨{n}.gif')
    fr=[];d=0;i=0
    try:
        while True:
            im.seek(i); fr.append(np.array(im.convert('RGB'))[...,::-1]); d+=im.info.get('duration',0); i+=1
    except EOFError: pass
    print(e,len(fr),d,im.size)
    ids=[6,16,30,44,56,60,70,79,85,90,95,100]
    ids=[min(k,len(fr)-1) for k in ids]
    rows=[np.hstack([fr[k] for k in ids[r:r+6]]) for r in (0,6)]
    cv2.imwrite(f'{e}/review.png',cv2.resize(np.vstack(rows),None,fx=0.7,fy=0.7,interpolation=cv2.INTER_AREA))
