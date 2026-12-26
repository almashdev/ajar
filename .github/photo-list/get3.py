# Second pass: many small previews per kind, to choose from. Waits as long as the site asks.
import json,os,re,html,time,urllib.request,urllib.parse,urllib.error
UA={'User-Agent':'ExamplePhotoFinder/1.0 (generic script)'}; END=time.time()+2*3600; N=30
OK=re.compile(r'^(CC0( 1\.0)?|Public domain|CC BY \d\.\d)$'); hit=0
def get(u):
    global hit
    while time.time()<END:
        try: return urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=60).read()
        except urllib.error.HTTPError as e:
            if e.code not in (429,503): return None
            hit+=1; time.sleep(max(20,int(e.headers.get('retry-after') or 20)))
        except Exception: time.sleep(10)
def find(q):
    t,q=q.split(':',1); a={'format':'json','action':'query','maxlag':5,'prop':'imageinfo','iiprop':'url|size|extmetadata|mime','iiurlwidth':1280,'iiextmetadatafilter':'LicenseShortName|Artist'}
    a|={'generator':'categorymembers','gcmtitle':'Category:'+q,'gcmtype':'file','gcmlimit':150,'gcmsort':'timestamp','gcmdir':'desc'} if t=='c' else {'generator':'search','gsrnamespace':6,'gsrlimit':50,'gsrsearch':f'filetype:bitmap haslicense:unrestricted|attribution filew:>1200 {q}'}
    for _ in range(8):
        j=json.loads(get('https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(a)) or '{}')
        if 'error' not in j: break
        time.sleep(10)
    o=[]
    for p in sorted(j.get('query',{}).get('pages',{}).values(),key=lambda x:x.get('index',0)):
        x=(p.get('imageinfo') or [{}])[0]; m=x.get('extmetadata',{}); L=m.get('LicenseShortName',{}).get('value',''); a=re.sub(r'\s+',' ',html.unescape(re.sub(r'<[^>]+>','',m.get('Artist',{}).get('value','')))).strip()
        if OK.match(L) and a and len(a)<=80 and x['mime']=='image/jpeg' and x['width']>=1200 and x['height']>=675 and .7<x['width']/x['height']<2: o.append({'t':p['title'][5:],'lic':L,'author':a,'thumb':x['thumburl'],'page':x['descriptionurl'],'w':x['width'],'h':x['height']})
    time.sleep(2); return o
os.makedirs('out',exist_ok=True); J=json.load(open('job3.json')); M=dict(J['get'])
for k,qs in J['find'].items():
    L=[find(q) for q in qs]; g=M.setdefault(k,[]); seen={x['page'] for x in g}
    for r in range(50):
        for l in L:
            if r<len(l) and l[r]['page'] not in seen and len(g)<28: seen.add(l[r]['page']); g.append(l[r])
json.dump(M,open('out/meta.json','w'),ensure_ascii=False); n=0
for k,g in M.items():
    for i,x in enumerate(g):
        b=get(x['thumb'])
        if b: open(f'out/{k}~{i}.jpg','wb').write(b); n+=1
        else: print('no file',k,i)
        time.sleep(3)
print('photos',n,'waits',hit)
