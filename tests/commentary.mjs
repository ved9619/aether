import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { unzipSync, strFromU8 } from 'fflate'
import { reviewZip } from '../_site/commentary.js'

const original = readFileSync('_site/BM25-3.zip')
const commentary = [{ mode:'semantic', text:'Review fixture' }]
const output = await reviewZip({zip:original.toString('base64')}, 'Updated report',commentary)
const files = unzipSync(new Uint8Array(await output.arrayBuffer()))
for(const [name,bytes] of Object.entries(unzipSync(original))){
 if(!['report.md','SHA256SUMS'].includes(name))assert.deepEqual(files[name],bytes)
}
assert.equal(strFromU8(files['report.md']),'Updated report')
assert.deepEqual(JSON.parse(strFromU8(files['commentary.json'])),commentary)
for(const line of strFromU8(files.SHA256SUMS).trim().split('\n')){
 const [hash,name]=line.split('  ')
 assert.equal(createHash('sha256').update(files[name]).digest('hex'),hash)
}
console.log('Commentary preserves experiment data and ZIP integrity')
