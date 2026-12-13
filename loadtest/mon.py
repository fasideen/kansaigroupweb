import time,sys,subprocess
def snap():
    d={}
    for l in open('/proc/stat'):
        if l.startswith('cpu') and l[3].isdigit():
            p=l.split(); v=list(map(int,p[1:])); d[p[0]]=(sum(v), v[3]+v[4])
    return d
out=open(sys.argv[1],'w'); out.write('t,db_cpu_pct,gen_cpu_pct\n'); a=snap(); s=time.time()
while True:
    time.sleep(5); b=snap()
    u=lambda c:100*(1-(b[c][1]-a[c][1])/max(1,(b[c][0]-a[c][0])))
    out.write(f"{int(time.time()-s)},{(u('cpu0')+u('cpu1'))/2:.0f},{(u('cpu2')+u('cpu3'))/2:.0f}\n"); out.flush(); a=b
