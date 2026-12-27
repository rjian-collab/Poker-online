import cv2,numpy as np,sys,caption
a=caption.render(3.4).astype(np.float32)
bg=np.zeros(a.shape[:2]+(3,),np.float32); bg[:]=(70,85,20)
cv2.imwrite(f'cap_{caption.ELEM}.png',np.clip(a[...,:3]+bg*(1-a[...,3:4]/255),0,255).astype(np.uint8))
