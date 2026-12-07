import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
test('contacts conservés localement, sans données alimentaires',async()=>{const dir=mkdtempSync(join(tmpdir(),'comclick-'));try{process.env.COMCLICK_CONTACTS_FILE=join(dir,'contacts.json');const m=await import('../server/contacts.js');const accounts={a:{deviceId:'a',name:'Test',email:'test@example.com',phone:'123'}};const reservations=[{id:'one',deviceId:'a',name:'Test',email:'test@example.com',phone:'123',date:'2026-12-07',time:'12:00',guests:2,status:'terminee',diets:['secret']}];m.syncContacts(accounts,reservations);const stored=readFileSync(process.env.COMCLICK_CONTACTS_FILE,'utf8');assert.ok(!stored.includes('secret'));const restored={};m.restoreAccounts(restored);assert.deepEqual(restored,accounts);const list=m.listContacts(restored,[]);assert.equal(list[0].visits,1);assert.equal(list[0].history.length,1);assert.equal(m.listContacts(restored,reservations)[0].reservations,1)}finally{rmSync(dir,{recursive:true,force:true})}})
