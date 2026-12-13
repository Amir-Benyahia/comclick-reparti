// Production mono-service : Vite compilé + API + Socket.IO sur le même port.
import { createReadStream, statSync } from 'node:fs'
import { resolve, extname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../dist/',import.meta.url))
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.ico':'image/x-icon','.json':'application/json'}
export function serveBuilt(req,res){
 if (!['GET','HEAD'].includes(req.method)) return false
 let path;try{path=decodeURIComponent(new URL(req.url,'http://localhost').pathname)}catch{return false}
 if(path.startsWith('/api/')||path.startsWith('/socket.io/'))return false
 let file=resolve(root,'.'+path);const base=resolve(root)
 if(file!==base&&!file.startsWith(base+sep))return false
 try{if(!statSync(file).isFile())throw Error()}catch{if(extname(path))return false;file=resolve(root,'index.html');try{if(!statSync(file).isFile())return false}catch{return false}}
 res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'})
 if(req.method==='HEAD')res.end();else{const stream=createReadStream(file);stream.on('error',()=>res.destroy());stream.pipe(res)}
 return true
}
