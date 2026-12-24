import type React from 'react'
import { useEffect, useState } from 'react'
import { EngineClient } from './protocol'

export function App(): React.JSX.Element {
  const [status, setStatus] = useState('connecting…')
  useEffect(() => {
    const client = new EngineClient((o) => window.sg.send(o))
    window.sg.onLine((l) => client.handle(l))
    client.ping().then(
      (p) => setStatus(`engine ${p.version ?? ''} (protocol ${p.protocol})`),
      (e) => setStatus(String(e))
    )
  }, [])
  return <div style={{ padding: 16 }}>SystemsGame — {status}</div>
}
