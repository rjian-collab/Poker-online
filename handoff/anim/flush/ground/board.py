from PIL import Image, ImageSequence, ImageDraw, ImageFont, ImageFilter
import glob
names=[('黑桃・櫻花','黑桃_櫻花'),('紅心・牡丹','紅心_牡丹'),('方塊・繡球','方塊_繡球'),('梅花・梅','梅花_梅')]
rows=[('貼地起鏡',15),('跟拍往上',30),('繞花綻放',54),('叫牌',79),('收回牌桌',88),('落定',-1)]
W,H,L,T=360,640,100,52
f=ImageFont.truetype(glob.glob('/usr/share/fonts/**/NotoSerifCJK*Bold*',recursive=True)[0],22)
s=Image.new('RGB',(L+W*4+8*3+10,T+len(rows)*(H+10)),(22,22,24)); d=ImageDraw.Draw(s)
for c,(lab,n) in enumerate(names):
    x=L+c*(W+8); d.text((x+W/2,26),lab,font=f,fill='white',anchor='mm')
    fr=[i.convert('RGB') for i in ImageSequence.Iterator(Image.open(f'/home/claude/out/同花順_動漫_{n}.gif'))]
    for r,(_,i) in enumerate(rows): s.paste(fr[i],(x,T+r*(H+10)))
for r,(lab,_) in enumerate(rows): d.text((L/2,T+r*(H+10)+H/2),lab,font=f,fill='white',anchor='mm')
s.save('/home/claude/out/同花順_動漫.png')
