import sys,cv2,numpy as np
sys.path.insert(0,'/home/claude/anim-ink'); from render import frame,on_table
ims=[cv2.resize(on_table(frame(float(a))),(390,844),interpolation=cv2.INTER_AREA) for a in sys.argv[1:]]
cv2.imwrite('/home/claude/anim-ink/sheet.png',np.hstack(ims))
