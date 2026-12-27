import sys,glob
from PIL import Image
k=sys.argv[1]; fs=sorted(glob.glob(f'frames/{k}-test/*.png'))
n=len(fs); c=min(4,n); r=(n+c-1)//c
s=Image.new('RGB',(450*c,800*r))
for i,f in enumerate(fs): s.paste(Image.open(f).convert('RGB').resize((450,800),Image.LANCZOS),((i%c)*450,(i//c)*800))
s.save(f'/tmp/fx/{k}.png')
