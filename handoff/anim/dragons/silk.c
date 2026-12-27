/* wide silk flames: a ribbon is a strip of (left,right) points; each pixel gets (u along, v across, fold)
   and is shaded from a tileable noise that scrolls along u, so it flows continuously. */
#include <math.h>
#include <stdlib.h>
static float sm(float a,float b,float x){float t=(x-a)/(b-a); if(t<0)t=0; if(t>1)t=1; return t*t*(3-2*t);}
static float tex(const float*T,float x,float y){
  float fx=floorf(x),fy=floorf(y); int i=(int)fx&255,j=(int)fy&255,i1=(i+1)&255,j1=(j+1)&255; float a=x-fx,b=y-fy;
  return (T[j*256+i]*(1-a)+T[j*256+i1]*a)*(1-b)+(T[j1*256+i]*(1-a)+T[j1*256+i1]*a)*b;
}
void silk(int n,const float*L,const float*R,const float*U,const float*F,int W,int H,float*out,const float*T,
          float t,float len,float opacity,float burn,float seed){
  float *bu=malloc(sizeof(float)*W*H*3); if(!bu) return;
  float *bv=bu+W*H,*bf=bv+W*H;
  float minx=W,miny=H,maxx=0,maxy=0;
  for(int i=0;i<n;i++){ const float*p[2]={L+2*i,R+2*i}; for(int k=0;k<2;k++){
    if(p[k][0]<minx)minx=p[k][0]; if(p[k][0]>maxx)maxx=p[k][0]; if(p[k][1]<miny)miny=p[k][1]; if(p[k][1]>maxy)maxy=p[k][1]; }}
  int X0=minx<0?0:(int)minx, Y0=miny<0?0:(int)miny, X1=maxx>W-1?W-1:(int)maxx+1, Y1=maxy>H-1?H-1:(int)maxy+1;
  if(X1>W-1)X1=W-1; if(Y1>H-1)Y1=H-1;
  for(int y=Y0;y<=Y1;y++)for(int x=X0;x<=X1;x++) bu[y*W+x]=-1;
  for(int i=0;i<n-1;i++){
    float q[4][5]={{L[2*i],L[2*i+1],U[i],-1,F[i]},{R[2*i],R[2*i+1],U[i],1,F[i]},
                   {L[2*i+2],L[2*i+3],U[i+1],-1,F[i+1]},{R[2*i+2],R[2*i+3],U[i+1],1,F[i+1]}};
    int tr[2][3]={{0,1,2},{1,3,2}};
    for(int k=0;k<2;k++){
      float*a=q[tr[k][0]],*b=q[tr[k][1]],*c=q[tr[k][2]];
      float den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]); if(fabsf(den)<1e-5f) continue;
      int x0=(int)floorf(fminf(a[0],fminf(b[0],c[0]))),x1=(int)ceilf(fmaxf(a[0],fmaxf(b[0],c[0])));
      int y0=(int)floorf(fminf(a[1],fminf(b[1],c[1]))),y1=(int)ceilf(fmaxf(a[1],fmaxf(b[1],c[1])));
      if(x0<X0)x0=X0; if(y0<Y0)y0=Y0; if(x1>X1)x1=X1; if(y1>Y1)y1=Y1;
      for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
        float px=x+.5f,py=y+.5f;
        float l0=((b[1]-c[1])*(px-c[0])+(c[0]-b[0])*(py-c[1]))/den;
        float l1=((c[1]-a[1])*(px-c[0])+(a[0]-c[0])*(py-c[1]))/den;
        float l2=1-l0-l1; if(l0<-1e-3f||l1<-1e-3f||l2<-1e-3f) continue;
        int m=y*W+x; bu[m]=l0*a[2]+l1*b[2]+l2*c[2]; bv[m]=l0*a[3]+l1*b[3]+l2*c[3]; bf[m]=l0*a[4]+l1*b[4]+l2*c[4];
      }
    }
  }
  static const float st[7]={0,.2f,.4f,.58f,.74f,.88f,1.f};
  static const float col[7][3]={{150,0,12},{222,16,10},{252,46,6},{255,96,6},{255,156,18},{255,216,64},{255,248,190}};
  for(int y=Y0;y<=Y1;y++)for(int x=X0;x<=X1;x++){
    int m=y*W+x; float u=bu[m]; if(u<0) continue; float v=bv[m],f=bf[m];
    float a=u*len/260.f, fl=a-t*0.75f+seed*3.1f;
    float warp=(tex(T,fl*30,v*7+seed*11)-.5f);
    float s1=tex(T,fl*26+warp*10,(v+warp*0.55f)*19+seed*17);
    float s2=tex(T,fl*40+warp*14+80,(v+warp*0.4f)*52+seed*5);
    float streak=.62f*s1+.38f*s2;
    float e=fabsf(v)+(tex(T,fl*66,v*3+seed*37)-.5f)*(.20f+.62f*u*u)+(s2-.5f)*.05f;
    float al=sm(1.0f,.80f,e);
    float k=(u-.50f)/.50f; if(k>0) al*=sm(k*.86f-.22f,k*.86f-.02f,(streak-.5f)*1.7f+.5f-.04f);
    al*=fminf(1.f,u/.07f)*(1-u*u*u*u);
    float mid=.42f*sinf(fl*2.6f+seed*2.f);
    float heat=.90f-fabsf(v-mid)*.70f-.40f*u+(streak-.5f)*.75f;
    float sheen=sm(.62f,.80f,s1)*(1-sm(.80f,.97f,s1)); heat+=sheen*.30f;
    float rim=sm(.52f,.76f,e); heat-=rim*.26f;
    if(f<0) heat-=.22f;
    float crease=1-sm(.04f,.34f,fabsf(f)); heat+=crease*.14f;
    float body=al*(.80f+.16f*sm(.2f,.8f,heat));
    float ink=sm(.60f,.72f,e)*(1-sm(.80f,.94f,e))*sm(.42f,.62f,tex(T,fl*55,v*3+seed*71))*(v*(seed>0?1:-1)>0?1.f:.25f);
    if(burn>0){
      float d=tex(T,a*38+seed*9+warp*9,(v+warp*.5f)*24+seed*23)*.82f+s1*.18f + (.5f-u)*.30f - burn*1.2f+.18f;
      body*=sm(-.04f,.05f,d); ink*=sm(0.f,.08f,d); if(d<.075f) heat+=.45f*(1-d/.075f);
    }
    if(heat<0)heat=0; if(heat>1)heat=1;
    int i=0; while(i<5&&heat>st[i+1]) i++; float w=(heat-st[i])/(st[i+1]-st[i]);
    float rgb[3]; for(int j=0;j<3;j++) rgb[j]=col[i][j]*(1-w)+col[i+1][j]*w;
    if(ink>0.01f){ for(int j=0;j<3;j++) rgb[j]=rgb[j]*(1-ink*.85f)+(j==0?110:j==1?2:6)*ink*.85f; body=body+(1-body)*ink*.4f*al; }
    body*=opacity; if(body<=0.003f) continue;
    float*o=out+4*m; float inv=1-body;
    o[0]=rgb[2]*body+o[0]*inv; o[1]=rgb[1]*body+o[1]*inv; o[2]=rgb[0]*body+o[2]*inv; o[3]=255*body+o[3]*inv;
  }
  free(bu);
}
