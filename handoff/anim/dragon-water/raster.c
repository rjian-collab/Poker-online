/* tiny z-buffer: vertex = x,y(screen), z(camera, bigger = nearer), normal(3), object coords(3) */
#include <math.h>
void raster(int n,const float*v,const int*id,int W,int H,float*zb,int*ib,float*nb,float*ob){
  for(int t=0;t<n;t++){
    const float*a=v+t*27,*b=a+9,*c=a+18;
    float den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
    if(fabsf(den)<1e-6f) continue;
    int x0=(int)floorf(fminf(a[0],fminf(b[0],c[0]))),x1=(int)ceilf(fmaxf(a[0],fmaxf(b[0],c[0])));
    int y0=(int)floorf(fminf(a[1],fminf(b[1],c[1]))),y1=(int)ceilf(fmaxf(a[1],fmaxf(b[1],c[1])));
    if(x0<0)x0=0; if(y0<0)y0=0; if(x1>W-1)x1=W-1; if(y1>H-1)y1=H-1;
    for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
      float px=x+.5f,py=y+.5f;
      float l0=((b[1]-c[1])*(px-c[0])+(c[0]-b[0])*(py-c[1]))/den;
      float l1=((c[1]-a[1])*(px-c[0])+(a[0]-c[0])*(py-c[1]))/den;
      float l2=1-l0-l1;
      if(l0<-1e-4f||l1<-1e-4f||l2<-1e-4f) continue;
      float z=l0*a[2]+l1*b[2]+l2*c[2]; int k=y*W+x;
      if(z<=zb[k]) continue;
      zb[k]=z; ib[k]=id[t];
      for(int j=0;j<3;j++){nb[3*k+j]=l0*a[3+j]+l1*b[3+j]+l2*c[3+j]; ob[3*k+j]=l0*a[6+j]+l1*b[6+j]+l2*c[6+j];}
    }
  }
}
