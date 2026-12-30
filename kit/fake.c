/* fake.c: the stand-in for Apple's upload tool. It reads what to do from the file named in FAKE_OPS, one order a line:
   o/e <hex>   write to stdout/stderr at once        p <hex>  printf to stdout, kept in the program's own buffer
   O/E <file> <times>  write a file to stdout/stderr that many times
   s <ms>  wait        c <ms>  leave a child behind that keeps the output open that long, silent
   k <signal>  die of a signal      x <code>  exit (buffers are written out)     It opens no network. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <signal.h>
static size_t unhex(const char *h, char *b){size_t n=0;unsigned v;while(sscanf(h,"%2x",&v)==1){b[n++]=(char)v;h+=2;}return n;}
static void put(int fd,const char*b,size_t n){while(n){ssize_t w=write(fd,b,n);if(w<=0)exit(97);b+=w;n-=w;}}
int main(int c,char**v){
  FILE*a=fopen(getenv("FAKE_ARGS"),"w");for(int i=1;i<c;i++)fprintf(a,"%s\n",v[i]);fclose(a);
  FILE*f=fopen(getenv("FAKE_OPS"),"r");static char l[1<<20],b[1<<20];
  while(fgets(l,sizeof l,f)){size_t n;l[strcspn(l,"\n")]=0;char*r=l+2;
    switch(l[0]){
    case 'o':n=unhex(r,b);put(1,b,n);break; case 'e':n=unhex(r,b);put(2,b,n);break;
    case 'p':n=unhex(r,b);fwrite(b,1,n,stdout);break;
    case 'O':case 'E':{char p[1024];int t=1;sscanf(r,"%1023s %d",p,&t);while(t--){FILE*g=fopen(p,"r");while((n=fread(b,1,sizeof b,g))>0)put(l[0]=='O'?1:2,b,n);fclose(g);}break;}
    case 's':usleep(1000*atoi(r));break;
    case 'c':if(!fork()){usleep(1000*atoi(r));_exit(0);}break;
    case 'k':signal(atoi(r),SIG_DFL);kill(getpid(),atoi(r));sleep(5);break;
    case 'x':exit(atoi(r));}}
  return 0;}
