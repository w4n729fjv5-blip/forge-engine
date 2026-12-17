"""Build Forge's little-endian runtime assets from the Wayfarers Blender exports.
Run python tools/pack_actors.py /path/to/directory/with/GLBs and Compatibility/.
Requires Python 3.10+, numpy, scipy and Pillow. No build step in the editor.
"""
import gzip, io, sys
from PIL import Image
from scipy.spatial import cKDTree
import json,struct,numpy as np
from pathlib import Path
def unpack(path):
    blob=path.read_bytes()
    magic,version,size,N,kind=struct.unpack('<5I',blob[:20])
    assert magic==0x46546c67 and version==2 and size==len(blob) and kind==0x4e4f534a
    g=json.loads(blob[20:20+N])
    buf=memoryview(blob)[28+N:]
    def raw(d,dtype,count):
        v=g['bufferViews'][d['bufferView']];start=d.get('byteOffset',0)
        assert start+count*np.dtype(dtype).itemsize<=v['byteLength']
        return np.frombuffer(buf,dtype,count,start+v.get('byteOffset',0))
    def array(i):
        a=g['accessors'][i];t={5126:'f',5123:'H',5121:'B',5125:'I'}[a['componentType']]
        n=a['count'];b={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
        val=raw(a,t,n*b).reshape(n,b) if 'bufferView'in a else np.zeros((n,b))
        if 'sparse' in a:
            d=a['sparse']; m=d['count']
            indices=raw(d['indices'],{5121:'B',5123:'H',5125:'I'}[d['indices']['componentType']],m)
            assert np.all(np.diff(indices.astype('i'))>0) and max(indices)<n
            val=val.copy()
            val[indices]=raw(d['values'],t,m*b).reshape(m,b)
        assert np.isfinite(val).all()
        return val
    return g,[array(i)for i in range(len(g['accessors']))]

DEST = Path(__file__).resolve().parent.parent / 'assets/actors'
MATERIAL = ['skin','cloth','leather','wool','hair','steel','gold','eye','sole','ivory']
COLORS = ['skin','hair','iris','tunic','scarf','leather','armor']

def pack(name, meta, arrays):
    buf = bytearray()
    meta['format'] = 1
    meta['arrays'] = {}
    for key, a in arrays.items():
        a = np.ascontiguousarray(a, dtype=a.dtype.newbyteorder('<'))
        meta['arrays'][key] = [a.dtype.str[1:], len(buf), a.size]
        buf.extend(a.tobytes())
        buf.extend(bytes(-len(buf)%4))
    h = json.dumps(meta, separators=(',',':')).encode()
    h += b' ' * (-len(h)%4)
    data = gzip.compress(struct.pack('<I',len(h))+h+buf, compresslevel=9, mtime=0)
    (DEST/(name+'.bin')).write_bytes(data)
    print(name, len(data), 'bytes')

def skeleton(g,A,meta,data):
    skin = g['skins'][0]
    joints, nodes = skin['joints'], g['nodes']
    parents = {c:i for i,j in enumerate(joints) for c in nodes[j].get('children',[])}
    meta['parents'] = [parents.get(j,-1) for j in joints]
    meta['joints'] = [nodes[j]['name'] for j in joints]
    assert len(joints)==54 and meta['joints'][0]=='Hips'
    assert all(0<=p<i for i,p in enumerate(meta['parents']) if i)
    data['bind'] = A[skin['inverseBindMatrices']].astype('f4')
    data['offsets'] = np.array([nodes[j].get('translation',[0]*3) for j in joints],'f4')
    meta['frames'] = {}
    for clip in g['animations']:
        label = clip['name']
        n = max(len(A[s['input']]) for s in clip['samplers'])
        meta['frames'][label]=n-1
        q = np.tile([nodes[j].get('rotation',[0,0,0,1]) for j in joints],(n,1,1))
        for channel in clip['channels']:
            s=clip['samplers'][channel['sampler']]
            t=channel['target']
            path,node=t['path'],t['node']
            time=A[s['input']].ravel()
            v=A[s['output']].reshape(len(time),-1)
            assert np.allclose(time,np.linspace(0,(n-1)/30,len(v)),atol=.0001)
            if len(v)!=n:
                assert np.allclose(v[0],v[-1],atol=1e-5)
                v=np.tile(v[0],(n,1))
            if path=='weights':
                data[label+'Face']=np.rint(v.clip(0,1)*255).astype('u1')
            elif path=='rotation':
                q[:,joints.index(node)]=v
            elif path=='translation' and node==joints[0]:
                data[label+'Root']=v.astype('f4')
            elif path=='translation':
                assert np.allclose(v,data['offsets'][joints.index(node)],atol=.00001)
            elif path=='scale':
                assert np.allclose(v,1,atol=1e-5)
        data[label+'Q']=np.rint(q*32767).astype('i2')

def pigment(name, mesh, color):
    r,g,b = color[:,:3].T
    mask=np.zeros(len(r),'u1')
    def tint(key,test=True):
        mask[test]=COLORS.index(key)+1
    if name in ['skin','hair']: tint(name)
    if name=='wool': tint('scarf', ~((r>.62)&(g>.36)))
    if name=='steel': tint('armor')
    if name=='leather': tint('leather', ~((r>.55)&(g>.38)))
    if name=='cloth': tint('tunic',(b>r*1.32)&(g>r*1.18))
    if name=='eye' and mesh=='Portrait':
        v = color[:,:3].max(axis=1)
        tint('iris',(v<.72)&(v>.015))
    return mask

def group_face(out):
    # Keep the only dynamic position block contiguous on both levels. Preserve
    # triangle order, winding and each vertex's alignment with all 14 targets.
    moving=np.zeros(len(out['pos']),bool)
    for j in range(14):
        moving[out['ids'+str(j)]]=True
    order=np.argsort(~moving,kind='stable')
    remap=np.empty(len(order),dtype='u2')
    remap[order]=np.arange(len(order))
    for key in ('pos','norm','joints','weights','uv','color'):
        if key in out: out[key]=out[key][order]
    out['index']=remap[out['index']]
    for j in range(14):
        key='ids'+str(j)
        out[key]=remap[out[key]]
    return out

def geometry(g,A,high,reference=None):
    out={k:[] for k in ('pos','norm','joints','weights','index')}
    uv, colors, probes, targets = [], [], {}, [[] for i in range(14)]
    count=0
    for m in g['meshes']:
        for p in m['primitives']:
            d=p['attributes']
            pos=A[d['POSITION']]
            out['pos'].append(pos)
            out['norm'].append(A[d['NORMAL']])
            out['joints'].append(A[d['JOINTS_0']])
            out['weights'].append(A[d['WEIGHTS_0']])
            out['index'].append(A[p['indices']].astype('i4')+count)
            if high:
                uv.append(A[d['TEXCOORD_0']])
                c=A[d['COLOR_0']]
                name=g['materials'][p['material']]['name']
                mask=pigment(name,m['name'],c)
                info=MATERIAL.index(name)*8+mask
                colors.append(np.column_stack((np.rint(c[:,:3].clip(0,1)**(1/2.2)*255),info)).astype('u1'))
                for i in np.unique(mask):
                    if not i: continue
                    key=COLORS[i-1]
                    best=(np.where(mask==i,c[:,:3].min(axis=1),-1)).argmax()
                    if key not in probes or min(probes[key][2])>max(c[best,:3]):
                        probes[key]=[d['COLOR_0'],int(best),c[best,:3].tolist()]
                for j,t in enumerate(p.get('targets',[])):
                    delta=A[t['POSITION']]
                    ids=np.flatnonzero(np.any(abs(delta)>.000005,axis=1))
                    if len(ids): targets[j].append((ids+count,delta[ids]))
            count+=len(pos)
    out={k:np.concatenate(v) for k,v in out.items()}
    assert count<65536 and out['index'].max()<count and out['joints'].max()<54
    if high:
        uv=np.concatenate(uv)
        assert np.abs(uv).max()<32
        out['uv']=np.rint(uv*1024).astype('i2')
        out['color']=np.concatenate(colors)
        for i,rows in enumerate(targets):
            ids,deltas=map(np.concatenate,zip(*rows))
            out['ids'+str(i)]=ids.astype('u2')
            out['delta'+str(i)]=np.rint(deltas*100000).astype('i2')
    else:
        # Keep the reduced mesh's skinning and sample pigment from the full mesh.
        nearest=cKDTree(reference['pos']/10000).query(out['pos'])[1]
        out['color']=reference['color'][nearest]
        for i in range(14):
            dense=np.zeros((len(reference['pos']),3),'i2')
            dense[reference['ids'+str(i)]]=reference['delta'+str(i)]
            values=dense[nearest]
            ids=np.flatnonzero(np.any(values!=0,axis=1))
            out['ids'+str(i)]=ids.astype('u2')
            out['delta'+str(i)]=values[ids]
    out['pos']=np.rint(out['pos']*10000).astype('i2')
    out['norm']=np.rint(out['norm']*127).astype('i1')
    out['weights']=np.rint(out['weights']*255).astype('u1')
    out['joints']=out['joints'].astype('u1')
    out['index']=out['index'].astype('u2')
    print(count,'vertices',out['index'].size//3,'triangles')
    return out,probes

def maps(path,g):
    b=path.read_bytes()
    start=28+struct.unpack_from('<I',b,12)[0]
    pixels={}
    for im in g['images']:
        v=g['bufferViews'][im['bufferView']]
        i=start+v.get('byteOffset',0)
        image=Image.open(io.BytesIO(b[i:i+v['byteLength']])).convert('RGB').resize((128,128), Image.Resampling.LANCZOS)
        pixels[im['name']]=np.asarray(image)[:,:,:2]
    pack('detail',{},dict(maps=np.stack([pixels[k] for k in MATERIAL[:5]])))

def build(root,name):
    path=root/(name+'.glb')
    g,A=unpack(path)
    small,B=unpack(root/'Compatibility'/(name+'-rig.glb'))
    if name=='Rowan': maps(path,g)
    high,probes=geometry(g,A,True)
    low,_=geometry(small,B,False,high)
    info={'base':name,'probes':probes,'meshes':[m['name'] for m in g['meshes']]}
    skeleton(g,A,info,group_face(low))
    assert info['joints']==[small['nodes'][j]['name'] for j in small['skins'][0]['joints']]
    pack(name.lower()+'-play',info,group_face(low))
    pack(name.lower()+'-close',{'base':name},group_face(high))

if __name__=='__main__':
    DEST.mkdir(parents=True,exist_ok=True)
    for name in ['Rowan','Mara']: build(Path(sys.argv[1]),name)
