// Carnet de contacts local (démonstration). Pas de données alimentaires ici.
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const path = process.env.COMCLICK_CONTACTS_FILE || fileURLToPath(new URL('../data/contacts.json', import.meta.url))
let stored = { accounts: {}, history: {} }
try {
  const parsed = JSON.parse(readFileSync(path, 'utf8'))
  if (parsed.accounts && parsed.history) stored = parsed
} catch (error) {
  if (error.code !== 'ENOENT') console.warn('Carnet de contacts non chargé :', error.message)
}
export function restoreAccounts(accounts) { Object.assign(accounts, stored.accounts) }
export function syncContacts(accounts, reservations) {
  stored.accounts = Object.fromEntries(Object.entries(accounts).map(([id,a])=>[id,{deviceId:id,name:a.name,phone:a.phone,email:a.email}]))
  // Les réservations fictives du scénario ne polluent pas l'historique persistant.
  for (const r of reservations) if (r.deviceId && r.email) stored.history[r.id] = { id:r.id, name:r.name, email:r.email, phone:r.phone, date:r.date, status:r.status, guests:r.guests, time:r.time }
  try {
    mkdirSync(dirname(path), {recursive:true})
    writeFileSync(path+'.tmp',JSON.stringify(stored,null,2),{mode:0o600})
    renameSync(path+'.tmp',path)
  } catch (error) { console.error('Carnet de contacts non sauvegardé :',error.message) }
}
export function listContacts(accounts,reservations) {
  const list=new Map()
  const history=new Map(Object.values(stored.history).map(r=>[r.id,r]))
  for(const a of Object.values(accounts)) list.set(a.email?.toLowerCase()||a.phone,{name:a.name,email:a.email,phone:a.phone,visits:0,reservations:0,lastDate:'',history:[]})
  for(const r of reservations) history.set(r.id,{...r,email:r.email||accounts[r.deviceId]?.email||''})
  for(const r of history.values()) {
    const key=r.email?.toLowerCase()||r.phone
    const c=list.get(key)||{name:r.name,email:r.email||'',phone:r.phone,visits:0,reservations:0,lastDate:'',history:[]}
    c.reservations++
    if(['installee','terminee'].includes(r.status)) c.visits++
    if(r.date>c.lastDate)c.lastDate=r.date
    c.history.push({id:r.id,date:r.date,time:r.time,guests:r.guests,status:r.status})
    list.set(key,c)
  }
  for(const c of list.values()) c.history.sort((a,b)=>`${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))
  return [...list.values()].sort((a,b)=>a.name.localeCompare(b.name))
}
