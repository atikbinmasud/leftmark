// Stands in for a linked computer: holds one mark and trades it with the phone, using the app's own server.
import { createServer } from 'node:http'
import { linkText, makeSyncHandler, newKey } from '../core/link.js'
import { merge, outgoing } from '../core/marks.js'
import { PHONE_PORT, startPhoneServer } from '../desktop/servers.js'

const key = newKey(), at = Date.now(), device = 'PC#1'
let marks = [{
  id: 'computer1', title: 'From the computer', note: 'Finish the report', at, startedAt: at, updatedAt: at, device,
  items: [{ id: 'f1', kind: 'file', target: 'C:\\Work\\Report.docx', title: 'Report.docx' }, { id: 't1', kind: 'tab', target: 'https://example.org/', title: 'Source' }]
}]
await startPhoneServer(makeSyncHandler(() => key, request => {
  marks = merge(marks, request.marks, Date.now(), device).marks
  return { marks: outgoing(marks), device }
}))
createServer((_request, response) => response.end(JSON.stringify(marks))).listen(47700, '127.0.0.1')
console.log(linkText({ hosts: ['10.0.2.2'], port: PHONE_PORT, key, name: 'PC' }))
