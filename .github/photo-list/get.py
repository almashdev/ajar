# One slow pass over Wikimedia Commons: six freely licensed candidates per kind. Waits as long as the site asks.
import json,os,re,html,time,urllib.request,urllib.parse,urllib.error
UA={'User-Agent':'ExamplePhotoFinder/1.0 (generic script)'}; END=time.time()+5*3600; N=6
OK=re.compile(r'^(CC0( 1\.0)?|Public domain|CC BY \d\.\d)$'); hit=0
def get(u):
    global hit
    while time.time()<END:
        try: return urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=60).read()
        except urllib.error.HTTPError as e:
            if e.code not in (429,503): return None
            hit+=1; time.sleep(max(20,int(e.headers.get('retry-after') or 20)))
        except Exception: time.sleep(10)
def cat(c):
    u='https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode({'format':'json','action':'query','maxlag':5,'generator':'categorymembers','gcmtitle':'Category:'+c,'gcmtype':'file','gcmlimit':100,'gcmsort':'timestamp','gcmdir':'desc','prop':'imageinfo','iiprop':'url|size|extmetadata|mime','iiurlwidth':1280,'iiextmetadatafilter':'LicenseShortName|Artist'})
    for _ in range(8):
        j=json.loads(get(u) or '{}')
        if 'error' not in j: break
        time.sleep(10)
    o=[]
    for p in j.get('query',{}).get('pages',{}).values():
        x=(p.get('imageinfo') or [{}])[0]; m=x.get('extmetadata',{}); L=m.get('LicenseShortName',{}).get('value',''); a=re.sub(r'\s+',' ',html.unescape(re.sub(r'<[^>]+>','',m.get('Artist',{}).get('value','')))).strip()
        if OK.match(L) and a and len(a)<=80 and x['mime']=='image/jpeg' and x['width']>=1200 and x['height']>=675 and .7<x['width']/x['height']<2: o.append({'t':p['title'][5:],'lic':L,'author':a,'thumb':x['thumburl'],'page':x['descriptionurl'],'w':x['width'],'h':x['height']})
    time.sleep(2); return o
J=json.load(open('job.json')); os.makedirs('out',exist_ok=True); M={}
for k,v in J.items():
    M[k]=list(v['first'])
    L=[]
    for c in v['cats']:
        if len(M[k])+sum(map(len,L))>=20: break
        L.append(cat(c))
    for r in range(20):
        for l in L:
            if r<len(l) and all(l[r]['page']!=g['page'] for g in M[k]): M[k].append(l[r])
    M[k]=M[k][:N]
json.dump(M,open('out/meta.json','w'),ensure_ascii=False); n=0
print('listed',sum(map(len,M.values())),'waits',hit,flush=True)
for i in range(N):
    for k,g in M.items():
        if i<len(g):
            b=get(g[i]['thumb'])
            if b: open(f'out/{k}~{i}.jpg','wb').write(b); n+=1
            time.sleep(3)
    print('round',i,'photos',n,'waits',hit,time.strftime('%H:%M'),flush=True)
