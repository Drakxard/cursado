// Loaded only by the offline integration test. Refuse all non-loopback socket
// connections in the actual packaged Node process, including server API calls.
const net = require('node:net')
const connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...args) {
  let options = args[0]
  if (Array.isArray(options)) options = options[0]
  const host = typeof options === 'object' ? options.host : typeof args[1] === 'string' ? args[1] : 'localhost'
  if (host && !['127.0.0.1', '::1', 'localhost'].includes(host)) {
    const error = Object.assign(new Error('Offline test: external networking disabled'), { code: 'ENETUNREACH' })
    queueMicrotask(() => this.destroy(error))
    return this
  }
  return connect.apply(this, args)
}
