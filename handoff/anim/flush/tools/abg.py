# 動漫底圖處理一次：裁成 470x800、極輕柔化、稍降飽和、叫牌字位置略壓暗
from PIL import Image, ImageFilter, ImageEnhance, ImageDraw
W,H=470,800
for k,(sat,br,blur) in dict(peach=(.92,.98,.5),peony=(.95,.93,.6),hydra=(.90,.95,.6),plum=(.95,1.02,.5)).items():
    im=Image.open(f'/home/claude/photo3/anime-dl/{k}.png').convert('RGB')
    cw=int(im.height*W/H); x=(im.width-cw)//2
    im=im.crop((x,0,x+cw,im.height)) if cw<=im.width else im.crop((0,0,im.width,int(im.width*H/W)))
    im=im.resize((W,H),Image.LANCZOS).filter(ImageFilter.GaussianBlur(blur))
    im=ImageEnhance.Brightness(ImageEnhance.Color(im).enhance(sat)).enhance(br)
    v=Image.new('L',(W,H),0); ImageDraw.Draw(v).ellipse((40,390,W-40,540),fill=110); v=v.filter(ImageFilter.GaussianBlur(50))
    im=Image.composite(ImageEnhance.Brightness(im).enhance(.72),im,v)
    im.save(f'/home/claude/photo3/anime/bg_{k}.webp',quality=86,method=6)
