import cv2,numpy as np,sys
ids=(80,84,88,92,96,100)
r=[np.hstack([cv2.imread(f'/home/claude/anim-ink/frames/f{i:03d}.png') for i in ids[k:k+3]]) for k in (0,3)]
cv2.imwrite('/home/claude/anim-ink/sheet.png',cv2.resize(np.vstack(r),None,fx=0.8,fy=0.8,interpolation=cv2.INTER_AREA))
