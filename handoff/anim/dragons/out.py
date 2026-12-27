# ELEM -> GIF + keyframe png in /home/claude/out
import sys,subprocess,cv2,numpy as np
e=sys.argv[1]; name=dict(fire='火龍',wind='風龍',earth='土龍')[e]
d=f'/home/claude/anim-elements/{e}'; out=f'/home/claude/out/一條龍_水墨{name}'
def ff(*a): subprocess.run(['ffmpeg','-y','-loglevel','error','-framerate','20','-i',f'{d}/frames/f%03d.png',*a],check=True)
ff('-vf','scale=390:844:flags=lanczos,palettegen=max_colors=192:stats_mode=full',f'{d}/pal.png')
ff('-i',f'{d}/pal.png','-lavfi','scale=390:844:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle','-loop','0',out+'.gif')
ims=[]
for i in (31,49,72,86,91):
    ims+=[cv2.resize(cv2.imread(f'{d}/frames/f{i:03d}.png'),(390,844),interpolation=cv2.INTER_AREA),np.full((844,8,3),20,np.uint8)]
cv2.imwrite(out+'.png',np.hstack(ims[:-1]))
