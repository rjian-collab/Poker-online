import sys,cv2,numpy as np
e=sys.argv[1]; ts=sys.argv[2:]
ims=[cv2.resize(cv2.imread(f'/home/claude/anim-elements/{e}/test/t{t}.png'),(390,844),interpolation=cv2.INTER_AREA) for t in ts]
g=np.full((844,8,3),20,np.uint8)
cv2.imwrite(f'/home/claude/anim-elements/{e}/sheet.png',np.hstack(sum([[i,g] for i in ims],[])[:-1]))
